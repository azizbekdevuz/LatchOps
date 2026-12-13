# LatchOps 준비 상태표

[English](./READINESS.en.md)

`main`의 `ba83e36`에서 분기한 `fix/execution-attempt-lifecycle` 브랜치에서 확인했다. `ba83e36`는 `37264c0`보다 로컬 커밋 2개 뒤에 있으며, 그사이 `http.ts`의 문구를 수정하고 `DEPLOYMENT_GUIDE.md`와 `nginx.conf.example`을 삭제했다. 이 문서는 무엇을 확인했는지 기록한다. 모든 항목이 완료됐다는 뜻은 아니다.

상태는 다음과 같다. **검증됨**은 이 체크아웃에서 검증 명령이 성공했다는 뜻이다. **미검증**은 코드가 있지만 이번 점검에서는 다시 실행하지 않았다는 뜻이다. **미완료**는 해결할 문제가 남았다는 뜻이다. **미지원**은 제품에서 사용할 수 있는 기능으로 안내하면 안 된다는 뜻이다.

| 항목 | 출처 | 상태 | 근거 |
|---|---|---|---|
| 병합 충돌 캡처, 계획 수립, 판정 엔진 | 기존 기능 | 미검증 | 이번 점검에서는 다시 실행하지 않았다. 마지막 패키지 테스트 기록은 `SUBMISSION_CHECKLIST_KO.md`에 있다(state-engine 45개, recovery-engine 73개). |
| CLI snapshot / diagnose / plan / verify | 기존 기능 | 미검증 | CLI 테스트는 다시 실행하지 않았다. Review에서 가져온 CLI 스냅샷은 읽기 전용이다. |
| Recovery Review, 시나리오 21개, 승인, 격리된 Git 실행, 감사 기록 연결 | 대학 과제 | 검증됨 | 2026-11-24에 `scenarios.e2e.test.ts` 35개가 통과했으며 S01–S21을 포함한다. 이전 결정론적 평가 기록은 `results/EVAL_DETERMINISTIC.md`(2026-11-22T12:43:48Z)에 그대로 남아 있다. 기준선은 13/21, Review는 21/21이다. |
| 일회용 승인 및 명령 시작 가능성이 있는 상태에서 결과가 누락되는 경우 | 대학 과제 | 검증됨 | `executeAuthorized` 실행 전에 시도 행의 `commandsStarted`를 커밋한다. 결과가 없으면 `uncertain`으로 처리하고 재실행하지 않는다. 기록 저장 실패, 감사 기록 실패, 플래그 설정 뒤 강제 종료, 실행 소유권 만료, 명령 시작 전 재시도를 테스트한다. |
| SQLite와 Git에 걸친 정확히 한 번 실행 | 대학 과제 | 미지원 | 데이터베이스 커밋과 Git 프로세스를 하나의 트랜잭션으로 묶을 수 없다. 플래그를 기록한 뒤 Git을 시작하는 사이에 문제가 생기면 Git을 시작하지 않았더라도 `uncertain`으로 표시할 수 있다. `ARCHITECTURE.md` §2.1에 설명돼 있다. |
| 제안서 목표를 기준으로 한 Direct와 RAG의 모델 품질 비교 | 대학 과제 | 미완료 | 저장소에는 S01과 S10의 `qwen2.5:3b` 샘플만 있으며 0/4가 통과했다. S10 direct의 결과는 `fetch failed`다. Groq와 OpenRouter 키가 설정되지 않았고, 이 점검에서 Ollama는 127.0.0.1:11434 연결을 받지 않았다. 근거 있는 설명 80%, 근거 없는 핵심 주장 ≤10% 목표를 충족하지 못했다. |
| 시연 사용자 토큰으로 프로덕션 로그인 | 대학 과제 | 미지원 | `demo-requester-token`, `demo-approver-token`, `demo-viewer-token`은 로컬 테스트용이다. `REVIEW_ALLOW_REMOTE=true`가 아니면 Review 경로는 여전히 로컬이 아닌 호스트를 거부한다. |
| PostgreSQL에 Review 데이터 저장 | 대학 과제 | 미지원 | Review 데이터는 SQLite(`.review-data/review.db`)에 남는다. 제품 스키마 `prisma/schema.prisma`는 이 흐름으로 마이그레이션하지 않았다. |
| Windows CLI | 기존 기능 | 미검증 | 이 컴퓨터는 Windows이며 여기서 Git을 사용해 Review E2E 테스트를 실행했다. Windows 10과 11을 모두 확인한 것은 아니며, 패키지 설치 테스트도 아니다. |
| macOS 및 Linux CLI | 기존 기능 | 미지원 | 이번 점검에서 해당 OS 이미지를 실행한 테스트 실행기는 없다. 저장소에는 GitHub Actions 워크플로가 없다. |
| 기존 VPS에 latchops.dev 공개 배포 | 장기 계획 | 미지원 | 배포하거나 DNS 또는 VPS를 변경하지 않았다. Trainium에는 접속하지 않았다. 이전 배포 안내서와 nginx 예시는 `main`에서 삭제됐으며 복원하지 않았다. |
| 실제 참가자 대상 사용성 조사 | 대학 과제 | 미지원 | 참가자 인터뷰는 진행하지 않았다. |
| 프록시 뒤에서 공개 HTTPS 인증 | 로컬 마일스톤 `b858321` | 미완료 | 루프백 포트 재설정은 `AUTH_ALLOW_DYNAMIC_LOOPBACK=true`와 루프백 `AUTH_URL`을 함께 사용한 경우에만 테스트했다. 실제 리버스 프록시, 브라우저의 HTTPS 쿠키, 단위 테스트 범위를 넘는 쿠키 분할, 실제 Google/Kakao 콜백은 실행하지 않았다. 프로덕션에서는 `AUTH_ALLOW_DYNAMIC_LOOPBACK`을 설정하지 않아야 한다. |

## 이 브랜치에서 구현한 실행 상태 흐름

`reserved` 상태이거나 명령 실행 전에 실패한 경우 사건을 이전 상태로 되돌릴 수 있다. `running`은 `commandsStarted`가 이미 커밋됐다는 뜻이다. 실행을 맡은 프로세스는 10초마다 해당 행을 갱신한다. 하트비트가 45초 동안 갱신되지 않거나 절대 제한인 10분에 도달하면 해당 시도를 닫는다. `succeeded`와 `failed`는 저장된 판정이다. `blocked`는 명령 실행 전에 차단됐음을 확인한 경우다. `uncertain`은 명령 시작 플래그가 기록됐지만 결과가 없다는 뜻이다. 상태를 정리하면서 Git을 다시 호출하지 않는다. 다시 시도하려면 새 사건, 새로운 근거, 새 승인이 필요하다. 개별 Review를 읽을 때는 해당 사건의 상태만 정리한다.

2026-11-24에 `127.0.0.1:3017`의 프로덕션 모드 서버에서 사건 `inc_c48f029608244abb`의 상태를 `uncertain`으로 설정한 뒤 페이지를 확인했다. 결과를 알 수 없다는 문구가 표시됐고 `Request isolated run`과 승인 버튼은 숨겨졌다. 화면 너비가 390px일 때 문서의 스크롤 너비도 390px이었다. 이 사건은 로컬 테스트 데이터의 행이었으며 프로덕션 저장소가 아니었다.
