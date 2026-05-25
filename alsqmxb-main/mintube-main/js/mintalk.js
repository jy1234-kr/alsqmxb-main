// js/mintalk.js - 민톡 고도화 버전 (보안 강화, 카카오톡 스타일 1:1 대화 및 버그 수정)

let currentRoomId = 'general';
let lastMessageTime = null;
let pollInterval = null;
let webSocket = null;
let isLoadingMessages = false;
let isLoadingRooms = false;
let isLoadingUsers = false;
let activeRooms = [];
let wsReconnectAttempts = 0;
let wsMaxReconnectAttempts = 5;
let wsReconnectDelay = 3000;

// ============================================
// 1. 안전한 사용자 정보 관리 (localStorage 보안)
// ============================================
function getCurrentUser() {
  try {
    const userStr = localStorage.getItem('currentUser');
    if (!userStr) {
      console.error('User not authenticated');
      location.href = 'index.html';
      return null;
    }
    return JSON.parse(userStr);
  } catch (error) {
    console.error('Failed to parse current user:', error);
    location.href = 'index.html';
    return null;
  }
}

function saveCurrentUser(user) {
  if (!user || !user.id) {
    console.error('Invalid user object');
    return;
  }
  const safeUser = {
    id: user.id,
    name: user.name,
    email: user.email || '',
    profilePic: user.profilePic || ''
  };
  localStorage.setItem('currentUser', JSON.stringify(safeUser));
}

function getAuthToken() {
  const token = localStorage.getItem('authToken');
  if (!token) {
    console.error('Auth token not found');
    location.href = 'index.html';
  }
  return token;
}

// ============================================
// 2. 에러 처리 강화된 API 함수
// ============================================
async function fetchApi(url, method = 'GET', body = null) {
  const token = getAuthToken();
  if (!token) return { success: false, error: 'Not authenticated' };

  const options = {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
  };
  
  if (body) {
    options.body = JSON.stringify(body);
  }

  try {
    const res = await fetch(url, options);
    
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      console.error(`API Error ${res.status}:`, errorData);
      
      if (res.status === 401) {
        localStorage.removeItem('authToken');
        localStorage.removeItem('currentUser');
        location.href = 'index.html';
        return { success: false, error: 'Unauthorized' };
      }
      
      return {
        success: false,
        error: errorData.message || `HTTP ${res.status}`,
        status: res.status
      };
    }

    const data = await res.json();
    return data;
    
  } catch (error) {
    console.error('Fetch error:', error);
    return {
      success: false,
      error: error.message || 'Network error occurred',
      details: error
    };
  }
}

// ============================================
// 3. XSS 방지 - 안전한 DOM 조작 헬퍼 함수
// ============================================
function setElementText(elementId, text) {
  const el = document.getElementById(elementId);
  if (el) {
    el.textContent = text;
  }
}

function setElementSrc(elementId, src) {
  const el = document.getElementById(elementId);
  if (el) {
    if (isValidImageUrl(src)) {
      el.src = src;
    } else {
      el.src = 'img/default-avatar.png';
    }
  }
}

function isValidImageUrl(url) {
  try {
    if (!url) return false;
    if (url.startsWith('img/') || url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:image/')) {
      return true;
    }
    return false;
  } catch (error) {
    return false;
  }
}

// ============================================
// 3-1. 자동 스크롤 헬퍼 함수
// ============================================
function scrollToBottomOfChat() {
  const container = document.getElementById('chat-messages');
  if (container) {
    requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
      updateScrollButtonVisibility();
    });
  }
}

function isUserAtBottomOfChat() {
  const container = document.getElementById('chat-messages');
  if (!container) return true;
  return container.scrollHeight - container.scrollTop <= container.clientHeight + 50;
}

// ============================================
// 3-2. 스크롤 버튼 표시/숨김 함수
// ============================================
function updateScrollButtonVisibility() {
  const container = document.getElementById('chat-messages');
  const btn = document.getElementById('scroll-to-bottom-btn');
  
  if (!container || !btn) return;
  
  // 현재 스크롤이 맨 아래에 가까우면 버튼 숨김
  const isAtBottom = container.scrollHeight - container.scrollTop <= container.clientHeight + 50;
  
  if (isAtBottom) {
    btn.classList.remove('visible');
  } else {
    btn.classList.add('visible');
  }
}

