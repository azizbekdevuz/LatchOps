# 프로덕션 모드 테스트 보고서

[English](./PRODUCTION_MODE_TEST_REPORT.en.md)

날짜: 2026-11-25. 운영체제: Windows. 브라우저: Cursor 내장 Chromium 탭. Firefox, WebKit, Cursor 밖의 Chrome, Edge는 실행하지 않았다. Playwright와 axe-core도 실행하지 않았다.

## 서버

`apps/web`에서 실행한 명령:

`pnpm exec next start -H 127.0.0.1 -p 3020`

서버를 시작하기 전에 실행한 빌드 명령:

`pnpm --filter @latchops/web build`

빌드는 종료 코드 0으로 끝났다. 서버에 `Ready in 372ms`가 표시됐고, `127.0.0.1:3020`에서 계속 실행됐다. 점검이 끝난 뒤 서버를 종료했다. 고객 데이터베이스나 Trainium 호스트에는 접속하지 않았다.

## 화면과 응답 확인 결과

| 확인 항목 | 결과 |
|---|---|
| `/`의 제목과 h1 | 화면에 표시됐다. 데스크톱 너비 1905와 너비 390 모두에서 가로로 넘치는 부분은 없었다. |
| 모바일 내비게이션 | `Toggle navigation`을 누르자 메뉴가 열리고 `Review`, `Sign In`, `Get Started`가 나타났다. |
| `/review` | 화면에 표시됐다. 데모 사용자 Minji, Jun, Seo가 보였다. 로컬 모델이 오프라인이어도 검토를 계속할 수 있다고 안내했다. 데모 사용자를 불러오기 전에는 `Open this conflict`가 비활성 상태였고, 불러온 뒤에는 활성화됐다. 버튼을 누르지는 않았다. |
| `/auth/signin` | `Email`, `Password`, `Sign In`, `Google`, `Kakao`가 표시됐다. 양식을 제출하거나 Google, Kakao 버튼을 누르지는 않았다. |
| `/auth/signup`, `/auth/error` | HTTP 200. 해당 페이지에 충분히 머물지 않아 화면 배치는 점검하지 못했다. |
| `/dashboard`, `/history` | HTTP 307로 `http://localhost:3000/auth/signin`으로 이동했다. 포트 3000에서 요청을 받는 프로세스가 없어 브라우저에 네트워크 오류가 표시됐다. |
| `/no-such-page` | 이 경로도 HTTP 307을 반환했다. 로그인하지 않은 상태로 존재하지 않는 페이지를 요청하면, 404 화면 대신 인증 미들웨어가 요청을 처리한다. |

## 브라우저에서 실행하지 않은 항목

이 프로덕션 서버의 브라우저 화면에서는 S01 생성, 승인, 격리 실행, 설명 생성 실패, 불확실 상태를 확인하지 않았다. 서비스에 직접 요청하는 `scenarios.e2e.test.ts`에서 이 흐름을 테스트하며, 그 서비스는 이 프로덕션 서버와 다른 프로세스다. 로그인된 NextAuth 세션은 만들지 않았고, 테스트에 사용할 두 번째 테넌트는 없었다.

## 발견한 결함

프로세스가 포트 3020에서 실행 중이어도 인증 리디렉션은 `http://localhost:3000`을 사용한다. 프로덕션 오리진이 그 URL과 정확히 일치하지 않으면 사용자가 잘못된 호스트로 이동한다. 외부에 공개하기 전에 `AUTH_URL`을 실제 오리진으로 설정해야 한다. 이번 점검에서는 그 환경 변수 값을 바꾸지 않았다.

이후 로컬 커밋 `0fcb6e2`와 `b858321`은 `AUTH_ALLOW_DYNAMIC_LOOPBACK=true`이고 설정된 오리진이 루프백일 때만, 루프백 로그인에서 요청을 받은 포트를 유지하도록 했다. 위조한 `Host`와 `X-Forwarded-Host` 값은 공개 오리진을 바꾸지 않는다. 공개 HTTPS 배포 전에 실제 리버스 프록시, 브라우저의 HTTPS 세션 쿠키, 단위 테스트가 보장하는 범위를 벗어난 세션 쿠키 분할, 실제 Google 또는 Kakao 콜백을 확인해야 한다. 이번에는 이 항목들을 실행하지 않았다. 프로덕션에서는 `AUTH_ALLOW_DYNAMIC_LOOPBACK`을 설정하지 않아야 한다.
