# 4D 단계 — 레거시 백필 및 호환성 마이그레이션 계획

[English](./PHASE_4D_MIGRATION_PLAN.en.md)

> **선행 조건:** 4C 단계 승인 완료.
> **범위:** 백필 도구, 소유자가 있는 세션의 마이그레이션, 호환 라우트의 처리 위임, 비즈니스 로직 처리 경로 일원화.

---

## 1. 목표

소유자가 있는 레거시 `GitSession` 행을 데이터 손실 없이 새 인시던트 모델로 옮깁니다. 호환 라우트는 새 모델의 도메인 서비스에 처리를 맡기도록 바꿉니다. **레거시 테이블은 삭제하지 않습니다.**

---

## 2. 백필 도구

### 2.1 위치

```
apps/web/scripts/migrate-phase4/
  index.ts              # CLI 진입점
  backfill-incidents.ts
  backfill-snapshots.ts
  backfill-plans.ts
  backfill-audit.ts
  reconcile.ts
  checkpoint.ts
  types.ts
  README.md
```

**패키지 스크립트:** `"migrate:phase4": "tsx apps/web/scripts/migrate-phase4/index.ts"`

### 2.2 CLI 사용법

```bash
# 미리 실행(기본값) — 데이터는 쓰지 않음
pnpm migrate:phase4 --dry-run [--limit 100] [--verbose]

# 적용
CONFIRM_PHASE4_BACKFILL=yes pnpm migrate:phase4 --apply [--resume] [--limit N]

# 세션 하나만 처리(소유권 연결/복구)
pnpm migrate:phase4 --apply --git-session-id <id>

# 정합성 검사만 실행
pnpm migrate:phase4 --reconcile
```

### 2.3 실행 모드

| 모드 | DB 쓰기 | 체크포인트 | 종료 코드 |
|---|---|---|---|
| `--dry-run` | 없음(트랜잭션 롤백) | 통계만 기록 | 0 |
| `--apply` | 인시던트 단위로 커밋 | 커서 갱신 | 정상 0, 오류 시 1 |
| `--reconcile` | 없음 | 해당 없음 | 차이가 0이 아니면 1 |

**운영 환경 보호:** `--apply`를 실행하려면 `CONFIRM_PHASE4_BACKFILL=yes`가 필요합니다.

---

## 3. 백필 순서 (외래 키 제약 준수)

```
1. 소유한 GitSession이 있는 각 User에 대해 ensurePersonalOrganization 실행
2. 소유자가 있는 GitSession마다 다음 작업을 수행(200개씩, id를 커서로 사용):
   a. Repository 삽입 또는 갱신(레거시 fingerprint = repoRootHash)
   b. Incident 생성(legacyGitSessionId = GitSession.id)
   c. GitSession.incidentId = Incident.id로 설정
   d. 각 Snapshot의 Snapshot.incidentId 설정(기존 gitSessionId 유지)
   e. 각 Analysis의 Analysis.incidentId 설정 및 RecoveryPlanRecord 생성
   f. 각 Trace의 Trace.incidentId 설정 및 AuditEvent 생성
   g. verification_completed인 Trace에 대해 VerificationRun 생성
   h. 레거시 행의 연결 컬럼(recoveryPlanRecordId, auditEventId) 설정
   i. 체크포인트 갱신
3. 집계 수치 대조
4. 차이가 모두 0이면 Snapshot의 부모 참조 컬럼에 CHECK 제약 적용
```

**트랜잭션 범위:** `GitSession` 하나와 그 자식 행 모두를 한 트랜잭션으로 처리합니다.

**동시 실행:** 워커 하나만 사용합니다. 어드바이저리 잠금: `pg_advisory_lock(hashtext('latchops_phase4_backfill'))`.

---

## 4. 엔터티 매핑

자세한 내용은 `PHASE_4A_DESIGN.md`의 4.13절을 참고하세요. 요약은 다음과 같습니다.