// 스크롤 이벤트 리스너 추가
function setupScrollListener() {
  const container = document.getElementById('chat-messages');
  if (container) {
    container.addEventListener('scroll', updateScrollButtonVisibility);
  }
}

// DOM 생성 함수들
function createUserElement(user, onClickCallback) {
  const div = document.createElement('div');
  div.className = 'user-item';
  div.dataset.userId = user.id;

  const img = document.createElement('img');
  img.className = 'user-avatar';
  img.src = isValidImageUrl(user.profilePic) ? user.profilePic : 'img/default-avatar.png';
  img.onerror = () => { img.src = 'img/default-avatar.png'; };

  const infoDiv = document.createElement('div');
  infoDiv.style.flex = '1';

  const nameDiv = document.createElement('div');
  nameDiv.style.fontSize = '14px';
  nameDiv.style.fontWeight = '600';
  nameDiv.textContent = user.name;

  const statusDiv = document.createElement('div');
  statusDiv.style.fontSize = '12px';
  statusDiv.style.color = 'var(--text-secondary)';
  statusDiv.textContent = '온라인';

  infoDiv.appendChild(nameDiv);
  infoDiv.appendChild(statusDiv);

  const statusDot = document.createElement('div');
  statusDot.className = 'user-status-dot';

  div.appendChild(img);
  div.appendChild(infoDiv);
  div.appendChild(statusDot);

  if (onClickCallback) {
    div.addEventListener('click', () => onClickCallback(user));
  }

  return div;
}

function createRoomElement(room, isActive = false) {
  const div = document.createElement('div');
  div.className = `room-item ${isActive ? 'active' : ''}`;
  div.dataset.roomId = room.id;

  let iconOrImg;
  if (room.type === 'private') {
    iconOrImg = document.createElement('img');
    iconOrImg.className = 'room-avatar-img';
    iconOrImg.src = isValidImageUrl(room.profilePic) ? room.profilePic : 'img/default-avatar.png';
    iconOrImg.style.width = '44px';
    iconOrImg.style.height = '44px';
    iconOrImg.style.borderRadius = '50%';
    iconOrImg.style.objectFit = 'cover';
    iconOrImg.onerror = () => { iconOrImg.src = 'img/default-avatar.png'; };
  } else {
    iconOrImg = document.createElement('div');
    iconOrImg.className = 'room-icon';
    iconOrImg.textContent = '💬';
  }

  const infoContainer = document.createElement('div');
  infoContainer.style.flex = '1';
  infoContainer.style.display = 'flex';
  infoContainer.style.flexDirection = 'column';
  infoContainer.style.gap = '4px';

  const nameSpan = document.createElement('span');
  nameSpan.style.fontSize = '14px';
  nameSpan.style.fontWeight = '600';
  nameSpan.style.color = 'var(--text-primary)';
  nameSpan.textContent = room.name;

  const previewContainer = document.createElement('div');
  previewContainer.style.display = 'flex';
  previewContainer.style.justifyContent = 'space-between';
  previewContainer.style.alignItems = 'center';

  const previewSpan = document.createElement('span');
  previewSpan.style.fontSize = '12px';
  previewSpan.style.color = 'var(--text-secondary)';
  previewSpan.style.overflow = 'hidden';
  previewSpan.style.textOverflow = 'ellipsis';
  previewSpan.style.whiteSpace = 'nowrap';
  previewSpan.style.maxWidth = '150px';
  previewSpan.textContent = room.lastMessage || '메시지 없음';

  const unreadBadge = document.createElement('span');
  unreadBadge.className = 'unread-badge';
  unreadBadge.style.fontSize = '10px';
  unreadBadge.style.fontWeight = '700';
  unreadBadge.style.color = '#fff';
  unreadBadge.style.backgroundColor = 'var(--accent)';
  unreadBadge.style.padding = '2px 6px';
  unreadBadge.style.borderRadius = '10px';
  unreadBadge.style.minWidth = '18px';
  unreadBadge.style.textAlign = 'center';
  unreadBadge.style.display = room.unreadCount && room.unreadCount > 0 ? 'inline-block' : 'none';
  unreadBadge.textContent = room.unreadCount > 99 ? '99+' : room.unreadCount;

  previewContainer.appendChild(previewSpan);
  previewContainer.appendChild(unreadBadge);

  infoContainer.appendChild(nameSpan);
  infoContainer.appendChild(previewContainer);

  div.appendChild(iconOrImg);
  div.appendChild(infoContainer);

  return div;
}

