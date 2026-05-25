// js/auth.js - 인증 관련 로직

let authToken = localStorage.getItem('authToken');
let currentUser = JSON.parse(localStorage.getItem('currentUser') || 'null');
let signupEmail = '';

// 페이지 로드 시 인증 상태 확인
document.addEventListener('DOMContentLoaded', () => {
  if (authToken && currentUser) {
    showMainContent();
  } else {
    showAuthContainer();
  }
});

function showAuthContainer() {
  const authCont = document.getElementById('auth-container');
  if (authCont) {
    authCont.style.display = 'flex';
    document.getElementById('main-container').style.display = 'none';
  } else {
    // 현재 페이지에 인증 컨테이너가 없으면 (예: mintube.html) 로그인 페이지로 이동
    location.href = 'index.html';
  }
}

function showMainContent() {
  const authCont = document.getElementById('auth-container');
  const mainCont = document.getElementById('main-container');
  if (authCont) authCont.style.display = 'none';
  if (mainCont) {
    mainCont.style.display = 'block';
  }
  
  const nameDisplay = document.getElementById('user-name-display');
  if (nameDisplay && currentUser) {
    nameDisplay.textContent = `👋 ${currentUser.name}님`;
  }
}

function showLoginForm() {
  const form = document.getElementById('login-form');
  if (form) {
    form.style.display = 'block';
    const signupForm = document.getElementById('signup-form');
    if (signupForm) signupForm.style.display = 'none';
    clearMessages();
  }
}

function showSignupForm() {
  document.getElementById('login-form').style.display = 'none';
  document.getElementById('signup-form').style.display = 'block';
  document.getElementById('signup-step1').style.display = 'block';
  document.getElementById('signup-step2').style.display = 'none';
  clearMessages();
}

function clearMessages() {
  document.querySelectorAll('.auth-message').forEach(el => { el.textContent = ''; el.className = 'auth-message'; });
}

// 로그인
async function handleLogin() {
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const msgEl = document.getElementById('login-message');

  if (!email || !password) {
    msgEl.textContent = '이메일과 비밀번호를 입력해주세요.';
    msgEl.className = 'auth-message error';
    return;
  }

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();

    if (res.ok) {
      authToken = data.token;
      currentUser = data.user;
      localStorage.setItem('authToken', authToken);
      localStorage.setItem('currentUser', JSON.stringify(currentUser));
      showMainContent();
    } else {
      msgEl.textContent = data.error || data.message || '로그인에 실패했습니다.';
      msgEl.className = 'auth-message error';
    }
  } catch (e) {
    msgEl.textContent = '네트워크 오류가 발생했습니다.';
    msgEl.className = 'auth-message error';
  }
}

// 회원가입 요청 (인증번호 보내기)
async function handleSignupRequest() {
  const name = document.getElementById('signup-name').value.trim();
  const email = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;
  const msgEl = document.getElementById('signup-message');
  const btn = document.getElementById('signup-request-btn');

  if (!name || !email || !password) {
    msgEl.textContent = '모든 필드를 입력해주세요.';
    msgEl.className = 'auth-message error';
    return;
  }
  if (password.length < 6) {
    msgEl.textContent = '비밀번호는 6자 이상이어야 합니다.';
    msgEl.className = 'auth-message error';
    return;
  }
  
  const agreement = document.getElementById('signup-agreement').checked;
  if (!agreement) {
    msgEl.textContent = '필수 동의 항목에 체크해주세요.';
    msgEl.className = 'auth-message error';
    return;
  }

  btn.querySelector('.btn-text').style.display = 'none';
  btn.querySelector('.btn-loader').style.display = 'inline';
  btn.disabled = true;

  try {
    const res = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password })
    });
    const data = await res.json();

    if (res.ok && data.success) {
      signupEmail = email;
      document.getElementById('signup-step1').style.display = 'none';
      document.getElementById('signup-step2').style.display = 'block';
      msgEl.textContent = '';
    } else {
      msgEl.textContent = data.error || data.message || '가입 신청에 실패했습니다.';
      msgEl.className = 'auth-message error';
    }
  } catch (e) {
    msgEl.textContent = '네트워크 오류가 발생했습니다.';
    msgEl.className = 'auth-message error';
  }

  btn.querySelector('.btn-text').style.display = 'inline';
  btn.querySelector('.btn-loader').style.display = 'none';
  btn.disabled = false;
}

