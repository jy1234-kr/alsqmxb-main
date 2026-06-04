import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sign, verify } from 'hono/jwt';

const app = new Hono();
app.use('/*', cors());

// ========================================
//  Static HTML routes (refresh-safe)
//  - SPA 라우팅/정적 assets 서빙이 애매한 환경에서
//    /mintube 등으로 새로고침해도 반드시 해당 HTML을 반환하도록 강제
// ========================================
function assetsFetch(c, relativePath) {
  // wrangler assets binding 스타일에 따라 c.env.ASSETS가 있을 수도/없을 수도 있음
  const assets = c.env && (c.env.ASSETS || c.env.ASSET || c.env.assets);
  if (!assets || typeof assets.fetch !== 'function') return null;
  return assets.fetch(relativePath);
}

app.get('/mintube', (c) => {
  const res = assetsFetch(c, 'mintube.html') || assetsFetch(c, '/mintube.html');
  if (res) return res;
  // assets binding이 없으면 실패하므로 최소한 JSON으로 원인 표기
  return c.text('mintube.html not found in assets binding', 500);
});

app.get('/minschool', (c) => {
  const res = assetsFetch(c, 'minschool.html') || assetsFetch(c, '/minschool.html');
  if (res) return res;
  return c.text('minschool.html not found in assets binding', 500);
});

app.get('/mintalk', (c) => {
  const res = assetsFetch(c, 'mintalk.html') || assetsFetch(c, '/mintalk.html');
  if (res) return res;
  return c.text('mintalk.html not found in assets binding', 500);
});


const JWT_SECRET = 'mintube-secret-key-2024';
const ADMIN_PASSWORD = 'mintube-admin-2024';

// JWT 미들웨어
const authMiddleware = async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader) return c.json({ error: '인증 필요' }, 401);
  const token = authHeader.split(' ')[1];
  let payload;
  try {
    payload = await verify(token, JWT_SECRET, 'HS256');
  } catch (e) {
    return c.json({ error: '유효하지 않은 토큰', details: e.message || e.toString(), tokenReceived: !!token }, 401);
  }
  c.set('session', payload);
  await next();
};

// ========================================
//  1. 유틸리티 함수
// ========================================

function getText(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  if (obj.simpleText) return obj.simpleText;
  if (Array.isArray(obj.runs)) return obj.runs.map(r => r.text).join('');
  if (obj.content) return obj.content;
  return '';
}

function findItems(obj, key, results = []) {
  if (!obj || typeof obj !== 'object') return results;
  if (obj[key]) results.push(obj[key]);
  for (const k in obj) {
    if (typeof obj[k] === 'object') findItems(obj[k], key, results);
  }
  return results;
}

async function innertubePost(endpoint, body = {}) {
  const res = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}?key=AIzaSyDDXC4-EMYGb8nPQCA5GKnUNtoNQXWZ0uE`, {
    method: 'POST',
    body: JSON.stringify({
      context: { client: { hl: 'ko', gl: 'KR', clientName: 'WEB', clientVersion: '2.20240320.00.00' } },
      ...body
    })
  });
  return res.json();
}

function extractSearchData(data) {
  const items = [];
  let nextToken = null;
  try {
    const continuations = findItems(data, 'continuationItemRenderer');
    if (continuations.length > 0) {
      nextToken = continuations[0]?.continuationEndpoint?.continuationCommand?.token;
    }
    const videos = [...findItems(data, 'videoRenderer'), ...findItems(data, 'compactVideoRenderer')];
    videos.forEach(v => {
      if (!v.videoId) return;
      items.push({
        type: 'video', id: v.videoId,
        snippet: {
          title: getText(v.title),
          thumbnails: { high: { url: v.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg` } },
          channelTitle: getText(v.ownerText || v.shortBylineText),
          publishedAt: getText(v.publishedTimeText),
          viewCount: getText(v.viewCountText || v.shortViewCountText)
        }
      });
    });
    const channels = findItems(data, 'channelRenderer');
    channels.forEach(c => {
      if (!c.channelId) return;
      items.push({
        type: 'channel', id: c.channelId,
        snippet: {
          title: getText(c.title),
          thumbnails: { high: { url: 'https:' + (c.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || '') } },
          description: getText(c.descriptionSnippet),
          subscriberCount: getText(c.subscriberCountText)
        }
      });
    });
  } catch (e) {}
  const seen = new Set();
  return { items: items.filter(v => { const k = v.id + v.type; if (seen.has(k)) return false; seen.add(k); return true; }), nextToken };
}

// ========================================
//  2. 인증 및 유저 API
// ========================================

app.post('/api/login', async (c) => {
  const { email, password } = await c.req.json();
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ? AND password = ?').bind(email, password).first();
  if (!user) return c.json({ success: false, message: '이메일 또는 비밀번호가 틀립니다.' }, 401);
  const token = await sign({ userId: user.id, name: user.name, email: user.email }, JWT_SECRET, 'HS256');
  return c.json({ success: true, token, user: { id: user.id, name: user.name, profilePic: user.profilePic } });
});