function createMessageElement(msg, currentUserId) {
  const isMe = msg.userId === currentUserId;

  const row = document.createElement('div');
  row.className = `chat-msg-row ${isMe ? 'my-msg' : ''}`;
  row.dataset.msgId = msg.id;

  const avatar = document.createElement('img');
  avatar.className = 'chat-avatar';
  avatar.src = isValidImageUrl(msg.userProfile) ? msg.userProfile : 'img/default-avatar.png';
  avatar.onerror = () => { avatar.src = 'img/default-avatar.png'; };

  const bubbleContainer = document.createElement('div');
  bubbleContainer.className = 'chat-bubble-container';

  if (!isMe && msg.userName) {
    const senderName = document.createElement('span');
    senderName.className = 'chat-sender-name';
    senderName.textContent = msg.userName;
    bubbleContainer.appendChild(senderName);
  }

  const messageWrapper = document.createElement('div');
  messageWrapper.style.display = 'flex';
  messageWrapper.style.alignItems = 'flex-end';

  const bubble = document.createElement('div');
  bubble.className = 'chat-bubble';
  if (msg.message) {
    bubble.textContent = msg.message;
  }

  if (msg.fileData) {
    if (msg.fileType && msg.fileType.startsWith('image/')) {
      const img = document.createElement('img');
      img.src = msg.fileData;
      img.className = 'chat-img-attachment';
      bubble.appendChild(img);
    } else {
      const fileLink = document.createElement('a');
      fileLink.href = msg.fileData;
      fileLink.download = msg.fileName || '첨부파일';
      fileLink.textContent = '📎 ' + (msg.fileName || '첨부파일 다운로드');
      fileLink.style.display = 'block';
      fileLink.style.marginTop = '8px';
      fileLink.style.color = 'var(--primary)';
      fileLink.style.textDecoration = 'underline';
      bubble.appendChild(fileLink);
    }
  }

  const unreadSpan = document.createElement('span');
  unreadSpan.className = 'unread-count';
  if (msg.unreadCount && msg.unreadCount > 0) {
    unreadSpan.textContent = msg.unreadCount;
  }

  messageWrapper.appendChild(bubble);
  messageWrapper.appendChild(unreadSpan);

  if (isMe) {
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-msg-btn';
    deleteBtn.innerHTML = '✕';
    deleteBtn.title = '메시지 삭제';
    deleteBtn.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('이 메시지를 정말 삭제하시겠습니까?')) return;
      const res = await fetchApi('/api/chat/delete-message', 'POST', { messageId: msg.id });
      if (res.success) {
        row.remove();
      } else {
        alert(res.error || '메시지 삭제 실패');
      }
    };
    messageWrapper.appendChild(deleteBtn);
  }

  bubbleContainer.appendChild(messageWrapper);

  row.appendChild(avatar);
  row.appendChild(bubbleContainer);

  return row;
}

function createUserPickerElement(user) {
  const label = document.createElement('label');
  label.className = 'user-pick-item';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.value = user.id;

  const img = document.createElement('img');
  img.src = isValidImageUrl(user.profilePic) ? user.profilePic : 'img/default-avatar.png';
  img.style.width = '30px';
  img.style.height = '30px';
  img.style.borderRadius = '50%';
  img.onerror = () => { img.src = 'img/default-avatar.png'; };

  const span = document.createElement('span');
  span.textContent = user.name;

  label.appendChild(checkbox);
  label.appendChild(img);
  label.appendChild(span);

  return label;
}

