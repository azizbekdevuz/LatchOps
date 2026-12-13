# Phase 4A — 도메인 및 마이그레이션 설계

[English](./PHASE_4A_DESIGN.en.md)

> **상태:** Phase 4A는 설계만 다룬다. 이 단계에서는 프로덕션 코드, Prisma 스키마, 데이터베이스를 변경하지 않는다.
> **개정:** 4A 설계 수정 2차(최종 집중 검토). `reports/PHASE_4A_REPORT.md` §16 참고.
> **승인 조건:** Phase 4B 구현을 시작하려면 사용자의 명시적인 승인이 필요하다.

---

## 1. 목적

Phase 4에서는 LatchOps를 단일 사용자·세션 프로토타입에서 **보안이 적용된 멀티테넌트 SaaS 도메인**으로 전환한다. 다음 결정론적 분석 흐름은 그대로 유지한다.

```text
CLI / Web ingest
  → @latchops/state-engine (SnapshotV1 → RepoSignalsV1)
  → @latchops/recovery-engine (RecoveryPlanV1)
  → deterministic verification
```

Phase 4A에서는 목표 도메인 모델, 권한 모델, 마이그레이션 전략, 4B–4E 단계별 파일 변경 계획을 정의한다. 구현은 후속 단계에서 진행한다.

---

## 2. 현재 상태(Phase 3 기준)

### 2.1 데이터 저장

| 모델 | 현재 역할 |
|---|---|
| `GitSession` | 인시던트의 기본 집합체. `userId`는 선택 사항이며, `repoRootHash`는 절대 경로의 SHA-256 해시 16자다. |
| `Snapshot` | `snapshotJson` (`SnapshotV1`) |
| `Analysis` | 기준 필드 `signalsJson`, `planJson`, `risk`, `engineVersion` 및 레거시 `issueType` |
| `ConflictFile` / `ConflictHunk` | 충돌 UI용 관계형 데이터(스냅샷 JSON에도 있음) |
| `PlanStep` | **사실상 미사용.** 쓰기가 없으며 UI는 `planJson`을 읽는다. |
| `Trace` | 결정론적 파이프라인 단계와 검증 결과를 `outputJson`에 저장 |
| `Event` | **미사용** |

### 2.2 권한 검사

- 임시 검사: `authz-core.ts`의 `decideSessionAccess`에서 사용자가 `GitSession.userId`에 해당하는 세션 소유자인지 확인한다.
- 보호된 경로에서 익명 세션(`userId: null`)은 **404**를 반환한다.
- `POST /api/snapshots/ingest`와 `POST /api/sessions`는 **익명 쓰기**를 허용한다(S-6 미해결 사항).

### 2.3 스키마 도구

- `prisma db push`만 사용하며 `prisma/migrations/` 디렉터리는 없다.
- 수동 DDL 기록: `apps/web/prisma/manual-migrations/20260725_phase3_canonical_fields.sql`.

### 2.4 테스트

- 테스트 143개가 통과한다. 웹 DB 통합 테스트는 **없으며**, 순수 로직을 검증하는 `core.test.ts`만 있다.

---

## 3. 아키텍처 원칙(필수)

### 3.1 관계형 데이터와 JSON의 구분

| 관계형 데이터 | Zod로 검증한 JSON(변경 불가 산출물) |
|---|---|
| 사용자, 조직, 멤버십 | `SnapshotV1` |
| 저장소 식별 메타데이터 | `RepoSignalsV1` |
| 인시던트 수명 주기 및 비정규화 인덱스 | `RecoveryPlanV1` |
| 계획 버전 헤더 | `VerificationResultV1` |
| 검증 실행 메타데이터 | |
| 감사 이벤트 헤더 | |
| CLI 자격 증명 메타데이터 | |

Phase 4에서는 계획 단계, 명령, 경고, 사전 조건, 대안, 실행 취소 전략, 시그널의 판단 근거를 관계형 행으로 **정규화하지 않는다.**

### 3.2 보안

- 테넌트 소유 데이터를 조회하거나 변경하는 모든 쿼리에는 인증 컨텍스트의 `organizationId`를 **반드시** 넣는다. 요청 본문에서는 가져오지 않는다.
- 다른 테넌트의 리소스에 접근하면 **404**를 반환한다(리소스의 존재 여부를 드러내지 않는다).
- 같은 테넌트라도 역할에 필요한 권한이 없으면 **403**을 반환한다.
- 인증되지 않은 요청에는 **401**을 반환한다.
- 보관 처리된 조직의 모든 쓰기 요청에는 **403**(`ORG_ARCHIVED`)을 반환한다.
- CLI 토큰은 `lops_live_<16-char-token-id>.<43-char-secret>` 형식(`.` 구분자)을 사용한다. 평문은 한 번만 표시하고 HMAC 해시를 저장하며 `tokenId`로 직접 조회한다.
- `LATCHOPS_TOKEN_PEPPER`는 **프로덕션 필수 항목**이다. 없으면 애플리케이션을 시작하지 않는다.
- 프로덕션에서는 기본적으로 **익명 수집을 거부한다**(`LATCHOPS_ALLOW_ANONYMOUS_INGEST=false`).
- 필수 감사 이벤트는 해당 변경과 **같은 트랜잭션**에서 기록한다. 텔레메트리 감사는 가능한 경우에만 기록한다.

### 3.3 마이그레이션

확장 → 백필(기존 데이터 채우기) → 전환 → 정리. **Phase 4에서는 레거시 테이블을 삭제하지 않는다.**

Phase 4B부터는 **커밋된 Prisma 마이그레이션만** 사용한다(`prisma migrate`). `db push`는 개발 환경 전용이다.

---

## 4. 목표 도메인 모델

### 4.1 열거형

```prisma
enum OrganizationStatus {
  active
  archived
}

enum MembershipRole {
  owner
  admin
  member
  viewer
}

enum IncidentStatus {
  detected
  triaged
  plan_ready
  recovery_in_progress
  verification_pending
  resolved
  dismissed
}

enum IncidentSource {
  cli
  web_import
  legacy_migration
}

enum SnapshotKind {
  capture
  verification
}

enum AuditActorType {
  user
  system
  cli
}
```

### 4.2 Organization

```prisma
model Organization {
  id        String             @id @default(cuid())
  slug      String             @unique
  name      String
  status    OrganizationStatus @default(active)
  kind      String             @default("team") // "personal" | "team"
  createdAt DateTime           @default(now())
  updatedAt DateTime           @updatedAt
  archivedAt DateTime?

  // Database-enforced one-personal-org-per-user invariant.
  // Set only when kind = "personal". NULL for team orgs.
  personalOwnerUserId String? @unique

  personalOwner User? @relation("PersonalOrganization", fields: [personalOwnerUserId], references: [id], onDelete: SetNull)

  memberships    Membership[]
  repositories   Repository[]
  incidents      Incident[]
  cliCredentials CliCredential[]
  auditEvents    AuditEvent[]

  @@index([status])
  @@index([kind])
}
```

**항상 지켜야 할 조건:**
- `slug`는 URL에서 안전하게 쓸 수 있어야 하며 전체 시스템에서 고유해야 한다.
- **사용자당 개인 조직은 정확히 하나**다. 애플리케이션에만 의존하지 않고 데이터베이스의 `personalOwnerUserId @unique`로 보장한다.
- `kind = "personal"`이면 `personalOwnerUserId`에 값이 있어야 하고, `kind = "team"`이면 `personalOwnerUserId`가 null이어야 한다.
- 보관 처리된 조직은 일반 쓰기를 거부한다(서비스 계층의 `assertOrgWritable`).

**동시에 들어온 개인 조직 생성 요청 처리(`ensurePersonalOrganization`):**

```typescript
// Inside a transaction with SERIALIZABLE or advisory lock per userId:
// 1. SELECT Organization WHERE personalOwnerUserId = userId
// 2. If found → return
// 3. Else INSERT Organization { kind: "personal", personalOwnerUserId: userId, slug: "personal-{userId}", ... }
//    + INSERT Membership { role: owner }
// 4. On unique violation (personalOwnerUserId) → retry step 1 (another request won the race)
```

