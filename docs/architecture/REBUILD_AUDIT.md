# LatchOps — 0단계 재구축 사전 감사

[English](./REBUILD_AUDIT.en.md)

> 상태: 0단계(읽기 전용 감사). 운영 코드는 수정하지 않았다.
> 방법: Git이 추적하는 모든 파일을 하나씩 검토하고 워크스페이스 타입 검사를 수행했다.
> 감사 날짜: 이 문서의 Git 이력을 참고한다.

> **3단계 추가 기록(이력 보존용).** 이 문서는 재구축 전의 *초기 프로토타입*을 다룬다.
> 감사 대상 중 상당 부분은 이후 제거되었다.
> - **3단계에서 제거:** Python FastAPI 서비스(`apps/agent`), `spoon-ai-sdk`,
>   TypeScript LLM 에이전트(`apps/web/src/lib/agent/*`), `lib/llm.ts`, 사용하지 않던
>   Spring Boot 클라이언트(`lib/api.ts`), 정적 모의 결과 페이지, `AGENT_URL`,
>   모든 LLM 분석 경로 및 대체 분석 경로.
> - **현재 유일한 운영 경로:** `SnapshotV1 → @latchops/state-engine
>   (RepoSignalsV1) → @latchops/recovery-engine (RecoveryPlanV1) → 결정론적
>   검증`. 복구 경로에서는 LLM을 사용하지 않는다.
> 아래에서 중복된 분석 시스템 세 가지, LLM이 생성한 계획, `AGENT_URL`을 언급하는 부분은
> 재구축 이전 상태를 반영하며 감사 기록으로만 남겨 둔다.
> 현재 설계는 `TARGET_ARCHITECTURE.md`를 참고한다.

아래 지적 사항은 감사 당시의 초기 프로토타입을 설명한다.
현재 애플리케이션과 CLI는 [프로젝트 README](../../README.md)를 참고한다.

---

## 1. 감사 요약

LatchOps는 pnpm/TypeScript 모노레포(TS 워크스페이스 3개 + Python 서비스 1개)로,
감사 당시에는 **단일 사용자를 위한 로컬 “Git 인시던트 룸” 데모**를 구현하고 있었다.

1. CLI가 현재 저장소를 변경하지 않고 `SnapshotV1`을 수집해 출력하거나 웹 앱에 POST로 전송한다.
2. 웹 앱이 스냅샷을 저장하고 분석을 실행한 뒤 인시던트 룸 UI를 표시한다.
3. 분석은 **서로 겹치고 결과가 일관되지 않는 세 구현**(Python LLM 그래프, TypeScript LLM 에이전트, TypeScript 규칙 기반 대체 분석)에서 수행한다.

당시 구현은 기획서의 결정론적 처리 우선 원칙을 **충족하지 않는다**.
기본 복구 경로에서는 Python 서비스와 `apps/web/src/lib/agent/planner.ts` 모두 **LLM이 계획 전체를 생성한다**.
규칙 기반 분석은 LLM을 사용할 수 없을 때만 *대체 경로*로 동작한다. 목표 아키텍처와 정반대다.

유지할 기반은 있다. CLI 수집기와 파서(porcelain v2, reflog, 리베이스 상태, 충돌 추출)는
잘 작동하는 결정론적 구성 요소이고 Zod 스키마 패키지는 데이터 계약의 출발점으로 적합하다.
그 위의 구조는 거의 모두 재정비해야 한다.

**종합 판단:** 기본 구성 요소는 프로토타입으로서 탄탄하지만 아키텍처는 아직 프로토타입 수준이다.
Git 기본 구성 요소와 스키마를 엄격히 관리하는 방식은 유지한다. 분석 핵심은 결정론적 처리 우선으로 재구축한다.
Python/`spoon-ai-sdk` 서비스는 제거하고 Next.js 앱은 재작성하지 않고 실제 멀티테넌트 모델로 개선한다.

감사 중 수행한 검증:
- `pnpm -r typecheck` → **통과**(schema, cli, web 모두 문제 없음).
- 린터가 설정되어 있지 않다(ESLint/Biome 설정과 `lint` 스크립트 없음).
- 테스트 실행기가 설정되어 있지 않고 테스트 파일이 **하나도 없다**.