app.post('/api/signup', async (c) => {
  try {
    const { name, email, password } = await c.req.json();
    
    // 1. 이미 존재하는 가입자체크
    const existingUser = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existingUser) {
      return c.json({ success: false, message: '이미 가입 완료된 이메일입니다.' }, 400);
    }
    
    // 2. 기존 동일 이메일의 대기열 요청이 있다면 미리 삭제 처리
    await c.env.DB.prepare('DELETE FROM pending_requests WHERE email = ?').bind(email).run();
    
    // 3. 6자리 랜덤 승인코드 생성
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    
    // 4. 기기 정보 추출
    const userAgent = c.req.header('User-Agent') || '';
    const ip = c.req.header('CF-Connecting-IP') || '127.0.0.1';
    const deviceData = JSON.stringify({ ip, userAgent, deviceType: '기기', os: 'OS', browser: 'Browser' });
    
    const requestId = 'req_' + Date.now().toString(36);
    await c.env.DB.prepare('INSERT INTO pending_requests (id, name, email, password, code, status, device, requestedAt) VALUES (?,?,?,?,?,?,?,?)')
      .bind(requestId, name, email, password, code, 'pending', deviceData, new Date().toISOString()).run();
      
    return c.json({ success: true, message: '인증코드가 생성되었습니다. 관리자 페이지에서 확인 후 가입을 완료해 주세요.' });
  } catch (error) {
    console.error('Signup error:', error);
    return c.json({ success: false, message: '가입 신청 중 서버 오류가 발생했습니다.', error: error.message || String(error) }, 500);
  }
});

app.post('/api/reset-password', async (c) => {
  const { email, newPassword } = await c.req.json();
  await c.env.DB.prepare('UPDATE users SET password = ? WHERE email = ?').bind(newPassword, email).run();
  return c.json({ success: true });
});

app.post('/api/verify-code', async (c) => {
  try {
    const { email, code } = await c.req.json();
    
    // 1. 대기열에서 일치하는 요청 찾기
    const req = await c.env.DB.prepare('SELECT * FROM pending_requests WHERE email = ? AND code = ? AND status = ?')
      .bind(email, code.trim(), 'pending').first();
      
    if (!req) {
      return c.json({ success: false, message: '인증코드가 올바르지 않거나 승인 대기 상태가 아닙니다.' }, 400);
    }
    
    // 2. 이미 가입 완료되었는지 재체크
    const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) {
      return c.json({ success: false, message: '이미 가입 완료된 이메일입니다.' }, 400);
    }
    
    // 3. 정식 사용자 등록
    const userId = 'user_' + Date.now().toString(36);
    await c.env.DB.prepare('INSERT INTO users (id, name, email, password, registeredAt, status) VALUES (?,?,?,?,?,?)')
      .bind(userId, req.name, req.email, req.password, new Date().toISOString(), 'active').run();
      
    // 4. 대기열 승인 완료 처리
    await c.env.DB.prepare('UPDATE pending_requests SET status = ? WHERE id = ?').bind('approved', req.id).run();
    
    return c.json({ success: true, message: '회원가입이 성공적으로 완료되었습니다!' });
  } catch (error) {
    console.error('Verify-code error:', error);
    return c.json({ success: false, message: '인증 처리 중 서버 오류가 발생했습니다.', error: error.message || String(error) }, 500);
  }
});
app.get('/api/logout', (c) => c.json({ success: true }));
app.post('/api/logout', (c) => c.json({ success: true }));

app.post('/api/user/profile', authMiddleware, async (c) => {
  const session = c.get('session');
  const { profilePic } = await c.req.json();
  await c.env.DB.prepare('UPDATE users SET profilePic = ? WHERE id = ?').bind(profilePic, session.userId).run();
  return c.json({ success: true });
});

app.get('/api/users', authMiddleware, async (c) => {
  const { results } = await c.env.DB.prepare('SELECT id,name,profilePic FROM users ORDER BY name ASC').all();
  return c.json({ success: true, users: results });
});

// ========================================
//  3. 유튜브 API (MinTube)
// ========================================