트랜잭션 안에서 `pg_advisory_xact_lock(hashtext('personal_org:' || userId))`를 사용해 같은 사용자의 첫 로그인과 백필 요청이 동시에 들어와도 순서대로 처리한다.

### 4.3 Membership

```prisma
model Membership {
  id             String         @id @default(cuid())
  organizationId String
  userId         String
  role           MembershipRole @default(member)
  createdAt      DateTime       @default(now())
  updatedAt      DateTime       @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user         User         @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([organizationId, userId])
  @@index([userId])
}
```

**항상 지켜야 할 조건(단일 소유자 모델 채택):**
- 각 사용자는 조직마다 멤버십을 하나만 가질 수 있다.
- **조직당 활성 `owner`는 정확히 한 명**이다(아래 부분 고유 인덱스 참고). 최소 한 명이 아니라 반드시 한 명이다.
- 유일한 소유자는 먼저 **`transferOwnership`**을 실행하지 않으면 탈퇴하거나, 멤버에서 제거되거나, 하위 역할로 변경될 수 없다.
- **`transferOwnership(orgId, fromUserId, toUserId)`**만 `owner`를 바꿀 수 있다. 다음 작업을 하나의 트랜잭션에서 원자적으로 실행한다.
  1. `fromUserId`가 현재 유일한 소유자인지 확인한다.
  2. `UPDATE Membership SET role = 'admin' WHERE organizationId = ? AND userId = fromUserId AND role = 'owner'`
  3. `UPDATE Membership SET role = 'owner' WHERE organizationId = ? AND userId = toUserId` (대상은 이미 조직의 멤버여야 한다.)
  4. 필수 감사 이벤트인 `AuditEvent`(`membership.ownership_transferred`)를 기록한다. 기록에 실패하면 2–3단계를 롤백한다.
- 동시에 `transferOwnership`을 시도하면 소유자 행에 낙관적 동시성 검사를 적용하며 두 번째 시도에는 `409 CONFLICT`를 반환한다.
- **보관 처리된 조직:** 소유권을 이전할 수 없다(`403 ORG_ARCHIVED`). 읽기는 계속 허용한다.
- **사용자 삭제:** Membership의 `onDelete`는 Cascade다. 유일한 소유자는 소유권을 이전하기 전에는 계정을 삭제할 수 없다. 어느 조직에서든 `Membership.role = 'owner'`이면 애플리케이션이 계정 삭제를 막는다.

**PostgreSQL 부분 고유 인덱스(마이그레이션에 SQL을 직접 작성):**

```sql
CREATE UNIQUE INDEX "Membership_one_owner_per_org"
  ON "Membership" ("organizationId")
  WHERE role = 'owner';
```

Prisma 스키마 DSL에서는 부분 고유 인덱스를 선언할 수 없으므로 함께 제공하는 `migration.sql`에 직접 추가한다. `prisma migrate deploy` 및 일회용 Postgres 테스트 데이터베이스와 호환되는 것을 확인했다(§4.13 참고).

### 4.4 Repository

```prisma
model Repository {
  id             String   @id @default(cuid())
  organizationId String
  fingerprint    String   // sha256 hex, see §6
  displayName    String
  primaryRemote  String?  // normalized, credential-free
  rootCommitOid  String?  // 40-char SHA, nullable
  missingRemote  Boolean  @default(false)
  platform       String?  // win32 | darwin | linux
  lastSeenAt     DateTime @default(now())
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  archivedAt     DateTime?

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  incidents      Incident[]

  @@unique([organizationId, fingerprint])
  @@unique([id, organizationId])  // composite parent for tenant-consistent Incident FK
  @@index([organizationId])
}
```

**항상 지켜야 할 조건:**
- 핑거프린트는 조직 내에서만 고유하다(전체 시스템 기준이 아님).
- 로컬 절대 경로는 **절대** 저장하지 않으며 핑거프린트에도 사용하지 않는다.
- CLI는 저장소를 임의의 조직에 연결할 수 없다. 조직은 토큰으로만 결정한다.

### 4.5 Incident

`GitSession`을 대신하는 기본 집합체다.

```prisma
model Incident {
  id             String         @id @default(cuid())
  organizationId String
  repositoryId   String
  createdById    String?
  title          String?
  status         IncidentStatus @default(detected)
  source         IncidentSource @default(cli)

  // Denormalized indexes (from latest signals/plan)
  incidentType  String   // RepoStateV1
  risk          String?  // RiskLevelV1
  summary       String?  @db.Text
  engineVersion String?

  // Lifecycle timestamps
  detectedAt   DateTime  @default(now())
  triagedAt    DateTime?
  resolvedAt   DateTime?
  dismissedAt  DateTime?

  // Migration bridge
  legacyGitSessionId String? @unique

  // Optimistic concurrency for lifecycle transitions
  version Int @default(0)

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  organization     Organization         @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  repository       Repository           @relation(fields: [repositoryId, organizationId], references: [id, organizationId], onDelete: Restrict)
  createdBy        User?                @relation(fields: [createdById], references: [id], onDelete: SetNull)
  snapshots        Snapshot[]
  recoveryPlans    RecoveryPlanRecord[]
  verificationRuns VerificationRun[]
  auditEvents      AuditEvent[]
  idempotencyRecords IdempotencyRecord[]

  @@unique([id, organizationId])  // composite parent for tenant-consistent child FKs
  @@index([organizationId, status])
  @@index([organizationId, createdAt])
  @@index([repositoryId])
  @@index([incidentType])
  @@index([legacyGitSessionId])
}
```

**ID 전략:** 새 `Incident.id`(cuid)를 사용한다. 마이그레이션 중에는 `legacyGitSessionId`로 기존 URL을 유지한다. `/incident/[id]`는 먼저 인시던트를 찾고, 없으면 레거시 세션 연결을 따라 조회한다.

### 4.6 Snapshot(기존 테이블 확장 및 이중 부모 전환)

기존 `Snapshot` 테이블을 교체하지 않고 **확장**한다. 별도의 `IncidentSnapshot` 테이블이나 `incidentSnapshotId` 연결 열은 추가하지 않는다.

```prisma
model Snapshot {
  id        String   @id @default(cuid())
  createdAt DateTime @default(now())

  // Dual-parent transition: at least one must be non-null at all times.
  // Both may be set temporarily during expand/backfill/switch.
  gitSessionId String?  // legacy parent (nullable after contract)
  incidentId   String?  // new parent (nullable before backfill)

  kind         SnapshotKind @default(capture)
  snapshotJson Json
  truncated    Boolean      @default(false)
  sequence     Int          @default(1)

  gitSession GitSession? @relation(fields: [gitSessionId], references: [id], onDelete: SetNull)
  incident   Incident?   @relation(fields: [incidentId], references: [id], onDelete: Cascade)

  analysis         Analysis?
  recoveryPlans    RecoveryPlanRecord[] @relation("PlanSourceSnapshot")
  verificationRuns VerificationRun[]
  traces           Trace[]

  @@unique([id, incidentId])  // composite parent for tenant-consistent plan/verify FKs (incidentId NOT NULL required)
  @@index([gitSessionId])
  @@index([incidentId, createdAt])
  @@index([incidentId, sequence])
}
```

**부모 삭제 시 동작(기준 모델과 레거시 모델):**

| 관계 | 기준 모델 | `onDelete` | 이유 |
|---|---|---|---|
| `Snapshot.gitSession` | `Incident` | **SetNull** | 레거시 `GitSession`을 삭제해도 기준 스냅샷 행은 삭제하지 않는다. |
| `Snapshot.incident` | `Incident` | **Cascade** | 인시던트를 삭제하면 기준 스냅샷도 삭제한다. |
| `Analysis.gitSession` | `RecoveryPlanRecord` | **SetNull** | 레거시 세션을 삭제해도 기준 계획은 삭제하지 않는다. |
| `Analysis.incident` | `RecoveryPlanRecord` | **Cascade** | 인시던트를 삭제하면 레거시 분석 행도 삭제한다. |
| `Analysis.recoveryPlanRecord` | `RecoveryPlanRecord` | **SetNull** | 레거시 분석을 삭제해도 기준 계획은 삭제하지 않는다. |
| `Trace.gitSession` | `AuditEvent` | **SetNull** | 레거시 세션을 삭제해도 감사 이벤트에 연결된 추적 기록은 삭제하지 않는다. |
| `Trace.incident` | `AuditEvent` | **SetNull** | 인시던트 삭제는 `AuditEvent`를 통해 연쇄 적용되며, 레거시 추적 기록은 부모 없이 안전하게 남는다. |
| `Trace.auditEvent` | `AuditEvent` | **SetNull** | 레거시 추적 기록을 삭제해도 기준 감사 기록은 삭제하지 않는다. |
| `GitSession.incident` | `Incident` | **SetNull** | 인시던트를 삭제해도 레거시 세션 행은 삭제하지 않는다. |
| `RecoveryPlanRecord.legacyAnalysis` | `RecoveryPlanRecord` | **SetNull** | 레거시 분석을 삭제해도 기준 계획은 삭제하지 않는다. |