---

## 2. 저장소 구조 (감사 당시)

```
LatchOps/
├── package.json                 # 루트 스크립트, pnpm overrides, engines node>=20
├── pnpm-workspace.yaml          # 패키지: apps/*, packages/*
├── tsconfig.base.json           # strict, NodeNext, ES2022
├── .npmrc                       # @azizbekdevuz 스코프의 레지스트리 (지적 사항 S-9 참고)
├── ecosystem.config.js          # PM2 웹 프로세스 (인라인 비밀값 — S-2 참고)
├── nginx.conf.example
├── README.md  DEPLOYMENT_GUIDE.md  AGENT_SERVICE_GUIDE.md
├── packages/
│   └── schema/                  # @latchops/schema — Zod 계약
│       └── src/{index,snapshot,signals,plan,analysis,api}.ts
├── apps/
│   ├── cli/                     # @latchops/cli — commander CLI (snapshot, send)
│   │   └── src/
│   │       ├── index.ts
│   │       ├── utils/exec.ts    # execSync 기반 Git 실행기 (S-1 참고)
│   │       ├── collectors/{git-info,rebase-detector,conflict-extractor}.ts
│   │       └── parsers/{status,branch,log,reflog,diffstat}-parser.ts
│   ├── web/                     # @latchops/web — Next.js 16 + Prisma + NextAuth
│   │   ├── prisma/schema.prisma
│   │   └── src/
│   │       ├── middleware.ts
│   │       ├── lib/{auth,auth.config,prisma,db,llm,api,utils}.ts
│   │       ├── lib/agent/{index,collector,classifier,planner,verifier,explainer}.ts
│   │       └── app/
│   │           ├── page.tsx (마케팅)  dashboard/  history/
│   │           ├── incident/[id]/ (+ tabs/*)   session/[id]/   result/page.jsx
│   │           ├── auth/{signin,signup,error}/
│   │           └── api/{snapshots/ingest, sessions/[id]/{plan,verify,explain}, incident/[id], auth/*}
│   └── agent/                   # Python FastAPI 서비스 (spoon-ai-sdk 그래프)
│       └── {main,graph,nodes,tools,models,fallback,llm_utils}.py + requirements.txt + .service
└── demos/                       # merge-conflict / detached-head README 및 샘플 스냅샷
```

Git이 추적하는 파일은 약 111개다. 감사 시작 시 확인한 미커밋 작업 트리 변경 세 가지
(`apps/agent/{main,nodes}.py`, 새 `apps/agent/llm_utils.py`, `AGENT_SERVICE_GUIDE.md`)는
기존 Python 서비스에 속하며 감사 결론에는 영향을 주지 않는다.

---

## 3. 의존성 관계

### 워크스페이스 패키지
- `@latchops/schema` → `zod`. 내부 의존성은 없다. `@latchops/cli`와 `@latchops/web`이 `workspace:*`로 사용한다.
- `@latchops/cli` → `@latchops/schema`, `commander`, `zod`. Node 내장 모듈(`child_process`, `fs`, `path`).
- `@latchops/web` → `@latchops/schema`, `next`(아래 버전 설명 참고), `react@19`, `@prisma/client@6`, `next-auth@5-beta`, `@auth/prisma-adapter`, `bcryptjs`, `nanoid`, `lucide-react`, `class-variance-authority`, `clsx`, `tailwind-merge`, `@radix-ui/react-slot`, `zod`.
- `apps/agent` (Python) → `fastapi`, `uvicorn`, `pydantic`, `httpx`, `python-dotenv`, `anthropic`, **`spoon-ai-sdk`**.

### 런타임 연결 관계
- CLI → 웹: HTTP `POST /api/snapshots/ingest`(기본값 `http://localhost:3000`, `LATCHOPS_API_URL`로 변경 가능).
- 웹 → Python 에이전트: HTTP `POST {AGENT_URL}/analyze`(기본값 `http://localhost:8000`).
- 웹 → Anthropic API: `apps/web/src/lib/llm.ts`에서 직접 호출(TS의 `lib/agent` 경로에서 사용).
- 웹 → PostgreSQL: Prisma를 통해 연결.