app.get('/api/trending', authMiddleware, async (c) => {
  const session = c.get('session');
  
  // ── 0. 프론트에서 보낸 가중치 수신 (기본값: 40/30/20/10) ──
  const W_HISTORY  = parseInt(c.req.query('w_history')  || '40');
  const W_CHANNEL  = parseInt(c.req.query('w_channel')  || '30');
  const W_KEYWORD  = parseInt(c.req.query('w_keyword')  || '20');
  const W_TRENDING = parseInt(c.req.query('w_trending') || '10');

  // ── 1. 시청 기록 분석 (최근 30건) ──
  let historyRows = [];
  try {
    const res = await c.env.DB.prepare(
      'SELECT videoId, videoTitle, channelTitle FROM watch_history WHERE userId = ? ORDER BY watchedAt DESC LIMIT 30'
    ).bind(session.userId).all();
    historyRows = res.results || [];
  } catch (e) {
    // videoTitle/channelTitle 컬럼이 없을 수 있으므로 폴백
    try {
      const res = await c.env.DB.prepare(
        'SELECT videoId FROM watch_history WHERE userId = ? ORDER BY watchedAt DESC LIMIT 30'
      ).bind(session.userId).all();
      historyRows = res.results || [];
    } catch (e2) {}
  }

  // ── 2. 키워드 및 채널 빈도 분석 ──
  const channelFreq = {};
  const keywordFreq = {};
  const watchedVideoIds = new Set();
  const STOP_WORDS = new Set(['the','a','an','is','of','in','to','and','for','on','it','at','이','그','저','에','를','을','은','는','가','와','의','한','MV','mv','M/V','Official','official','Video','video','뮤직비디오','lyrics','Lyrics','LYRICS']);

  for (const row of historyRows) {
    watchedVideoIds.add(row.videoId);
    
    // 채널 빈도
    if (row.channelTitle) {
      channelFreq[row.channelTitle] = (channelFreq[row.channelTitle] || 0) + 1;
    }
    
    // 제목에서 키워드 추출
    if (row.videoTitle) {
      const words = row.videoTitle
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 2 && !STOP_WORDS.has(w));
      for (const w of words) {
        keywordFreq[w] = (keywordFreq[w] || 0) + 1;
      }
    }
  }

  // 상위 키워드 & 채널 추출
  const sortedKeywords = Object.entries(keywordFreq).sort((a, b) => b[1] - a[1]).slice(0, 12).map(e => e[0]);
  const sortedChannels = Object.entries(channelFreq).sort((a, b) => b[1] - a[1]).slice(0, 6).map(e => e[0]);
  const topChannelSet = new Set(sortedChannels);
  const topKeywordSet = new Set(sortedKeywords);

  // ── 3. 연관 영상 수집 (최근 시청 영상 3건에서 각각 관련 영상 추출) ──
  const seedVideoIds = historyRows.slice(0, 3).map(r => r.videoId).filter(Boolean);
  let relatedCandidates = [];

  const relatedFetches = seedVideoIds.map(async (vid) => {
    try {
      const nextData = await innertubePost('next', { videoId: vid });
      return findItems(nextData, 'compactVideoRenderer').map(v => v.videoId ? {
        id: v.videoId,
        source: 'history',
        seedVideoId: vid,
        snippet: {
          title: getText(v.title),
          thumbnails: { high: { url: v.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || '' } },
          channelTitle: getText(v.shortBylineText),
          publishedAt: getText(v.publishedTimeText),
          viewCount: getText(v.shortViewCountText)
        }
      } : null).filter(Boolean);
    } catch (e) {
      return [];
    }
  });

  const relatedResults = await Promise.all(relatedFetches);
  for (const batch of relatedResults) {
    relatedCandidates.push(...batch);
  }

  // ── 4. 인기 급상승 영상 가져오기 ──
  const trendData = await innertubePost('browse', { browseId: 'FEtrending' });
  const { items: trendingItems } = extractSearchData(trendData);
  const trendingCandidates = trendingItems.map(t => ({ ...t, source: 'trending' }));

  // ── 5. 모든 후보를 통합하고 점수 산출 ──
  const allCandidates = [...relatedCandidates, ...trendingCandidates];
  const seen = new Set();
  const uniqueCandidates = [];

  for (const item of allCandidates) {
    if (!item.id || seen.has(item.id) || watchedVideoIds.has(item.id)) continue;
    seen.add(item.id);
    uniqueCandidates.push(item);
  }

  // 점수 계산
  for (const item of uniqueCandidates) {
    let score = 0;
    const title = (item.snippet?.title || '').toLowerCase();
    const channel = item.snippet?.channelTitle || '';

    // (A) 시청 기록 관련도: 연관 영상이면 가산
    if (item.source === 'history') {
      score += W_HISTORY;
    }

    // (B) 선호 채널 가중치: 자주 본 채널의 영상이면 가산
    if (topChannelSet.has(channel)) {
      const rank = sortedChannels.indexOf(channel);
      const channelBoost = W_CHANNEL * (1 - rank / Math.max(sortedChannels.length, 1));
      score += channelBoost;
    }

    // (C) 키워드 매칭: 제목에 관심 키워드가 포함되면 가산
    let kwMatchCount = 0;
    for (const kw of sortedKeywords) {
      if (title.includes(kw.toLowerCase())) {
        kwMatchCount++;
      }
    }
    if (sortedKeywords.length > 0) {
      score += W_KEYWORD * (kwMatchCount / Math.min(sortedKeywords.length, 5));
    }

    // (D) 인기 급상승 보너스
    if (item.source === 'trending') {
      score += W_TRENDING;
    }

    item._score = score;

    // 매칭률 (0~100 보정)
    const totalW = W_HISTORY + W_CHANNEL + W_KEYWORD + W_TRENDING;
    item.matchScore = Math.min(100, Math.round((score / Math.max(totalW, 1)) * 100));

    // 배지 결정
    if (item.source === 'history' && topChannelSet.has(channel)) {
      item.algoBadge = '🎯 맞춤 추천';
    } else if (item.source === 'history') {
      item.algoBadge = '📺 시청 기반';
    } else if (topChannelSet.has(channel)) {
      item.algoBadge = '⭐ 선호 채널';
    } else if (kwMatchCount > 0) {
      item.algoBadge = '🔑 키워드 매칭';
    } else if (item.source === 'trending') {
      item.algoBadge = '🔥 인기 급상승';
    }
  }

  // ── 6. 점수 기준으로 정렬 후 최종 목록 구성 ──
  uniqueCandidates.sort((a, b) => b._score - a._score);
  const finalItems = uniqueCandidates.slice(0, 28).map(item => {
    const { _score, source, seedVideoId, ...rest } = item;
    return rest;
  });

  // 히스토리가 없으면 트렌딩만 보여줌 (배지 없이)
  if (historyRows.length === 0) {
    return c.json(finalItems.length > 0 ? finalItems : trendingItems.slice(0, 24));
  }

  return c.json({
    items: finalItems,
    algorithmInfo: {
      recentKeywords: sortedKeywords,
      favoriteChannels: sortedChannels,
      historyCount: historyRows.length,
      weights: { history: W_HISTORY, channel: W_CHANNEL, keyword: W_KEYWORD, trending: W_TRENDING }
    }
  });
});

