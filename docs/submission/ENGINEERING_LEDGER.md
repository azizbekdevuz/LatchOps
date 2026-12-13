# 엔지니어링 작업 기록

[English](./ENGINEERING_LEDGER.en.md)

브랜치: `fix/execution-attempt-lifecycle`. 앞서 보고한 커밋 `36d7362`는 HEAD가 아니다. 실행 소유권 유지 방식을 수정하기 직전 브랜치의 마지막 커밋은 `ecd9fbc`(`fix(review): persist execution attempts before Git operations and prevent unsafe replay`)다. `main`은 여전히 `ba83e36`이다.

6쪽 분량의 한국어 제안서와 교수님 의견 파일은 이 저장소에 없다. 이 기록에는 확인할 수 없는 원문을 임의로 적지 않았다.

## 결정 사항

실행 소유권은 시작 시점부터 15분을 재는 타이머가 아니라 주기적인 생존 신호(하트비트)로 관리한다.

- 실행을 맡은 프로세스는 `commandsStarted`를 커밋할 때 `ownerToken`을 기록하고, 10초마다 `heartbeatAt`을 갱신한다.
- 다른 토큰으로는 해당 행을 갱신할 수 없다.
- 개별 Review의 상태를 정리할 때는 해당 사건만 확인한다. 사건 ID 없이 일괄 점검할 때는 가장 오래된 미종료 시도부터 최대 20개를 확인하며, Git은 실행하지 않는다.
- 실행 중인 시도는 마지막 하트비트가 45초 이상 지났거나, 하트비트가 최근에 갱신됐더라도 `commandMarkedAt`으로부터 10분 이상 지났을 때만 중단된 것으로 처리한다.
- 시도 상태가 아직 미종료일 때만 상태를 바꾸는 조건부 갱신이 성공한 뒤 결과 행을 삽입한다. 명령을 시작한 `ownerToken`만 결과를 기록할 수 있다.
- 오래된 시도를 정리할 때는 갱신 연산 자체에서 `heartbeatAt`과 명령 실행의 10분 제한을 다시 확인한다. 읽은 뒤 하트비트가 갱신됐다면 그 갱신을 무시하고 시도를 종료하지 않는다.
- 기한이 지나면 공용 실행기가 진행 중인 Git 프로세스에 SIGTERM을 보내고 이후 SIGKILL을 보내 중단한다. 손자 프로세스까지 종료된다고 가정하지 않는다. 변경이 일어났는지 입증할 수 없으면 실행 시도는 `uncertain`으로 남는다.
- 실행 승인은 최대 한 번만 사용된다. Git 명령이 정확히 한 번 실행된다는 보장은 아니다. 플래그가 기록된 뒤 첫 Git 명령을 실행하기 전에 중단돼도 `uncertain`으로 처리한다.

## 2026-11-25 프로덕션 빌드 브라우저 확인

`pnpm --filter @latchops/web build`의 종료 코드는 0이었다. `pnpm exec next start -H 127.0.0.1 -p 3020`으로 서버가 준비됐고 `/`, `/review`, `/auth/signin`이 표시됐다. 390px 화면에서 홈이 가로로 넘치지 않았고 모바일 메뉴도 열렸다. 로그인하지 않은 상태로 `/dashboard`와 `/history`에 접근하면 `http://localhost:3000/auth/signin`으로 이동했고, 브라우저에서 페이지를 계속 볼 수 없었다. 서버 로그에 예외는 없었다. 자세한 내용은 `docs/qa/`에 있다. Playwright, axe, Firefox, WebKit, 로그인 세션, 브라우저에서 버튼을 눌러 진행하는 격리 실행은 확인하지 않았다.

## 2026-11-25 S01 설명 기능 확인

검색할 때 충돌과 브랜치 근거가 빠지지 않도록 고정했다. 버전 1 사실 요약표는 캡처한 충돌 구간에서 ours/theirs의 할당값을 복사하고, 병합 전 공통 조상(base)은 알 수 없음으로 표시한다. 어떤 값이 할당됐다고 주장하려면 해당 출처와 일치하는 근거 구간이 필요하다. 저장소 텍스트에 있는 지시문은 값의 근거로 인정하지 않으며, 그런 지시문을 되풀이하며 시작하는 출력도 거부한다. 검증 기준은 완화하지 않았다.