**규칙:** 레거시 부모를 삭제하더라도 Phase 4의 기준 데이터(`Incident`, `RecoveryPlanRecord`, `AuditEvent`, `VerificationRun`)는 **절대로** 연쇄 삭제하지 않는다.

**단계별 null 허용 여부:**

| 세부 단계 | `gitSessionId` | `incidentId` | CHECK 제약 |
|---|---|---|---|
| 4B 확장 | NOT NULL(기존 행) | NULL 허용, 아직 FK를 적용하지 않음* | 없음 |
| 4B 확장(DDL) | null을 허용하는 열 추가 | null을 허용하는 열 추가 | 이후 단계에서 적용 |
| 4D 백필 | 값 있음(레거시 행) | 값 채움 | `gitSessionId IS NOT NULL OR incidentId IS NOT NULL` |
| 4D 전환 | 두 열에 모두 값이 있어도 됨 | 새로 쓸 때 필수 | 동일 |
| 정리(Phase 4 이후) | NULL | 새 행은 NOT NULL | `incidentId` 필수 |

\*`Incident`를 참조하는 외래 키는 `Incident` 테이블을 만든 뒤에만 추가한다. 백필을 마치기 전에는 데이터가 들어 있는 레거시 테이블에 NOT NULL 제약이나 필수 FK 제약을 추가하지 않는다.

**쓰기 동작:**

| 단계 | 새 스냅샷 쓰기 |
|---|---|
| 4B(이중 쓰기 플래그가 켜진 경우) | `gitSessionId`와 `incidentId`를 **한 트랜잭션**에서 모두 설정 |
| 4D 전환 | `incidentId`는 필수, `gitSessionId`는 선택 사항(연결용) |
| 정리 | `incidentId`만 설정 |

**백필:** 각 레거시 `Snapshot`의 `incidentId`를 부모의 연결 열인 `GitSession.incidentId` 값으로 채운다. 행의 식별자는 그대로 유지한다(동일한 `Snapshot.id`).

**데이터 대조:** 전환 전에 소유자가 있는 세션의 `COUNT(Snapshot WHERE gitSessionId IS NOT NULL AND incidentId IS NULL)`가 0인지 확인한다.

### 4.7 RecoveryPlanRecord(새 테이블, Analysis도 함께 확장)

`RecoveryPlanRecord`는 새 인시던트의 기준 계획 저장소다. 레거시 `Analysis`는 `Snapshot`과 같은 이중 부모 구조를 사용하며, 연결 열을 추가해 **기존 테이블을 확장**한다.

**레거시 `Analysis` 변경:**

```prisma
model Analysis {
  // ... existing Phase 3 fields unchanged ...

  gitSessionId String?  // was NOT NULL; made nullable at contract
  incidentId   String?  // new; nullable until backfill

  recoveryPlanRecordId String? @unique  // bridge to RecoveryPlanRecord after backfill

  gitSession GitSession? @relation(..., onDelete: SetNull)
  incident   Incident?   @relation(..., onDelete: Cascade)
  recoveryPlanRecord RecoveryPlanRecord? @relation(..., onDelete: SetNull)
}
```

**새 `RecoveryPlanRecord`:**

```prisma
model RecoveryPlanRecord {
  id               String  @id @default(cuid())
  incidentId       String
  sourceSnapshotId String
  version          Int
  isCurrent        Boolean @default(true)

  signalsJson   Json
  planJson      Json
  incidentType  String
  summary       String? @db.Text
  risk          String
  engineVersion String
  incomplete    Boolean @default(false)

  generatedAt DateTime @default(now())
  createdAt   DateTime @default(now())

  legacyAnalysisId String? @unique  // maps Analysis.id after backfill

  incident       Incident  @relation(fields: [incidentId, organizationId], references: [id, organizationId], onDelete: Cascade)
  sourceSnapshot Snapshot  @relation("PlanSourceSnapshot", fields: [sourceSnapshotId, incidentId], references: [id, incidentId], onDelete: Cascade)
  verificationRuns VerificationRun[]
  legacyAnalysis   Analysis? @relation(fields: [legacyAnalysisId], references: [id], onDelete: SetNull)

  organizationId String  // denormalized for composite FK (matches Incident.organizationId)

  @@unique([incidentId, version])
  @@unique([id, incidentId])  // composite parent for VerificationRun FK
  @@index([incidentId, isCurrent])
}
```

**항상 지켜야 할 조건:**
- 인시던트당 `isCurrent = true`인 행은 최대 하나다(부분 고유 인덱스).
- 이전 계획은 변경할 수 없다(`planJson`과 `signalsJson`에 UPDATE를 하지 않는다).
- 계획을 다시 생성할 때 기존 행에 `isCurrent = false`를 설정하고 `version + 1`인 새 행을 삽입한다.

```sql
CREATE UNIQUE INDEX "RecoveryPlanRecord_one_current_per_incident"
  ON "RecoveryPlanRecord" ("incidentId")
  WHERE "isCurrent" = true;
```

### 4.8 VerificationRun

```prisma
model VerificationRun {
  id                    String @id @default(cuid())
  incidentId            String
  organizationId        String  // denormalized for composite FKs
  recoveryPlanRecordId  String
  afterSnapshotId       String
  selectedAlternativeId String?
  status                String // VerificationStatusV1
  resultJson            Json   // VerificationResultV1
  durationMs            Int?
  createdAt             DateTime @default(now())

  incident           Incident           @relation(fields: [incidentId, organizationId], references: [id, organizationId], onDelete: Cascade)
  recoveryPlanRecord RecoveryPlanRecord @relation(fields: [recoveryPlanRecordId, incidentId], references: [id, incidentId], onDelete: Cascade)
  afterSnapshot      Snapshot           @relation(fields: [afterSnapshotId, incidentId], references: [id, incidentId], onDelete: Cascade)

  @@index([incidentId, createdAt])
  @@index([recoveryPlanRecordId])
}
```

### 4.9 AuditEvent

감사 기록은 두 종류로 나뉜다.

| 종류 | 기록 시점 | 트랜잭션 | 실패 시 |
|---|---|---|---|
| **필수 감사** | 보안 관련 변경(아래 목록 참고) | 변경과 같은 DB 트랜잭션 | **변경을 롤백한다.** |
| **텔레메트리** | 파이프라인 소요 시간, 보안과 무관한 진단 | 별도 처리, 가능한 경우에만 기록 | 오류를 로그에 남기며 롤백하지 않는다. |

**필수 감사 작업(같은 트랜잭션에서 기록):**
- `membership.ownership_transferred`
- `membership.role_changed` / `membership.removed`
- `organization.archived`
- `incident.status_changed`(수명 주기 전이)
- `recovery_plan.regenerated`
- `cli_credential.created` / `cli_credential.revoked`
- `incident.ingested`(보안 경계)

**텔레메트리 작업(가능한 경우에만 기록):** `pipeline.stage_completed`, 디바운스를 적용한 `cli_credential.used`.

