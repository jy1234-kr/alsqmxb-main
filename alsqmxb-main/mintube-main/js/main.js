// js/main.js - 메인 화면 로직 (Hono + youtubei.js 기반)

const searchInput = document.getElementById('search');
const resultsDiv = document.getElementById('results');
const trendingDiv = document.getElementById('trending');

/**
 * Fetches trending videos, applies user-defined recommendation logic, and renders them.
 */
async function loadTrendingAndRecommend() {
  if (!trendingDiv) return;
  trendingDiv.innerHTML = '<p style="text-align:center;color:#888;">추천 동영상을 불러오는 중...</p>';

  // 1. Fetch the initial pool of trending videos (candidates for recommendation)
  const videoCandidates = await fetchTrending();

  if (!videoCandidates || videoCandidates.length === 0) {
    trendingDiv.innerHTML = '<p style="text-align:center;color:#888;">동영상을 불러오는 데 실패했습니다.</p>';
    return;
  }

  // 2. Get user-defined weights for the recommendation algorithm
  const weights = {
    history: (localStorage.getItem('algo_w_history') || 40) / 100,
    channel: (localStorage.getItem('algo_w_channel') || 30) / 100,
    keyword: (localStorage.getItem('algo_w_keyword') || 20) / 100,
    trending: (localStorage.getItem('algo_w_trending') || 10) / 100,
  };

  // 3. Get personalized recommendations from the backend
  const recommendedVideos = await getRecommendations(videoCandidates, weights);

  // 4. Render the final list of videos
  trendingDiv.innerHTML = '';
  if (recommendedVideos && recommendedVideos.length > 0) {
    // The createVideoCard function needs to be adapted for the youtubei.js data structure
    recommendedVideos.forEach(video => createVideoCardFromAPI(video, trendingDiv));
  } else {
    trendingDiv.innerHTML = '<p style="text-align:center;color:#888;">추천 동영상이 없습니다.</p>';
  }
}

/**
 * A wrapper for createVideoCard to adapt data from youtubei.js format.
 * @param {object} videoData - Video data from the youtubei.js library.
 * @param {HTMLElement} container - The parent element to append the card to.
 */
function createVideoCardFromAPI(videoData, container) {
    // This is an adapter function. You need to ensure createVideoCard (in another file)
    // can handle this data structure or map it here.
    const cardData = {
        id: videoData.id,
        title: videoData.title,
        thumbnail: videoData.thumbnails[0]?.url || 'img/default-thumbnail.jpg',
        channelName: videoData.channel?.name || 'Unknown Channel',
        channelId: videoData.channel?.id || '',
        views: videoData.view_count || 0,
        published: videoData.published?.text || 'N/A'
    };
    createVideoCard(cardData, container); // Assuming createVideoCard exists and handles this structure
}


// ========================================
//  AI 알고리즘 제어 센터 로직 (No changes needed here)
// ========================================
function toggleAlgoPanel() {
  const body = document.getElementById('algo-panel-body');
  const icon = document.getElementById('algo-panel-toggle-icon');
  if (!body) return;
  
  if (body.style.display === 'none') {
    body.style.display = 'block';
    icon.textContent = '▲ 접기';
    loadAlgoPreferences();
  } else {
    body.style.display = 'none';
    icon.textContent = '▼ 더 보기';
  }
}

function updateAlgoSliders() {
  const historyVal = parseInt(document.getElementById('slide-history').value);
  const channelVal = parseInt(document.getElementById('slide-channel').value);
  const keywordVal = parseInt(document.getElementById('slide-keyword').value);
  const trendingVal = parseInt(document.getElementById('slide-trending').value);
  
  document.getElementById('val-history').textContent = historyVal + '%';
  document.getElementById('val-channel').textContent = channelVal + '%';
  document.getElementById('val-keyword').textContent = keywordVal + '%';
  document.getElementById('val-trending').textContent = trendingVal + '%';
  
  const total = historyVal + channelVal + keywordVal + trendingVal;
  const totalEl = document.getElementById('weight-total');
  totalEl.textContent = total;
  
  if (total !== 100) {
    totalEl.style.color = 'var(--danger)';
  } else {
    totalEl.style.color = 'var(--success)';
  }
}

function loadAlgoPreferences() {
  const w_history = localStorage.getItem('algo_w_history') || 40;
  const w_channel = localStorage.getItem('algo_w_channel') || 30;
  const w_keyword = localStorage.getItem('algo_w_keyword') || 20;
  const w_trending = localStorage.getItem('algo_w_trending') || 10;
  
  document.getElementById('slide-history').value = w_history;
  document.getElementById('slide-channel').value = w_channel;
  document.getElementById('slide-keyword').value = w_keyword;
  document.getElementById('slide-trending').value = w_trending;
  
  updateAlgoSliders();
}

function saveAlgoWeights() {
  const historyVal = parseInt(document.getElementById('slide-history').value);
  const channelVal = parseInt(document.getElementById('slide-channel').value);
  const keywordVal = parseInt(document.getElementById('slide-keyword').value);
  const trendingVal = parseInt(document.getElementById('slide-trending').value);
  
  const total = historyVal + channelVal + keywordVal + trendingVal;
  if (total !== 100) {
    alert(`알고리즘 가중치의 합은 반드시 100%여야 합니다. (현재 합계: ${total}%)`);
    return;
  }
  
  localStorage.setItem('algo_w_history', historyVal);
  localStorage.setItem('algo_w_channel', channelVal);
  localStorage.setItem('algo_w_keyword', keywordVal);
  localStorage.setItem('algo_w_trending', trendingVal);
  
  alert('추천 알고리즘 가중치가 즉시 적용되었습니다! 화면을 새로고침하여 반영합니다.');
  loadTrendingAndRecommend();
}