app.get('/api/search', authMiddleware, async (c) => {
  const { q, token, type } = c.req.query();
  const params = type === 'channel' ? 'EgIQAg%3D%3D' : 'EgIQAQ%3D%3D';
  const data = token ? await innertubePost('search', { continuation: token }) : await innertubePost('search', { query: q, params });
  return c.json(extractSearchData(data));
});

app.get('/api/channel', authMiddleware, async (c) => {
  const { id: channelId, sort } = c.req.query();
  let data = await innertubePost('browse', { browseId: channelId, params: 'EgZ2aWRlb3PyBgQKAjoA' });
  
  let title = '', avatar = '', banner = '', subscriberCount = '';
  const pageHeader = findItems(data, 'pageHeaderViewModel')[0];
  const c4Header = findItems(data, 'c4TabbedHeaderRenderer')[0];

  if (pageHeader) {
    title = getText(pageHeader.title);
    const img = findItems(pageHeader, 'image').find(i => (i?.sources?.[0]?.url || '').includes('googleusercontent.com'));
    avatar = img?.sources?.slice(-1)?.[0]?.url || '';
    subscriberCount = getText(pageHeader.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text);
  } else if (c4Header) {
    title = getText(c4Header.title);
    avatar = c4Header.avatar?.thumbnails?.slice(-1)?.[0]?.url || '';
    subscriberCount = getText(c4Header.subscriberCountText);
  }
  
  const bannerItems = findItems(data, 'banner');
  if (bannerItems.length > 0) banner = bannerItems[0]?.thumbnails?.slice(-1)?.[0]?.url || '';
  if (!avatar) avatar = findItems(data, 'avatar')[0]?.thumbnails?.slice(-1)?.[0]?.url || '';

  if (sort === 'popular') {
    let popularToken = null;
    const chips = findItems(data, 'chipViewModel');
    for (const chip of chips) {
      if (chip.text === '인기순' || chip.text === 'Popular') {
        if (chip.tapCommand?.innertubeCommand?.continuationCommand?.token) {
          popularToken = chip.tapCommand.innertubeCommand.continuationCommand.token;
          break;
        }
      }
    }
    if (popularToken) {
      data = await innertubePost('browse', { continuation: popularToken });
    }
  }

  const videoRenderers = [...findItems(data, 'videoRenderer'), ...findItems(data, 'gridVideoRenderer'), ...findItems(data, 'richItemRenderer')];
  const videos = videoRenderers.map(v => {
    const videoData = v.videoId ? v : (v.content?.videoRenderer || {});
    if (!videoData.videoId) return null;
    return {
      type: 'video', id: videoData.videoId,
      snippet: { title: getText(videoData.title), thumbnails: { high: { url: videoData.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || '' } }, channelTitle: title, publishedAt: getText(videoData.publishedTimeText), viewCount: getText(videoData.viewCountText) }
    };
  }).filter(Boolean);

  return c.json({ success: true, metadata: { title, avatar, banner, subscriberCount }, videos });
});

