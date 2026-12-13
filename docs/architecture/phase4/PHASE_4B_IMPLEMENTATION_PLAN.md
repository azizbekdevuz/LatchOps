# Phase 4B — 멀티테넌트 도메인 기반 구현 계획

[English](./PHASE_4B_IMPLEMENTATION_PLAN.en.md)

> **선행 조건:** Phase 4A 승인(설계 보완 검토 포함).
> **범위:** 조직, 멤버십, 저장소, 인시던트, 복구 계획 기록, 검증 실행, 감사 이벤트, 수명 주기, 중앙화된 테넌트 권한 검사. **CLI 인증 정보는 제외**(Phase 4C에서 다룸).

---

## 1. 목표

Phase 4A에서 승인한 스키마와 도메인 서비스를 구현해 다음 조건을 충족한다.

1. 모든 새 도메인 엔터티를 커밋된 Prisma 마이그레이션에 정의한다.
2. 도메인 서비스에서 테넌트를 격리하고 수명 주기 규칙을 적용한다.
3. 4D에서 모든 사용처를 전환할 때까지 임시 권한 검사인 `authorizeSessionAccess`를 유지한다.
4. 기존 테이블을 유지하고 연결 열을 추가한다(두 부모를 가리키는 NULL 허용 외래 키 패턴).

---

## 2. Prisma 마이그레이션(확장)

### 2.1 마이그레이션 이력 초기화

한 번만 설정한다(4B의 첫 커밋).

```bash
# 1. 현재 스키마를 기준 마이그레이션 0으로 저장
pnpm --filter @latchops/web exec prisma migrate diff \
  --from-empty --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/0_baseline_phase3/migration.sql

# 2. 기존 DB에서는 기준 마이그레이션을 실행하지 않고 적용됐다고 표시
pnpm --filter @latchops/web exec prisma migrate resolve --applied 0_baseline_phase3

# 3. Phase 4 모델 추가
pnpm --filter @latchops/web exec prisma migrate dev --name phase4b_expand_domain
```

`apps/web/package.json`을 다음과 같이 변경한다.

```json
"db:migrate": "prisma migrate deploy",
"db:migrate:dev": "prisma migrate dev"
```

문서에서 `db:push` 사용을 권장하지 않는다고 표시하고, 경고와 함께 개발용으로만 안내한다.

### 2.2 마이그레이션 내용

**새 테이블:** `Organization`, `Membership`, `Repository`, `Incident`, `RecoveryPlanRecord`, `VerificationRun`, `AuditEvent`, `IdempotencyRecord`(스키마만 추가하고 4C에서 사용).

**`Organization`에 추가할 열:**

| 열 | 제약 조건 |
|---|---|
| `personalOwnerUserId String?` | `@unique` — 사용자당 개인 조직 하나 |

**기존 테이블에 추가할 연결 열(NULL 허용, 기존 데이터를 채우기 전에는 NOT NULL을 적용하지 않음):**

| 기존 테이블 | 열 | 설명 |
|---|---|---|
| `GitSession` | `incidentId String? @unique` | `Incident`에 연결 |
| `Snapshot` | `incidentId String?` | 두 부모를 지원하도록 기존 `gitSessionId`를 유지하고 NULL을 허용하는 `incidentId`를 추가 |
| `Analysis` | `incidentId String?` | 두 부모를 지원하도록 기존 `gitSessionId`를 유지하고 NULL을 허용하는 `incidentId`를 추가 |
| `Analysis` | `recoveryPlanRecordId String? @unique` | `RecoveryPlanRecord`에 연결 |
| `Trace` | `incidentId String?` | 두 부모를 지원하도록 기존 `gitSessionId`를 유지하고 NULL을 허용하는 `incidentId`를 추가 |
| `Trace` | `auditEventId String? @unique` | `AuditEvent`에 연결 |

**추가하지 말 것:** `incidentSnapshotId`나 별도의 스냅샷 연결 테이블.

**기존 테이블의 부모 삭제 시 `onDelete` 동작(확장 마이그레이션에 반드시 포함):**

