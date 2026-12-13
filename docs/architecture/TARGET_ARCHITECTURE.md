# LatchOps — 목표 아키텍처

[English](./TARGET_ARCHITECTURE.en.md)

> `REBUILD_AUDIT.md`와 함께 참고하는 문서다. 권장하는 최종 상태를 설명하고 0단계에서 요구하는
> 명시적인 아키텍처 결정을 기록한다. 목표 구조를 제시하는 것이지 빈 폴더를 미리 만들라는 뜻은 아니다.
> 패키지는 각 단계에서 필요할 때만 만든다.

> **3단계 현황: 결정론적 핵심 로직이 이제 유일한 운영 경로다.**
> 아래 결정 D1–D3(`apps/agent` 제거, Python 제거, `spoon-ai-sdk` 미채택)는
> **적용되었다**. 웹 앱(`apps/web`)은 같은 프로세스에서 `@latchops/state-engine`과
> `@latchops/recovery-engine`을 실행한다.
> `SnapshotV1 → RepoSignalsV1 → RecoveryPlanV1 → verifyRecovery`. 복구 경로에는
> Python 서비스, `spoon-ai-sdk`, LLM 호출이 없다. 자연어 설명 계층(Anthropic)은
> 8단계에서 다룬다. `DEPLOYMENT_GUIDE.md`의 PM2/Nginx 운영 절차에는 더 이상
> systemd 분석 서비스가 포함되지 않는다.

---

## 1. 설계 원칙 (재확인, 준수 필수)

1. **결정론적 처리 우선.** 분류, Git 출력 파싱, 명령 생성, 롤백 계획 수립, 정책 평가, 검증은
   규칙 기반의 재현 가능한 순수 함수로 구현한다. 파괴적 명령 작성, Git 상태 분류, 롤백 결정,
   병합 승인은 LLM에 맡기지 않는다.
2. **기본값은 안전하게.** 파괴적인 단계는 권고 사항으로만 제시하고 별도로 표시하며, 명시적인 확인을 요구한다.
   모든 복구 단계에는 명령, 이유, 위험, 사전 조건, 예상 결과, 되돌리기 방법, 검증 명령,
   파괴적 작업 여부, 확인 필요 여부를 담는다.
3. **여러 플랫폼 지원.** Windows/macOS/Linux, 작업 트리, 공백, 유니코드, detached HEAD, 첫 커밋이 없는 브랜치,
   얕은 저장소를 지원한다. 프로세스를 실행할 때는 항상 인수 배열(`execFile`/`spawn`)을 사용하며,
   입력을 끼워 넣어 셸 명령 문자열을 만들지 않는다.
4. **검증된 인프라.** TypeScript, Node, PostgreSQL, Zod, Prisma, 책임이 명확한 도메인 서비스,
   테스트 가능한 순수 함수, 표준 GitHub App 아키텍처를 사용한다. 그래프 기반 에이전트 프레임워크나 자체
   오케스트레이션 엔진을 도입하지 않고, 필요성이 확인되지 않은 마이크로서비스도 만들지 않는다.
5. **허위 기업용 홍보 금지.** 고객, 투자 유치, 인증, 사용 실적을 꾸며내지 않는다.
6. **위험 평가의 근거 공개.** 모든 점수에 어떤 요인이 반영됐는지 보여 준다.

---

## 2. 목표 패키지 및 앱 구조

단계적으로 도입한다. 굵은 글씨는 현재 어떤 형태로든 존재하는 구성 요소를 뜻한다.

```
packages/
  schema/            # 통합 Zod 계약 (plan.ts와 analysis.ts 분리 문제 해결)
    snapshot/  signals/  incidents/  plans/  policies/  github/  billing/
  state-engine/      # 결정론적 Git 엔진 (apps/cli에서 분리 후 보강)
    git-runner/  collectors/  parsers/  normalizers/  classifiers/
    planners/  verifiers/  fixtures/  tests/
  policy-engine/     # 정규화된 신호에 대한 규칙 평가 (6단계)
    evaluator/  rules/  presets/  tests/
  github-app/        # GitHub App 인증, 웹훅, 동기화, PR/체크 (5~6단계)
  shared/            # 오류, 로깅, ID, 설정, 텔레메트리

apps/
  cli/               # latchops CLI: snapshot, send, diagnose, plan, verify, doctor
  web/               # Next.js 멀티테넌트 SaaS (기존 앱 개선)
  worker/            # 백그라운드 작업 — 요청 안에서 처리를 마칠 수 없을 때만 (5단계 이후)
  optional-demo-fixtures/
```