// ============================================
// 4. 초기화 함수
// ============================================
async function initChat() {
  const user = getCurrentUser();
  if (!user) return;

  const myNameEl = document.getElementById('my-name');
  const myProfileEl = document.getElementById('my-profile-preview');
  if (!myNameEl || !myProfileEl) {
    console.error('Required DOM elements not found');
    return;
  }

  setElementText('my-name', user.name);
  setElementSrc('my-profile-preview', user.profilePic);

  try {
    setupScrollListener();
    await loadRooms();
    await loadGlobalUsers();
    await loadMessages();
    
    connectWebSocketOrFallback();
  } catch (error) {
    console.error('Chat initialization failed:', error);
    startPolling();
  }
}

function switchSidebarTab(tab) {
  const buttons = document.querySelectorAll('.s-tab');
  buttons.forEach(btn => {
    const isActive = btn.textContent === (tab === 'rooms' ? '채팅방' : '친구');
    btn.classList.toggle('active', isActive);
  });

  const roomsSection = document.getElementById('rooms-section');
  const usersSection = document.getElementById('users-section');

  if (roomsSection) {
    roomsSection.classList.toggle('active', tab === 'rooms');
  }
  if (usersSection) {
    usersSection.classList.toggle('active', tab === 'users');
  }
}

// ============================================
// 5. 전체 사용자 목록 로드 (Race Condition 방지)
// ============================================
async function loadGlobalUsers() {
  if (isLoadingUsers) return;
  isLoadingUsers = true;

  try {
    const data = await fetchApi('/api/users');
    if (!data.success || !data.users) {
      console.error('Failed to load users:', data.error);
      return;
    }

    const list = document.getElementById('global-user-list');
    if (!list) return;

    list.innerHTML = '';

    const currentUser = getCurrentUser();
    if (!currentUser) return;

    data.users.forEach(u => {
      if (u.id === currentUser.id) return;

      try {
        const userEl = createUserElement(u, startPrivateChat);
        list.appendChild(userEl);
      } catch (error) {
        console.error('Failed to create user element:', error);
      }
    });
  } catch (error) {
    console.error('loadGlobalUsers error:', error);
  } finally {
    isLoadingUsers = false;
  }
}

async function startPrivateChat(targetUser) {
  if (!targetUser || !targetUser.id) {
    console.error('Invalid target user');
    return;
  }

  try {
    const data = await fetchApi('/api/chat/rooms', 'POST', {
      type: 'private',
      userIds: [targetUser.id]
    });

    if (data.success && data.roomId) {
      await loadRooms();
      switchSidebarTab('rooms');
      switchRoom(data.roomId, targetUser.name);
    } else {
      alert(data.error || '대화 시작 실패');
    }
  } catch (error) {
    console.error('startPrivateChat error:', error);
    alert('대화 시작 중 오류 발생');
  }
}

// ============================================
// 6. 채팅방 목록 로드 (Race Condition 방지)
// ============================================
async function loadRooms() {
  if (isLoadingRooms) return;
  isLoadingRooms = true;

  try {
    const data = await fetchApi('/api/chat/rooms');
    
    const list = document.getElementById('room-list');
    if (!list) {
      console.warn('room-list element not found');
      return;
    }

    list.innerHTML = '';

    // 기본 방 추가
    const generalRoom = { id: 'general', name: '자유 게시판' };
    const generalEl = createRoomElement(generalRoom, currentRoomId === 'general');
    generalEl.addEventListener('click', () => switchRoom('general', '자유 게시판'));
    list.appendChild(generalEl);

    // 커스텀 방 추가
    if (data.rooms && Array.isArray(data.rooms)) {
      activeRooms = data.rooms;
      data.rooms.forEach(room => {
        if (room.id !== 'general') {
          try {
            const roomEl = createRoomElement(room, currentRoomId === room.id);
            roomEl.addEventListener('click', () => switchRoom(room.id, room.name));
            list.appendChild(roomEl);
          } catch (error) {
            console.error('Failed to create room element:', error);
          }
        }
      });
    }
  } catch (error) {
    console.error('loadRooms error:', error);
  } finally {
    isLoadingRooms = false;
  }
}