### 버전 및 설정 관련 주요 사항
- **선언 버전과 설치 버전의 차이(1단계 수정안 B에서 수정).** 루트의 `pnpm.overrides`가 일부 패키지 버전을 강제로 올려 패키지 매니페스트에 표시된 버전보다 높은 버전이 실제로 설치된다. `pnpm --filter @latchops/web ls`로 확인했다.

  | 패키지 | `package.json`에 선언된 버전 | 실제 설치 버전 |
  |---|---|---|
  | `next` | `^15.1.3` | **16.2.2** |
  | `next-auth` | `^5.0.0-beta.25` | `5.0.0-beta.30` |
  | `@prisma/client` / `prisma` | `^6.1.0` | `6.19.3` |
  | `react` / `react-dom` | `^19.0.0` | `19.2.4` |

  0단계 초안에는 “Next.js 15”라고 적었지만, 실제로 설치된 메이저 버전은 **16**이다. 루트 `package.json`의
  `next` 오버라이드 설정(`"next@>=10.0.0 <15.5.14": ">=15.5.14"`)이 최신 `next`로 해석되므로,
  `^15.1.3`으로 선언해도 16.x가 설치된다. 매니페스트의 `next` 버전 범위를 오버라이드와 일치시켜야 한다
  (정리할 항목이지만 1단계 범위는 아님).
- `next-auth@5.0.0-beta.30` — 아직 정식 출시 전이므로 API가 바뀔 수 있다.
- 루트의 `pnpm.overrides`가 CVE 완화를 위해 `next`/`effect`/`picomatch`를 강제로 업그레이드한다.
  합리적인 조치지만, 선언된 의존성과 실제 설치 상태가 어긋났다는 신호이자 위 불일치의 원인이기도 하다.
- `.npmrc`는 `@azizbekdevuz` 스코프를 npmjs에 연결하지만 패키지 이름은 `@latchops/*`다.
  패키지 배포 설정이 일관되지 않는다(지적 사항 S-9).

---

## 4. 런타임 및 데이터 흐름 (감사 당시)

### 4.1 CLI `snapshot`
`collectGitInfo()`가 정해진 Git 명령을 실행 → 파서가 `SnapshotV1`을 생성 → Zod 검증 → JSON을 stdout 또는 파일로 출력.
읽기 전용이다. 진행 메시지는 **stderr**로 보내므로 stdout에는 JSON만 남는다. 이 부분은 적절하다.

### 4.2 CLI `send`
같은 방식으로 스냅샷을 수집한 뒤 `POST /api/snapshots/ingest`를 호출한다. 옵션에 따라 반환된 인시던트 URL을
셸 명령 문자열로 연다(지적 사항 S-3).

### 4.3 웹 스냅샷 수집 (`POST /api/snapshots/ingest`)
1. Zod로 스냅샷을 검증한다.
2. `auth()` — 사용자 인증은 선택 사항이며 **익명 업로드를 허용한다**(`userId: null`).
3. `GitSession`과 `Snapshot`을 만들고 `ingest` 추적 기록을 저장한다.
4. Python의 `AGENT_URL/analyze`를 호출한다. 실패하면 `generateFallbackAnalysis()`로 대체한다(`ingest/utils.ts`의 결정론적 TS 구현).
5. `Analysis`, `ConflictFile`, `ConflictHunk`, `PlanStep`, 파이프라인의 `Trace` 기록을 저장한다.
6. `{ sessionId, url, analysis }`를 반환한다.

### 4.4 웹 session/plan/verify/explain (`/api/sessions/[id]/*`)
`apps/web/src/lib/agent/*`를 사용하는 **별도의 두 번째 파이프라인**:
- `collector.ts`(결정론적 신호) → `classifier.ts`(`unknown`일 때만 LLM 사용) → `planner.ts`(**LLM이 계획 전체를 생성**) → `verifier.ts`(규칙 검사 + LLM 안내) → `explainer.ts`(LLM).
- `POST /api/sessions/[id]/plan` *역시* Python 에이전트를 먼저 호출하고, 실패하면 이 TS LLM 파이프라인을 사용한다.

