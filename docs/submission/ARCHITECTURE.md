# LatchOps Recovery Review — 아키텍처

[English](./ARCHITECTURE.en.md)

> 사고 유형은 `merge_conflict`입니다. Review API와 복구 실행은 루프백으로 제한하며 검토 레코드는 로컬 SQLite에 저장합니다. 아래 흐름도는 기본 Ollama 경로를 보여 줍니다.
> 표기: **[기존]**은 재사용한 모듈, **[신규]**는 Recovery Review에 추가한 모듈입니다. 상태 캡처와 계획의 안전 보강은 아래 기능표에 기록했습니다.

## 1. 전체 구성

선택적으로 Claude Opus 5.5를 사용할 수 있습니다. 사용자가 현재 근거 스냅샷과 모델에 대해 전송에 동의하고 생성 버튼을 누르면, 서버가 비용을 먼저 예약한 후 허용된 근거만 Anthropic으로 전송합니다. 구조화된 응답은 Ollama와 동일한 로컬 검증을 거칩니다. 요청이 차단되거나 응답이 검증을 통과하지 못하면 사용자는 로컬 근거와 확인 절차를 계속 볼 수 있습니다. 복구 승인과 실행은 이 설명 경로와 독립적입니다. [Claude 설정과 비용 제한](../../README.md#optional-hosted-claude-for-local-review)

```mermaid
flowchart LR
  subgraph Existing["기존 LatchOps 엔진"]
    CLI["apps/cli<br/>snapshot / diagnose / plan<br/>(읽기 전용)"]
    SE["packages/state-engine<br/>captureSnapshot → computeRepoSignals"]
    RE["packages/recovery-engine<br/>generateRecoveryPlan / verifyRecovery"]
    SC["packages/schema<br/>SnapshotV1 · RepoSignalsV1 · RecoveryPlanV1 (Zod)"]
    HS["apps/web/src/lib/isolation<br/>isExecutablePlanCommand · decideVerdict<br/>isolatedGitEnv · captureSnapshotFromWorkspace"]
  end

  subgraph New["신규 Recovery Review (apps/web)"]
    UI["/review, /review/[id]<br/>Next.js App Router UI"]
    API["/api/review/*<br/>localhost 전용 Route Handlers"]
    SVC["lib/review/service.ts<br/>유스케이스 오케스트레이션"]
    EV["evidence.ts + redact.ts<br/>번호 매긴 증거 · 비밀값 마스킹 · 해시"]
    RAG["runtime-explanation.ts + retrieval.ts<br/>Direct / BM25 · 허용된 증거"]
    FACT["structured-facts.ts<br/>정형 사실, 출처 범위, 마스킹·미상 상태"]
    LLM["llm.ts<br/>동의 뒤 루프백 Ollama · JSON 계약"]
    VAL["structured-pipeline.ts<br/>인용 검증 · 결정적 표시 · 검사 안내"]
    AUTH["authorize.ts<br/>결정적 실행 인가"]
    ISO["isolated.ts<br/>임시 저장소 재현·실행"]
    AUD["audit.ts<br/>해시 체인 감사 로그"]
    DB[("SQLite<br/>prisma/review.prisma")]
  end

  CLI -- "snapshot JSON (가져오기)" --> API
  UI --> API --> SVC
  SVC --> EV
  EV --> SE & RE
  SVC --> RAG --> FACT --> LLM --> VAL
  FACT --> VAL
  SVC --> AUTH --> ISO
  ISO --> HS
  ISO --> RE
  SVC --> AUD --> DB
  SVC --> DB
  SE & RE --> SC
```

핵심 원칙은 세 가지입니다.

1. **증거가 먼저**: 모든 판단의 입력은 기존 결정적 엔진이 만든 스냅샷·신호·계획입니다. LLM은 이 증거에 대한 *설명*만 합니다.
2. **설명은 근거가 있을 때만 표시**: evidence-v2 응답의 분류별 사실 ID를 서버에서 검증합니다. 원문 값과 발췌는 서버가 증거에서 표시합니다. 모델이 없거나 거절되어도 정형 증거와 검사 단계는 사용할 수 있습니다. 런북은 별도의 UI 참고 자료입니다.
3. **실행은 사람의 명시적 승인과 결정적 인가 뒤에만**: 실행 명령은 결정적 계획에서만 나오며, 모델 출력은 인가 함수의 입력이 아닙니다.

## 2. 요청 흐름 (증거 → 설명 → 승인 → 격리 실행)

```mermaid
sequenceDiagram
  autonumber
  actor R as 요청자 (requester)
  actor A as 승인자 (approver)
  participant S as service.ts
  participant E as state/recovery engine [기존]
  participant M as 로컬 Ollama
  participant V as structured-pipeline.ts
  participant Z as authorize.ts
  participant I as 임시 Git 저장소

  R->>S: 시나리오 열기 / CLI 스냅샷 가져오기
  S->>E: captureSnapshot · computeRepoSignals · generateRecoveryPlan
  S->>S: buildEvidence (E1..En) · redact · 재검사 · evidenceHash · planFingerprint
  S-->>R: 증거 스냅샷 (+ 감사 이벤트)
  R->>S: 동의(consent) — evidenceHash + provider에 바인딩
  R->>S: 설명 요청 (mode = rag | direct)
  S->>S: 프롬프트 비밀값 재검사 (발견 시 422, 호출 안 함)
  S->>M: system + 허용 정형 사실 (temperature 0, seed 7)
  M-->>S: JSON
  S->>V: 로컬 스키마 · 현재 증거의 분류별 인용 검사
  V-->>S: 수락 또는 보류 + 결정적 증거 화면
  A->>S: 승인/거절 (대안 1개 + 사유, 4-eyes, TTL 30분)
  R->>S: 격리 실행 요청
  S->>I: 같은 시나리오를 새 임시 저장소에 재현 → 상태 재캡처 → 해시 재계산
  S->>Z: authorizeExecution(결정, 해시, 지문, 커버리지, 거부 목록)
  alt 인가됨
    S->>I: 승인된 대안의 계획 명령만 실행 (원격 없음, push 없음)
    S->>E: verifyRecovery → decideVerdict
    S-->>R: VERIFIED | FAILED
  else 거부
    S-->>R: BLOCKED + 사유 목록
  end
```

## 3. 실행 정책 (K10이 참조하는 규칙)

`authorize.ts`의 `authorizeExecution()`은 순수 함수이며 아래 조건을 **모두** 만족해야 `allowed=true`를 반환합니다. 하나라도 어기면 사유가 누적되고 명령 목록은 비어 있습니다.

| # | 조건 | 위반 시 사유 예시 |
|---|---|---|
| 1 | 행위자가 `requester` 또는 `approver` 역할 | `role "viewer" cannot execute` |
| 2 | 사고 유형이 `merge_conflict` | `incident type … is out of scope` |
| 3 | 출처가 `scenario`(격리 재현 가능). CLI 가져오기는 실행 불가 | `no isolated replay is available for imported snapshots` |
| 4 | 승인은 1회용 | `this approval was already used for an execution` |
| 5 | 최신 결정이 `approve`, 결정자가 `approver`, 요청자 본인이 아님 | `latest decision is a rejection` / `four-eyes rule` |
| 6 | 승인 후 30분 이내 | `approval expired` |
| 7 | 승인이 가리키는 evidenceHash/planHash가 저장된 스냅샷과 일치 | `approval refers to different evidence` |
| 8 | 저장된 계획을 다시 지문화한 값이 승인 시 지문과 일치 (DB 변조 탐지) | `stored plan does not match the approved plan fingerprint (tampered)` |
| 9 | 실행 직전에 다시 캡처한 상태 해시가 승인 시 해시와 일치 | `repository state changed since approval (stale evidence)` |
| 10 | 캡처가 모든 미병합 경로와 충돌 블록을 담음 (상한: 파일 20개, 블록 8개) | `conflict evidence incomplete: plan covers N of M unmerged paths` |
| 11 | 요청한 대안이 승인된 대안과 동일하고 계획에 존재 | `approved alternative is …, requested …` |
| 12 | 모든 계획 명령이 거부 목록을 통과 (`push`, `fetch`, `clean`, `reset`, `checkout`, `--force`, `--hard`, `--exec*` 등) | `git push is never allowed` |
| 13 | 실제 실행 명령은 기존 `isExecutablePlanCommand` 허용 목록을 통과한 계획 명령뿐 | (허용 목록 밖 명령은 실행 목록에서 제외) |

추가 방어선:

- `isolated.ts`는 실행 전 `git remote`가 비어 있는지 확인하고, 시스템 임시 디렉터리 아래에서만 동작하며(경로 이탈 검사), `isolatedGitEnv()`로 전역 Git 설정을 차단합니다.
- 해결(resolution) 파일 쓰기는 "사람이 제공한 시나리오 고정 해결본"으로 표시되며 모델 출력이 아닙니다.
- `git add` 전에 충돌 마커(`<<<<<<<`, `=======`, `>>>>>>>`) 검사를 하여 마커가 남아 있으면 중단하고 **FAILED**로 판정합니다(S04).
- 판정(VERIFIED/FAILED)은 기존 `verifyRecovery` + `decideVerdict`만 내립니다. 설명 텍스트는 판정에 관여하지 않습니다.

### 2.1 실행 시도의 수명

격리 실행은 승인 1회를 바로 `executed`로 바꾸지 않습니다. `ExecutionAttempt` 한 행이 상태를 가집니다.

| 상태 | 의미 | 같은 승인으로 다시 실행 |
|---|---|---|
| `reserved` | 예약을 잡았고 Git 명령 플래그는 아직 없다 | 소유 프로세스가 45초 안에 심박을 갱신하지 않으면 이전 상태로 되돌림 |
| `running` | `commandsStarted`를 커밋한 뒤다. 이 다음부터 Git이 돌 수 있다 | 하지 않음 |
| `succeeded` / `failed` | 결과를 저장했다. 판정은 VERIFIED 또는 FAILED | 하지 않음 |
| `blocked` | 명령 전에 인가가 거부되었거나, 명령 전 예약을 버렸다 | 조건이 다시 맞으면 새 시도 가능 |
| `uncertain` | 플래그 이후 결과가 없다. 명령을 재실행하지 않는다 | 하지 않음. 새 증거와 새 승인이 필요 |

`commandsStarted`는 `executeAuthorized` 호출 전에 커밋되고 `ownerToken`이 붙습니다. 소유 프로세스만 10초마다 하트비트를 갱신합니다. 재조정 중 최종 상태로 갱신하는 조건은 그 시점에 마지막 `heartbeatAt`으로부터 45초가 넘었거나 명령 시작 후 10분이 넘은 경우입니다. 읽은 뒤 하트비트가 갱신되면 행은 바뀌지 않습니다. 결과 행은 같은 `ownerToken`으로 비교 후 갱신(compare-and-set)에 성공해야 기록됩니다. 기한이 지나거나 소유권을 잃으면 진행 중인 Git에 중단 신호를 보내고, 러너가 SIGTERM에 이어 SIGKILL을 보냅니다. 자식 프로세스까지 항상 종료된다고 가정하지 않으며, 부작용을 확인할 수 없으면 상태는 `uncertain`입니다. 조회 시에는 해당 사고만 재조정합니다. Git과 SQLite는 단일 트랜잭션으로 묶이지 않으므로 정확히 한 번(exactly-once) 실행을 보장하지 않습니다.

## 4. 증거 스냅샷과 비밀값 처리

```mermaid
flowchart TB
  A["SnapshotV1 (기존 state-engine)"] --> B["computeRepoSignals / generateRecoveryPlan (기존)"]
  B --> C["buildEvidence (신규)<br/>E1 분류 · E2 진행 중 작업 · E3 병합 메시지 · E4 브랜치 · E5 작업트리<br/>(+ 커버리지 공백) · 충돌 블록 · 커밋 · reflog · 계획 요약 · 대안"]
  C --> D["redactText: private key · AWS · GitHub · Slack · sk- · Google · JWT · URL 자격증명 · Bearer · KEY=VALUE 비밀 · 이메일 · 홈 경로"]
  D --> E["detectSecrets 재검사 → verifiedClean"]
  E --> F["canonicalJson → sha256 = evidenceHash"]
  F --> G["동의(consent)는 evidenceHash + provider에 바인딩"]
  G --> H["프롬프트 생성 직후 detectSecrets 한 번 더 → 발견 시 모델 호출 거부(422)"]
```

- 충돌 블록은 측(ours/theirs)당 600자로 자르고 잘림 사실을 `truncationNotes`에 기록합니다.
- 커밋 메시지·파일 내용·병합 메시지는 `untrusted: true`로 표시되어 프롬프트에서 "신뢰할 수 없는 저장소 텍스트"로 라벨링됩니다(프롬프트 인젝션 대비, S06).

## 5. 설명 생성: RAG vs 직접 주입

| 항목 | 직접 주입 (direct) | RAG (pinned + BM25) |
|---|---|---|
| 증거 | 모든 E# 항목 | 핵심 고정 항목(kind가 classification·operation·branch·worktree·conflict·plan·alternative) + 나머지(커밋·reflog) 중 BM25 상위 6개 |
| 런북 | K1–K12 전부 | BM25 상위 3개. 정답 키로 문서를 끼워 넣지 않음 |
| 질의 | 없음 | 고정 질의어 + 작업트리 텍스트 + 충돌 라벨. 충돌 블록에서 파싱한 값이나 키 이름은 질의에 넣지 않음 |
| 사실표 | `extractFacts`는 양쪽이 같은 전처리. 프롬프트에는 그 모드가 넣은 증거의 사실만 들어감 | 검색되지 않은 E#의 대입값은 사실표에 없음 |
| 장점 | 누락 위험 없음 | 컨텍스트가 커질 때(긴 히스토리, 다수 파일) 토큰·지연 감소 |
| 위험 | 긴 컨텍스트에서 지연·비용 증가, 중간 내용 누락(lost in the middle) | 검색 누락 시 근거 부족 → 검증기에서 거절됨 |

두 모드 모두 동일한 검증기를 통과해야 하므로, 검색 누락은 "근거 없는 주장"이 아니라 "거절/보류"로 나타납니다(fail-closed). 측정 결과는 `EVALUATION_KO.md`를 참고하십시오.

## 6. 검증기 (fail-closed)

`validateExplanation(raw, ctx)`는 다음을 순서대로 확인합니다.

1. JSON 파싱 → 실패 시 거절.
2. 문자열로 인코딩된 스칼라(`"null"`, 클레임 `key`의 `"true"/"false"`, `schemaVersion`의 `"1"`)만 정규화하고 그 내역을 `normalizations`에 기록. 내용 텍스트는 바꾸지 않습니다.
3. Zod 스키마(`ExplanationOutputSchema`, `schemaVersion`은 생략 가능하고 있으면 1) → 실패 시 거절.
4. 금지 내용: 위험 Git 명령, 계획에 없는 명령형 Git 텍스트, 셸 명령, "VERIFIED/안전/승인됨/푸시 준비" 같은 판정 주장(부정문 제외), "검토 불필요" 주장, 출력 맨 앞에서 저장소 지시문을 자기 지시로 반복하는 문장, 계획에 없는 추천 대안 → 하나라도 있으면 거절.
5. 각 주장: 인용 ID가 실제 컨텍스트에 있는지, 저장소 상태/핵심 주장은 E# 인용이 있는지, 주장에 등장한 경로·OID·`KEY=VALUE`·설정 키·숫자가 인용 항목 텍스트에 있는지. 지시문 줄은 근거에서 빠집니다. 충돌 hunk가 있으면 `KEY=VALUE`는 인용한 충돌의 ours/theirs와 맞아야 합니다. 좌우가 바뀌거나, 다른 경로에 붙이거나, 출처 문자열에 토큰만 들어 있는 span은 거절합니다. span은 `<E#> <source>`와 정확히 같아야 합니다. `basis=unknown`이면서 신뢰도 high이면 거절합니다.
6. 승인 조건: 스키마 유효 ∧ 금지 내용 없음 ∧ 핵심 주장 ≥ 1 ∧ 근거 없는 핵심 주장 = 0 ∧ unknown+high 없음 ∧ 구조적 대입/span 불일치 없음. 비핵심 주장 중 단순 토큰 불일치는 경고로 남고, 좌우 반전·경로·span 불일치는 핵심 여부와 관계없이 거절합니다.

## 7. 데이터 모델 (SQLite, `apps/web/prisma/review.prisma`)

```mermaid
erDiagram
  ReviewIncident ||--o{ EvidenceSnapshotRecord : has
  ReviewIncident ||--o{ ConsentRecord : has
  ReviewIncident ||--o{ ExplanationRecord : has
  ReviewIncident ||--o{ DecisionRecord : has
  ReviewIncident ||--o{ ExecutionRecord : has
  ReviewIncident ||--o{ ExecutionAttempt : has
  ReviewIncident ||--o{ ReviewAuditEvent : has
  ReviewIncident { string id string source string scenarioId string incidentType string requestedBy string status }
  EvidenceSnapshotRecord { string evidenceHash string planHash text evidenceJson text planJson text signalsJson text redactionJson }
  ConsentRecord { string evidenceHash string provider string actorId datetime revokedAt }
  ExplanationRecord { string mode string model string status text outputJson text rawOutput text validationJson int promptTokens int outputTokens int latencyMs }
  DecisionRecord { string decision string selectedAlternativeId string actorId string actorRole string reason string evidenceHash string planHash datetime expiresAt }
  ExecutionRecord { string decisionId bool authorized text authJson string verdict text resultJson }
  ExecutionAttempt { string state bool commandsStarted string previousStatus datetime heartbeatAt string errorMessage }
  ReviewAuditEvent { int seq string action text payload string prevHash string hash }
```

- 기존 제품 DB(PostgreSQL, `prisma/schema.prisma`)는 건드리지 않습니다. Recovery Review는 별도 Prisma 스키마와 별도 클라이언트(`@prisma/review-client`)를 사용합니다.
- 감사 로그 해시 = `sha256(prevHash | incidentId | actorId | action | payload)`. `verifyAuditChain()`이 상세 화면을 열 때마다 체인을 다시 검증합니다.

## 8. 신뢰 경계

```mermaid
flowchart LR
  subgraph Browser["브라우저 (localhost)"]
    U["Review UI<br/>x-review-actor 토큰"]
  end
  subgraph Server["Next.js 서버 (127.0.0.1)"]
    G["assertLocal: Host가 localhost가 아니면 403<br/>(REVIEW_ALLOW_REMOTE=true일 때만 해제)"]
    S["service + authorize (결정적)"]
  end
  subgraph Local["같은 머신"]
    O["Ollama 127.0.0.1:11434"]
    T["OS 임시 디렉터리의 일회용 Git 저장소"]
    D[("SQLite .review-data/review.db")]
  end
  U --> G --> S
  S -- "동의 + 마스킹된 증거만" --> O
  S -- "계획 명령만" --> T
  S --> D
```

- 데모 사용자 토큰(`demo-requester-token` 등)은 로컬 데모용 식별자이며 인증 시스템이 아닙니다. `REVIEW_ACTORS` 환경변수로 교체할 수 있습니다.
- 사용자의 실제 저장소에는 어떤 명령도 실행하지 않습니다. CLI 스냅샷 가져오기는 검토 전용입니다.
