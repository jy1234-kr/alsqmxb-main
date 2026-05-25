// js/utils.js - 유틸리티 함수 (안정화 버전)

let ytPlayer = null;
let isApiReady = false;
let apiReadyPromise = null;
let apiReadyResolver = null;
let apiLoadTimeout = null;

// YouTube API 준비 상태를 Promise로 관리
function initYouTubeAPI() {
  if (apiReadyPromise) return apiReadyPromise;

  apiReadyPromise = new Promise((resolve) => {
    apiReadyResolver = resolve;

    // 이미 로드된 경우
    if (typeof YT !== 'undefined' && YT.Player) {
      isApiReady = true;
      resolve();
      return;
    }

    // 타임아웃 설정 (10초)
    apiLoadTimeout = setTimeout(() => {
      if (!isApiReady) {
        console.warn('YouTube API 로드 타임아웃');
        resolve(); // 타임아웃되도 계속 진행
      }
    }, 10000);

    // API 스크립트가 로드되었는지 확인
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      console.warn('YouTube IFrame API 스크립트가 로드되지 않았습니다.');
      resolve();
    }
  });

  return apiReadyPromise;
}

// YouTube API가 준비되었을 때 호출됨
function onYouTubeIframeAPIReady() {
  if (apiLoadTimeout) {
    clearTimeout(apiLoadTimeout);
    apiLoadTimeout = null;
  }

  isApiReady = true;
  if (apiReadyResolver) {
    apiReadyResolver();
    apiReadyResolver = null; // 한 번만 호출되도록
  }
}

// API 로드 실패 시 정리
function cleanupYouTubeAPI() {
  if (apiLoadTimeout) {
    clearTimeout(apiLoadTimeout);
    apiLoadTimeout = null;
  }
  apiReadyPromise = null;
  apiReadyResolver = null;
}

function createVideoCard(item, container) {
  const videoId = item.id?.videoId || item.id;
  const thumb = item.snippet?.thumbnails?.high?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const title = item.snippet?.title || '제목 없음';
  const channelTitle = item.snippet?.channelTitle || '';
  const views = item.snippet?.viewCount || '';
  const time = item.snippet?.publishedAt || '';

  // WebP 변환 및 CDN 최적화
  const optimizedThumb = thumb.replace(/\/hqdefault\.jpg$/, '/hqdefault.webp').replace(/\/mqdefault\.jpg$/, '/mqdefault.webp');

  const card = document.createElement('div');
  card.className = 'video-card';
  card.innerHTML = `
    <img class="thumbnail" src="${optimizedThumb}" alt="" loading="lazy" decoding="async" onerror="this.src='${thumb}';">
    <div class="details">
      <h3 class="video-title"></h3>
      <p class="channel"></p>
      <p class="meta-info">${views} • ${time}</p>
    </div>
  `;
  card.querySelector('.video-title').textContent = title;
  card.querySelector('.channel').textContent = channelTitle;

  // 알고리즘 배지 및 매칭률 렌더링
  if (item.algoBadge) {
    const badge = document.createElement('span');
    badge.className = 'video-card-badge';
    badge.textContent = item.algoBadge;
    card.appendChild(badge);
  }
  if (item.matchScore) {
    const match = document.createElement('span');
    match.className = 'video-card-match';
    match.textContent = `매칭률 ${item.matchScore}%`;
    card.appendChild(match);
  }

  card.addEventListener('click', () => {
    playVideo(videoId);
    if (typeof recordHistory === 'function') recordHistory(videoId, title, channelTitle);
    if (typeof loadRelated === 'function') loadRelated(videoId);
  });
  container.appendChild(card);
}

function createChannelCard(item, container) {
  const channelId = item.id;
  const thumb = item.snippet?.thumbnails?.high?.url || '';
  const title = item.snippet?.title || '채널명 없음';
  const meta = `${item.snippet?.subscriberCount || ''} • ${item.snippet?.videoCount || ''}`.trim();
  const desc = item.snippet?.description || '';

  const card = document.createElement('div');
  card.className = 'channel-card';
  card.innerHTML = `
    <img class="channel-thumb" src="${thumb}" alt="" loading="lazy">
    <div class="channel-info">
      <h3>${title}</h3>
      <p class="channel-meta">${meta}</p>
      <p class="channel-desc">${desc}</p>
    </div>
  `;
  
  card.addEventListener('click', () => {
    openChannelPage(channelId);
  });
  container.appendChild(card);
}