### 4.5 UI
두 인시던트 UI가 공존한다.
- `app/incident/[id]/`(Overview/Conflicts/Plan/Verify/Trace 탭) → `GET /api/incident/[id]`에서 읽는다.
- `app/session/[id]/`(약 921줄, 오래된 UI로 설명 기능이 더 풍부함) → `GET /api/sessions/[id]`에서 읽는다.
- `app/result/page.jsx`는 데이터를 연결하지 않고 값을 하드코딩한 정적 모의 페이지다.

---

## 5. Git 진단 흐름(결정론적 기본 구성 요소) — 품질 평가

이 구성 요소는 `apps/cli/src`에 있으며 코드베이스에서 가장 탄탄한 부분이다.

잘된 점:
- `git status --porcelain=v2 --branch`, `rev-parse`, `reflog`, `branch -vv`, `log`, `diff --numstat`을 사용한다.
- 리베이스 감지는 `rev-parse --git-path`로 `rebase-merge`/`rebase-apply`를 읽으며, 작업 트리를 고려하려는 설계다.
- 충돌 추출 시 출력량을 제한하고(최대 블록 수 및 잘라내기) CRLF를 LF로 정규화한다.

취약하거나 위험한 점(1단계에서 보강):
- **프로세스 실행 방식이 안전하지 않고 기능에 제약이 있다.** 지적 사항 S-1을 참고한다. `execGit`은 셸 명령 문자열을 만들며 시간 제한과 구조화된 오류가 없다.
- **경로를 공백으로 나눠 파싱한다.** `parseStatus`는 `parts.slice(n).join(' ')`으로 경로를 재구성하므로 공백이 연속된 경로에 취약하고, NUL 구분자(`-z`) 형식을 사용하지 않는다. 이름 변경 항목은 실제 탭 문자에 의존하지만 porcelain v2는 특정 조건에서만 탭을 출력한다. 유니코드 경로를 명시적으로 처리하거나 인용부호로 감싸지 않는다.
- **`rebase-detector`는 `process.cwd()`를 기준으로 경로를 해석한다.** 저장소나 Git 디렉터리를 기준으로 하지 않아 하위 디렉터리나 연결된 작업 트리에서 실행하면 잘못 동작할 수 있다.
- 체리픽, 리버트, 바이섹트, 첫 커밋이 없는 브랜치, 이력이 갈라졌거나 오래된 브랜치, 병합 없이 남은 충돌 마커는 **감지하지 못한다**. `IssueType`은 `merge_conflict | detached_head | rebase_in_progress | clean | unknown`으로 제한된다.
- **Git 버전을 감지하지 않는다.** 얕은 저장소를 처리하지 않고 `--work-tree`/`-C <dir>`로 실행 대상을 명시할 수도 없다(항상 현재 작업 디렉터리에서 실행).

---

## 6. LLM 흐름(감사 당시)과 결정론적 처리 우선 요구 사항 비교

| 항목 | 요구 사항 | 감사 당시 구현 | 차이 |
|---|---|---|---|
| 분류 | 결정론적 규칙 | `collector.ts`와 Python `DetectIssueTool`에서 결정론적으로 처리하며 `unknown`일 때만 LLM 사용 | 대체로 충족 |
| 복구 계획 | 결정론적 템플릿 | **LLM이 계획 전체를 생성**(`planner.ts`, Python `generate_analysis_node`) | **위반** |
| 파괴적 명령 | LLM이 작성하지 않음 | LLM이 `git reset --hard HEAD@{N}` 등을 생성할 수 있음 | **위반** |
| 검증 | 결정론적 처리 | 규칙 검사 + LLM 서술 | 부분 충족 |
| 설명 | LLM 허용 | LLM(`explainer.ts`) | 충족 |
| 출력 검증 | 엄격한 스키마 | `callLLMWithJSON`에서 Zod 검증, 정규식으로 JSON 추출, 재시도 | 사용 가능하나 취약함(정규식 추출, `data.content[0].text` 미검사) |
| API 키가 없을 때 | 안전한 대체 동작 | `llm.ts`가 **하드코딩된 모의 계획**을 반환 | 결정론적 계획 대신 가짜 “분석”을 내보내므로 오해를 일으킴 |