app.get('/api/related', authMiddleware, async (c) => {
  const { videoId } = c.req.query();
  const data = await innertubePost('next', { videoId });
  const videos = findItems(data, 'compactVideoRenderer').map(v => v.videoId ? {
    id: v.videoId, snippet: { title: getText(v.title), thumbnails: { high: { url: v.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || '' } }, channelTitle: getText(v.shortBylineText) }
  } : null).filter(Boolean);
  return c.json({ items: videos.slice(0, 12) });
});

app.post('/api/history/record', authMiddleware, async (c) => {
  const session = c.get('session');
  const { videoId, videoTitle = '', channelTitle = '' } = await c.req.json();
  
  // DB 스키마 동적 마이그레이션 (안정장치)
  try {
    await c.env.DB.prepare('ALTER TABLE watch_history ADD COLUMN videoTitle TEXT').run();
  } catch (e) {}
  try {
    await c.env.DB.prepare('ALTER TABLE watch_history ADD COLUMN channelTitle TEXT').run();
  } catch (e) {}

  try {
    await c.env.DB.prepare('INSERT INTO watch_history (id, userId, videoId, videoTitle, channelTitle, watchedAt) VALUES (?,?,?,?,?,?)')
      .bind('hist_'+Date.now(), session.userId, videoId, videoTitle, channelTitle, new Date().toISOString()).run();
  } catch (err) {
    // 예외 발생 시 기존 쿼리로 폴백하여 중단 방지
    await c.env.DB.prepare('INSERT INTO watch_history (id, userId, videoId, watchedAt) VALUES (?,?,?,?)')
      .bind('hist_'+Date.now(), session.userId, videoId, new Date().toISOString()).run();
  }
  return c.json({ success: true });
});

// ========================================
//  4. 채팅 API (MinTalk)
// ========================================

app.get('/api/chat/rooms', authMiddleware, async (c) => {
  const session = c.get('session');
  const { results } = await c.env.DB.prepare(`
    SELECT r.*, 
           (SELECT u.name FROM room_members rm JOIN users u ON rm.userId = u.id WHERE rm.roomId = r.id AND rm.userId != ? LIMIT 1) as otherUserName,
           (SELECT u.profilePic FROM room_members rm JOIN users u ON rm.userId = u.id WHERE rm.roomId = r.id AND rm.userId != ? LIMIT 1) as otherUserProfilePic
    FROM chat_rooms r 
    JOIN room_members m ON r.id = m.roomId 
    WHERE m.userId = ? OR r.id = 'general'
    GROUP BY r.id ORDER BY r.createdAt DESC
  `).bind(session.userId, session.userId, session.userId).all();
  
  const rooms = results.map(r => {
    if (r.type === 'private' && r.otherUserName) {
      return { ...r, name: r.otherUserName, profilePic: r.otherUserProfilePic };
    }
    return r;
  });
  
  return c.json({ success: true, rooms });
});

app.post('/api/chat/rooms', authMiddleware, async (c) => {
  const session = c.get('session');
  const { name, userIds, type = 'group' } = await c.req.json();
  
  // 1:1 개인 대화방 중복 생성 방지 및 재사용
  if (type === 'private' && userIds.length === 1) {
    const targetUserId = userIds[0];
    const existingRoom = await c.env.DB.prepare(`
      SELECT r.id FROM chat_rooms r
      JOIN room_members m1 ON r.id = m1.roomId
      JOIN room_members m2 ON r.id = m2.roomId
      WHERE r.type = 'private'
        AND m1.userId = ?
        AND m2.userId = ?
      LIMIT 1
    `).bind(session.userId, targetUserId).first();
    
    if (existingRoom) {
      return c.json({ success: true, roomId: existingRoom.id });
    }
  }
  
  const roomId = 'room_' + Date.now().toString(36);
  await c.env.DB.prepare('INSERT INTO chat_rooms (id, name, createdBy, type, createdAt) VALUES (?,?,?,?,?)')
    .bind(roomId, name || '', session.userId, type, new Date().toISOString()).run();
  
  const allMembers = Array.from(new Set([session.userId, ...userIds]));
  for (const uid of allMembers) {
    await c.env.DB.prepare('INSERT INTO room_members (roomId, userId) VALUES (?,?)').bind(roomId, uid).run();
  }
  return c.json({ success: true, roomId });
});

app.post('/api/chat/rooms/:id/invite', authMiddleware, async (c) => {
  const roomId = c.req.param('id');
  const { userIds } = await c.req.json();
  const allMembers = Array.from(new Set(userIds));
  for (const uid of allMembers) {
    await c.env.DB.prepare('INSERT OR IGNORE INTO room_members (roomId, userId) VALUES (?,?)').bind(roomId, uid).run();
  }
  return c.json({ success: true });
});

