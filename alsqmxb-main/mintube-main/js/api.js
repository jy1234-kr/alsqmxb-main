// js/api.js - API 호출 모듈 (Hono + youtubei.js 기반)

/**
 * Fetches the initial list of trending videos from the backend.
 * This list serves as the pool of candidates for recommendation.
 * @returns {Promise<Array>}
 */
async function fetchTrending() {
  try {
    const token = localStorage.getItem('authToken');
    const response = await fetch('/api/trending', {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    });
    if (!response.ok) {
      console.error('API Error fetching trending videos:', response.status);
      return [];
    }
    const videos = await response.json();
    return videos;
  } catch (e) {
    console.error('Failed to fetch trending videos:', e);
    return [];
  }
}

/**
 * Sends a pool of videos and user preferences to the recommendation engine.
 * @param {Array} allVideos - The pool of video candidates for recommendation.
 * @param {Object} weights - The user-defined algorithm weights.
 * @returns {Promise<Array>}
 */
async function getRecommendations(allVideos, weights) {
  try {
    // Get userId from currentUser
    const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{}');
    const userId = currentUser.id || null;

    const response = await fetch('/recommend', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        allVideos, // The fetched trending videos
        weights,
        userId // Send userId for DB-based collaborative filtering
      })
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error('Recommendation API error:', errorData.error);
      return allVideos; // Fallback to the original list on error
    }

    const data = await response.json();
    
    // Update analysis display if available
    if (data.analysis) {
      updateAlgoAnalysisDisplay(data.analysis);
    }

    return data.videos || allVideos;

  } catch (error) {
    console.error('Failed to get recommendations:', error);
    return allVideos; // Fallback to the original list on error
  }
}

// Update algorithm analysis display with DB data
function updateAlgoAnalysisDisplay(analysis) {
  if (!analysis) return;

  // Update keywords display
  const keywordsContainer = document.getElementById('algo-keywords');
  if (keywordsContainer && analysis.keywords && analysis.keywords.length > 0) {
    keywordsContainer.innerHTML = '';
    analysis.keywords.forEach(k => {
      const tag = document.createElement('span');
      tag.className = 'algo-tag';
      tag.textContent = `${k.keyword} (${k.count})`;
      keywordsContainer.appendChild(tag);
    });
  }

  // Update channels display
  const channelsContainer = document.getElementById('algo-channels');
  if (channelsContainer && analysis.channels && analysis.channels.length > 0) {
    channelsContainer.innerHTML = '';
    analysis.channels.forEach(([name, count]) => {
      const tag = document.createElement('span');
      tag.className = 'algo-tag channel-tag';
      tag.textContent = `${name} (${count})`;
      channelsContainer.appendChild(tag);
    });
  }
}