| 테이블.열 | `onDelete` |
|---|---|
| `Snapshot.gitSessionId` | `SetNull` |
| `Snapshot.incidentId` | `Cascade` |
| `Analysis.gitSessionId` | `SetNull` |
| `Analysis.incidentId` | `Cascade` |
| `Trace.gitSessionId` | `SetNull` |
| `Trace.incidentId` | `SetNull` |
| `GitSession.incidentId` | `SetNull` |

**테넌트 복합 외래 키(4B 확장):**

```prisma
Repository  @@unique([id, organizationId])
Incident      @@unique([id, organizationId])
Incident.repository → Repository(id, organizationId)
IdempotencyRecord.incident → Incident(id, organizationId)  // 4B에서 스키마 정의, 4C에서 사용
```

**4D 전환으로 미룸**(인시던트가 소유한 행의 `Snapshot.incidentId`에 NOT NULL 필요):

```prisma
Snapshot @@unique([id, incidentId])
RecoveryPlanRecord.sourceSnapshot → Snapshot(id, incidentId)
VerificationRun.afterSnapshot → Snapshot(id, incidentId)
```

**부분 유일 인덱스(마이그레이션에 SQL을 직접 작성):**

```sql
CREATE UNIQUE INDEX "Membership_one_owner_per_org"
  ON "Membership" ("organizationId") WHERE role = 'owner';

CREATE UNIQUE INDEX "RecoveryPlanRecord_one_current_per_incident"
  ON "RecoveryPlanRecord" ("incidentId") WHERE "isCurrent" = true;
```

**기존 데이터를 채운 뒤 적용할 CHECK 제약 조건(4B가 아닌 4D 마이그레이션에 추가):**

```sql
ALTER TABLE "Snapshot" ADD CONSTRAINT "Snapshot_at_least_one_parent"
  CHECK ("gitSessionId" IS NOT NULL OR "incidentId" IS NOT NULL);
```

**Prisma의 부분 인덱스 지원:** Prisma 스키마 DSL에서는 부분 인덱스를 표현할 수 없다. `migration.sql`에 SQL을 직접 작성해 추가한다. CI에서는 임시 Postgres DB에 `prisma migrate deploy`를 실행한 후 `pg_indexes`를 조회해 인덱스가 있는지 확인한다.

**삭제하지 말 것:** `GitSession`, `Analysis`, `PlanStep`, `ConflictFile`, `ConflictHunk`, `Trace`, `Event`.

---

## 3. 데이터 접근 계층

`apps/web/src/lib/repositories/`를 만들고 데이터 접근 범위를 조직 단위로 제한한다.

| 파일 | 역할 |
|---|---|
| `organization.repository.ts` | 생성·조회·수정·삭제(CRUD), 멤버십 조회 |
| `repository.repository.ts` | 지문 기준 삽입 또는 갱신, 조직별 목록 조회 |
| `incident.repository.ts` | CRUD(`organizationId` 필수) |
| `plan.repository.ts` | 버전이 있는 계획 기록 |
| `verification.repository.ts` | `VerificationRun` 저장 |
| `audit.repository.ts` | 기존 `AuditEvent`를 수정하지 않고 추가만 함(필수 감사 기록 및 텔레메트리) |

**규칙:** 테넌트 소유 모델을 다루는 모든 메서드 시그니처에 `organizationId: string`을 포함한다. `findById(id, organizationId)`를 쓰고 `findById(id)`만 사용하지 않는다.

---

## 4. 도메인 서비스

### 4.1 organization-service.ts

| 메서드 | 설명 |
|---|---|
| `createOrganization(userId, { name, slug? })` | 팀 조직을 만들고 호출자를 유일한 소유자로 지정 |
| `ensurePersonalOrganization(userId)` | 여러 번 호출해도 같은 결과를 보장: `personalOwnerUserId @unique`, 권고 잠금(advisory lock), 재시도 사용 |
| `getOrganizationsForUser(userId)` | 조직 목록과 각 조직에서의 역할 조회 |
| `addMember(orgId, email, role)` | 멤버 초대(관리자 이상) |
| `updateMemberRole(orgId, targetUserId, role)` | `transferOwnership` 없이 소유자 역할을 바꿀 수 없음 |
| `transferOwnership(orgId, fromUserId, toUserId)` | 유일한 소유자의 권한을 원자적으로 이전하고 필수 감사 기록을 남김 |
| `removeMember(orgId, targetUserId)` | 유일한 소유자는 제거할 수 없음 |
| `archiveOrganization(orgId)` | 소유자만 가능. 필수 감사 기록을 남기고 상태를 `archived`로 변경 |