| 레거시 모델 | 신규 또는 변경 모델 | 연결 및 백필 작업 |
|---|---|---|
| `GitSession` (소유자 있음) | `Incident` | `Incident.legacyGitSessionId`에 UNIQUE 적용, `GitSession.incidentId` 설정 |
| `GitSession.repoRootHash` | `Repository.fingerprint` | `(organizationId, fingerprint)` UNIQUE |
| `Snapshot` | `Snapshot` (같은 행) | 기존 행의 `incidentId` 설정, `gitSessionId` 유지 |
| `Analysis` | `RecoveryPlanRecord` (새 행) | `Analysis.incidentId`와 `recoveryPlanRecordId` 설정 |
| `Trace` | `AuditEvent` (새 행) | `Trace.incidentId`와 `auditEventId` 설정 |
| `Trace` (verification_completed) | `VerificationRun` | Trace ID에서 파생 |

**`incidentSnapshotId` 컬럼은 만들지 않습니다.** 기존 `Snapshot` 행의 ID는 그대로 유지합니다. 전환 중에는 두 부모 외래 키에 모두 값이 있을 수 있습니다.

### 4.1 세부 단계별 NULL 허용 여부

| 세부 단계 | `Snapshot.gitSessionId` | `Snapshot.incidentId` | 쓰기 규칙 |
|---|---|---|---|
| 4B 확장 | NOT NULL (기존) | NULL 허용 | 레거시 모델에만 쓰기 |
| 4B 이중 쓰기 | 둘 다 설정 | 둘 다 설정 | 한 트랜잭션에서 함께 처리 |
| 4D 백필 | 기존 값 유지 | 부모에서 가져옴 | 백필에서 `incidentId` 설정 |
| 4D 전환 | 둘 다 설정될 수 있음 | 새 쓰기에 필수 | 새로 쓸 때는 `incidentId`만 설정 |
| 축소(Contract) | NULL (새로 쓰지 않음) | NOT NULL | `incidentId`만 설정 |

`Analysis`와 `Trace`에도 같은 규칙이 적용됩니다.

### 4.2 레거시 부모 행 삭제 시 안전성

백필과 정합성 검사에서 다음을 확인해야 합니다.

- `GitSession`을 삭제하면 **SetNull**로 `Snapshot.gitSessionId` / `Analysis.gitSessionId` / `Trace.gitSessionId`를 `NULL`로 설정합니다. 새 모델의 `Incident`, `RecoveryPlanRecord`, `AuditEvent` 행은 삭제하지 **않습니다**.
- `Incident`를 삭제하면 새 모델의 자식 행도 연쇄 삭제하고, **SetNull**로 `GitSession.incidentId`를 `NULL`로 설정합니다.

### 4.3 테넌트 정합성 검사

```sql
-- 인시던트와 그 저장소는 같은 조직에 속해야 함
SELECT COUNT(*) FROM "Incident" i
JOIN "Repository" r ON i."repositoryId" = r.id
WHERE i."organizationId" != r."organizationId";

-- 계획의 원본 스냅샷은 같은 인시던트에 속해야 함(백필 후)
SELECT COUNT(*) FROM "RecoveryPlanRecord" r
JOIN "Snapshot" s ON r."sourceSnapshotId" = s.id
WHERE s."incidentId" IS DISTINCT FROM r."incidentId";
```

4D 전환 조건: 두 건수가 모두 0이어야 합니다. 4D 전환 마이그레이션에서 계획과 스냅샷을 맞추는 복합 외래 키를 추가합니다.

### 4.4 상태 매핑

| GitSession.status | Incident.status |
|---|---|
| `pending`, `analyzing` | `detected` |
| `ready` | `plan_ready` |
| `error` | `detected` (`metadata.legacyError`도 기록) |

백필 후에는 가장 최근 검증 기록의 결과가 `succeeded`이면 상태를 `resolved`로 바꿉니다.