```prisma
model AuditEvent {
  id             String         @id @default(cuid())
  organizationId String?
  incidentId     String?
  actorUserId    String?
  actorType      AuditActorType @default(system)
  action         String
  tier           String         @default("authoritative") // "authoritative" | "telemetry"
  payload        Json?
  // IP addresses omitted from Phase 4 (privacy/retention). Revisit in Phase 11 if needed.
  userAgent      String?        @db.Text
  createdAt      DateTime       @default(now())

  legacyTraceId String? @unique

  organization Organization? @relation(fields: [organizationId], references: [id], onDelete: SetNull)
  incident     Incident?     @relation(fields: [incidentId], references: [id], onDelete: SetNull)
  actor        User?         @relation(fields: [actorUserId], references: [id], onDelete: SetNull)

  @@index([organizationId, createdAt])
  @@index([incidentId, createdAt])
  @@index([action])
}
```

**레거시 `Trace` 변경(`Snapshot`과 같은 이중 부모 구조):**

```prisma
model Trace {
  // ... existing fields ...
  gitSessionId String?  // legacy; nullable at contract
  incidentId   String?  // new; nullable until backfill
  auditEventId String?  @unique  // bridge to AuditEvent after backfill

  gitSession GitSession? @relation(..., onDelete: SetNull)
  incident   Incident?   @relation(..., onDelete: SetNull)
  auditEvent AuditEvent? @relation(..., onDelete: SetNull)
}
```

애플리케이션 코드는 새 행만 추가한다(`AuditEvent` 행에 UPDATE/DELETE를 하지 않는다).

### 4.10 CliCredential

```prisma
model CliCredential {
  id             String    @id @default(cuid())
  organizationId String
  createdById    String?
  name           String
  tokenId        String    @unique  // dedicated lookup key (≥96 bits entropy)
  tokenHash      String    // HMAC-SHA256 hex of the COMPLETE token string
  scopes         String[]  @default(["ingest:write"])
  lastUsedAt     DateTime?
  expiresAt      DateTime?
  revokedAt      DateTime?
  createdAt      DateTime  @default(now())

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  createdBy      User?        @relation(fields: [createdById], references: [id], onDelete: SetNull)

  @@index([organizationId])
}
```

사용자 삭제 시 `createdBy`에는 `SetNull`을 적용해 감사용 자격 증명 행을 보존한다. `createdById`가 null이 되어도 자격 증명을 폐기할 수 있다.

### 4.11 IdempotencyRecord(CLI 수집)

```prisma
model IdempotencyRecord {
  id             String   @id @default(cuid())
  organizationId String
  key            String
  requestHash    String
  incidentId     String
  createdAt      DateTime @default(now())
  expiresAt      DateTime

  incident Incident @relation(fields: [incidentId, organizationId], references: [id, organizationId], onDelete: Cascade)

  @@unique([organizationId, key])
  @@index([expiresAt])
  @@index([incidentId])
}
```

### 4.12 레거시 테이블(삭제하지 않고 유지)

`GitSession`, `Analysis`, `ConflictFile`, `ConflictHunk`, `PlanStep`, `Trace`, `Event`는 Phase 4까지 유지한다.

**`GitSession` 연결:**

```prisma
model GitSession {
  // ... existing fields ...
  incidentId String? @unique  // bridge to Incident after backfill
  incident   Incident? @relation(fields: [incidentId], references: [id], onDelete: SetNull)
}
```

`PlanStep`에는 이중 쓰기를 하지 않는다. `ConflictFile`은 읽기 전용으로만 남기고 사용 중단 대상으로 둔다. UI는 `snapshotJson`과 `planJson`을 읽는다.

### 4.13 마이그레이션 연결 모델(일관된 이중 부모 구조)

레거시 모델과 새 모델을 잇는 모든 연결에 같은 규칙을 적용한다.

| 테이블 | 레거시 부모 열 | 새 부모 열 | 행 식별자 연결 | 새 모델 쪽 테이블 |
|---|---|---|---|---|
| `GitSession` | — | `incidentId` → `Incident` | `Incident.legacyGitSessionId` | `Incident`(새 행) |
| `Snapshot` | `gitSessionId`(정리 단계에서 null 허용) | `incidentId`(백필까지 null 허용) | 동일한 `Snapshot.id` | 해당 없음(기존 테이블 확장) |
| `Analysis` | `gitSessionId` | `incidentId` | `recoveryPlanRecordId` → `RecoveryPlanRecord` | `RecoveryPlanRecord`(새 행) |
| `Trace` | `gitSessionId` | `incidentId` | `auditEventId` → `AuditEvent` | `AuditEvent`(새 행) |

**규칙:**
1. 백필 전에는 데이터가 들어 있는 테이블의 새 열에 NOT NULL 제약을 추가하지 않는다.
2. 새 테이블을 참조하는 외래 키는 확장 마이그레이션에서 추가하되, 해당 열은 계속 null을 허용한다.
3. 백필 검증에서 부모가 없는 행이 0개임을 확인한 뒤에만 CHECK `gitSessionId IS NOT NULL OR incidentId IS NOT NULL`을 추가한다.
4. 이중 쓰기가 활성화되면 **하나의 데이터베이스 트랜잭션**에서 부모 열 **둘 다** 설정한다.
5. 부분 고유 인덱스는 Prisma DSL이 아니라 함께 제공하는 `migration.sql`에 선언한다. CI에서 일회용 Postgres에 `prisma migrate deploy`를 실행하고, 통합 테스트는 `pg_indexes`를 조회해 인덱스가 있는지 확인한다.

**정리 조건(Phase 4 이후):** 애플리케이션이 새 데이터를 쓸 때는 `incidentId`만 필수이며 `gitSessionId`는 더 이상 쓰지 않는다. 레거시 열은 테이블을 삭제할 때까지(Phase 7 이후) 읽기 시 대체 경로로 남겨 둔다.

### 4.14 테넌트 일관성 제약

데이터베이스 수준에서 다른 테넌트에 대한 참조를 막는다. 복합 외래 키에는 자식 행에 비정규화해 둔 `organizationId` 또는 `incidentId`를 사용한다.

| 관계 | 제약 | 적용 가능한 단계 |
|---|---|---|
| `Incident` → `Repository` | `FK (repositoryId, organizationId) → Repository(id, organizationId)` | **4B 확장**(새 행의 두 열 모두 NOT NULL) |
| `IdempotencyRecord` → `Incident` | `FK (incidentId, organizationId) → Incident(id, organizationId)` | **4C**(테이블을 만들 때 제약도 추가) |
| `RecoveryPlanRecord` → `Incident` | `FK (incidentId, organizationId) → Incident(id, organizationId)` | **4B 확장** |
| `RecoveryPlanRecord` → `Snapshot` | `FK (sourceSnapshotId, incidentId) → Snapshot(id, incidentId)` | **4D 전환**(소유자가 있는 모든 행에서 `Snapshot.incidentId`는 NOT NULL) |
| `VerificationRun` → `Incident` | `FK (incidentId, organizationId) → Incident(id, organizationId)` | **4B 확장** |
| `VerificationRun` → `RecoveryPlanRecord` | `FK (recoveryPlanRecordId, incidentId) → RecoveryPlanRecord(id, incidentId)` | **4B 확장** |
| `VerificationRun` → `Snapshot` | `FK (afterSnapshotId, incidentId) → Snapshot(id, incidentId)` | **4D 전환** |

**null을 허용하는 전환 기간(4B 확장 → 4D 백필):**

| 항상 지켜야 할 조건 | 보장 방식 | 데이터 대조 |
|---|---|---|
| `RecoveryPlanRecord.sourceSnapshot.incidentId = RecoveryPlanRecord.incidentId` | `persistPlan` 또는 수집 시 서비스 트랜잭션에서 검사 | `SELECT COUNT(*) FROM RecoveryPlanRecord r JOIN Snapshot s ON r.sourceSnapshotId = s.id WHERE s.incidentId IS DISTINCT FROM r.incidentId` = 0 |
| 수집 과정에서 `Snapshot.incidentId`를 설정 | 이중 쓰기 트랜잭션 | §4.6의 데이터 대조 참고 |
| `IdempotencyRecord.organizationId = Incident.organizationId` | 4C에서 복합 FK 적용 | 해당 없음(생성 시 제약 적용) |

**서비스 규칙:** `repositoryId`, `sourceSnapshotId`, `afterSnapshotId`를 설정하는 모든 변경은 커밋 전에 같은 트랜잭션 안에서 테넌트 일관성을 확인해야 한다. 라우트에서만 검사하는 것으로는 부족하다.