app.get('/api/chat', authMiddleware, async (c) => {
  const session = c.get('session');
  const { roomId = 'general', since } = c.req.query();
  const DB = c.env.DB;
  await DB.prepare('INSERT OR REPLACE INTO room_reads (roomId, userId, lastReadAt) VALUES (?,?,?)').bind(roomId, session.userId, new Date().toISOString()).run();
  let query = 'SELECT m.*, u.profilePic as userProfile FROM chat_messages m LEFT JOIN users u ON m.userId = u.id WHERE m.roomId = ?';
  let params = [roomId];
  if (since) { query += ' AND m.createdAt > ? ORDER BY m.createdAt ASC'; params.push(since); }
  else { query += ' ORDER BY m.createdAt DESC LIMIT 50'; }
  const { results } = await DB.prepare(query).bind(...params).all();
  const messages = since ? results : results.reverse();
  const { count: memberCount } = await DB.prepare('SELECT COUNT(*) as count FROM room_members WHERE roomId = ?').bind(roomId).first() || { count: 1 };
  for (const msg of messages) {
    const { readCount } = await DB.prepare('SELECT COUNT(*) as readCount FROM room_reads WHERE roomId = ? AND lastReadAt >= ?').bind(roomId, msg.createdAt).first();
    msg.unreadCount = Math.max(0, memberCount - readCount);
  }
  return c.json({ success: true, messages });
});

app.post('/api/chat', authMiddleware, async (c) => {
  const session = c.get('session');
  const { message, roomId = 'general' } = await c.req.json();
  await c.env.DB.prepare('INSERT INTO chat_messages (id,roomId,userId,userName,message,createdAt) VALUES(?,?,?,?,?,?)')
    .bind('msg_'+Date.now(), roomId, session.userId, session.name, message || '', new Date().toISOString()).run();
  return c.json({ success: true });
});

app.post('/api/chat/delete-message', authMiddleware, async (c) => {
  const session = c.get('session');
  const { messageId } = await c.req.json();
  
  const message = await c.env.DB.prepare('SELECT userId FROM chat_messages WHERE id = ?').bind(messageId).first();
  if (!message) {
    return c.json({ success: false, error: '존재하지 않는 메시지입니다.' }, 404);
  }
  
  const isAdmin = session.isAdmin === true;
  if (message.userId !== session.userId && !isAdmin) {
    return c.json({ success: false, error: '삭제 권한이 없습니다.' }, 403);
  }
  
  await c.env.DB.prepare('DELETE FROM chat_messages WHERE id = ?').bind(messageId).run();
  return c.json({ success: true });
});

app.post('/api/suggestions', authMiddleware, async (c) => {
  const session = c.get('session');
  const { content } = await c.req.json();
  if (!content) return c.json({ success: false, message: '내용을 입력하세요.' }, 400);
  const id = 'sug_' + Date.now().toString(36);
  await c.env.DB.prepare('INSERT INTO suggestions (id, userId, userName, content, createdAt) VALUES (?,?,?,?,?)')
    .bind(id, session.userId, session.name, content, new Date().toISOString()).run();
  return c.json({ success: true });
});

// ========================================
//  5. 어드민 API
// ========================================

app.post('/api/admin/login', async (c) => {
  const { password } = await c.req.json();
  if (password === ADMIN_PASSWORD) {
    const token = await sign({ userId: 'admin', name: '관리자', isAdmin: true }, JWT_SECRET, 'HS256');
    return c.json({ success: true, token });
  }
  return c.json({ success: false, message: '틀림' }, 401);
});

app.get('/api/admin/pending', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { results } = await c.env.DB.prepare('SELECT * FROM pending_requests WHERE status = ?').bind('pending').all();
  const requests = results.map(r => ({ ...r, device: r.device ? JSON.parse(r.device) : {} }));
  return c.json({ success: true, requests });
});

app.post('/api/admin/reject', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { requestId } = await c.req.json();
  await c.env.DB.prepare('UPDATE pending_requests SET status = ? WHERE id = ?').bind('rejected', requestId).run();
  return c.json({ success: true });
});

app.get('/api/admin/users', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { results } = await c.env.DB.prepare('SELECT id, name, email, status, lastLogin FROM users ORDER BY name ASC').all();
  return c.json({ success: true, users: results });
});

app.post('/api/admin/ban', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { userId } = await c.req.json();
  await c.env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind('banned', userId).run();
  return c.json({ success: true });
});

app.post('/api/admin/unban', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { userId } = await c.req.json();
  await c.env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind('active', userId).run();
  return c.json({ success: true });
});

app.post('/api/admin/delete-user', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { userId } = await c.req.json();
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
  return c.json({ success: true });
});

app.get('/api/admin/active-sessions', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { results } = await c.env.DB.prepare('SELECT * FROM active_sessions').all();
  const sessions = results.map(s => ({ ...s, device: s.device ? JSON.parse(s.device) : {} }));
  return c.json({ success: true, sessions });
});