S01 테스트 데이터의 양쪽 내용은 추출된 충돌 구간의 `ENVIRONMENT`, `HEALTHCHECK_PATH`, `PORT`, `REPLICAS`와 일치한다. 정해진 규칙으로 만든 사실 요약표 초안이 통과했고, 근거 없는 핵심 주장은 0개였다. 모델 결과는 아니다. Ollama에는 연결할 수 없었고 Groq와 OpenRouter 키는 설정되지 않았다. `apps/web/.env`에 있던 Anthropic 키는 전송하지 않았다. 저장소에 있는 2026-11-22 qwen 샘플은 수정하거나 다시 실행하지 않았다. 저장소 정보를 활용하는 모델에 대한 목표는 아직 달성하지 못했다.

각 프롬프트의 사실 요약표에는 해당 모드가 포함한 근거만 들어간다. 할당값 주장은 인용한 충돌 구간의 ours/theirs 값과 대조한다. 양쪽을 뒤바꿨거나 경로가 틀리거나, 올바른 토큰만 들어 있을 뿐 값을 뒷받침하지 못하는 구간을 인용하면 거부한다. Direct와 RAG는 같은 제공업체를 사용하며 temperature 0, seed 7, 출력 최대 1200토큰을 적용한다. 문서 24개를 넣은 검색 시험에서 충돌 구간을 고정해야만 `PORT=7171`이 남았다. BM25만으로는 찾지 못했다. 2026-11-25 실제 호출은 여전히 실행할 수 없었다. Ollama가 연결을 받지 않았고 Groq나 OpenRouter 클라이언트도 구성되지 않았다. 테스트 데이터의 통과 여부는 LLM 점수가 아니다.

Groq 채팅 어댑터가 기존 제공업체 인터페이스를 구현했다(`https://api.groq.com/openai/v1/chat/completions`, 엄격한 JSON 스키마, 공통 설정 temperature 0 / seed 7 / 출력 1200토큰, 429 발생 시 잠시 기다린 뒤 1회 재시도). 동의 플래그가 없거나 프롬프트에 비밀값이 남아 있으면 호출을 거부하며, 오류 메시지에서 키를 제거한다. 2026-11-25에는 프로세스와 `apps/web/.env` 어디에도 `GROQ_API_KEY`가 설정돼 있지 않아 S01의 Direct와 RAG 비교를 실행하지 못했다. 해당 변수를 설정하고 `scripts/review/s01-evidence.eval.ts`를 다시 실행한다. 키는 커밋하지 않는다. 모의 HTTP 테스트 결과는 호스팅 모델의 점수가 아니다.

## 이번 변경에서 시작하지 않은 작업

Groq와 OpenRouter 키는 설정되지 않았다. 마지막 확인에서 Ollama는 꺼져 있었다. 새 모델 평가는 실행하지 않았다. 저장소에 있는 샘플은 여전히 설명 4개 중 0개가 통과한 상태다. Monaco, React Flow, Tree-sitter, Review의 PostgreSQL 마이그레이션, GitHub App 접근, GitHub Actions 실행기, VPS 변경은 이 커밋에 포함되지 않는다. 여기서는 macOS나 Linux에서 프로세스를 실행하지 않았다.

## 2026-11-25 확인 결과

- `pnpm --filter @latchops/state-engine test`: 파일 7개, 테스트 46개 통과. 중단 신호가 발생할 때 실행 중인 `git hash-object --stdin`을 종료하는 테스트를 포함한다.
- `pnpm --filter @latchops/web typecheck`: 종료 코드 0.
- `npx vitest run --config vitest.review.config.ts src/lib/review/scenarios.e2e.test.ts`: 44개 통과, 종료 코드 0, 약 330초. 상태를 읽은 뒤 하트비트가 갱신되는 경우, 소유자 토큰이 일치하지 않는 경우, 기한이 지나 Git 명령 전에 취소되는 경우를 포함한다.
- 이 커밋에서는 `next build`를 실행하지 않았다.

## 2026-11-24 확인 결과

- `apps/web`에서 `npx vitest run src/lib/review`: 파일 7개, 테스트 78개 통과.
- `npx vitest run --config vitest.review.config.ts src/lib/review/scenarios.e2e.test.ts`: S01–S21을 포함해 285.3초 동안 41개 통과. S10은 33.2초가 걸렸으며 중단되지 않았다.
- `pnpm --filter @latchops/web typecheck`: 종료 코드 0.
- 이 커밋에서는 `next build`를 실행하지 않았다.
- state-engine, recovery-engine, CLI 테스트 모음은 다시 실행하지 않았다.