### 4.2 repository-service.ts

| 메서드 | 설명 |
|---|---|
| `computeFingerprint(snapshot)` | 부수 효과가 없는 알고리즘(PHASE_4A_DESIGN §6) |
| `upsertRepository(orgId, snapshot)` | 지문으로 찾고, 없으면 생성 |
| `listRepositories(orgId, pagination)` | 테넌트 범위 안에서 목록 조회 |
| `touchLastSeen(repoId, orgId)` | `lastSeenAt` 갱신 |

### 4.3 incident-service.ts

| 메서드 | 설명 |
|---|---|
| `ingest({ orgId, snapshot, userId?, source })` | 트랜잭션으로 수집 처리 |
| `getIncident(orgId, incidentId)` | 연관 데이터와 함께 조회 |
| `buildIncidentPayload(incident)` | `buildIncidentPayload(session)`을 대체 |
| `listIncidents(orgId, filters)` | 테넌트 범위 안에서 페이지 단위로 조회 |
| `transition(incidentId, orgId, action, actor, meta)` | 수명 주기 상태 머신을 적용하고 필수 감사 기록을 남김 |

### 4.4 plan-service.ts

| 메서드 | 설명 |
|---|---|
| `getCurrentPlan(incidentId, orgId)` | `RecoveryPlanV1` 반환 |
| `regeneratePlan(incidentId, orgId)` | 새 버전을 만들고 필수 감사 기록을 남긴 뒤 기존 버전에 `isCurrent=false` 표시 |
| `persistPlan(incidentId, orgId, signals, plan, snapshotId)` | `RecoveryPlanRecord` 추가 |

### 4.5 verification-service.ts

| 메서드 | 설명 |
|---|---|
| `verify({ incidentId, orgId, afterSnapshot, selectedAlternativeId })` | 전체 검증 절차를 실행하고 필수 감사 기록을 남김 |
| `getLatestVerification(incidentId, orgId)` | 페이로드를 구성하는 데 사용할 최신 검증 결과 조회 |

### 4.6 audit-service.ts

| 메서드 | 설명 |
|---|---|
| `recordAuthoritative(tx, event)` | **실패하면 예외를 던져** 호출자의 트랜잭션을 롤백 |
| `recordTelemetry(event)` | 가능한 경우에만 기록. 오류는 내부에서 처리하고 호출자에게 예외를 던지지 않음 |
| `listForIncident(incidentId, orgId)` | 관리자 이상만 감사 이력 조회 가능 |

필수 감사 기록 대상: 소유권 이전, 역할 변경이나 멤버 제거, 조직 보관 처리, 수명 주기 상태 전이, 계획 재생성, CLI 인증 정보 생성·폐기(4C), 수집.

### 4.7 lifecycle.ts(순수 함수)

```typescript
export function canTransition(from: IncidentStatus, action: TransitionAction, role: MembershipRole): boolean
export function nextStatus(from: IncidentStatus, action: TransitionAction): IncidentStatus | null
```

---

## 5. 권한 검사

### 5.1 새 모듈

```
apps/web/src/lib/authz-org-core.ts   # 부수 효과 없이 권한 판단
apps/web/src/lib/authz-org.ts        # 비동기 래퍼
```

### 5.2 함수

- `requireOrganizationMember(orgId, { minRole })`
- `requireOrganizationRole(orgId, roles[])`
- `requireRepositoryAccess(repoId, { minRole })`
- `requireIncidentAccess(incidentId, { minRole })`
- `assertOrgWritable(orgId)`

### 5.3 임시 권한 검사

4B에서는 `authorizeSessionAccess`를 변경하지 않는다. 새 v1 경로는 조직 권한 검사를 사용하고, 기존 경로는 4D까지 임시 권한 검사를 그대로 사용한다.

---

## 6. 스냅샷 스키마 확장

**패키지:** `packages/schema/src/snapshot.ts`

기존 스냅샷과 호환되도록 선택 필드를 추가한다.

```typescript
remotes?: Array<{ name: string; url: string }>;
rootCommitOid?: string | null;
```