function resetAlgoWeights() {
  localStorage.removeItem('algo_w_history');
  localStorage.removeItem('algo_w_channel');
  localStorage.removeItem('algo_w_keyword');
  localStorage.removeItem('algo_w_trending');
  
  loadAlgoPreferences();
  alert('추천 알고리즘 설정이 기본값으로 초기화되었습니다.');
  loadTrendingAndRecommend();
}

// Initial Load
document.addEventListener('DOMContentLoaded', () => {
  loadTrendingAndRecommend();
  toggleAlgoPanel(); // Start with the panel open
  initInfiniteScroll();
});

// 무한 스크롤 및 성능 최적화 옵저버
let isFetchingMore = false;
function initInfiniteScroll() {
  const trigger = document.getElementById('loading-trigger');
  const loadingText = document.getElementById('loading-text');
  if (!trigger) return;

  const observer = new IntersectionObserver(async (entries) => {
    if (entries[0].isIntersecting && !isFetchingMore) {
      // 이미 추천 목록이 표시된 상태일 때만 추가 로드
      if (trendingDiv && trendingDiv.children.length > 0) {
        isFetchingMore = true;
        loadingText.style.display = 'block';
        
        // 추가 영상 로드 시뮬레이션 (API 한계 우회)
        try {
          const moreCandidates = await fetchTrending(); 
          if (moreCandidates && moreCandidates.length > 0) {
            const weights = {
              history: (localStorage.getItem('algo_w_history') || 40) / 100,
              channel: (localStorage.getItem('algo_w_channel') || 30) / 100,
              keyword: (localStorage.getItem('algo_w_keyword') || 20) / 100,
              trending: (localStorage.getItem('algo_w_trending') || 10) / 100,
            };
            const recommended = await getRecommendations(moreCandidates, weights);
            recommended.forEach(video => createVideoCardFromAPI(video, trendingDiv));
          }
        } catch (e) {
          console.error(e);
        } finally {
          isFetchingMore = false;
          loadingText.style.display = 'none';
        }
      }
    }
  }, { rootMargin: '100px' });

  observer.observe(trigger);
}

// ========================================
//  동영상 & 채널 검색 기능 구현
// ========================================
let currentSearchType = 'video';
let currentSearchQuery = '';

async function searchVideos() {
  const query = document.getElementById('search').value.trim();
  const resultsDiv = document.getElementById('results');
  const searchTabs = document.getElementById('search-tabs');
  const sectionTitle = document.querySelector('.section-title');
  const trendingDiv = document.getElementById('trending');
  const algoPanel = document.querySelector('.algorithm-control-panel');
  const relatedTitle = document.getElementById('relatedTitle');
  const relatedDiv = document.getElementById('related');

  if (!query) {
    // 검색어가 비었으면 홈으로 복귀 (추천 영상 노출)
    if (searchTabs) searchTabs.style.display = 'none';
    if (resultsDiv) {
      resultsDiv.style.display = 'none';
      resultsDiv.innerHTML = '';
    }
    if (trendingDiv) trendingDiv.style.display = 'grid';
    if (sectionTitle) sectionTitle.style.display = 'block';
    if (algoPanel) algoPanel.style.display = 'block';
    return;
  }

  currentSearchQuery = query;
  if (searchTabs) searchTabs.style.display = 'flex';
  if (resultsDiv) {
    resultsDiv.style.display = 'grid';
    resultsDiv.innerHTML = '<p style="grid-column: 1/-1; text-align:center; color:#888; padding: 40px;">검색 중...</p>';
  }
  if (trendingDiv) trendingDiv.style.display = 'none';
  if (sectionTitle) sectionTitle.style.display = 'none';
  if (algoPanel) algoPanel.style.display = 'none';
  if (relatedTitle) relatedTitle.style.display = 'none';
  if (relatedDiv) {
    relatedDiv.style.display = 'none';
    relatedDiv.innerHTML = '';
  }

  try {
    const token = localStorage.getItem('authToken');
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}&type=${currentSearchType}`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json();
    if (resultsDiv) {
      resultsDiv.innerHTML = '';

      if (data.items && data.items.length > 0) {
        data.items.forEach(item => {
          if (item.type === 'video') {
            createVideoCard(item, resultsDiv);
          } else if (item.type === 'channel') {
            createChannelCard(item, resultsDiv);
          }
        });
      } else {
        resultsDiv.innerHTML = '<p style="grid-column: 1/-1; text-align:center; color:#888; padding: 40px;">검색 결과가 없습니다.</p>';
      }
    }
  } catch (error) {
    console.error('Search failed:', error);
    if (resultsDiv) {
      resultsDiv.innerHTML = '<p style="grid-column: 1/-1; text-align:center; color:#ff7272; padding: 40px;">검색에 실패했습니다. 다시 시도해 주세요.</p>';
    }
  }
}

async function switchSearchTab(type) {
  if (currentSearchType === type) return;
  currentSearchType = type;

  // 버튼 active 클래스 제어
  const buttons = document.querySelectorAll('#search-tabs .tab-btn');
  buttons.forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('onclick').includes(type));
  });

  if (currentSearchQuery) {
    await searchVideos();
  }
}

// 엔터 키 검색 이벤트 리스너
document.addEventListener('DOMContentLoaded', () => {
  const searchInput = document.getElementById('search');
  if (searchInput) {
    searchInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        searchVideos();
      }
    });
  }
});

