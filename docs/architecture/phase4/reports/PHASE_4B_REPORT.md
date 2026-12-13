# 4B 단계 보고서 — 멀티테넌트 도메인 기반 (검증)

[English](./PHASE_4B_REPORT.en.md)

> **세부 단계:** 4B (구현 및 검증)
> **날짜:** 2026-07-25
> **상태:** 검증 완료 — 4C 단계 진행 승인 대기 중

---

## 1. 요약

4B 단계에서는 4A에서 승인한 멀티테넌트 도메인의 기반을 구현했다. 이번 **검증 및 수정 작업**에서는 임시 PostgreSQL에서 마이그레이션을 실행하고, 기존 데이터베이스를 안전하게 업그레이드할 수 있는지 확인했다. PostgreSQL 제약 조건을 직접 검사하고, 실제 데이터베이스를 쓰는 통합 테스트를 추가했다. 수집 시 두 모델에 원자적으로 기록하도록 수정한 뒤 운영용 빌드를 실행하고, CliCredential 마이그레이션 결정을 문서에 남겼다.

**범위 제외(4C에서 진행):** CliCredential 테이블과 서비스, 인증된 CLI 수집, 토큰 검증.

---

## 2. 임시 PostgreSQL 환경

| 항목 | 값 |
|---|---|
| **엔진** | PostgreSQL **16** (`postgres:16-alpine`) |
| **컨테이너** | `latchops_test_pg` (Docker, 5432 포트의 개발용 DB와 분리) |
| **연결** | Docker 포트 매핑을 통해 `localhost:5433`으로 연결 |
| **데이터베이스** | `latchops_empty`, `latchops_phase3`, `latchops_integration` |
| **접속 정보** | 로컬 환경에만 저장하며 **커밋하지 않음** |
| **정리** | `docker rm -f latchops_test_pg`로 컨테이너와 모든 임시 데이터를 제거 |

---

## 3. 빈 데이터베이스 마이그레이션 검증

**데이터베이스:** `latchops_empty` (기존 스키마가 없는 새 DB)

```bash
DATABASE_URL=postgresql://…@localhost:5433/latchops_empty \
  pnpm --filter @latchops/web exec prisma migrate deploy

pnpm --filter @latchops/web exec prisma validate
pnpm --filter @latchops/web exec prisma generate
```

**결과:** ✅ 성공

```
Applying migration `0_baseline_phase3`
Applying migration `20260725210000_phase4b_expand_domain`
All migrations have been successfully applied.
The schema at prisma/schema.prisma is valid 🚀
```

마이그레이션 적용 순서는 커밋된 이력과 정확히 일치했다.

---

## 4. 대표적인 3단계 데이터로 업그레이드 검증

**데이터베이스:** `latchops_phase3`

### 4.1 기준 마이그레이션 적용과 테스트 데이터 삽입 (3단계 스키마만 사용)

1. `psql`로 `0_baseline_phase3/migration.sql`을 적용했다.
2. 대표 테스트 데이터를 삽입했다(`apps/web/scripts/seed-phase3-fixture.sql`).
   - NextAuth `User`, `Account`
   - 소유자가 있는 `GitSession`과 익명 `GitSession`
   - `Snapshot`, `Analysis` (3단계 표준 열 `signalsJson`/`planJson`)
   - `PlanStep`, `ConflictFile`, `ConflictHunk`, `Trace`, `Event`

### 4.2 4B 단계 스키마 확장 **전** 행 수

| 테이블 | 행 수 |
|---|---:|
| User | 2 |
| GitSession | 2 |
| Snapshot | 2 |
| Analysis | 2 |
| PlanStep | 1 |
| ConflictFile | 1 |
| ConflictHunk | 1 |
| Trace | 2 |
| Event | 2 |
| Organization | 0 |

### 4.3 업그레이드 절차

```bash
DATABASE_URL=postgresql://…@localhost:5433/latchops_phase3 \
  pnpm --filter @latchops/web exec prisma migrate resolve --applied 0_baseline_phase3

DATABASE_URL=postgresql://…@localhost:5433/latchops_phase3 \
  pnpm --filter @latchops/web exec prisma migrate deploy
```

**결과:** ✅ 기준 마이그레이션을 적용된 것으로 표시한 후에는 `20260725210000_phase4b_expand_domain`만 적용됐다.

### 4.4 4B 단계 스키마 확장 **후** 행 수