모델 설정이 일관되지 않다. `llm.ts`는 `claude-3-haiku-20240307`을 하드코딩하고 Python 서비스는
`claude-sonnet-4-20250514`를 기본값으로 쓴다. 프롬프트 버전 관리, 토큰 사용량 집계, 민감 정보 마스킹 계층이 없으며
충돌이 난 *파일 내용*이 모델로 전송된다.

---

## 7. 인시던트 수명 주기 (감사 당시)

실질적인 수명 주기 관리는 없다. `GitSession.status`는 자유 형식 문자열(`pending | analyzing | ready | error`)이다.
`Incident` 엔터티도 상태 머신(`detected → triaged → plan_ready → … → resolved/dismissed`)도 없다.
선택 사항인 `userId` 외에는 소유권을 관리하지 않으며 조직 단위 범위 제한도 없다.
“검증”은 `verify` 추적 기록을 남기지만 상태를 전환하지 않는다.

---

## 8. 미사용 코드 및 데모 전용 기능 정리 후보

| 항목 | 근거 | 권고 |
|---|---|---|
| `apps/web/src/lib/api.ts` | `:8080`의 **Spring Boot** 백엔드를 참조하지만 `analyzeRepository`를 가져오는 곳은 없다. | 미사용 코드이므로 제거. |
| `apps/web/src/app/result/page.jsx` | 정적 `analysisResult`를 하드코딩했으며 어떤 데이터와도 연결되지 않는다. | 제거하거나 실제 화면에 통합. |
| 중복 인시던트 UI | `app/session/[id]/`(약 921줄)와 `app/incident/[id]/`. | 하나로 통합(7단계). |
| `packages/schema/src/plan.ts` **및** `analysis.ts` | 서로 다른 `IssueTypeSchema`와 `PlanStep` 구조가 각각 두 가지다. 충돌을 피하려고 `index.ts`에서 일부만 골라 내보낸다. | 하나의 스키마 계열로 통합. |
| `generateFallbackAnalysis`(ingest 유틸리티), `lib/agent/*`, Python 노드 | 출력 형태가 서로 다른 분석 로직을 세 군데에서 중복 구현했다. | 하나의 결정론적 엔진으로 통합. |
| Python 서비스 | §10과 TARGET_ARCHITECTURE의 제거 결정을 참고한다. | 3단계에서 제거. |
| 라우트 및 CLI의 이모지와 장황한 `console.log`/`console.error` 블록 | 코드 전반에 있다. | 구조화된 로깅으로 교체. |

---

## 9. 보안 위험