**상태 엔진:** `packages/state-engine/src/collectors/remotes.ts`와 `root-commit.ts`를 `capture.ts`에 연결한다.

---

## 7. 개인 조직 초기 생성

**실행 시점:**

1. 로그인 직후 `auth.ts`의 콜백(`signIn` / `session`)에서 실행한다.
2. `POST /api/auth/register`에서 사용자 생성 후 개인 조직을 만든다.

**멱등성:** `ensurePersonalOrganization`은 다음 방식으로 여러 번 실행해도 같은 결과를 보장한다.
- DB에서 `Organization.personalOwnerUserId @unique`를 적용한다.
- 트랜잭션 안에서 `pg_advisory_xact_lock(hashtext('personal_org:' || userId))`를 사용한다.
- 첫 로그인이 동시에 일어나 유일성 제약을 위반하면 조회를 다시 시도한다.

---

## 8. 이중 쓰기(기능 플래그 적용)

4B에서 `PHASE4_DUAL_WRITE=true`이면 새 수집 경로는 기존 모델과 새 모델 **양쪽에** 기록한다.

```
ingestSnapshot (기존) + incidentService.ingest (신규)
```

**원자성 요건:** 이중 쓰기를 켜면 새 `Incident`와 `RecoveryPlanRecord`를 저장하는 **같은 DB 트랜잭션**에서 기존 `Snapshot` 행에 `gitSessionId`와 `incidentId`를 **둘 다** 기록한다. 별도 트랜잭션으로 나누지 않는다.

4D 전환 전까지 기본값은 `false`다. 기존 UI를 깨뜨리지 않고 새 모델을 테스트할 수 있다.

---

## 9. 필수 테스트

| 영역 | 테스트 파일 | 확인할 내용 |
|---|---|---|
| 조직 | `organization-service.test.ts` | 조직 생성, slug 유일성, 개인 조직 생성의 멱등성 |
| 개인 조직 동시 생성 | `organization-service.test.ts` | `ensurePersonalOrganization`을 동시에 호출해도 조직 하나만 생성 |
| 멤버십 | `organization-service.test.ts` | 멤버십 중복 방지, 소유자는 항상 한 명 |
| 소유권 이전 | `organization-service.test.ts` | 원자적 이전, 동시 이전 시 409 |
| 보관된 조직 | `organization-service.test.ts` | 쓰기와 소유권 이전 차단 |
| 역할 | `authz-org-core.test.ts` | owner/admin/member/viewer 역할별 권한 조합 |
| 저장소 | `fingerprint.test.ts` | URL 정규화 사례 20개 이상 |
| 인시던트 | `incident-service.test.ts` | 인시던트 생성, 테넌트 격리 |
| 계획 버전 관리 | `plan-service.test.ts` | 현재 계획은 하나만 유지, 기존 버전은 수정 불가 |
| 수명 주기 | `lifecycle.test.ts` | 모든 유효한 상태 전이 허용, 잘못된 전이 거부, 모든 상태에서 무조건 검증하는 동작 없음 |
| 검증을 시작할 수 있는 상태 | `lifecycle.test.ts` | plan_ready, recovery_in_progress, verification_pending에서 검증 허용. detected/triaged/종료 상태에서는 거부 |
| 종료된 인시던트 다시 열기 | `lifecycle.test.ts` | 검증 전에 resolved→triaged 전이 필요 |
| 테넌트 복합 외래 키 | `incident-service.test.ts` | 다른 조직의 repositoryId는 DB와 서비스에서 거부 |
| 계획과 스냅샷의 일치 | `plan-service.test.ts` | sourceSnapshot.incidentId와 plan.incidentId가 일치해야 함 |
| 기존 관계의 onDelete | `migration.test.ts` | GitSession을 삭제하면 SetNull로 snapshot.gitSessionId를 NULL로 설정하고 인시던트 데이터는 유지 |
| 동시성 | `incident-service.test.ts` | 상태 전이가 동시에 발생하면 409 |
| 다른 테넌트 접근 | `authz-org-core.test.ts` | 다른 조직이면 404 |
| 손상된 JSON | `plan-service.test.ts` | 안전하게 거부 |
| 필수 감사 기록 롤백 | `audit-service.test.ts` | 감사 기록 저장이 실패하면 변경 사항을 롤백 |
| 부분 인덱스 | `migration.test.ts` | `pg_indexes`에서 소유자 인덱스와 현재 계획 인덱스 확인 |
| 이중 쓰기 원자성 | `incident-service.test.ts` | 두 외래 키 열에 모두 값이 설정되거나 둘 다 설정되지 않음 |