let currentChannelId = '';
let currentChannelSort = 'latest';

async function openChannelPage(channelId) {
  currentChannelId = channelId;
  currentChannelSort = 'latest'; // 기본값 최신순
  
  const modal = document.getElementById('channel-modal');
  modal.style.display = 'block';
  document.body.style.overflow = 'hidden';

  // 정렬 버튼 초기화
  document.getElementById('sort-latest').classList.add('active');
  document.getElementById('sort-popular').classList.remove('active');

  await loadChannelData(channelId, 'latest');
}

async function sortChannelVideos(sort) {
  if (currentChannelSort === sort) return;
  currentChannelSort = sort;
  
  // 버튼 UI 업데이트
  document.getElementById('sort-latest').classList.toggle('active', sort === 'latest');
  document.getElementById('sort-popular').classList.toggle('active', sort === 'popular');
  
  await loadChannelData(currentChannelId, sort);
}

async function loadChannelData(channelId, sort) {
  const grid = document.getElementById('channel-video-grid');
  grid.innerHTML = '<p style="padding:40px; text-align:center;">영상 로드 중...</p>';

  try {
    const res = await fetch(`/api/channel?id=${channelId}&sort=${sort}`, {
      headers: { 'Authorization': `Bearer ${localStorage.getItem('authToken')}` }
    });
    const data = await res.json();

    if (data.success) {
      const meta = data.metadata;
      document.getElementById('channel-banner').style.backgroundImage = `url(${meta.banner})`;
      document.getElementById('channel-pfp').src = meta.avatar;
      document.getElementById('channel-title-main').textContent = meta.title;
      document.getElementById('channel-subs').textContent = meta.subscriberCount;

      grid.innerHTML = '';
      if (data.videos && data.videos.length > 0) {
        data.videos.forEach(v => createVideoCard(v, grid));
      } else {
        grid.innerHTML = '<p style="padding:40px; text-align:center;">영상이 없습니다.</p>';
      }
    }
  } catch (e) {
    grid.innerHTML = '<p style="padding:40px; text-align:center;">정보를 불러오지 못했습니다.</p>';
  }
}

function switchChannelTab(tab) {
  // 현재는 '동영상' 탭만 있으므로 추후 확장용
  console.log('Switch to tab:', tab);
}

function closeChannelModal() {
  document.getElementById('channel-modal').style.display = 'none';
  document.body.style.overflow = 'auto';
}

function playVideo(videoId) {
  const modal = document.getElementById('modal');
  modal.style.display = 'flex';

  // YouTube API가 준비될 때까지 대기
  initYouTubeAPI().then(() => {
    if (typeof YT === 'undefined' || typeof YT.Player === 'undefined') {
      console.warn('YouTube API를 로드할 수 없습니다. Fallback 모드로 전환합니다.');
      // Fallback: 직접 iframe 생성
      createFallbackPlayer(videoId);
      return;
    }

    // 매번 플레이어 요소를 초기화하여 충돌 방지
    const container = document.getElementById('player-container');
    container.innerHTML = '<div id="player"></div>';

    try {
      ytPlayer = new YT.Player('player', {
        height: '100%',
        width: '100%',
        videoId: videoId,
        playerVars: {
          'autoplay': 1,
          'playsinline': 1,
          'rel': 0,
          'modestbranding': 1,
          'controls': 1,
          'iv_load_policy': 3,
          'fs': 1,
          'host': 'https://www.youtube-nocookie.com',
          'origin': window.location.origin
        },
        events: {
          'onReady': (event) => {
            try {
              // 일부 브라우저는 스크립트 자동 재생을 제한하므로 음소거 후 재생합니다.
              event.target.mute();
              event.target.playVideo();
              // 사용자가 직접 클릭하면 소리를 켜도록 안내
              setTimeout(() => {
                try {
                  if (ytPlayer && ytPlayer.unMute) {
                    ytPlayer.unMute();
                  }
                } catch (e) {
                  console.warn('플레이어 음소거 해제 실패:', e);
                }
              }, 500);
            } catch (e) {
              console.error('플레이어 준비 실패:', e);
            }
          },
          'onError': (e) => {
            console.error('유튜브 플레이어 에러:', e);
            alert('영상을 재생할 수 없습니다. (저작권 제한 또는 재생 불가)');
          },
          'onStateChange': (e) => {
            // 플레이어 상태 변경 시 추가 처리
            console.log('플레이어 상태:', e.data);
          }
        }
      });
    } catch (err) {
      console.error('플레이어 생성 실패:', err);
      alert('플레이어 생성에 실패했습니다.');
      cleanupYouTubeAPI();
    }
  }).catch(err => {
    console.error('YouTube API 초기화 실패:', err);
    // API 초기화 실패 시에도 fallback 시도
    createFallbackPlayer(videoId);
  });
}