| 테이블 | 행 수 | 비고 |
|---|---:|---|
| User | 2 | 변경 없음 |
| GitSession | 2 | 행 수 변경 없음; null을 허용하는 연결 열 `incidentId` 추가 |
| Snapshot | 2 | 행 수 변경 없음; null을 허용하는 `incidentId`, `kind`, `sequence` 추가 |
| Analysis | 2 | 행 수 변경 없음; null을 허용하는 `incidentId`, `recoveryPlanRecordId` 추가 |
| PlanStep | 1 | 변경 없음 |
| ConflictFile | 1 | 변경 없음 |
| ConflictHunk | 1 | 변경 없음 |
| Trace | 2 | 행 수 변경 없음; null을 허용하는 `incidentId`, `auditEventId` 추가 |
| Event | 2 | 변경 없음 |
| Organization | 0 | 새 테이블; 기존 행 삭제 없음 |

**확인 결과:** 기존 테이블이나 행은 삭제되지 않았다. 연결 열은 안전한 기본값과 null 허용 설정을 적용해 추가했다.

---

## 5. PostgreSQL 제약 조건 검사

`apps/web/scripts/inspect-constraints.mjs`로 `latchops_empty`의 제약 조건을 검사했다.

### 5.1 부분 고유 인덱스

| 인덱스 | 정의 |
|---|---|
| `Membership_one_owner_per_org` | `UNIQUE (organizationId) WHERE role = 'owner'` |
| `RecoveryPlanRecord_one_current_per_incident` | `UNIQUE (incidentId) WHERE isCurrent = true` |

### 5.2 복합 외래 키

| 제약 조건 | 삭제 시 동작 |
|---|---|
| `Incident_repositoryId_organizationId_fkey` | RESTRICT |
| `IdempotencyRecord_incidentId_organizationId_fkey` | CASCADE |
| `RecoveryPlanRecord_incidentId_organizationId_fkey` | CASCADE |
| `VerificationRun_incidentId_organizationId_fkey` | CASCADE |
| `VerificationRun_recoveryPlanRecordId_incidentId_fkey` | CASCADE |

### 5.3 개인 조직 소유자, 저장소 지문, 레거시 ID의 고유성

| 인덱스 | 목적 |
|---|---|
| `Organization_personalOwnerUserId_key` | 사용자당 개인 조직 하나 보장 |
| `Repository_organizationId_fingerprint_key` | 테넌트 범위에서 저장소 식별 |
| `Incident_legacyGitSessionId_key` | 레거시 URL 연결 |
| `Incident_id_organizationId_key` | 하위 테이블의 외래 키가 참조하는 복합 테넌트 키 |

### 5.4 기존 관계와 연결 관계의 삭제 동작 (예시)

| 관계 | onDelete |
|---|---|
| `Snapshot.gitSessionId` → GitSession | SET NULL |
| `GitSession.incidentId` → Incident | SET NULL |
| `Snapshot.incidentId` → Incident | CASCADE |
| `Analysis.gitSessionId` → GitSession | SET NULL |
| `Analysis.incidentId` → Incident | CASCADE |
| `Trace.gitSessionId` → GitSession | SET NULL |
| `Trace.incidentId` → Incident | SET NULL |

---

## 6. 데이터베이스 통합 테스트

**테스트 환경:** `TEST_DATABASE_URL` + `vitest.integration.config.ts` + 전역 설정에서 실행하는 `prisma migrate deploy`

```bash
TEST_DATABASE_URL=postgresql://…@localhost:5433/latchops_integration \
  pnpm --filter @latchops/web run test:integration
```

**결과:** ✅ **통합 테스트 45개 통과**

| 테스트 모음 | 개수 | 검증 범위 |
|---|---:|---|
| `organization.integration.test.ts` | 7 | 개인 조직 생성의 멱등성, 동시성, 소유권 이전, 감사 기록 실패 시 롤백 |
| `tenant-isolation.integration.test.ts` | 6 | 다른 테넌트 조회 시 찾을 수 없음, 조회 전용 역할 거부, 멤버 허용, 보관된 조직 거부 |
| `lifecycle.integration.test.ts` | 19 | 허용 및 거부되는 상태 전이, 검증 전이표, 동시성, 감사 기록 실패 시 롤백 |
| `plan-persistence.integration.test.ts` | 4 | 버전 1을 현재 버전으로 설정, 원자적 교체, 변경 불가능한 이력, 손상된 JSON |
| `constraints.integration.test.ts` | 7 | 잘못된 소유자·계획·테넌트·지문이 포함된 행을 PostgreSQL이 거부 |
| `dual-write.integration.test.ts` | 2 | 단일 트랜잭션에서 스냅샷에 부모 두 개 연결, 강제 실패 시 롤백 |

단위 테스트는 계속 `vitest.config.ts`를 사용한다(`*.integration.test.ts` 패턴으로 통합 테스트 파일을 제외).

---

## 7. 원자적 이중 쓰기 (`PHASE4_DUAL_WRITE=true`)

**수정한 파일:** `apps/web/src/lib/recovery/dual-write-ingest.ts`

플래그가 켜져 있고 `userId`가 있으면 `ingestSnapshot`은 다음 작업을 **하나의** `prisma.$transaction`에서 처리한다.