import 경계(이후 린트 또는 tsconfig 참조로 강제):
`schema`는 다른 패키지에 의존하지 않는다. `state-engine`/`policy-engine`/`github-app`은 `schema`와 `shared`에 의존한다.
`apps/*`는 패키지에 의존하지만 그 반대는 허용되지 않는다. `state-engine`은 웹/DB/LLM에 **의존하지 않는다**.

---

## 3. 핵심 도메인 계약 (목표 형태)

- `SnapshotV1` — 유지 및 확장(Git 버전, 작업 트리 정보, 첫 커밋이 없는 브랜치/얕은 저장소 플래그, NUL로 구분한 경로).
- `RepoSignalsV1` — 정규화된 결정론적 신호(기존 `Signals`를 대체).
- `IncidentTypeV1` — 확장된 열거형(§5 참고).
- `RiskV1` — `{ level: info|low|medium|high|critical, score, factors: RiskFactor[] }`. 항상 평가 근거를 설명할 수 있다.
- `RecoveryPlanV1` / `RecoveryStepV1` — 모든 단계에 안전 관련 정보를 빠짐없이 담는다(§1.2).
- `VerificationResultV1` — 신호의 전후 차이를 결정론적으로 계산한 결과.
- `PolicyV1` / `PolicyEvaluationV1`, `PullRequestSignalsV1`, GitHub 엔터티, 과금 엔터티 — 단계별로 추가한다.

`IssueType`/`IncidentType`과 `PlanStep`은 각각 하나의 표준 정의로 통일한다. 기존 `plan.ts`와
`analysis.ts` 사이의 중복을 제거한다.

---

## 4. 작성 주체 판별 모델 (목표)

작성 주체는 각각의 근거가 약한 여러 신호(커밋 트레일러, PR 라벨/템플릿, 작업 주체, 브랜치 이름 규칙,
봇 계정, CLI 메타데이터, 공동 작성자 트레일러, 저장소 정책)에 가중치를 적용해 종합한 뒤
`human | ai_agent | mixed | unknown` 중 하나로 분류한다. 사람이 작성한 변경을 약한 휴리스틱만으로
AI로 분류하는 일은 **없어야 한다**. 확신이 낮으면 `unknown`으로 분류한다.

---

## 5. 인시던트 유형 (목표, 단계별 도입)

`clean, dirty_worktree, merge_conflict, rebase_in_progress, cherry_pick_in_progress,
revert_in_progress, bisect_in_progress, detached_head, unborn_branch, diverged_branch, stale_branch,
unpublished_commits, uncommitted_changes, conflict_markers_present, failed_ci, risky_force_push,
large_change_without_tests, dependency_change_risk, unknown`.

1단계에 제공하는 유형: `clean, dirty_worktree, merge_conflict, detached_head, rebase_in_progress, unknown`.
나머지 유형은 이후 단계에서 명시적으로 추가한다.

---