async function switchRoom(id, name) {
  if (!id) {
    console.error('Invalid room id');
    return;
  }

  currentRoomId = id;

  const roomNameEl = document.getElementById('current-room-name');
  if (roomNameEl) {
    roomNameEl.textContent = name;
  }

  // 활성 방 UI 업데이트
  document.querySelectorAll('.room-item').forEach(el => {
    const isActive = el.textContent.includes(name);
    el.classList.toggle('active', isActive);
  });

  // 자유 게시판에서는 초대 기능 숨기기
  const btnInvite = document.getElementById('btn-invite');
  if (btnInvite) {
    btnInvite.style.display = id === 'general' ? 'none' : 'inline-block';
  }

  // 1:1 갠톡인지 확인하여 카카오톡 테마 적용
  const messagesContainer = document.getElementById('chat-messages');
  if (messagesContainer) {
    const isPrivate = activeRooms.some(r => r.id === id && r.type === 'private');
    if (isPrivate) {
      messagesContainer.classList.add('kakaotalk-theme');
    } else {
      messagesContainer.classList.remove('kakaotalk-theme');
    }
    messagesContainer.innerHTML = '';
  }

  lastMessageTime = null;
  await loadMessages();
}

// ============================================
// 7. 메시지 로드 (Race Condition 방지)
// ============================================
function playNotificationSound() {
  try {
    const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
    audio.play().catch(e => console.log('Audio play blocked:', e));
  } catch (e) {}
}

async function loadMessages() {
  if (isLoadingMessages) return;
  isLoadingMessages = true;

  try {
    const url = `/api/chat?roomId=${encodeURIComponent(currentRoomId)}`;
    const data = await fetchApi(url);

    if (!data.success || !data.messages) return;

    const container = document.getElementById('chat-messages');
    if (!container) return;

    const currentUser = getCurrentUser();
    if (!currentUser) return;

    let hasNewMessages = false;
    const userWasAtBottom = isUserAtBottomOfChat();

    const existingMsgEls = Array.from(container.children);
    const existingIds = existingMsgEls.map(el => el.dataset.msgId);
    
    // 삭제된 메시지 DOM에서 제거 (DB에 없는 메시지)
    const newMsgIds = data.messages.map(m => m.id);
    existingMsgEls.forEach(el => {
      if (!newMsgIds.includes(el.dataset.msgId)) {
        el.remove();
      }
    });

    data.messages.forEach(msg => {
      const existingEl = container.querySelector(`[data-msg-id="${msg.id}"]`);
      if (existingEl) {
        // 안 읽은 사람 수 실시간 업데이트
        const unreadSpan = existingEl.querySelector('.unread-count');
        if (unreadSpan) {
          unreadSpan.textContent = (msg.unreadCount && msg.unreadCount > 0) ? msg.unreadCount : '';
        }
      } else {
        // 새로운 메시지 렌더링
        try {
          const msgEl = createMessageElement(msg, currentUser.id);
          container.appendChild(msgEl);
          
          if (lastMessageTime && msg.userId !== currentUser.id) {
            hasNewMessages = true;
          }
        } catch (error) {
          console.error('Failed to render message:', error);
        }
      }
    });

    if (data.messages.length > 0) {
      lastMessageTime = data.messages[data.messages.length - 1].createdAt;
    }

    // 자동 스크롤 로직 개선
    if (hasNewMessages || userWasAtBottom || existingIds.length === 0) {
      scrollToBottomOfChat();
      if (hasNewMessages) {
        playNotificationSound();
      }
    } else {
      // 스크롤 버튼 표시/숨김 상태 업데이트
      updateScrollButtonVisibility();
    }

  } catch (error) {
    console.error('loadMessages error:', error);
  } finally {
    isLoadingMessages = false;
  }
}

// ============================================
// 8. 메시지 전송 및 입력창 처리
// ============================================
async function sendChatMessage(fileData = null, fileName = null, fileType = null) {
  const input = document.getElementById('chat-input');
  if (!input) return;

  const message = input.value.trim();
  if (!message && !fileData) return;

  if (!fileData) {
    input.value = '';
    input.style.height = 'auto'; // 리셋
  }

  try {
    const data = await fetchApi('/api/chat', 'POST', {
      message: message,
      roomId: currentRoomId,
      fileData,
      fileName,
      fileType
    });

    if (data.success) {
      await loadMessages();
      scrollToBottomOfChat();
    } else {
      console.error('Failed to send message:', data.error);
    }
  } catch (error) {
    console.error('sendChatMessage error:', error);
  }
}