| ID | 심각도 | 지적 사항 | 위치 |
|---|---|---|---|
| S-1 | 높음 | Git 실행기는 `execSync("git " + args.join(" "))`로 셸 명령 문자열을 구성한다. 인수 배열 실행, 시간 제한, 구조화된 오류가 없고 버퍼 상한 10MB만 있다. 감사 당시에는 인수가 고정돼 있어 악용할 수 없었지만, “셸 명령 문자열을 만들지 않는다”는 원칙을 위반하며 사용자 입력이 전달되면 안전하지 않다. | `apps/cli/src/utils/exec.ts` |
| S-2 | 높음 | **접근 제어 결함(IDOR).** `GET /api/incident/[id]`, `GET /api/sessions/[id]`, `POST /api/sessions/[id]/{plan,verify,explain}`에서 **소유권이나 인증을 확인하지 않는다**. `middleware.ts`는 `/api/`를 명시적으로 제외한다. `cuid`를 알거나 추측한 호출자는 다른 사용자의 세션을 포함해 어떤 세션의 스냅샷, diff, reflog도 읽을 수 있다. | 웹 API 라우트 + `middleware.ts` |
| S-3 | 중간 | 비밀값과 예시 값이 커밋되어 있다. `ecosystem.config.js`에 `NEXTAUTH_SECRET: 'change-this-...'`와 `DATABASE_URL`이 인라인으로 들어 있다. `send.ts`는 `exec(\`${open} "${url}"\`)` 셸 명령 문자열로 URL을 연다. | `ecosystem.config.js`, `apps/cli/src/commands/send.ts` |
| S-4 | 중간 | LLM으로 전송하기 전에 민감 정보를 가리지 않는다. 충돌의 `oursContent`/`theirsContent`(소스 코드)를 프롬프트에 직접 넣으며, 비밀값 필터링도 없다. | `lib/agent/*`, Python `nodes.py` |
| S-5 | 중간 | 스냅샷의 `repoRoot`(파일 시스템 절대 경로)와 전체 diff 및 로그를 보존 정책이나 마스킹 없이 DB에 저장한다. 수집 라우트는 익명 사용자 데이터도 저장한다. | 수집 라우트 + Prisma |
| S-6 | 중간 | 수집 요청의 서명을 검증하거나 인증하지 않아 누구나 임의의 스냅샷을 POST하고 세션을 만들 수 있다(스팸/DoS 위험). 어디에도 요청 빈도 제한이 없다. | `POST /api/snapshots/ingest` |
| S-7 | 낮음 | Python 서비스의 `CORSMiddleware`는 `allow_origins=[localhost:3000]`, `allow_credentials=True`, `allow_methods/headers=["*"]`를 사용한다. 개발 환경에는 괜찮지만 운영 환경에는 적합하지 않다. | `apps/agent/main.py` |
| S-8 | 낮음 | 장황한 로깅이 저장소 경로, 브랜치 이름, 스냅샷 크기를 stdout/PM2 로그에 출력한다. | 라우트 + CLI |
| S-9 | 낮음 | `.npmrc`의 스코프와 레지스트리 설정이 일치하지 않는다(`@azizbekdevuz`와 `@latchops/*`). 배포 대상이 모호하다. | `.npmrc` |

인증에서 잘된 점: bcrypt(비용 계수 12)로 비밀번호 해싱, 사용자 존재 여부를 드러내지 않는 로그인 실패 로깅,
`AuthenticationLog` 감사 테이블, JWT 전략.

---

## 10. `spoon-ai-sdk` / Python 서비스 평가

Python 서비스는 `spoon-ai-sdk`를 정확히 세 곳에 사용한다.
- `ChatBot` — 단순한 Anthropic 래퍼(`httpx`/`anthropic` 호출로 대체할 수 있다).
- `StateGraph` — **순서가 고정된 선형** 5노드 파이프라인을 구성한다(`detect_issue → build_graph → extract_conflicts → collect_signals → generate_analysis`). 일반 `async` 함수 체인으로도 동일하게 구현할 수 있다.
- `BaseTool` — 결정론적 “도구” 세 개를 제공하며, 세 도구 모두 TypeScript에 이미 다시 구현되어 있다.

LLM이 필요한 작업을 하는 노드는 `generate_analysis` 하나뿐이며, 이 노드는
`apps/web/src/lib/agent/planner.ts`와 중복된다. 결정론적 노드들도 CLI 수집기 및 TS 수집기와 중복된다.
**`spoon-ai-sdk`를 유지할 만한 고유한 가치가 없다**. 선형 파이프라인에 그래프 추상화를 쓰면 복잡성만 늘어난다.
명시적인 제거 결정은 `TARGET_ARCHITECTURE.md`를 참고한다.

---

## 11. 아키텍처 부채 (우선순위순)

1. **LLM이 복구 계획을 주도한다**(결정론적 처리가 우선이어야 한다). 최우선 항목이다.
2. **분석 로직을 세 군데에서 중복 구현했다.** Python, `lib/agent`, `ingest/utils`의 출력 형태가 서로 다르다.
3. **스키마가 분산되어 있다.** `plan.ts`와 `analysis.ts`에 서로 다른 `IssueType`/`PlanStep` 정의가 있으며 DB는 계획을 형태 제약이 느슨한 JSON 덩어리로 저장한다.
4. **독립된 도메인 패키지가 없다.** Git 로직은 CLI 앱 안에, 분석은 웹 앱 안에 있어 따로 재사용하거나 테스트할 수 없다. `state-engine`, `policy-engine`, `github-app` 패키지가 없다.
5. **단일 테넌트 데이터 모델이다.** 조직/멤버십/저장소/인시던트 엔터티가 없다.
6. **인시던트 UI가 두 개**이며 쓰이지 않는 정적 결과 페이지가 있다.
7. **안전하지 않고 제약이 있는 프로세스 실행**과 공백·유니코드 처리에 취약한 파서.
8. **테스트, 린트, CI가 없다.**
9. **배포는 수동으로 작성한 VPS 운영 절차**(PM2 + systemd + Nginx)에 의존하며 재현 가능한 인프라가 아니다.