## 6. 0단계 주요 결정 사항

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| D1 | `apps/agent`를 제거할까? | **예. 3단계에서 제거한다.** | TS에 이미 있는 결정론적 로직을 중복 구현한다. LLM 호출 하나 때문에 두 번째 런타임, 선형 “그래프”, 별도 배포 단위가 필요해진다. |
| D2 | Python을 유지할까? | **아니요.** | 이 서비스에서 Python이 꼭 필요한 기능은 없다. LLM 호출 하나는 Anthropic TS SDK로 쉽게 대체할 수 있다. Python을 빼면 별도 도구 체인, venv, systemd 유닛, CORS 노출 범위가 사라진다. |
| D3 | `spoon-ai-sdk`를 유지할 만한 가치가 있나? | **아니요.** | `ChatBot`은 단순한 Anthropic 래퍼이고 `StateGraph`는 순서가 고정된 선형 파이프라인을 감싼다. `BaseTool` 노드는 TS에 이미 다시 구현되어 있다. 복잡성만 더한다. |
| D4 | 유지할 구성 요소는? | **CLI의 Git 수집기/파서, Zod 스키마 패키지, snapshot/send 흐름, NextAuth 흐름, Prisma+Postgres.** | 기본 구성 요소는 잘 작동한다. 재작성하지 않고 보강해 필요한 곳으로 옮긴다. |
| D5 | 재작성할 구성 요소는? | **복구 계획 생성기(LLM→결정론적 방식), Git 실행기(`execFile`), 통합 분석 엔진, DB 스키마(멀티테넌트 + 수명 주기), 인시던트 UI(통합).** | 설계 원칙을 직접 위반하거나 데모 수준을 벗어나지 못하게 하는 부분이다. |
| D6 | Prisma를 유지할까? | **예.** | 검증된 도구이고 타입을 지원하며 마이그레이션에 적합해 “검증된 인프라” 원칙에 맞는다. 스키마는 재설계하되 도구는 유지한다. |
| D7 | 워커 앱을 지금 도입할까? | **아니요. 지금은 도입하지 않는다.** | 5단계에서 GitHub 웹훅을 요청 안에서 처리하기 어려워질 때에만 `apps/worker`를 도입한다. 그때까지는 요청 내에서 바로 처리한다. |
| D8 | 큐 인프라를 지금 도입할까? | **아니요.** | 동기 처리로 시작하고, 멱등성을 위해 작업/이벤트를 테이블에 저장한다. 처리량이나 재시도 요구 때문에 필요한 경우에만 실제 큐(예: PostgreSQL 기반)를 도입한다. |
| D9 | 현재 인증 흐름을 쓸 수 있나? | **예. 다만 보강이 필요하다.** | NextAuth의 자격 증명 인증 및 OAuth와 bcrypt를 유지한다. 조직 단위 범위 제한을 추가하고 API IDOR(S-2)를 수정한다. 안정화 단계에서는 `next-auth`를 정식 버전으로 고정하고 `auth.ts`/`auth.config.ts`의 중복을 정리한다. |
| D10 | 웹 앱을 점진적으로 개선할 수 있나, 아니면 구조를 다시 짜야 하나? | **점진적으로 개선한다.** | Next.js 16(설치 버전 16.2.2)과 Prisma는 적합한 기술 조합이다. 두 인시던트 UI를 통합하고 사용하지 않는 페이지를 삭제하며 멀티테넌트 라우트와 서비스를 추가한다. 처음부터 다시 만들지 않는다. |

추가 결정:
- **LLM 제공자 추상화(8단계):** 타입이 지정된 단일 제공자 인터페이스, Anthropic 구현, Zod로 검증하는 구조화된 출력,
  민감 정보 마스킹 계층, API 키가 없을 때의 정상적인 대체 동작. 모델은 설정으로 변경할 수 있게 하며
  여러 파일에 모델 ID를 하드코딩하지 않는다.
- **수동 스냅샷 업로드**는 기본 흐름에서 빼고 망 분리 환경 또는 가져오기를 위한 고급 기능으로 전환한다(3단계).
- **API 키가 없어도 결정론적으로 동작:** API 키가 없으면 LatchOps는 결정론적 계획과 중립적인 설명을 반환한다.
  미리 작성된 가짜 “AI” 계획은 절대 반환하지 않는다(`llm.ts`의 모의 계획 제거).

---

## 7. 목표 엔드투엔드 흐름

```
AI가 생성했거나 위험한 변경 (로컬 또는 GitHub PR/CI 이벤트)
  → 결정론적 신호 추출 (state-engine / github-app)
  → 결정론적 인시던트/PR 위험 분류 (근거 설명 가능)
  → 정책 평가 (policy-engine)
  → 인시던트 생성 (멀티테넌트, 수명 주기 상태 머신)
  → 결정론적 복구 계획 (템플릿, 안전 관련 정보 전체 포함)
  → 명시적인 되돌리기 경로 (reflog/백업 브랜치/stash/태그 기반)
  → 결정론적 검증 (신호의 전후 차이)
  → 감사 이력 (독립 엔터티 AuditEvent)
  → 선택적 LLM 설명/요약 계층 (결정 권한 없음)
```

---

## 8. 배포 목표 (이후 단계, 권고 사항)

검증된 구성으로 단순하게 유지한다. 컨테이너화된 웹 앱과 관리형 PostgreSQL, 환경 변수 기반 비밀값 관리
(인라인 비밀값 없음), 상태 확인 엔드포인트, 구조화된 로깅, CI 파이프라인(타입 검사 + 린트 + 테스트)을 사용한다.
현재 PM2/systemd/Nginx 운영 절차는 단일 VPS에서 여전히 유효하지만 표준 배포 목표는 아니다.

---

## 9. 목표에 포함하지 않는 것

- 파괴적 Git 작업을 자율적으로 실행하지 않는다.
- 코드를 생성하거나 코딩 에이전트와 경쟁하지 않는다.
- 마이크로서비스를 무분별하게 늘리거나 자체 오케스트레이션 엔진을 만들지 않는다.
- 지표나 고객을 꾸며내거나 규정 준수에 대해 허위로 주장하지 않는다.