function handleChatKey(event) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault(); // 기본 줄바꿈 방지
    sendChatMessage();
  }
}

// textarea 자동 높이 조절
document.addEventListener('input', function(e) {
  if (e.target.id === 'chat-input') {
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 150) + 'px';
  }
});

// 파일 첨부 기능
function triggerFileAttachment() {
  const uploadInput = document.getElementById('chat-file-upload');
  if (uploadInput) uploadInput.click();
}

async function handleFileAttachment(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    alert('파일 크기는 5MB 이내여야 합니다.');
    return;
  }
  const reader = new FileReader();
  reader.onload = async (e) => {
    const base64 = e.target.result;
    await sendChatMessage(base64, file.name, file.type);
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

// 채팅방 검색 기능
document.addEventListener('input', function(e) {
  if (e.target.id === 'room-search') {
    const term = e.target.value.toLowerCase();
    document.querySelectorAll('#room-list .room-item').forEach(el => {
      const name = el.textContent.toLowerCase();
      el.style.display = name.includes(term) ? 'flex' : 'none';
    });
  }
});

// ============================================
// 9. 폴링 제어 (fallback용)
// ============================================
function startPolling() {
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(loadMessages, 3000);
}

function stopPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

// ============================================
// 10. WebSocket 실시간 연동 (고도화 기능 + 재연결)
// ============================================
function connectWebSocketOrFallback() {
  try {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${location.host}/api/chat/ws`;
    
    webSocket = new WebSocket(wsUrl);

    webSocket.onopen = () => {
      console.log('WebSocket connected. Stopping polling.');
      stopPolling();
      wsReconnectAttempts = 0; // 재연결 시도 횟수 초기화
    };

    webSocket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'message' && data.roomId === currentRoomId) {
          loadMessages();
        } else if (data.type === 'ping') {
          // Heartbeat 응답
          webSocket.send(JSON.stringify({ type: 'pong' }));
        }
      } catch (e) {
        console.error('WS message parse error:', e);
      }
    };

    webSocket.onerror = (err) => {
      console.warn('WebSocket error, falling back to polling:', err);
      startPolling();
      attemptReconnect();
    };

    webSocket.onclose = () => {
      console.log('WebSocket closed, falling back to polling.');
      startPolling();
      attemptReconnect();
    };

  } catch (error) {
    console.error('WebSocket connection failed:', error);
    startPolling();
    attemptReconnect();
  }
}

// WebSocket 재연결 시도
function attemptReconnect() {
  if (wsReconnectAttempts >= wsMaxReconnectAttempts) {
    console.warn('Max reconnection attempts reached. Stopping reconnection.');
    return;
  }

  wsReconnectAttempts++;
  const delay = wsReconnectDelay * wsReconnectAttempts; // 지수 백오프

  console.log(`Attempting to reconnect WebSocket (${wsReconnectAttempts}/${wsMaxReconnectAttempts}) in ${delay}ms...`);

  setTimeout(() => {
    if (webSocket && webSocket.readyState === WebSocket.OPEN) {
      console.log('WebSocket already connected. Skipping reconnection.');
      return;
    }
    connectWebSocketOrFallback();
  }, delay);
}

// ============================================
// 11. 프로필 이미지 업로드
// ============================================
function triggerProfileUpload() {
  const uploadInput = document.getElementById('profile-upload');
  if (uploadInput) {
    uploadInput.click();
  }
}

async function uploadProfile(event) {
  const file = event.target.files[0];
  if (!file) return;

  if (file.size > 2 * 1024 * 1024) {
    alert('이미지 크기는 2MB 이내여야 합니다');
    return;
  }

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const base64 = e.target.result;
      const data = await fetchApi('/api/user/profile', 'POST', {
        profilePic: base64
      });

      if (data.success) {
        setElementSrc('my-profile-preview', base64);
        
        const userData = await fetchApi('/api/user/profile');
        if (userData.success) {
          saveCurrentUser(userData.user);
        }
      } else {
        alert(data.error || '프로필 업로드 실패');
      }
    } catch (error) {
      console.error('Profile upload error:', error);
      alert('프로필 업로드 중 오류 발생');
    }
  };
  reader.readAsDataURL(file);
}

// ============================================
// 12. 채팅방 생성
// ============================================
async function showRoomPicker() {
  try {
    const data = await fetchApi('/api/users');

    if (!data.success || !data.users) {
      alert('사용자 목록을 불러올 수 없습니다');
      return;
    }

    const list = document.getElementById('user-picker-list');
    if (!list) return;

    list.innerHTML = '';
    const currentUser = getCurrentUser();
    if (!currentUser) return;

    data.users.forEach(u => {
      if (u.id === currentUser.id) return;

      try {
        const pickerEl = createUserPickerElement(u);
        list.appendChild(pickerEl);
      } catch (error) {
        console.error('Failed to create picker element:', error);
      }
    });

    const roomPicker = document.getElementById('room-picker');
    if (roomPicker) {
      roomPicker.style.display = 'flex';
    }
  } catch (error) {
    console.error('showRoomPicker error:', error);
    alert('방 생성 준비 중 오류 발생');
  }
}

function hideRoomPicker() {
  const roomPicker = document.getElementById('room-picker');
  if (roomPicker) {
    roomPicker.style.display = 'none';
  }
}

async function createRoom() {
  const nameInput = document.getElementById('new-room-name');
  if (!nameInput) return;

  const selectedUsers = Array.from(
    document.querySelectorAll('#user-picker-list input:checked')
  ).map(el => el.value);

  if (selectedUsers.length === 0) {
    alert('초대할 유저를 선택하세요');
    return;
  }

  const type = selectedUsers.length === 1 ? 'private' : 'group';
  const name = nameInput.value.trim();

  if (type === 'group' && !name) {
    alert('단체 대화방의 이름을 입력하세요');
    return;
  }

  try {
    const data = await fetchApi('/api/chat/rooms', 'POST', {
      name: name,
      userIds: selectedUsers,
      type: type
    });

    if (data.success && data.roomId) {
      nameInput.value = '';
      hideRoomPicker();
      await loadRooms();
      
      let resolvedName = name;
      if (type === 'private') {
        const targetLabel = document.querySelector(`#user-picker-list input[value="${selectedUsers[0]}"]`).parentNode;
        const targetName = targetLabel.querySelector('span').textContent;
        resolvedName = targetName;
      }
      
      switchRoom(data.roomId, resolvedName);
    } else {
      alert(data.error || '채팅방 생성 실패');
    }
  } catch (error) {
    console.error('createRoom error:', error);
    alert('채팅방 생성 중 오류 발생');
  }
}