app.post('/api/admin/kick-session', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { userId } = await c.req.json();
  await c.env.DB.prepare('DELETE FROM active_sessions WHERE userId = ?').bind(userId).run();
  return c.json({ success: true });
});

app.get('/api/admin/suggestions', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { results } = await c.env.DB.prepare('SELECT * FROM suggestions ORDER BY createdAt DESC').all();
  return c.json({ success: true, suggestions: results });
});

app.post('/api/admin/suggestions/delete', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: 'X' }, 403);
  const { id } = await c.req.json();
  await c.env.DB.prepare('DELETE FROM suggestions WHERE id = ?').bind(id).run();
  return c.json({ success: true });
});

// ========================================
//  4. 관리자 채팅방 관리 API
// ========================================
app.get('/api/admin/rooms', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: '관리자 권한이 없습니다.' }, 403);
  
  const { results } = await c.env.DB.prepare(`
    SELECT r.*, 
           (SELECT COUNT(*) FROM room_members rm WHERE rm.roomId = r.id) as memberCount,
           (SELECT COUNT(*) FROM chat_messages cm WHERE cm.roomId = r.id) as messageCount
    FROM chat_rooms r
    ORDER BY r.createdAt DESC
  `).all();
  
  return c.json({ success: true, rooms: results });
});

app.post('/api/admin/delete-room', authMiddleware, async (c) => {
  const session = c.get('session');
  if (!session.isAdmin) return c.json({ error: '관리자 권한이 없습니다.' }, 403);
  
  const { roomId } = await c.req.json();
  if (!roomId || roomId === 'general') {
    return c.json({ success: false, error: '유효하지 않거나 삭제할 수 없는 방입니다.' }, 400);
  }
  
  await c.env.DB.prepare('DELETE FROM chat_rooms WHERE id = ?').bind(roomId).run();
  await c.env.DB.prepare('DELETE FROM room_members WHERE roomId = ?').bind(roomId).run();
  await c.env.DB.prepare('DELETE FROM chat_messages WHERE roomId = ?').bind(roomId).run();
  await c.env.DB.prepare('DELETE FROM room_reads WHERE roomId = ?').bind(roomId).run();
  
  return c.json({ success: true });
});

// ============================================
// MinSchool API (ComSigan & NEIS & Weather)
// ============================================

// 1. ComSigan 시간표 API Proxy
app.get('/api/school/search', async (c) => {
    const name = c.req.query('name');
    if (!name) return c.json({ error: 'School name is required' }, 400);

    try {
        const encodedName = encodeURIComponent(name);
        const res = await fetch(`http://comci.kr:4082/st?38758L0_${encodedName}`);
        const text = await res.text();
        return c.text(text);
    } catch (error) {
        return c.json({ error: 'Failed to search school' }, 500);
    }
});

function extractJsonPayload(text) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    return text.slice(start, end + 1);
}

function safeGet(obj, key) {
    if (!obj) return undefined;
    const keys = [key, String(key), Number(key), key - 1, key + 1, String(key - 1), String(key + 1)];
    for (const k of keys) {
        if (k === undefined || k === null) continue;
        if (Object.prototype.hasOwnProperty.call(obj, k)) return obj[k];
    }
    return undefined;
}

function decodeTimetableEntry(entry, subjects = [], teachers = []) {
    if (entry == null || entry === '') {
        return { subject: '-', teacher: '', raw: '' };
    }

    if (typeof entry === 'number') {
        const subject = subjects[Math.floor(entry / 100)] || `${Math.floor(entry / 100)}`;
        const teacher = teachers[entry % 100] || '';
        return { subject: subject || '-', teacher, raw: String(entry) };
    }

    if (typeof entry === 'string') {
        const cleaned = entry.replace(/<br\/?/gi, ' ').replace(/\s+/g, ' ').trim();
        const parts = cleaned.split(/[|\/;,·ㆍ]/).map(p => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
            return { subject: parts[0], teacher: parts.slice(1).join(' / '), raw: cleaned };
        }
        return { subject: cleaned || '-', teacher: '', raw: cleaned };
    }

    if (typeof entry === 'object') {
        const subject = entry.과목 || entry.subject || entry.name || entry[0] || '';
        const teacher = entry.교사 || entry.teacher || entry.teacherName || entry[1] || '';
        return { subject: subject || '-', teacher: teacher || '', raw: JSON.stringify(entry) };
    }

    return { subject: String(entry), teacher: '', raw: String(entry) };
}