// Fallback 플레이어 생성 (YouTube API 없이 직접 iframe 사용)
function createFallbackPlayer(videoId) {
  const container = document.getElementById('player-container');
  const iframeSrc = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&origin=${encodeURIComponent(window.location.origin)}`;

  container.innerHTML = `
    <iframe id="fallback-player"
            width="100%"
            height="100%"
            src="${iframeSrc}"
            frameborder="0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowfullscreen
            style="border-radius: 12px;">
    </iframe>
  `;

  // Fallback 플레이어 참조 저장 (닫기 시 사용)
  ytPlayer = {
    stopVideo: () => {
      const iframe = document.getElementById('fallback-player');
      if (iframe) {
        iframe.src = ''; // 영상 정지
      }
    }
  };

  console.log('Fallback 플레이어로 전환되었습니다.');
}

function closeModal(e) {
  // 모달 배경이나 닫기 버튼 클릭 시에만 닫힘
  if (e.target.id === 'modal' || e.target.id === 'backBtn') {
    if (ytPlayer && ytPlayer.stopVideo) {
      ytPlayer.stopVideo();
    }
    document.getElementById('modal').style.display = 'none';
  }
}

// 키보드 컨트롤 (안정화 버전)
document.addEventListener('keydown', (e) => {
  const modal = document.getElementById('modal');
  if (!ytPlayer || !ytPlayer.getPlayerState || modal.style.display === 'none') return;

  // 입력창 활성 시 무시
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;

  switch(e.key) {
    case 'ArrowLeft':
      e.preventDefault();
      ytPlayer.seekTo(ytPlayer.getCurrentTime() - 10, true);
      break;
    case 'ArrowRight':
      e.preventDefault();
      ytPlayer.seekTo(ytPlayer.getCurrentTime() + 10, true);
      break;
    case 'ArrowUp':
      e.preventDefault();
      const volUp = Math.min(ytPlayer.getVolume() + 5, 100);
      ytPlayer.setVolume(volUp);
      break;
    case 'ArrowDown':
      e.preventDefault();
      const volDown = Math.max(ytPlayer.getVolume() - 5, 0);
      ytPlayer.setVolume(volDown);
      break;
    case 'f':
    case 'F':
      toggleFullScreen();
      break;
    case 'Escape':
      closeModal({ target: { id: 'modal' } });
      break;
    case ' ': 
      e.preventDefault();
      const state = ytPlayer.getPlayerState();
      if (state === 1) ytPlayer.pauseVideo();
      else ytPlayer.playVideo();
      break;
    default:
      // 숫자 키 0-9 처리 (10% 단위 이동)
      if (e.key >= '0' && e.key <= '9') {
        const duration = ytPlayer.getDuration();
        if (duration > 0) {
          const percent = parseInt(e.key) * 10;
          const targetTime = (duration * percent) / 100;
          ytPlayer.seekTo(targetTime, true);
        }
      }
      break;
  }
});

function toggleFullScreen() {
  const container = document.getElementById('player-container');
  if (!document.fullscreenElement) {
    container.requestFullscreen().catch(err => {
      console.log(`Error: ${err.message}`);
    });
  } else {
    document.exitFullscreen();
  }
}