**테스트 DB:** `TEST_DATABASE_URL`을 설정하고 `vitest` 전역 설정에서 `prisma migrate deploy`를 실행한다.

---

## 10. 구현 순서

1. Prisma 확장 마이그레이션 작성 및 클라이언트 생성
2. 데이터 접근 계층 구현(조직 단위로 제한)
3. `authz-org-core` 구현과 테스트
4. `lifecycle.ts` 구현과 테스트
5. `fingerprint.ts` 구현, 스냅샷 확장, 상태 엔진 수집기 추가
6. 도메인 서비스 구현(조직 → 저장소 → 인시던트 → 계획 → 검증 → 감사)
7. 임시 Postgres DB에서 서비스 통합 테스트
8. 수집 파이프라인에 이중 쓰기 추가(선택 사항, 기능 플래그로 제어)
9. `POST /api/v1/organizations`와 인시던트 경로 구현(테스트에 필요한 최소 범위)
10. 전체 검증

---

## 11. 생성하거나 수정할 파일

### 생성

```
apps/web/prisma/migrations/0_baseline_phase3/migration.sql
apps/web/prisma/migrations/YYYYMMDD_phase4b_expand_domain/migration.sql
apps/web/src/lib/repositories/*.ts
apps/web/src/lib/domain/*.ts
apps/web/src/lib/authz-org-core.ts
apps/web/src/lib/authz-org.ts
apps/web/src/lib/domain/fingerprint.test.ts
apps/web/src/lib/domain/lifecycle.test.ts
apps/web/src/lib/authz-org-core.test.ts
packages/schema/src/organization.ts
packages/schema/src/incident-lifecycle.ts
packages/state-engine/src/collectors/remotes.ts
packages/state-engine/src/collectors/root-commit.ts
```

### 수정

```
apps/web/prisma/schema.prisma
apps/web/package.json
packages/schema/src/snapshot.ts
packages/schema/src/index.ts
packages/state-engine/src/capture.ts
apps/web/vitest.config.ts  # 통합 테스트 설정 추가
```

---

## 12. 검증(Phase 4B 완료 기준)

```bash
pnpm install
pnpm --filter @latchops/web exec prisma format
pnpm --filter @latchops/web exec prisma validate
pnpm --filter @latchops/web exec prisma generate
pnpm --filter @latchops/web exec prisma migrate dev   # 임시 DB
pnpm run lint
pnpm -r typecheck
pnpm -r test
pnpm run build:cli
pnpm build:web
```

**통과 조건:** 모든 테스트가 통과하고 마이그레이션이 오류 없이 적용되며 기존 테이블이 삭제되지 않아야 한다.

---

## 13. 위험 요소

| 위험 | 대응 방법 |
|---|---|
| 기존 DB에 기준 마이그레이션 적용 | 운영 절차서에 `migrate resolve --applied` 사용법을 적음 |
| 이중 쓰기 데이터 불일치 | 기능 플래그는 기본으로 끄고, 단일 트랜잭션으로 이중 쓰기를 처리하며, 4D에서 불일치를 대조하고 조정 |
| 새 코드에서 테넌트 필터 누락 | 데이터 접근 계층에서 orgId를 강제하고 우회 시도를 테스트 |
| 스냅샷 스키마 변경으로 CLI가 동작하지 않음 | 선택 필드만 추가해 이전 스냅샷도 계속 유효하게 유지 |
| 부분 인덱스가 생성되지 않음 | 마이그레이션에 SQL을 직접 작성하고 CI에서 `pg_indexes`를 확인 |
| 개인 조직이 동시에 생성됨 | `personalOwnerUserId @unique`, 권고 잠금, 재시도 사용 |

---

## 14. 승인 절차

4B 보고서를 작성한 뒤 작업을 멈추고 아래 문구로 승인을 요청한다.

```text
Phase 4B approved. Continue with Phase 4C.
```