### 4.5 JSON 검증

| 조건 | 처리 방법 |
|---|---|
| `signalsJson`이 유효함 | 그대로 사용. 품질: `canonical` |
| `signalsJson`은 유효하지 않지만 스냅샷은 유효함 | `analyzeSnapshot(snapshot)` 실행. 품질: `recomputed` |
| 둘 다 유효하지 않음 | 기본 정보만 담은 인시던트를 생성하고 `incomplete=true`로 설정. 품질: `unrecoverable` |
| `planJson` | 같은 방식으로 처리 |
| `snapshotJson`이 유효하지 않음 | 원본 그대로 저장하고 `metadata.corrupt=true`로 설정 |

**아무 기록 없이 타입을 강제로 변환하지 않습니다.** 데이터 품질은 `MigrationBackfillError` 테이블 또는 체크포인트 메타데이터에 기록합니다.

---

## 5. 익명 세션

**일괄 마이그레이션하지 않습니다.**

| 항목 | 처리 방법 |
|---|---|
| `GitSession WHERE userId IS NULL` | 건너뛰고 보고서의 `skipped_anonymous`에 건수 집계 |
| 접근 | 레거시 모델에만 남기고 공개하지 않음 |
| 향후 계획 | 소유권을 연결하는 일회용 토큰(5단계 이후) |

익명 세션은 어떤 조직에도 배정하지 **않습니다**.

---

## 6. 유효하지 않은 데이터 처리

**테이블:** `MigrationBackfillError`

```prisma
model MigrationBackfillError {
  id          String   @id @default(cuid())
  sourceTable String
  sourceId    String
  errorCode   String   // SIGNALS_INVALID, PLAN_INVALID, SNAPSHOT_INVALID, ...
  errorDetail String?  @db.Text
  occurredAt  DateTime @default(now())
}
```

**오류 코드:** `SIGNALS_INVALID`, `PLAN_INVALID`, `SNAPSHOT_INVALID`, `TRACE_INVALID`, `MISSING_FK`, `ORPHAN_ANALYSIS`.

**동작:**
- 행 ID와 함께 오류를 기록합니다. 스냅샷 본문은 기록하지 않습니다.
- 기본적으로 다음 행을 계속 처리합니다.
- `--fail-fast`를 지정하면 첫 오류에서 중단합니다.

---

## 7. 멱등성 (반복 실행 시에도 결과 유지)

| 엔터티 | 키 | 삽입 또는 갱신 방식 |
|---|---|---|
| Incident | `legacyGitSessionId` | `ON CONFLICT DO NOTHING` (기본값) |
| RecoveryPlanRecord | `legacyAnalysisId` | 위와 같음 |
| AuditEvent | `legacyTraceId` | 위와 같음 |
| Snapshot 백필 | `Snapshot.id` (같은 행) | `UPDATE SET incidentId = ?` (멱등) |

**`--force-repair`:** 레거시 ID를 기준으로 삽입하거나 갱신합니다. 갱신 시 메타데이터만 수정하고, 변경 불가인 계획 JSON은 수정하지 않습니다.

**체크포인트:**

```prisma
model MigrationCheckpoint {
  id                      String   @id // "phase4_backfill_v1"
  lastProcessedGitSessionId String?
  lastProcessedAt           DateTime?
  mode                      String
  statsJson                 Json?
}
```

---

## 8. 정합성 검사

백필을 적용한 뒤 실행합니다. CI에서는 스테이징 복제본으로도 실행합니다.