// ============================================
// 13. 친구 초대 관련
// ============================================
async function showInvitePicker() {
  try {
    const data = await fetchApi('/api/users');
    if (!data.success || !data.users) {
      alert('사용자 목록을 불러올 수 없습니다');
      return;
    }
    const list = document.getElementById('invite-picker-list');
    if (!list) return;
    list.innerHTML = '';
    
    const currentUser = getCurrentUser();
    if (!currentUser) return;

    data.users.forEach(u => {
      if (u.id === currentUser.id) return;
      const pickerEl = createUserPickerElement(u);
      list.appendChild(pickerEl);
    });
    
    const modal = document.getElementById('invite-picker');
    if (modal) modal.style.display = 'flex';
  } catch (err) {
    console.error('showInvitePicker error:', err);
  }
}

function hideInvitePicker() {
  const modal = document.getElementById('invite-picker');
  if (modal) modal.style.display = 'none';
}

async function inviteUsers() {
  const selectedUsers = Array.from(
    document.querySelectorAll('#invite-picker-list input:checked')
  ).map(el => el.value);
  
  if (selectedUsers.length === 0) {
    alert('초대할 유저를 선택하세요');
    return;
  }
  
  try {
    const data = await fetchApi(`/api/chat/rooms/${currentRoomId}/invite`, 'POST', { userIds: selectedUsers });
    if (data.success) {
      hideInvitePicker();
      alert('친구를 성공적으로 초대했습니다.');
    } else {
      alert(data.error || '초대 실패');
    }
  } catch (err) {
    console.error('inviteUsers error:', err);
    alert('초대 중 오류 발생');
  }
}

// ============================================
// 14. 페이지 로드 시 초기화
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  try {
    initChat();
  } catch (error) {
    console.error('Chat initialization error:', error);
  }
});
