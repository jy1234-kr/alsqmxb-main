# TODO: /mintube 새로고침 시 홈으로 튕기는 문제 해결

## 1. 현재 상태 파악
- [ ] `worker.js`에서 정적 assets 라우팅/SPA fallback 처리 여부 확인
- [ ] `wrangler.jsonc`의 assets directory / Assets export 방식 확인

## 2. 라우팅 강제
- [ ] `worker.js`에 `GET /mintube`, `GET /minschool`, `GET /mintalk` 라우트를 추가하여 각각 HTML을 직접 응답하도록 수정
- [ ] assets serving에 실패하지 않도록 `c.env.ASSETS` 사용 방식 확정 후 구현

## 3. 인증 로직 부작용 확인
- [ ] `mintube-main/js/auth.js`의 `location.href='index.html'`가 새로고침 시 실행되는지 확인(토큰 존재 여부)
- [ ] 토큰이 있는데 홈으로 이동한다면 auth.js에서 redirect 기준을 보정

## 4. 테스트
- [ ] 로컬에서 `/mintube` 새로고침 동작 확인
- [ ] 클라우드 배포 후 동일 테스트