1. 어드바이저리 락을 사용해 개인 조직이 존재하도록 보장한다.
2. 저장소 지문을 삽입하거나 갱신한다.
3. 레거시 `GitSession`, `Snapshot`, `Analysis`와 충돌 및 추적 기록을 생성한다.
4. 표준 `Incident`와 `RecoveryPlanRecord`를 생성하고, `Snapshot` 행 하나에 부모 외래 키 두 개를 연결한다.
5. 같은 트랜잭션에서 필수 감사 이벤트 `incident.ingested`를 기록한다.

**롤백 테스트:** `ingestSnapshotDualWriteWithFailureHook({ failAfterLegacy: true })`로 강제 실패 후 어느 쪽에도 행이 남지 않는 것을 확인했다.

**활성화 방법:** 환경 변수에 `PHASE4_DUAL_WRITE=true`를 설정한다. 기본값으로는 여전히 기존 모델에만 수집한다.

---

## 8. CliCredential 마이그레이션 결정

**선택: B안 — 4C 단계에서 별도 마이그레이션 적용**

| 선택지 | 결정 |
|---|---|
| A — 4B 단계 스키마 확장 마이그레이션에 테이블 포함 | ❌ 미선택 |
| B — 4C 단계의 전용 마이그레이션에서 `CliCredential` 추가 | ✅ **선택** |

**이유:** 검증용 데이터베이스에는 `CliCredential`이 없는 상태로 4B 단계의 스키마 확장 마이그레이션이 이미 적용됐다. 지금 테이블을 추가해도 세 번째 마이그레이션이 필요하다. CLI 인증 스키마와 서비스를 4C에서 함께 처리하는 편이 승인된 범위(“4B에서는 기반, 4C에서는 인증 정보”)에 맞는다. 이에 맞춰 `PHASE_4C_CLI_AUTH_PLAN.md` §2.1을 업데이트했다.

**이번 작업에서는 토큰 관련 동작을 구현하지 않았다.**

---

## 9. 전체 검증 명령

| 명령 | 결과 |
|---|---|
| `pnpm install` | ✅ |
| `pnpm --filter @latchops/web exec prisma format` | ✅ |
| `pnpm --filter @latchops/web exec prisma validate` | ✅ |
| `pnpm --filter @latchops/web exec prisma generate` | ✅ |
| `pnpm run lint` | ✅ |
| `pnpm -r typecheck` | ✅ |
| `pnpm -r test` (단위) | ✅ **179개 통과** (web 52개, state-engine 45개, recovery 73개, cli 9개) |
| `pnpm --filter @latchops/web run test:integration` | ✅ **45개 통과** (`TEST_DATABASE_URL` 필요) |
| `pnpm run build:cli` | ✅ |
| `pnpm build:web` | ✅ (`prisma generate` + `next build`) |
| `prisma migrate deploy` (빈 DB) | ✅ 마이그레이션 2개 모두 적용 |
| `prisma migrate deploy` (3단계 DB) | ✅ 기준 마이그레이션을 적용된 것으로 표시한 뒤 4B만 적용 |

**통합 테스트 DB를 사용할 수 있을 때 테스트 합계:** **224개** (단위 179개 + 통합 45개)

---

## 10. 검증 과정에서 추가하거나 수정한 주요 파일

```
apps/web/src/lib/recovery/dual-write-ingest.ts
apps/web/src/lib/test-support/test-db.ts
apps/web/src/lib/test-support/fixtures.ts
apps/web/src/lib/test-support/integration-setup.ts
apps/web/vitest.integration.config.ts
apps/web/scripts/vitest-integration-global-setup.ts
apps/web/scripts/seed-phase3-fixture.sql
apps/web/scripts/inspect-constraints.mjs
apps/web/src/lib/domain/*.integration.test.ts
apps/web/src/lib/recovery/dual-write.integration.test.ts
docs/architecture/phase4/PHASE_4C_CLI_AUTH_PLAN.md  (B안 관련 설명)
```

---

## 11. 남은 제약 사항

| 제약 사항 | 예정 단계 |
|---|---|
| `CliCredential` 테이블과 토큰 서비스 | 4C |
| 인증된 `POST /api/cli/incidents/ingest` | 4C |
| 복합 외래 키 `RecoveryPlanRecord.sourceSnapshot → Snapshot(id, incidentId)` 적용 | 4D (백필 이후) |
| `PHASE4_DUAL_WRITE`는 기본적으로 꺼져 있고 아직 CLI 수집 경로에 연결되지 않음 | 4C/4D |
| 라우트 및 컴포넌트 종단 간 테스트 | 4E |
| 과금, 정책 엔진, LLM 설명 계층 | 4E 이후 |

---

## 12. 승인 절차

4C 단계는 **시작하지 않았다**.

```text
Phase 4B approved. Continue with Phase 4C.
```
