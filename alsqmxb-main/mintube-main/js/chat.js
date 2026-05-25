// js/chat.js - 실시간 채팅 로직 (증분 업데이트 버전)

let lastMessageCreatedAt = null;
let currentRoomId = 'general';
let selectedFileData = null;
let selectedFileName = null;
let selectedFileType = null;

const currentUser = JSON.parse(localStorage.getItem('currentUser') || 'null');
const authToken = localStorage.getItem('authToken');

if (!currentUser || !authToken) {
  alert('로그인이 필요한 서비스입니다.');
  location.href = '/';
}

document.getElementById('user-status').textContent = `● ${currentUser.name}`;

// 아바타 색상 생성 (이름 기반)
function getAvatarColor(name) {
  const colors = ['#e94560', '#3498db', '#9b59b6', '#2ecc71', '#f1c40f', '#e67e22', '#1abc9c'];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

// 채널 변경
function switchChannel(roomId, el) {
  if (currentRoomId === roomId) return;
  
  currentRoomId = roomId;
  lastMessageCreatedAt = null; // 리프레시 유도
  
  // UI 업데이트
  document.querySelectorAll('.channel-item, .user-item').forEach(item => item.classList.remove('active'));
  el.classList.add('active');
  document.getElementById('channel-name-title').textContent = el.querySelector('span:not(.channel-hash)')?.textContent || el.querySelector('.user-name').textContent;
  
  document.getElementById('chat-messages').innerHTML = '<p style="text-align:center; padding:20px; color:#555;">로딩 중...</p>';
  loadMessages();
}

// 1:1 대화 (DM) 변경
function switchDM(targetUserId, targetUserName, el) {
  const ids = [currentUser.id, targetUserId].sort();
  const roomId = `dm_${ids[0]}_${ids[1]}`;
  
  if (currentRoomId === roomId) return;
  
  currentRoomId = roomId;
  lastMessageCreatedAt = null;
  
  document.querySelectorAll('.channel-item, .user-item').forEach(item => item.classList.remove('active'));
  el.classList.add('active');
  document.getElementById('channel-name-title').textContent = `🔒 ${targetUserName}님과의 비밀 대화`;
  
  document.getElementById('chat-messages').innerHTML = '<p style="text-align:center; padding:20px; color:#555;">로딩 중...</p>';
  loadMessages();
}

// 메시지 목록 불러오기 (증분 방식) - 오류 처리 강화
async function loadMessages() {
  try {
    let url = `/api/chat?roomId=${currentRoomId}`;
    if (lastMessageCreatedAt) {
      url += `&since=${encodeURIComponent(lastMessageCreatedAt)}`;
    }

    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${authToken}` }
    });
    
    if (!res.ok) {
      console.warn(`[Chat] 메시지 로드 HTTP 오류: ${res.status}`);
      return;
    }
    
    // res.json()은 응답이 비었을 때 오류를 발생시킬 수 있으므로, .text()로 먼저 받음
    const text = await res.text();
    if (!text) {
      // 응답 본문이 비어있으면 (예: 새 메시지 없음), 여기서 조용히 종료
      return;
    }
    
    const data = JSON.parse(text); // 수동으로 JSON 파싱
    
    if (!data || !data.success) {
      return;
    }
    
    const container = document.getElementById('chat-messages');
    const messages = data.messages;
    
    if (messages.length > 0) {
      if (!lastMessageCreatedAt) {
        container.innerHTML = ''; // 최초 로드 시 기존 내용 삭제
      }

      messages.forEach(msg => {
        const isMe = msg.userId === currentUser.id || msg.userName === currentUser.name;
        renderMessage(msg, isMe);
      });

      lastMessageCreatedAt = messages[messages.length - 1].createdAt;
      scrollToBottom();
    } else if (!lastMessageCreatedAt) {
      container.innerHTML = '<p style="text-align:center; padding:40px; color:#444; font-size:13px;">대화 내용이 없습니다. 먼저 메시지를 보내보세요!</p>';
    }

  } catch (error) {
    // 네트워크 오류(서버 재시작 등)나 JSON 파싱 실패 시 앱 중단을 막고 콘솔에 경고만 표시
    if (error instanceof SyntaxError) {
      console.warn('[Chat] 메시지 응답 JSON 파싱 오류. 서버 응답이 비정상일 수 있습니다.');
    } else {
      console.warn('[Chat] 메시지 로드 중 네트워크 오류 발생. 서버가 재시작되었거나 연결이 불안정할 수 있습니다.');
    }
  }
}

function renderMessage(msg, isMe) {
  const container = document.getElementById('chat-messages');
  const row = document.createElement('div');
  row.className = `message-row ${isMe ? 'sent' : 'received'}`;
  
  const avatarColor = getAvatarColor(msg.userName);
  const firstLetter = msg.userName.charAt(0).toUpperCase();

  let fileHtml = '';
  if (msg.fileName) {
    fileHtml = `
      <a href="/api/chat/file?id=${msg.id}" target="_blank" class="file-attachment" style="background: rgba(0,0,0,0.1); margin-top:10px; border: 1px solid rgba(255,255,255,0.05);">
        📎 ${msg.fileName}
      </a>
    `;
  }

  const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const dmAction = (!isMe && msg.userId) ? `onclick="openPrivateChat('${msg.userId}', '${msg.userName}')" style="cursor:pointer;"` : '';

  row.innerHTML = `
    <div class="user-avatar" style="background: ${avatarColor}" ${dmAction} title="${isMe ? '나' : msg.userName + '님과 갠톡하기'}">${firstLetter}</div>
    <div class="msg-content-wrapper">
      <span class="msg-user-name" ${dmAction}>${isMe ? '나' : msg.userName}</span>
      <div class="msg-bubble">
        ${msg.message || ''}
        ${fileHtml}
      </div>
      <div class="msg-meta">${time}</div>
    </div>
  `;
  
  container.appendChild(row);
}

function openPrivateChat(userId, userName) {
  const ids = [currentUser.id, userId].sort();
  const roomId = `dm_${ids[0]}_${ids[1]}`;
  if (currentRoomId === roomId) return;
  switchDM(userId, userName, document.createElement('div')); 
}

function scrollToBottom() {
  const container = document.getElementById('chat-messages');
  container.scrollTop = container.scrollHeight;
}

// 사용자 목록 불러오기
async function loadUsers() {
  try {
    const res = await fetch('/api/users', {
      headers: { 'Authorization': `Bearer ${authToken}` }
    });
    if (!res.ok) { return; }
    const data = await res.json();
    if (data && data.success && data.users) {
      renderUserList(data.users);
    }
  } catch (e) { 
    console.warn('사용자 목록 로드 오류:', e);
  }
}

function renderUserList(users) {
  const container = document.getElementById('user-list-container');
  container.innerHTML = '';
  users.forEach(user => {
    if (user.id === currentUser.id) return;
    const div = document.createElement('div');
    div.className = 'user-item';
    div.onclick = () => switchDM(user.id, user.name, div);
    const avatarColor = getAvatarColor(user.name);
    const firstLetter = user.name.charAt(0).toUpperCase();
    const isOnline = user.lastLogin && (Date.now() - new Date(user.lastLogin).getTime() < 5 * 60 * 1000);
    div.innerHTML = `
      <div class="mini-avatar" style="background: ${avatarColor}">
        ${firstLetter}
        <span class="status-dot ${isOnline ? 'online' : ''}"></span>
      </div>
      <span class="user-name">${user.name}</span>
    `;
    container.appendChild(div);
  });
}

// 파일 선택 처리
function handleFileSelect(input) {
  const file = input.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    alert('파일 크기는 2MB를 초과할 수 없습니다.');
    input.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = function(e) {
    selectedFileData = e.target.result;
    selectedFileName = file.name;
    selectedFileType = file.type;
    document.getElementById('file-preview-bar').style.display = 'flex';
    document.getElementById('preview-filename').textContent = `📎 ${file.name}`;
  };
  reader.readAsDataURL(file);
}

function clearFile() {
  selectedFileData = null;
  selectedFileName = null;
  selectedFileType = null;
  document.getElementById('chat-file').value = '';
  document.getElementById('file-preview-bar').style.display = 'none';
}

// 메시지 전송
async function sendMessage() {
  const input = document.getElementById('chat-input');
  const message = input.value.trim();
  if (!message && !selectedFileData) return;
  const btn = document.getElementById('send-btn');
  btn.disabled = true;
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, roomId: currentRoomId, fileName: selectedFileName, fileType: selectedFileType, fileData: selectedFileData })
    });
    
    if (!res.ok) {
      alert('메시지 전송에 실패했습니다.');
      return;
    }
    
    const data = await res.json();
    if (data) {
      input.value = '';
      clearFile();
      await loadMessages();
    }
  } catch (e) { 
    alert('전송 실패');
  } finally { 
    btn.disabled = false; 
  }
}

document.getElementById('chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});

// 자동 로드 시작
loadMessages();
loadUsers();

setInterval(() => {
  loadMessages();
}, 3000);

setInterval(() => {
  loadUsers();
}, 10000);