**복합 FK가 참조하는 부모에 필요한 고유 인덱스:**

```prisma
Repository  @@unique([id, organizationId])
Incident    @@unique([id, organizationId])
Snapshot    @@unique([id, incidentId])           // after incidentId NOT NULL
RecoveryPlanRecord @@unique([id, incidentId])
```

---

## 5. CLI 인증 설계

### 5.1 결정: 조직 범위로 제한한 Bearer 토큰

| 선택지 | 결정 |
|---|---|
| **조직 Bearer 토큰** | ✅ **채택** — 보안을 충족하는 가장 간단한 방식이다. 환경 변수 하나만 필요하고 토큰을 교체할 수 있다. |
| OAuth 기기 인증 흐름 | ❌ 보류 — Phase 4의 CLI `send`에 적용하기에는 복잡하다. |
| 요청 본문에 클레임 토큰 포함 | ❌ 서버 비밀값이 없으면 위조할 수 있다. |
| CLI에서 사용자 세션 JWT 사용 | ❌ 브라우저 쿠키를 이용한 인증 흐름이 없다. |

### 5.2 토큰 형식

```text
lops_live_<16-character-token-id>.<43-character-secret>
```

`.` 구분자는 Base64URL 문자 집합에 **포함되지 않으므로** `_`와 달리 각 부분을 명확히 구분할 수 있다.

| 구성 요소 | 엔트로피 | 길이 | 저장 방식 | 예시 |
|---|---|---|---|---|
| 접두사 | — | 10자 | 저장하지 않음 | `lops_live_` |
| `token-id` | 96비트 이상(`randomBytes(12)` → base64url) | **정확히 16자** | `CliCredential.tokenId` `@unique` | `k7mNpQxR2vLwY9zA` |
| 구분자 | — | 1자 | — | `.` |
| `secret` | 256비트 이상(`randomBytes(32)` → base64url) | **정확히 43자** | **절대 저장하지 않음** | `xK9mP2nQ7vR4wL8jH3fG6dS1aZ5cV0bN8yT2uI5oP7qW3eR` |

**전체 예시(생성 시 한 번만 표시):**

```text
lops_live_k7mNpQxR2vLwY9zA.xK9mP2nQ7vR4wL8jH3fG6dS1aZ5cV0bN8yT2uI5oP7qW3eR6tY9uI0oP
```

평문은 생성 시 **한 번만** 보여 준다. 저장하거나 로그에 남기지 않으며 목록 엔드포인트에서도 반환하지 않는다.

### 5.3 저장 및 검증

```typescript
// Pepper: LATCHOPS_TOKEN_PEPPER required in production (fail closed at startup).

const TOKEN_RE = /^lops_live_([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/;

function getTokenPepper(): string {
  const pepper = process.env.LATCHOPS_TOKEN_PEPPER;
  if (process.env.NODE_ENV === 'production' && !pepper) {
    throw new Error('LATCHOPS_TOKEN_PEPPER is required in production');
  }
  return pepper ?? process.env.NEXTAUTH_SECRET!; // dev fallback only
}

// At rest: HMAC-SHA256 of the COMPLETE token string
tokenHash = HMAC_SHA256(pepper, fullToken).hex

// Verification (direct lookup; constant-time; dummy compare on miss):
1. Parse Bearer token with TOKEN_RE; reject if length or segment lengths wrong
2. Extract tokenId (capture group 1, exactly 16 chars)
3. Lookup CliCredential WHERE tokenId = ? AND revokedAt IS NULL AND (expiresAt IS NULL OR expiresAt > now())
4. presentedHash = HMAC_SHA256(pepper, fullToken)
5. If cred found:
     timingSafeEqual(presentedHash, cred.tokenHash)
   Else:
     // Dummy compare so unknown tokenId timing matches invalid-secret path
     timingSafeEqual(presentedHash, DUMMY_HASH)
6. On match: debounced lastUsedAt update (telemetry tier, non-blocking)
7. Resolve organizationId from credential — NEVER from request body
```

`DUMMY_HASH`는 고정된 64자리 16진수 상수다(예: 정해 둔 문자열을 동일한 페퍼로 처리한 HMAC). 비교를 끝내기 전에는 조회 결과에 따라 처리를 달리하지 않는다.

**요청 제한:** IP별 실패 횟수를 기준으로 제한한다(4C에서는 메모리 기반 임시 구현, Phase 11에서는 Redis).

### 5.4 권한 범위(Phase 4의 최소 범위)

| 범위 | 허용 작업 |
|---|---|
| `ingest:write` | `POST /api/cli/incidents/ingest` |
| `incident:read` | 인시던트 읽기(선택 사항, Phase 5 이후) |

`viewer`는 CLI 자격 증명을 만들 수 없다. `owner`와 `admin`만 만들 수 있다.

### 5.5 환경 변수

| 변수 | 용도 |
|---|---|
| `LATCHOPS_API_TOKEN` | CLI Bearer 토큰(사용자 기기) |
| `LATCHOPS_ALLOW_ANONYMOUS_INGEST` | 로컬 개발에서만 `true`를 사용한다. 기본값은 `false`다. |
| `LATCHOPS_TOKEN_PEPPER` | **프로덕션 필수 항목.** CLI 토큰의 HMAC 전용 페퍼다. `NODE_ENV=production`일 때 값이 없으면 시작하지 않는다. 개발 환경에서만 `NEXTAUTH_SECRET`을 대신 사용하는 방식은 `.env.example`에 기록한다. |

---

## 6. 저장소 핑거프린트 설계

### 6.1 목표

절대 경로나 자격 증명 **없이도** 여러 기기에서 같은 논리적 저장소를 일관되게 식별한다.

### 6.2 스냅샷 스키마 확장(v1에 선택 필드 추가)

이전 버전과의 호환성을 유지하며 `SnapshotV1`에 다음 필드를 추가한다.

```typescript
remotes?: Array<{ name: string; url: string }>;  // from git remote -v
rootCommitOid?: string | null;                   // from git rev-list --max-parents=0 HEAD
commonGitDir?: string;                           // for worktree disambiguation (not in fingerprint)
```

`@latchops/state-engine`의 `capture.ts`에서 이 값을 수집한다. 이 필드가 없는 이전 스냅샷은 백필 중 레거시 대체 방식을 사용한다.

### 6.3 알고리즘

```
1. PRIMARY_REMOTE:
   - Prefer remote named "origin"; else first alphabetically.
   - If none: primaryRemote = null, missingRemote = true.

2. NORMALIZE_URL(url):
   - Strip credentials (user:pass@, token in path).
   - Parse SCP form (git@host:path) → https://host/path.
   - Lowercase host.
   - Remove trailing .git, query strings, fragments.
   - Normalize path slashes.

3. ROOT_COMMIT:
   - rootCommitOid from snapshot (40-char SHA).
   - If unborn/empty: null.

4. FINGERPRINT_MATERIAL:
   - If primaryRemote: "remote:{normalized_url}\nroot:{rootCommitOid ?? 'none'}"
   - Else: "local:{rootCommitOid ?? 'unborn'}\nroot:{rootCommitOid ?? 'none'}"

5. FINGERPRINT = sha256(FINGERPRINT_MATERIAL).hex

6. DISPLAY_NAME:
   - If primaryRemote: last path segment (e.g. "latchops")
   - Else: "local/{first8(rootCommitOid)}" or "local/unknown"
```

### 6.4 핑거프린트에서 제외하는 입력

| 입력 | 이유 |
|---|---|
| `repoRoot` 절대 경로 | 기기마다 다름 |
| 브랜치 이름 / HEAD OID | 인시던트의 맥락에만 사용 |
| 호스트 이름 / OS | 메타데이터에만 사용 |

### 6.5 알려진 한계

