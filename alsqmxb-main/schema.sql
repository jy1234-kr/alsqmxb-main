-- schema.sql - MinHub Database Structure (Safe Version)

-- 사용자 정보 (삭제 방지)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  status TEXT DEFAULT 'active',
  registeredAt TEXT NOT NULL,
  profilePic TEXT,
  registrationDevice TEXT,
  lastLogin TEXT,
  profilePic TEXT
);

-- 가입 신청 대기열
CREATE TABLE IF NOT EXISTS pending_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  password TEXT NOT NULL,
  code TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  device TEXT,
  requestedAt TEXT NOT NULL
);

-- 활성 세션 (로그인 유지)
CREATE TABLE IF NOT EXISTS active_sessions (
  token TEXT PRIMARY KEY,
  userId TEXT,
  email TEXT,
  name TEXT,
  isAdmin INTEGER DEFAULT 0,
  device TEXT,
  loginTime TEXT NOT NULL
);

-- 시청 기록
CREATE TABLE IF NOT EXISTS watch_history (
  id TEXT PRIMARY KEY,
  userId TEXT NOT NULL,
  videoId TEXT NOT NULL,
  videoTitle TEXT,
  channelTitle TEXT,
  categoryId TEXT,
  watchedAt TEXT NOT NULL
);

-- 채팅방 테이블
CREATE TABLE IF NOT EXISTS chat_rooms (
  id TEXT PRIMARY KEY,
  name TEXT,
  createdBy TEXT,
  type TEXT DEFAULT 'group', -- 'private' or 'group'
  createdAt TEXT
);

-- 채팅방 멤버
CREATE TABLE IF NOT EXISTS room_members (
  roomId TEXT,
  userId TEXT,
  PRIMARY KEY (roomId, userId)
);

-- 채팅 메시지
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  roomId TEXT DEFAULT 'general',
  userId TEXT,
  userName TEXT,
  message TEXT,
  fileName TEXT,
  fileType TEXT,
  fileData TEXT,
  createdAt TEXT
);

-- 읽음 확인
CREATE TABLE IF NOT EXISTS room_reads (
  roomId TEXT,
  userId TEXT,
  lastReadAt TEXT,
  PRIMARY KEY (roomId, userId)
);

-- 건의 사항
CREATE TABLE IF NOT EXISTS suggestions (
  id TEXT PRIMARY KEY,
  userId TEXT,
  userName TEXT,
  content TEXT,
  createdAt TEXT
);

-- =========================================
-- 인덱스 (성능 최적화)
-- =========================================

-- 시청 기록 조회 성능 최적화
CREATE INDEX IF NOT EXISTS idx_watch_history_user ON watch_history(userId);
CREATE INDEX IF NOT EXISTS idx_watch_history_video ON watch_history(videoId);
CREATE INDEX IF NOT EXISTS idx_watch_history_user_video ON watch_history(userId, videoId);
CREATE INDEX IF NOT EXISTS idx_watch_history_user_time ON watch_history(userId, watchedAt DESC);

-- 채팅방 멤버 조회 최적화
CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(userId);
CREATE INDEX IF NOT EXISTS idx_room_members_room ON room_members(roomId);

-- 채팅 메시지 방 번호 및 생성일 조회 최적화
CREATE INDEX IF NOT EXISTS idx_chat_messages_room_time ON chat_messages(roomId, createdAt);
CREATE INDEX IF NOT EXISTS idx_chat_messages_user ON chat_messages(userId);

-- 읽음 확인 조회 최적화
CREATE INDEX IF NOT EXISTS idx_room_reads_user ON room_reads(userId);
CREATE INDEX IF NOT EXISTS idx_room_reads_room ON room_reads(roomId);

-- 가입 신청 대기열 코드 조회 최적화
CREATE INDEX IF NOT EXISTS idx_pending_requests_code ON pending_requests(code);
CREATE INDEX IF NOT EXISTS idx_pending_requests_email ON pending_requests(email);

-- 활성 세션 이메일 조회 최적화
CREATE INDEX IF NOT EXISTS idx_active_sessions_email ON active_sessions(email);
CREATE INDEX IF NOT EXISTS idx_active_sessions_user ON active_sessions(userId);

-- 건의 사항 조회 최적화
CREATE INDEX IF NOT EXISTS idx_suggestions_user ON suggestions(userId);

-- 채팅방 생성자 조회 최적화
CREATE INDEX IF NOT EXISTS idx_chat_rooms_creator ON chat_rooms(createdBy);
