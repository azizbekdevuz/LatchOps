# LatchOps

[English](./README.en.md)

<p align="center">
  <img src="./docs/brand/latchops-lockup-on-dark.png" alt="LatchOps. 증거에 기반한 Git 복구." width="640" />
</p>

**Git 저장소의 문제를 파악하고, 증거를 바탕으로 설명합니다. 복구는 사람이 승인한 뒤에만 진행합니다.**

LatchOps는 Git 저장소를 안전하게 복구하기 위한 로컬 도구입니다. 규칙 기반 엔진이 스냅샷을 분석해 복구 계획을 만듭니다. 사용자가 동의하면 AI 모델이 증거를 설명하고, Review 화면에는 허용된 근거를 인용한 설명만 검증을 거쳐 표시됩니다. 요청자가 아닌 다른 사람이 복구안 하나를 승인합니다. 복구는 별도의 임시 저장소에서만 실행하므로 원본 저장소를 건드리거나 원격에 푸시하지 않습니다.

현재 지원하는 문제 유형은 병합 충돌(`merge_conflict`)입니다.

---

## Recovery Review

수업 평가용으로 처음 설치한다면 소스 ZIP에 포함된 [로컬 설치 안내](./docs/submission/PROFESSOR_LOCAL_SETUP_KO.md)를 참고하세요. [공개 문제 관리 화면](https://latchops.dev/dashboard)에서는 로그인, JSON 스냅샷 업로드, 복구 계획 확인, 문제 이력 조회, 후속 스냅샷을 통한 검증이 가능합니다. CLI로 업로드할 때는 API가 발급한 토큰이 필요합니다. 브라우저에서 로그인한 상태로 JSON을 직접 올릴 수도 있습니다. 비공개 Recovery Review에서는 선택 사항인 AI 설명, 복구안 승인, 지원하는 테스트 데이터의 격리 실행을 이용할 수 있습니다. 로컬에서 테스트하려면 **http://127.0.0.1:3000/review**를 여세요.

```bash
pnpm install --frozen-lockfile
pnpm review:setup          # 엔진 빌드 및 Review용 Prisma 클라이언트 생성
pnpm --filter @latchops/web db:generate
AUTH_URL=http://127.0.0.1:3000 AUTH_SECRET=latchops-local-demo-only-do-not-use-in-production pnpm review:dev
```

진행 순서: **증거 수집 → 근거가 있는 설명 → 명시적 승인 → 격리 실행**.

1. **증거 수집.** `@latchops/state-engine`과 `@latchops/recovery-engine`이 스냅샷을 만들고 복구 계획을 세웁니다. Recovery Review가 증거에 `E1`부터 번호를 붙이고, 비밀값을 가린 뒤 다시 검사해 해시를 계산합니다.
2. **설명.** 기본 모델은 Claude입니다. 외부 모델을 호출하려면 비공개 사용자 설정, 서버 측 API 키, 확인된 사용 한도, 사용자 동의가 필요합니다. 로컬 모델을 쓰려면 `REVIEW_MODEL_PROVIDER=ollama`를 설정하세요. 앱은 인용을 검증하고 원본 증거에 있는 사실을 표시합니다. 모델 없이도 증거를 확인하고 점검할 수 있습니다.
3. **승인.** 요청자가 아닌 승인 담당자가 엔진이 제안한 복구안 중 하나를 고르고 이유를 남깁니다. 승인은 30분 동안 유효하며 한 번만 사용할 수 있습니다.
4. **격리 실행.** 서버가 임시 저장소에서 문제 상황을 재현하고 해시를 다시 계산한 다음 `authorizeExecution`으로 실행이 허용되는지 확인합니다. 승인된 복구안의 명령만 실행할 수 있습니다. `verifyRecovery`가 결과를 `VERIFIED` 또는 `FAILED`로 판정합니다. 실행이 거부되면 `BLOCKED`로 표시합니다.

```bash
pnpm review:test           # 단위 테스트와 시나리오 21개의 종단 간 테스트(모델 호출 없음)
pnpm review:eval           # 기존 방식과 Recovery Review 비교 → docs/submission/results/
```

`REVIEW_EVAL_LLM=1 pnpm review:eval`을 실행하면 로컬 모델로 맥락을 직접 제공하는 방식과 검색으로 찾은 근거를 제공하는 방식도 비교합니다. CPU로 실행하면 시간이 오래 걸립니다.

본인 저장소를 검토하려면 먼저 LatchOps 저장소에서 `pnpm build:cli`를 실행하세요. 그런 다음 검토할 저장소에서 `node <LatchOps>/apps/cli/dist/index.js snapshot --output snap.json`을 실행하고 `/review`에서 파일을 가져오세요. 이 과정에서 검토 대상 저장소는 변경되지 않습니다. 비밀값은 가져오는 단계에서 가려지므로 원본 스냅샷은 공유하지 마세요.

로컬에서 프로덕션 모드로 Review를 실행하려면 `pnpm build:vercel`에 이어 `pnpm review:start`를 실행하세요. Git, Node 24, 이 저장소에 지정된 버전의 pnpm이 필요합니다. Review는 로컬 SQLite를 쓰지만 계정과 조직 페이지에는 PostgreSQL과 [환경 변수 예시](./apps/web/.env.example)의 설정이 필요합니다. Vercel에서는 Review가 비활성화되어 있습니다. [로컬 데모 안내](./docs/submission/LOCAL_DEMO.md)에는 오프라인 브라우저 테스트와 승인, 거부, 복구를 따라 해 보는 절차가 담겨 있습니다.

<a name="optional-hosted-claude-for-local-review"></a>

### 로컬 Review에서 Claude 사용하기 (선택)

1. Anthropic 전용 워크스페이스를 만들고 실제 지출 상한을 **$10 이하**로 설정한 다음 전용 API 키를 발급하세요. Console에서 사용 가능한 금액을 확인하세요. `REVIEW_ACTORS`에는 공개하지 않는 토큰을 쓰는 사용자만 설정하세요.
2. 서버의 비공개 환경에 `REVIEW_MODEL_PROVIDER=anthropic`, `REVIEW_ANTHROPIC_API_KEY`, `REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD`를 설정하세요. 사용 기록을 유지하는 동안 쓸 수 있다고 확인한 금액을 최대 $10까지 입력하세요. 워크스페이스마다 영구 저장되는 Review용 SQLite 데이터베이스를 하나씩 사용하고 백업하세요. 서버를 다시 시작해도 같은 사용 기록을 이어서 쓰세요. [Anthropic 워크스페이스 한도](https://support.claude.com/en/articles/9796807-create-and-manage-workspaces-in-the-claude-console)
3. Review에서 모델과 증거 지문을 확인하세요. 동의하고 **Generate explanation**을 선택하면 허용된 증거에서 비밀값을 가린 내용만 Claude Opus 5.5에 전송합니다. 동의는 동의한 사용자와 해당 모델 및 스냅샷에만 적용됩니다. 동의를 철회하면 이후 요청의 비용 예약을 막을 수 있지만, 이미 전송을 위해 예약된 요청이나 전송한 데이터는 회수할 수 없습니다.

앱은 요청마다 표준 글로벌 요금으로 예상 비용을 예약합니다. 출력 토큰은 최대 1,280개를 모두 사용하는 것으로 계산합니다. 설정한 금액의 최대 80%만 쓰므로, 한도가 $10이면 확정 요금과 아직 처리되지 않은 예약 금액의 합은 $8을 넘을 수 없습니다. 로컬 잔액은 기록된 사용량과 추정 요금으로 계산하며 Anthropic 계정 전체의 지출을 조회하거나 실제 청구 금액을 제한하지는 못합니다. 워크스페이스에서도 별도로 상한을 설정하고, 제공업체의 사용량 집계가 늦어질 수 있다는 점을 고려하세요. 제공업체 오류가 나거나 사용량을 확정할 수 없으면 예약 금액을 유지하고 해당 사용 기록에서 추가 Claude 요청을 막습니다. 이때도 Review에서는 로컬 증거와 점검 절차를 볼 수 있습니다. 자동 재시도나 다른 모델 호출은 하지 않습니다. [Opus 5.5 요금](https://platform.claude.com/docs/en/models/opus-5-5/whats-new-opus-5-5)

[제출 문서 모음](./docs/submission/README.md)

---

## 프로젝트 구성

| 구성 요소 | 역할 |
|---|---|
| `packages/schema` | Zod 스키마: `SnapshotV1`, `RepoSignalsV1`, `RecoveryPlanV1` |
| `packages/state-engine` | `captureSnapshot`, `computeRepoSignals` |
| `packages/recovery-engine` | `generateRecoveryPlan`, `verifyRecovery` |
| `apps/cli` | 원본 저장소를 변경하지 않는 `snapshot`, `diagnose`, `plan`, `verify`, `send` 명령 |
| `apps/web/src/lib/isolation` | 로컬 Git 작업 공간, 실행 가능한 명령 목록, 결과 판정 |
| `apps/web/src/lib/review` | 증거, 동의, 검색, 검증, 승인, 감사 기록. `service.ts`는 변경을 처리하고 `review-queries.ts`는 화면에 표시할 데이터를 구성합니다. |
| `apps/web` | 문제 관리 화면과 `/review` |

```text
SnapshotV1 → RepoSignalsV1 → RecoveryPlanV1
        → 번호를 붙인 증거 → 근거를 인용한 설명(선택)
        → 사람의 승인 → 허용 명령만 격리 실행 → verifyRecovery
        → VERIFIED | FAILED | BLOCKED
```

---

## CLI

```bash
pnpm build:cli
pnpm cli diagnose
pnpm cli plan
pnpm cli snapshot --output snap.json
```

`snapshot`, `diagnose`, `plan`, `verify`는 검사 대상 저장소를 변경하지 않습니다.

독립 실행형 npm 패키지는 `npm install -g latchops`로 설치한 뒤 `lops --help`로 사용법을 확인하세요. `latchops`도 같은 명령으로 사용할 수 있습니다. 자세한 내용은 [CLI 설치 안내](./apps/cli/README.md#설치)를 참고하세요.

---

## 지원 범위와 평가 결과

- 복구 계획과 판정은 엔진이 만듭니다. 모델은 명령을 작성하거나 `VERIFIED`, `FAILED`를 판정하지 않습니다.
- Review 시나리오는 가상의 결제 서비스에서 발생한 충돌을 재현합니다. 고객 저장소를 사용하지 않습니다.
- [보관된 규칙 기반 평가](./docs/submission/results/EVAL_DETERMINISTIC.md)에서 기존 방식은 21건 중 13건, Recovery Review는 21건 중 21건을 통과했습니다. 별도로 진행한 [초기 미공개 사례 평가](./docs/submission/HELD_OUT_EVALUATION_2026-12-07.md)에서는 기본 사례 5건 중 1건(20%)이 통과했고, S11에서 파생된 도전 사례는 별도로 통과했습니다. 이후 새 사례 20건을 미리 확정해 진행한 [미공개 사례 평가](./docs/submission/FINAL_RELIABILITY_LIVE_2026-12-10.md)에서는 Claude Opus 5.5가 내부 원본 검토를 거쳐 20건 중 17건(85%)을 통과했습니다. 그중 10건은 근거를 갖춘 설명이었고, 7건은 근거를 제시하며 추가 확인을 요청한 응답이었습니다.
- `/review`의 데모 사용자 토큰은 로컬에서 사용자를 구분하는 용도이며 실제 계정이 아닙니다.

## 브랜드 이미지

제공받은 원본에서 잘라낸 래스터 이미지입니다. SVG가 아니며, 테두리의 광택은 원본 디자인에 포함된 것입니다.

| 용도 | 파일 |
|---|---|
| README 및 어두운 슬라이드 | `docs/brand/latchops-lockup-on-dark.png` (어두운 배경 위에 전체 로고와 문구를 배치해 흰색 글자가 잘 보임) |
| 배경이 투명한 로고 | `apps/web/public/brand/latchops-lockup.png` |
| 메뉴, 바닥글, 로그인 화면 | `apps/web/public/brand/latchops-wordmark.png` |
| 밝은 배경 | `apps/web/public/brand/latchops-wordmark-light.png` |
| 앱 아이콘, 파비콘, Apple 터치 아이콘 | `apps/web/src/app/icon.png`, `apps/web/src/app/apple-icon.png` |
| 단색 심볼 | `apps/web/public/brand/latchops-mono.png` (떨어져 있던 작은 점을 제거했으며 사이트 공통 화면 요소에는 쓰지 않음) |

원본은 `branding/source/`에 있습니다. 래스터 이미지를 원본보다 큰 크기로 확대해서 쓰지 마세요.

MIT