// 인증코드 확인
async function handleVerifyCode() {
  const code = document.getElementById('verify-code').value.trim();
  const msgEl = document.getElementById('verify-message');

  if (!code || code.length !== 6) {
    msgEl.textContent = '6자리 인증코드를 입력해주세요.';
    msgEl.className = 'auth-message error';
    return;
  }

  try {
    const res = await fetch('/api/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: signupEmail, code })
    });
    const data = await res.json();

    if (data.success) {
      msgEl.textContent = '🎉 회원가입이 완료되었습니다! 로그인해주세요.';
      msgEl.className = 'auth-message success';
      setTimeout(() => showLoginForm(), 2000);
    } else {
      msgEl.textContent = data.message || '인증에 실패했습니다.';
      msgEl.className = 'auth-message error';
    }
  } catch (e) {
    msgEl.textContent = '네트워크 오류가 발생했습니다.';
    msgEl.className = 'auth-message error';
  }
}

function showLoginForm() {
  const form = document.getElementById('login-form');
  if (form) {
    form.style.display = 'block';
    const signupForm = document.getElementById('signup-form');
    if (signupForm) signupForm.style.display = 'none';
    const forgotForm = document.getElementById('forgot-password-form');
    if (forgotForm) forgotForm.style.display = 'none';
    clearMessages();
  }
}

function showForgotPasswordForm() {
  document.getElementById('login-form').style.display = 'none';
  document.getElementById('signup-form').style.display = 'none';
  document.getElementById('forgot-password-form').style.display = 'block';
  document.getElementById('reset-step1').style.display = 'block';
  document.getElementById('reset-step2').style.display = 'none';
  clearMessages();
}

async function handleResetRequest() {
  const email = document.getElementById('reset-email').value.trim();
  const msgEl = document.getElementById('reset-message');
  if (!email) return msgEl.textContent = '이메일을 입력하세요.';
  
  // 실제로는 서버에서 이메일 존재 여부 확인 및 코드 발송
  msgEl.textContent = '인증코드가 발송되었습니다. (아무 번호나 입력하세요)';
  msgEl.className = 'auth-message success';
  document.getElementById('reset-step1').style.display = 'none';
  document.getElementById('reset-step2').style.display = 'block';
}

async function handlePasswordReset() {
  const email = document.getElementById('reset-email').value.trim();
  const code = document.getElementById('reset-code').value.trim();
  const newPassword = document.getElementById('new-password').value;
  const msgEl = document.getElementById('reset-message');

  if (!code || newPassword.length < 6) {
    msgEl.textContent = '올바른 정보를 입력하세요 (비번 6자 이상)';
    msgEl.className = 'auth-message error';
    return;
  }

  try {
    const res = await fetch('/api/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, newPassword })
    });
    const data = await res.json();
    if (data.success) {
      msgEl.textContent = '비밀번호가 성공적으로 변경되었습니다!';
      msgEl.className = 'auth-message success';
      setTimeout(() => showLoginForm(), 2000);
    } else {
      msgEl.textContent = data.message || '변경에 실패했습니다.';
    }
  } catch (e) {
    msgEl.textContent = '네트워크 오류';
  }
}

// 로그아웃
async function handleLogout() {
  try {
    await fetch('/api/logout', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${authToken}` }
    });
  } catch (e) { /* ignore */ }
  authToken = null;
  currentUser = null;
  localStorage.removeItem('authToken');
  localStorage.removeItem('currentUser');
  showAuthContainer();
  showLoginForm();
}

// Enter 키로 로그인
document.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    const loginForm = document.getElementById('login-form');
    if (loginForm && loginForm.style.display !== 'none') {
      if (document.activeElement.id === 'login-email' || document.activeElement.id === 'login-password') {
        handleLogin();
      }
    }
  }
});

// 테마 토글 기능
function toggleTheme() {
  const html = document.documentElement;
  const currentTheme = html.getAttribute('data-theme');
  const newTheme = currentTheme === 'light' ? 'dark' : 'light';
  
  html.setAttribute('data-theme', newTheme);
  localStorage.setItem('theme', newTheme);
  
  // 버튼 아이콘 변경
  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn) {
    themeBtn.textContent = newTheme === 'light' ? '☀️' : '🌙';
  }
}

// 페이지 로드 시 저장된 테마 적용
document.addEventListener('DOMContentLoaded', () => {
  const savedTheme = localStorage.getItem('theme') || 'dark';
  const html = document.documentElement;
  html.setAttribute('data-theme', savedTheme);
  
  const themeBtn = document.getElementById('theme-toggle-btn');
  if (themeBtn) {
    themeBtn.textContent = savedTheme === 'light' ? '☀️' : '🌙';
  }
});