```sql
-- 소유자가 있지만 인시던트가 없는 세션
SELECT COUNT(*) FROM "GitSession" gs
WHERE gs."userId" IS NOT NULL AND gs."incidentId" IS NULL;

-- 스냅샷 확인: 소유자와 인시던트가 있는 세션의 스냅샷 중 incidentId가 없는 행
SELECT COUNT(*) FROM "Snapshot" s
JOIN "GitSession" gs ON s."gitSessionId" = gs.id
WHERE gs."incidentId" IS NOT NULL AND s."incidentId" IS NULL;

-- Analysis 연결 확인
SELECT COUNT(*) FROM "Analysis" a
JOIN "GitSession" gs ON a."gitSessionId" = gs.id
WHERE gs."incidentId" IS NOT NULL AND a."incidentId" IS NULL;

-- Trace 연결 확인
SELECT COUNT(*) FROM "Trace" t
JOIN "GitSession" gs ON t."gitSessionId" = gs.id
WHERE gs."incidentId" IS NOT NULL AND t."incidentId" IS NULL;

-- 부모가 하나도 없는 스냅샷
SELECT COUNT(*) FROM "Snapshot"
WHERE "gitSessionId" IS NULL AND "incidentId" IS NULL;
```

**전환 조건:** 소유자가 있는 세션의 집계 차이와 부모가 없는 스냅샷 수가 모두 0이어야 합니다. 복구하지 못한 건수를 기록하고, 건너뛴 익명 세션의 수도 확인합니다.

**보고서 형식:**

```
GitSession (owned):     1,234
Incident created:       1,234  (delta 0) ✓
Snapshot incidentId:    3,456  (delta 0) ✓
Recomputed JSON:             37
Unrecoverable:                3  ⚠
Skipped anonymous:           89
```

---

## 9. 호환 라우트

기존 라우트는 도메인 서비스에 처리를 **위임**하도록 바꿉니다. 비즈니스 로직은 한 경로에서만 처리합니다.

| 레거시 라우트 | 위임 방식 |
|---|---|
| `GET /api/incident/[id]` | `legacyGitSessionId` 또는 `incidentId`로 조회한 뒤 `incidentService.buildIncidentPayload` 호출 |
| `GET /api/sessions/[id]` | 위와 같음 |
| `GET /api/sessions` | 사용자가 속한 조직에 대해 `incidentService.listIncidents` 호출 |
| `POST /api/sessions` | 사용자 기본 조직으로 `incidentService.ingest` 호출(세션 인증) |
| `GET/POST /api/sessions/[id]/plan` | `planService` |
| `POST /api/sessions/[id]/verify` | `verificationService` |
| `POST /api/sessions/[id]/explain` | 인시던트 페이로드로부터 같은 입력에 항상 같은 설명을 생성 |
| `POST /api/snapshots/ingest` | 4C 정책에 따라 410 반환 또는 위임 |

**지원 중단 예고 헤더 (4D 이후):**

```
Deprecation: true
Sunset: Sat, 25 Jan 2027 00:00:00 GMT
Link: </api/v1/organizations/{orgId}/incidents/{id}>; rel="successor-version"
```

### 9.1 URL의 ID 처리

`/incident/[id]`는 다음 ID를 받습니다.
1. `Incident.id` (새 ID)
2. `Incident.legacyGitSessionId` (기존 `GitSession.id`)

조회 순서: `id`로 인시던트 조회 → `legacyGitSessionId`로 인시던트 조회 → 404.

### 9.2 임시 권한 검사 제거

모든 라우트가 `requireIncidentAccess`에 권한 검사를 위임하면 `authorizeSessionAccess` 호출을 제거합니다. `authz-core.ts`의 테스트는 `authz-org-core.ts`로 옮긴 상태로 유지합니다.

---

## 10. 이중 쓰기 종료 및 전환

| 플래그 | 단계 | 동작 |
|---|---|---|
| `PHASE4_DUAL_WRITE=true` | 4B–4C | 레거시 모델과 새 모델에 **한 트랜잭션**으로 함께 쓰기 |
| `PHASE4_READ_SOURCE=new` | 4D | 새 모델부터 조회 |
| `PHASE4_LEGACY_WRITES=false` | 4D 종료 | 레거시 테이블에 쓰기 중단 |