---

## 12. 제품 기능 격차 (기획서의 첫 상용 버전 기준)

아직 시작하지 않은 기능: GitHub App 및 웹훅, PR 위험 보고서, CI 실패 이벤트 수집, 정책 엔진, 조직/팀 온보딩,
멀티테넌트 인시던트 룸, 수명 주기에 포함된 복구 검증, 과금/파일럿 흐름, 알림, 독립 엔터티로 관리하는 감사 이력,
AI 작성 여부 신호, 확장된 인시던트 유형 및 위험 요인 모델.

부분 구현: 로컬 Git 진단(CLI로 상태는 수집하나 `diagnose`/`plan`/`verify`/`doctor` 명령은 **없으며**
`snapshot`/`send`만 지원), 복구 계획(기능은 있으나 LLM 작성), 웹 인시던트 룸(데모 수준, 단일 테넌트, IDOR에 노출).

---

## 13. 테스트 및 도구의 공백

- **테스트 파일 0개.** 테스트하기 가장 쉽고 정확성이 중요한 파서/수집기의 단위 테스트가 없다. 임시 저장소 통합 테스트도, 웹훅/DB/권한 부여/엔드투엔드 테스트도 없다.
- **린터가 설정되어 있지 않고 CI 파이프라인도 없다.**
- 유일한 자동 검사는 타입 검사이며, 이 검사는 통과한다.

가장 먼저 추가할 가치가 있는 테스트(1단계): porcelain v2 파서(공백/유니코드/이름 변경), reflog 파서,
리베이스 상태 감지, 충돌 추출, 분류기. 모두 순수 함수 단위 테스트와 임시 Git 저장소 통합 테스트로 검증한다.

---

## 14. 유지할 부분과 재작성할 부분 (요약, 결정 근거는 TARGET_ARCHITECTURE.md 참고)

**유지·개선:**
- Git 수집기와 파서(`packages/state-engine`으로 옮기고 실행 및 파싱 보강).
- Zod 스키마를 엄격히 관리하는 방식(서로 다른 스키마는 통합).
- CLI snapshot/send 흐름과 stderr/stdout 분리.
- NextAuth의 자격 증명 인증/OAuth 흐름(보강하고 조직 단위 범위 제한 추가).
- Prisma + PostgreSQL 기술 선택.

**재작성·교체:**
- 복구 계획 생성기 → 결정론적 템플릿(LLM은 설명만 담당).
- `execGit` → 타임아웃과 구조화된 오류를 지원하는 `execFile`/`spawn` 실행기.
- 분석 → 세 구현을 하나의 결정론적 엔진으로 통합.
- DB 스키마 → 멀티테넌트와 실제 인시던트 수명 주기 지원.
- 인시던트 UI → 운영용 인시던트 룸 하나로 통합.

**제거:**
- `apps/agent` + `spoon-ai-sdk`(3단계), `lib/api.ts`, `result/page.jsx`, 인라인 비밀값, 중복된 스키마 정의.

---

## 15. 검증 기록 (0단계)

- `git version 2.47.0.windows.1`, `node v22.18.0`, `pnpm 9.15.0`.
- 루트와 `apps/web`에 `node_modules`가 있다. `packages/schema/dist`와 `apps/cli/dist`도 있다.
- `pnpm -r typecheck` → 종료 코드 0(schema, cli, web 모두 “Done”).
- 린트: 설정 없음. 테스트: 없음. 빌드: 다시 실행하지 않음(dist 산출물이 이미 있고 감사에 필요하지 않음).
- 운영 코드는 수정하지 않았다. `docs/architecture/*`만 만들었다.