app.get('/api/school/timetable', async (c) => {
    const schoolCode = c.req.query('code') || '34848';
    const grade = c.req.query('grade') || '3';
    const classNum = c.req.query('class') || '1';

    try {
        const res = await fetch(`http://comci.kr:4082/st?38758S1_${schoolCode}_0_1`);
        const text = await res.text();
        const jsonPayload = extractJsonPayload(text);
        if (!jsonPayload) {
            return c.json({ success: false, error: 'Unable to parse timetable payload' }, 502);
        }

        const parsed = JSON.parse(jsonPayload);
        const timetable = parsed.시간표 || parsed.timetable || null;
        const subjects = parsed.과목명 || parsed.subjects || [];
        const teachers = parsed.교사명 || parsed.teachers || [];

        if (!timetable) {
            const sampleSubjects = ['국어', '영어', '수학', '사회', '과학', '미술', '체육'];
            const sampleTeachers = ['김선생', '박선생', '이선생', '최선생', '장선생'];
            const sampleSchedule = Array.from({ length: 7 }, (_, index) => ({
                period: index + 1,
                cells: [
                    { day: 1, subject: sampleSubjects[index] || '-', teacher: sampleTeachers[0] },
                    { day: 2, subject: sampleSubjects[(index + 1) % sampleSubjects.length] || '-', teacher: sampleTeachers[1] },
                    { day: 3, subject: sampleSubjects[(index + 2) % sampleSubjects.length] || '-', teacher: sampleTeachers[2] },
                    { day: 4, subject: sampleSubjects[(index + 3) % sampleSubjects.length] || '-', teacher: sampleTeachers[3] },
                    { day: 5, subject: sampleSubjects[(index + 4) % sampleSubjects.length] || '-', teacher: sampleTeachers[4] }
                ]
            }));
            return c.json({ success: true, fallback: true, schoolCode, grade, class: classNum, schedule: sampleSchedule, subjects, teachers });
        }

        const gradeIndex = Number(grade);
        const classIndex = Number(classNum);
        const dayCount = 5;
        const periodCount = 7;

        const gradeData = safeGet(timetable, gradeIndex) || safeGet(timetable, String(gradeIndex)) || Object.values(timetable)[gradeIndex - 1];
        const classData = gradeData ? (safeGet(gradeData, classIndex) || safeGet(gradeData, String(classIndex)) || Object.values(gradeData)[classIndex - 1]) : undefined;
        const rawSchedule = classData || gradeData || timetable;

        const schedule = [];
        for (let period = 1; period <= periodCount; period++) {
            const row = { period, cells: [] };
            for (let day = 1; day <= dayCount; day++) {
                const dayRow = rawSchedule?.[day] || rawSchedule?.[day - 1] || rawSchedule?.[day + 1] || rawSchedule?.[String(day)];
                const entry = safeGet(dayRow, period) || safeGet(dayRow, String(period)) || (Array.isArray(dayRow) ? dayRow[period - 1] : undefined);
                const decoded = decodeTimetableEntry(entry, subjects, teachers);
                row.cells.push({ day, subject: decoded.subject, teacher: decoded.teacher, raw: decoded.raw });
            }
            schedule.push(row);
        }

        return c.json({ success: true, schoolCode, grade, class: classNum, schedule, subjects, teachers });
    } catch (error) {
        console.error('Timetable API error:', error);
        return c.json({ success: false, error: 'Failed to fetch timetable', detail: error.message }, 500);
    }
});

// 2. NEIS 급식 API Proxy
app.get('/api/school/meals', async (c) => {
    const schulCode = '7031159'; // 중동중학교
    const officeCode = 'B10';    // 서울특별시교육청
    const date = c.req.query('date') || new Date().toISOString().slice(0, 10).replace(/-/g, '');

    try {
        const url = `https://open.neis.go.kr/hub/mealServiceDietInfo?Type=json&ATPT_OFCDC_SC_CODE=${officeCode}&SD_SCHUL_CODE=${schulCode}&MLSV_YMD=${date}`;
        const res = await fetch(url);
        const data = await res.json();
        return c.json(data);
    } catch (error) {
        return c.json({ error: 'Failed to fetch meals' }, 500);
    }
});

// 3. Weather API (Open-Meteo)
app.get('/api/weather', async (c) => {
    try {
        const lat = parseFloat(c.req.query('lat')) || 37.49;
        const lon = parseFloat(c.req.query('lon')) || 127.07;
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true&hourly=temperature_2m&forecast_days=1&timezone=Asia%2FSeoul`;
        const res = await fetch(url);
        const data = await res.json();
        return c.json(data);
    } catch (error) {
        return c.json({ error: 'Failed to fetch weather' }, 500);
    }
});

// 4. School News (Placeholder for now)
app.get('/api/school/news', async (c) => {
    // School website scraping is complex, so we provide mock data or a simple message
    return c.json({
        success: true,
        news: [
            { title: '2026학년도 1학기 시간표 안내', date: '2026-05-20' },
            { title: '학교 폭력 예방 교육 실시 안내', date: '2026-05-18' },
            { title: '체육대회 일정 변경 공지', date: '2026-05-15' }
        ]
    });
});

export default app;
