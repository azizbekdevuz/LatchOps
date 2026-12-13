# 기능 목록

[English](./FEATURE_INVENTORY.en.md)

2026-11-25에 `apps/web/src/app`과 헤더를 기준으로 정리했다. 실제로 있는 화면과 기능의 목록이며, 모든 버튼을 눌러 확인했다는 뜻은 아니다.

| 경로 | 설명 | 인증 |
|---|---|---|
| `/` | 제품 소개 홈. `Review`, `Capabilities`, `How it works`, 로그인, 인시던트룸으로 연결된다. | 공개 |
| `/review` | 복구 검토 목록. 데모 사용자 선택, 시나리오 열기, CLI 스냅샷 가져오기를 제공한다. | 로컬 데모 사용자(NextAuth 미사용) |
| `/review/[id]` | 근거, 설명, 결정, 격리 실행, 감사 기록. | 로컬 데모 사용자 |
| `/auth/signin` | 이메일·비밀번호 로그인, Google, Kakao. | 공개 |
| `/auth/signup` | 계정 만들기 양식. | 공개 |
| `/auth/error` | NextAuth 오류 페이지. | 공개 |
| `/dashboard` | 로그인 후 홈. | NextAuth |
| `/history` | 로그인 후 인시던트 기록. | NextAuth |
| `/incident/[id]` | 로그인 후 인시던트룸. | NextAuth |
| `/session/[id]` | 로그인 후 세션 화면. | NextAuth |

헤더에는 로고, `Review`, `Capabilities`, `How it works`, `Sign in`, `Get started`가 있고, 화면이 좁으면 `Toggle navigation`이 나타난다. 로그인 후에는 `Dashboard`, `History`, `Sign out`이 추가된다. 이번에는 로그인 후 항목까지 확인하지 못했다.

검토 화면에서는 데모 사용자 전환(Minji, Jun, Seo), `Open this conflict`, 시나리오 목록, 스냅샷 JSON, `Import snapshot`, 파일 선택기를 확인했다. 이번 브라우저 점검에서는 검토 상세 화면의 승인, 거부, 설명, 실행 기능까지 열어 보지는 않았다.