| 사례 | 동작 |
|---|---|
| 같은 저장소에 HTTPS와 SSH로 연결 | Phase 4에서는 **서로 다른 핑거프린트**를 만든다(Phase 5에서 호스트 매핑을 표준화할 수 있다). |
| 템플릿으로 만든 저장소(루트는 같지만 원격이 다름) | 별도 저장소로 올바르게 구분한다. |
| 루트 커밋이 없는 얕은 복제 | `rootCommitOid = null`이며 핑거프린트에는 원격 저장소만 사용한다. |
| 복사한 `.git` 디렉터리 | 원격과 루트가 모두 일치하면 핑거프린트가 같다. 알려진 충돌 위험이다. |
| 원격과 커밋이 모두 없음 | `local:unborn` 핑거프린트를 사용한다. 서로 관계없는 빈 저장소끼리 충돌할 수 있다. |

### 6.6 레거시 마이그레이션 대체 방식

기존 `GitSession.repoRootHash`로 `Repository`를 만들 때 `fingerprint = repoRootHash`, `missingRemote = true`, `displayName = 'legacy/{sessionIdPrefix}'`를 설정해 마이그레이션된 데이터임을 표시한다. 새 수집에는 표준 핑거프린트만 사용한다.

---

## 7. 인시던트 수명 주기

### 7.1 상태 머신

```text
detected → triaged → plan_ready → recovery_in_progress → verification_pending → resolved
                                                                              ↘ dismissed
```

종료 상태는 `resolved`와 `dismissed`다. **와일드카드 전이는 허용하지 않는다.** 종료된 인시던트에서 복구나 검증을 재개하려면 먼저 `resolved|dismissed → triaged`로 다시 열어야 한다(`admin` 이상).

### 7.2 상태 전이 표

**수명 주기 전이:**

| 이전 상태 → 다음 상태 | 조건 | 실행 주체 | 자동 여부 |
|---|---|---|---|
| — → `detected` | 수집 시작 | 시스템 | 자동 |
| `detected` → `plan_ready` | 계획 저장 성공 | 시스템 | 자동 |
| `detected` → `detected` | 계획이 불완전함 | 시스템 | 자동 |
| `detected` → `triaged` | 사용자가 인시던트를 확인함 | `member` 이상 | 수동 |
| `triaged` → `recovery_in_progress` | 사용자가 복구를 시작함 | `member` 이상 | 수동 |
| `plan_ready` → `recovery_in_progress` | 사용자가 복구를 시작함 | `member` 이상 | 수동 |
| `detected` → `dismissed` | 사용자가 인시던트를 닫음(사유 필수) | `member` 이상 | 수동 |
| `triaged` → `dismissed` | 사용자가 인시던트를 닫음(사유 필수) | `member` 이상 | 수동 |
| `plan_ready` → `dismissed` | 사용자가 인시던트를 닫음(사유 필수) | `member` 이상 | 수동 |
| `recovery_in_progress` → `dismissed` | 사용자가 인시던트를 닫음(사유 필수) | `member` 이상 | 수동 |
| `verification_pending` → `dismissed` | 사용자가 인시던트를 닫음(사유 필수) | `member` 이상 | 수동 |
| `resolved\|dismissed` → `triaged` | 다시 열기 | `admin` 이상 | 수동 |

**검증 전이(아래에 명시된 전이만 허용하며 `*` 와일드카드는 사용하지 않음):**

| 이전 상태 → 다음 상태 | 조건 | 실행 주체 | 허용 여부 |
|---|---|---|---|
| `plan_ready` → `verification_pending` | 검증 POST 요청 수신 | `member` 이상 | ✅ 허용 |
| `recovery_in_progress` → `verification_pending` | 검증 POST 요청 수신 | `member` 이상 | ✅ 허용 |
| `verification_pending` → `verification_pending` | 검증 POST 요청 반복 | `member` 이상 | ✅ 허용(새 `VerificationRun`을 만들고 결과를 처리할 때까지 상태는 유지) |
| `verification_pending` → `resolved` | `verifyRecovery` 상태 = `succeeded` | 시스템 | 자동 |
| `verification_pending` → `recovery_in_progress` | `verifyRecovery` 실패 또는 `manual_review` | 시스템 | 자동 |
| `detected` → `verification_pending` | 검증 POST 요청 | — | ❌ **409** — 계획을 아직 검증할 수 없음 |
| `triaged` → `verification_pending` | 검증 POST 요청 | — | ❌ **409** — 먼저 `plan_ready` 또는 `recovery_in_progress`에 도달해야 함 |
| `resolved` → `verification_pending` | 검증 POST 요청 | — | ❌ **409** — 먼저 `triaged`로 다시 열어야 함 |
| `dismissed` → `verification_pending` | 검증 POST 요청 | — | ❌ **409** — 먼저 `triaged`로 다시 열어야 함 |

**`viewer`:** 읽기 전용이며 상태를 바꾸거나 검증할 수 없다.

### 7.3 동시성 제어

```sql
UPDATE "Incident"
SET status = $next, version = version + 1, updatedAt = NOW()
WHERE id = $id AND organizationId = $orgId AND status = $expected AND version = $version
```

변경된 행 수가 0이면 `409 CONFLICT`(`INVALID_TRANSITION`)를 반환한다. 모든 상태 전이는 `AuditEvent` 기록과 같은 트랜잭션에서 실행한다.

### 7.4 보관 처리된 조직

모든 수명 주기 전이와 쓰기 요청에는 `403 ORG_ARCHIVED`를 반환한다. 멤버는 보존 기간 동안 계속 읽을 수 있다.

---

## 8. 역할별 권한 표

| 작업 | owner | admin | member | viewer |
|---|---|---|---|---|
| 조직 설정 보기 | ✅ | ✅ | 🔒 | 🔒 |
| 조직 설정 수정 | ✅ | ✅ | ❌ | ❌ |
| 조직 보관 처리 | ✅ | ❌ | ❌ | ❌ |
| 멤버 초대 또는 제거 | ✅ | ✅ | ❌ | ❌ |
| 역할 변경 | ✅ | ⚡ | ❌ | ❌ |
| CLI 토큰 생성 또는 폐기 | ✅ | ✅ | ❌ | ❌ |
| 저장소 목록 보기 | ✅ | ✅ | ✅ | ✅ |
| CLI 수집 | ✅ | ✅ | ❌ | ❌ |
| 인시던트 생성(웹에서 가져오기) | ✅ | ✅ | ✅ | ❌ |
| 인시던트 보기 | ✅ | ✅ | ✅ | ✅ |
| 인시던트 분류 또는 복구 시작 | ✅ | ✅ | ✅ | ❌ |
| 계획 재생성 | ✅ | ✅ | ✅ | ❌ |
| 검증 제출 | ✅ | ✅ | ✅ | ❌ |
| 해결 또는 닫기 | ✅ | ✅ | ✅ | ❌ |
| 다시 열기 | ✅ | ✅ | ❌ | ❌ |
| 감사 로그 보기 | ✅ | ✅ | 🔒 | 🔒 |

⚡ = `admin`은 소유권 이전 절차 없이 멤버를 `owner`로 올리거나 기존 `owner`를 하위 역할로 내릴 수 없다.

---

## 9. 기본 권한 검사 함수

테스트할 수 있는 순수 함수는 `authz-org-core.ts`에 두고, 비동기 래퍼는 `authz-org.ts`에 둔다.

```typescript
requireOrganizationMember(orgId, { minRole?: MembershipRole })
requireOrganizationRole(orgId, allowedRoles: MembershipRole[])
requireRepositoryAccess(repositoryId, { minRole?: 'read' | 'write' })
requireIncidentAccess(incidentId, { minRole?, allowCliToken?: boolean })
requireCliCredential(request) // Bearer → organizationId + scopes
assertOrgWritable(organizationId) // throws if archived
```

**테넌트 격리 규칙:** 데이터 접근 계층의 메서드는 `organizationId`를 필수 매개변수로 받는다. 테넌트 모델에는 조직 범위가 없는 `findUnique({ where: { id } })`를 사용하지 않는다.

레거시 호환 계층: `authorizeSessionAccess`는 `legacyGitSessionId` → `Incident` → `requireIncidentAccess` 순서로 처리한다.

---

## 10. 도메인 서비스의 역할 구분