**4D 완료 시점:** 쓰기는 새 모델에만 합니다. 마이그레이션하지 않은 익명 행만 예외로 레거시 모델에서 조회합니다.

**축소 단계 조건:** 전환 후 새 `Snapshot` 행에는 `incidentId`가 필요하고 `gitSessionId`는 더 이상 쓰지 않습니다. 기존 행은 레거시 테이블을 삭제할 때까지(7단계 이후) 두 외래 키를 모두 유지할 수 있습니다.

---

## 11. 롤백

다음 내용을 `docs/architecture/phase4/MIGRATION_RUNBOOK.md`에 기록합니다.

| 상황 | 조치 |
|---|---|
| 백필이 일부만 완료됨 | 도구 중지 → `UPDATE "GitSession" SET "incidentId" = NULL` → `UPDATE "Snapshot" SET "incidentId" = NULL` → 새 테이블을 비운 뒤 다시 실행 |
| 전환 후 조회 결과가 잘못됨 | `PHASE4_READ_SOURCE=legacy`로 설정 |
| 새 테이블에 잘못된 데이터가 있음 | 새 테이블을 비우고 연결 컬럼을 `NULL`로 설정. 레거시 모델은 그대로 둠 |
| 마이그레이션 SQL 실패 | `prisma migrate resolve --rolled-back` 실행 후 수정하고 다시 배포 |

**운영 환경에서는 `--apply` 전에 만든 `pg_dump` 덤프로 DB를 복원해 롤백합니다.** 운영 환경에서 `migrate down`은 사용하지 않습니다.

---

## 12. 필수 테스트

| 테스트 | 확인할 내용 |
|---|---|
| 미리 실행은 데이터를 쓰지 않음 | `--dry-run` 후에도 행 수가 같음 |
| 적용 시 소유자가 있는 세션을 마이그레이션 | 세션 3개가 들어 있는 테스트 DB 사용 |
| 스냅샷 백필은 같은 행에 `incidentId`를 설정 | 새 `Snapshot` 행이 생기지 않음 |
| 두 번째 실행에서 중복이 생기지 않음 | 멱등성 확인 |
| 중단된 배치를 재개할 수 있음 | 배치 도중 프로세스를 중지하면 `--resume`으로 이어서 실행 |
| 유효하지 않은 JSON 보고 | 손상된 분석 행의 오류를 기록하고 계속 진행 |
| 익명 세션 건너뛰기 | `userId=null`이면 마이그레이션하지 않음 |
| 테넌트 소유권 일치 | `Incident.organizationId`가 사용자의 개인 조직과 일치 |
| 새 모델의 산출물 검증 | 마이그레이션된 모든 JSON을 Zod로 파싱 |
| 호환 라우트의 위임 | 레거시 GET은 v1과 동일한 응답 구조를 반환 |
| 정합성 검사에서 차이가 0 | 전체 적용 후 확인 |
| URL의 ID 처리 | 이전 세션 ID로 인시던트 룸을 열 수 있음 |
| 부모가 둘인 스냅샷 | 백필 후 `gitSessionId`와 `incidentId`가 모두 설정됨 |
| CHECK 제약 | 제약 적용 전 부모가 없는 스냅샷 수가 0 |

**테스트 데이터:** `apps/web/scripts/migrate-phase4/fixtures/legacy-db-seed.ts`

---

## 13. 검증 (4D 단계 완료 조건)

3단계의 대표 테스트 데이터를 채운 일회용 DB에서 실행합니다.

```bash
pnpm migrate:phase4 --dry-run    # 보고서 검토
pnpm migrate:phase4 --apply        # 마이그레이션 적용
pnpm migrate:phase4 --reconcile  # 차이 0 확인
pnpm -r test
pnpm build:web
```

---

## 14. 승인 문구

```text
Phase 4D approved. Continue with Phase 4E.
```