```
apps/web/src/lib/domain/
  organization-service.ts   # org CRUD, membership, personal org bootstrap, transferOwnership
  repository-service.ts     # fingerprint, upsert, list
  incident-service.ts       # ingest, lifecycle, payload assembly
  plan-service.ts           # RecoveryPlanRecord versioning
  verification-service.ts   # VerificationRun + lifecycle side effects
  audit-service.ts          # authoritative (transactional) + telemetry (best-effort)
  lifecycle.ts              # pure state machine
  fingerprint.ts            # pure fingerprint algorithm
  errors.ts                 # domain error types
```

**감사 서비스의 역할 구분:**

| 메서드 | 종류 | 동작 |
|---|---|---|
| `recordAuthoritative(tx, event)` | 필수 감사 | 호출 측의 `$transaction` 안에서 실행한다. 실패하면 예외를 던져 변경을 롤백한다. |
| `recordTelemetry(event)` | 텔레메트리 | 가능한 경우에만 기록한다. 오류를 잡아 로그에 남기며 파이프라인은 롤백하지 않는다. |

필수 감사 대상 변경(소유권 이전, 역할 변경 또는 멤버 제거, 조직 보관 처리, 수명 주기 전이, 계획 재생성, CLI 자격 증명 생성 또는 폐기, 수집)은 **반드시** 변경과 같은 트랜잭션에서 `recordAuthoritative`를 호출한다.

라우트는 서비스만 호출한다. 라우트 핸들러에는 수명 주기나 권한 검사 로직을 두지 않는다.

---

## 11. API 계약 요약

### 11.1 새 표준 라우트(`/api/v1/`)

| 라우트 | 메서드 | 인증 및 권한 |
|---|---|---|
| `/api/v1/organizations` | GET, POST | 세션 |
| `/api/v1/organizations/[orgId]` | GET, PATCH | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/members` | GET, POST | 세션 + `admin` 이상 |
| `/api/v1/organizations/[orgId]/members/[userId]` | PATCH, DELETE | 세션 + `admin` 이상 |
| `/api/v1/organizations/[orgId]/repositories` | GET | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/incidents` | GET | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/incidents/import` | POST | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/incidents/[id]` | GET, PATCH | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/incidents/[id]/plan` | GET, POST | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/incidents/[id]/verify` | POST | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/incidents/[id]/explain` | POST | 세션 + `member` 이상 |
| `/api/v1/organizations/[orgId]/incidents/[id]/audit` | GET | 세션 + `admin` 이상 |
| `/api/v1/organizations/[orgId]/cli-credentials` | GET, POST | 세션 + `admin` 이상 |
| `/api/v1/organizations/[orgId]/cli-credentials/[id]` | DELETE | 세션 + `admin` 이상 |
| `/api/v1/cli/incidents/ingest` | POST | CLI Bearer 토큰 + `Idempotency-Key` |

### 11.2 레거시 라우트(호환성 유지, 4D에서 위임)

기존 `/api/sessions/*`, `/api/incident/*`, `/api/snapshots/ingest`는 모두 `legacyGitSessionId`로 연결해 표준 서비스에 처리를 위임한다.

### 11.3 오류 응답 형식

```typescript
{ error: { code: string; message: string; details?: unknown } }
```

전체 HTTP 매핑은 `PHASE_4E_VALIDATION_PLAN.md`를 참고한다.

---

## 12. 기본 조직 생성

**개인 조직(사용자당 하나, 데이터베이스에서 보장):**

```typescript
async function ensurePersonalOrganization(userId: string): Promise<Organization> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`personal_org:${userId}`}))`;
    const existing = await tx.organization.findUnique({ where: { personalOwnerUserId: userId } });
    if (existing) return existing;
    try {
      const org = await tx.organization.create({
        data: {
          kind: 'personal',
          personalOwnerUserId: userId,
          slug: `personal-${userId}`,
          name: 'Personal',
          memberships: { create: { userId, role: 'owner' } },
        },
      });
      await auditService.recordAuthoritative(tx, { action: 'organization.created', ... });
      return org;
    } catch (e) {
      if (isUniqueViolation(e, 'personalOwnerUserId')) {
        return tx.organization.findUniqueOrThrow({ where: { personalOwnerUserId: userId } });
      }
      throw e;
    }
  });
}
```

**규칙:**
- 첫 로그인 시 인증 후 훅에서 생성한다. 백필 중에는 소유한 세션이 있는 사용자에게도 생성한다.
- 세션이 하나도 없는 사용자는 첫 로그인 시에만 생성한다.
- `personalOwnerUserId @unique`로 동시 요청이 들어와도 개인 조직이 중복 생성되지 않도록 한다.
- 고유 제약을 위반하면 다른 트랜잭션이 먼저 생성한 것이므로 다시 조회한다.
- 팀 조직은 `POST /api/v1/organizations`를 명시적으로 호출해 생성한다(`personalOwnerUserId`는 null로 유지).

---

## 13. 익명 세션 처리 방침

| 단계 | 방침 |
|---|---|
| 4A(설계) | 방침만 문서화 |
| 4B | 수집 인증을 변경하지 않음 |
| 4C | CLI Bearer 토큰 필수. `LATCHOPS_ALLOW_ANONYMOUS_INGEST=true`는 로컬 개발에서만 사용 |
| 4D 백필 | `GitSession WHERE userId IS NULL`은 **건너뛰고** 데이터 대조 결과에 건수를 보고 |
| 향후 | 일회용 토큰으로 소유권을 등록하는 흐름(Phase 5 이후) |

익명 세션은 레거시 테이블에 남겨 두며 보호된 라우트에서는 접근할 수 없다. 임의의 조직에 연결하지 않는다.

---

## 14. 트랜잭션 경계

| 작업 | 원자적으로 처리할 단위 | 필수 감사 이벤트 |
|---|---|---|
| 수집(CLI 또는 웹) | Incident + Snapshot + RecoveryPlanRecord + IdempotencyRecord | `incident.ingested`(같은 트랜잭션) |
| 계획 재생성 | 기존 행에 `isCurrent=false` 설정 + 새 버전 삽입 | `recovery_plan.regenerated` |
| 검증 | Snapshot + VerificationRun + 수명 주기 전이 | `incident.status_changed` |
| 수명 주기 전이 | 상태 업데이트(낙관적 동시성 제어) | `incident.status_changed` |
| CLI 자격 증명 생성 | 자격 증명 행 삽입 | `cli_credential.created` |
| CLI 자격 증명 폐기 | `revokedAt` 설정 | `cli_credential.revoked` |
| 소유권 이전 | 기존 소유자를 하위 역할로 변경 + 새 소유자를 `owner`로 변경 | `membership.ownership_transferred` |
| 역할 변경 또는 멤버 제거 | Membership 업데이트 | `membership.role_changed` / `membership.removed` |
| 조직 보관 처리 | `status=archived`, `archivedAt` 설정 | `organization.archived` |
| 개인 조직 초기 생성 | Organization + `owner` 역할의 Membership | `organization.created` |
| 이중 쓰기 수집(플래그가 켜진 경우) | 레거시 Snapshot + 새로운 Snapshot 필드(`gitSessionId` + `incidentId`) | 수집과 같은 트랜잭션 |

**규칙:**
- 필수 감사는 변경과 같은 트랜잭션 **안에서** 기록한다. 기록에 실패하면 변경을 롤백한다.
- 텔레메트리 감사(`cli_credential.used`, `pipeline.stage_completed`)는 트랜잭션 밖에서 가능한 경우에만 기록한다.
- 이중 쓰기가 활성화되면 같은 `Snapshot` 행의 `gitSessionId`와 `incidentId`를 **둘 다 한 트랜잭션**에서 설정한다. 요청을 나누어 처리하지 않는다.

**현재 미해결 사항(Phase 3):** `ingestSnapshot`은 트랜잭션 없이 `await`를 8번 이상 순서대로 실행한다. Phase 4B에서 수정한다.

---

## 15. 위협 분석

| 위협 | 완화책 |
|---|---|
| 테넌트 간 IDOR | 모든 쿼리에 `organizationId` 필수. 다른 테넌트에 접근하면 404를 반환한다. |
| 토큰 탈취 | 토큰의 권한 범위 제한, 교체, 만료, HTTPS 전용 통신, 로그의 민감 정보 가리기 |
| 수집 요청 폭주 | 토큰 필수, 요청 횟수 제한, 페이로드 크기 상한(5MB) |
| 보관 처리된 조직에 쓰기 | 모든 변경에서 `assertOrgWritable` 호출 |
| 권한 상승 | `admin` 이상만 역할을 변경할 수 있으며, 소유자 변경에는 소유권 이전 절차가 필요하다. |
| 핑거프린트 위조 | 조직은 요청 본문이 아닌 토큰에서 가져오고, 핑거프린트는 서버에서 계산한다. |
| 마이그레이션 중 데이터 손실 | 멱등성 있는 백필, 데이터 대조, 레거시 테이블 유지 |
| 수명 주기 전이 중 경합 | `Incident.version`에 낙관적 잠금 적용 |
| DB에서 토큰 해시 유출 | SHA-256을 단독으로 쓰지 않고 서버 페퍼를 사용한 HMAC 적용 |
| 익명 데이터 보존 | TTL 정책을 문서화하고 4C 이후 프로덕션에서 새 익명 데이터를 받지 않는다. |

---

## 16. 인덱스와 제약 요약

| 제약 | 유형 |
|---|---|
| `Organization.personalOwnerUserId` | UNIQUE(null 허용, 사용자당 개인 조직 하나) |
| `Membership(organizationId, userId)` | UNIQUE |
| 조직당 소유자 한 명(단일 소유자 모델) | 부분 고유 인덱스(`WHERE role = 'owner'`) |
| `Repository(organizationId, fingerprint)` | UNIQUE |
| `Repository(id, organizationId)` | UNIQUE(복합 FK가 참조하는 부모) |
| `Incident(id, organizationId)` | UNIQUE(복합 FK가 참조하는 부모) |
| `Snapshot(id, incidentId)` | UNIQUE(복합 FK가 참조하는 부모, `incidentId`에 NOT NULL 적용 후) |
| `RecoveryPlanRecord(incidentId, version)` | UNIQUE |
| `RecoveryPlanRecord(id, incidentId)` | UNIQUE(복합 FK가 참조하는 부모) |
| 인시던트당 현재 계획 하나 | 부분 고유 인덱스(`WHERE isCurrent = true`) |
| `Incident.repository` 복합 FK | `(repositoryId, organizationId) → Repository(id, organizationId)` |
| `IdempotencyRecord.incident` 복합 FK | `(incidentId, organizationId) → Incident(id, organizationId)` |
| `RecoveryPlanRecord.sourceSnapshot` 복합 FK | `(sourceSnapshotId, incidentId) → Snapshot(id, incidentId)`(4D 전환) |
| `VerificationRun` 복합 FK | 계획과 스냅샷이 동일한 인시던트에 속하도록 보장(4B/4D) |
| `Incident.legacyGitSessionId` | UNIQUE(null 허용) |
| `IdempotencyRecord(organizationId, key)` | UNIQUE |
| `CliCredential.tokenId` | UNIQUE(직접 조회 키) |
| `Snapshot` 부모 CHECK(백필 이후) | CHECK (`gitSessionId IS NOT NULL OR incidentId IS NOT NULL`) |

부분 인덱스와 CHECK 제약은 Prisma DSL이 아니라 함께 제공하는 `migration.sql`에 선언한다. CI는 `prisma migrate deploy` 실행 후 `pg_indexes`와 `pg_constraint`를 조회해 확인한다.

---

## 17. 파일별 구현 계획

### 17.1 새 파일(Phase 4B 이후)

```
apps/web/prisma/migrations/           # committed migrations from 4B
apps/web/src/lib/domain/              # §10
apps/web/src/lib/authz-org-core.ts
apps/web/src/lib/authz-org.ts
apps/web/src/lib/repositories/        # org-scoped Prisma access
apps/web/src/lib/api/errors.ts
apps/web/src/lib/api/validate.ts
apps/web/src/app/api/v1/              # new routes
packages/schema/src/organization.ts
packages/schema/src/incident-lifecycle.ts
packages/schema/src/api/v1/
packages/state-engine/src/collectors/remotes.ts
packages/state-engine/src/collectors/root-commit.ts
apps/web/scripts/migrate-phase4/        # backfill tool (4D)
```

### 17.2 수정할 파일

```
apps/web/prisma/schema.prisma
apps/web/src/lib/db.ts                 # legacy adapter behind repositories
apps/web/src/lib/recovery/pipeline.ts  # delegate to incident-service
apps/web/src/lib/recovery/incident.ts  # delegate to incident-service
apps/web/package.json                  # db:migrate scripts
packages/schema/src/snapshot.ts        # optional remotes/rootCommitOid
packages/state-engine/src/capture.ts
apps/cli/src/commands/send.ts          # bearer token + idempotency (4C)
```

---

## 18. 에이전트 간 의견 차이와 결정

| 쟁점 | 결정 |
|---|---|
| `RecoveryStep` 정규화 | **채택하지 않음.** JSON만 사용하고 `RecoveryStepRecord` 테이블은 만들지 않는다. |
| `ApiToken`과 `CliCredential` 중 선택 | **`CliCredential`**(기본 프롬프트에 따름) |
| `IncidentSnapshot`과 `Snapshot` 중 선택 | **기존 `Snapshot`을 확장**해 null을 허용하는 부모 열 둘(`gitSessionId`, `incidentId`)을 둔다. `incidentSnapshotId` 연결 열은 추가하지 않는다. |
| `Incident.id` 재사용 또는 새 ID 발급 | **새 ID** + `legacyGitSessionId` 연결 |
| 토큰에 SHA-256과 HMAC 중 선택 | **서버 페퍼를 사용해 토큰 전체에 HMAC-SHA256 적용** |
| 토큰 조회: 접두사 또는 `tokenId` | **`tokenId`로 직접 조회**(96비트 이상, 16자). `.`을 구분자로 쓰며 조회 결과가 없으면 더미 HMAC을 사용한다. |
| 레거시 부모의 `onDelete` | `gitSession` 외래 키에는 **SetNull**, 기준 `incident` 외래 키에는 **Cascade** |
| 테넌트 일관성 | **복합 FK**로 조직과 인시던트를 일치시킨다. null을 허용하는 전환 기간에는 서비스 계층에서 보장한다. |
| 수명 주기에서 와일드카드 검증 | **채택하지 않음.** 검증을 시작할 수 있는 상태를 명시한다. |
| 단일 소유자 또는 복수 소유자 | **단일 소유자** + `transferOwnership` 절차 |
| 개인 조직의 고유성 | **`personalOwnerUserId @unique`** + 어드바이저리 락 + 재시도 |
| 감사 오류를 무시할지, 트랜잭션으로 처리할지 | **필수 감사는 같은 트랜잭션**에서 기록하고 텔레메트리는 가능한 경우에만 기록한다. |
| `AuditEvent`의 IP 주소 | **Phase 4에서는 제외**(개인정보 및 보존 문제). Phase 11에서 다시 검토한다. |
| 4A의 익명 수집 | **변경 없음.** 4C에서는 환경 변수 플래그를 두고 익명 수집을 차단한다. |
| 수집 시 자동 상태 전이 | 계획 저장에 성공하면 **`detected` → `plan_ready`**(`triaged` 건너뜀) |
| `PlanStep`과 `ConflictFile`의 이중 쓰기 | **이중 쓰기 없음.** 레거시 테이블은 읽기 전용으로만 남기고 사용 중단 대상으로 둔다. |
| `CliCredential.createdBy`의 `onDelete` | **SetNull**(감사를 위해 자격 증명 보존) |
| `IdempotencyRecord.incidentId` | `Incident`를 참조하는 **실제 FK 관계** |

---

## 19. 범위에서 제외(Phase 4)

- GitHub App, 웹훅, 워커 큐
- 정책 엔진, Claude/Anthropic 연동
- 과금, 전체 UI 재설계(Phase 7)
- 레거시 테이블 삭제
- 저장소 수준의 역할 재정의(Phase 5로 연기)
- 요청 제한 인프라(4C에서는 임시 구현만 제공)

---

## 20. 승인

이 문서와 후속 계획(4B–4E)의 검토와 승인이 끝나면 Phase 4A가 완료된다.

**승인 후 다음 명령:**

```text
Phase 4A approved. Continue with Phase 4B.
```
