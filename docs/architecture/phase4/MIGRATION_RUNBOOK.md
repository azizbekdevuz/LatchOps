# 4D 단계 마이그레이션 운영 절차

[English](./MIGRATION_RUNBOOK.en.md)

> 운영 환경에서 `--apply`를 실행하기 전에는 반드시 `pg_dump`로 백업합니다. 운영 환경에서 되돌리려면 덤프를 복원합니다. `migrate down`은 지원하지 않습니다.

## 1. 백필

```bash
pnpm migrate:phase4 --dry-run --verbose
CONFIRM_PHASE4_BACKFILL=yes pnpm migrate:phase4 --apply --resume
pnpm migrate:phase4 --reconcile
```

`CONFIRM_PHASE4_BACKFILL=yes`가 설정되어 있지 않으면 `--apply`는 실행되지 않습니다.

워커는 하나만 실행합니다. 프로세스는 `pg_advisory_lock(hashtext('latchops_phase4_backfill'))`으로 잠금을 획득합니다.

소유자가 있는 세션의 정합성 검사에서 차이가 모두 0이면 도구가 다음 제약을 적용합니다.

- `Snapshot_parent_present_chk` (`gitSessionId IS NOT NULL OR incidentId IS NOT NULL`)
- `RecoveryPlanRecord` / `VerificationRun`이 참조하는 스냅샷을 `Snapshot(id, incidentId)`와 맞추는 복합 외래 키

익명 `GitSession` 행은 어떤 조직에도 배정하지 않습니다.

## 2. 기능 플래그 (4D 완료 시점)

| 플래그 | 4D 값 | 동작 |
|---|---|---|
| `PHASE4_READ_SOURCE` | `new` (기본값) | 호환 라우트는 `Incident`부터 조회 |
| `PHASE4_LEGACY_WRITES` | `false` (기본값) | 인증된 새 쓰기는 `incidentId`만 사용 |
| `PHASE4_DUAL_WRITE` | `false` | 이 플래그가 켜져 있고 **동시에** `PHASE4_LEGACY_WRITES=true`일 때만 이중 쓰기 |

조회 방식을 되돌리려면 `PHASE4_READ_SOURCE=legacy`로 설정합니다.

## 3. 실패 상황별 대응

| 상황 | 조치 |
|---|---|
| 백필이 일부만 완료됨 | 도구를 중지합니다. 필요하면 다시 처리할 행에 `UPDATE "GitSession" SET "incidentId" = NULL`을 적용하고 `Snapshot.incidentId` / `Analysis.incidentId` / `Trace.incidentId`도 `NULL`로 설정합니다. `RecoveryPlanRecord`, `VerificationRun`, `Incident`는 소유자가 있는 세션의 연결 데이터만 비웁니다. `--apply --resume` 또는 `--force-repair`로 다시 실행합니다. |
| 전환 후 조회 결과가 잘못됨 | `PHASE4_READ_SOURCE=legacy`로 설정합니다. |
| 새 테이블에 잘못된 데이터가 있음 | 새 모델의 행을 비우고 연결 컬럼을 `NULL`로 설정합니다. 레거시 테이블은 그대로 둡니다. |
| 마이그레이션 SQL 실패 | `prisma migrate resolve --rolled-back`을 실행하고 문제를 수정한 뒤 다시 배포합니다. |
| 운영 데이터 손실 | `--apply` 실행 전에 만든 `pg_dump` 덤프에서 복원합니다. |

## 4. 레거시 부모 행 삭제

- `GitSession`을 삭제하면 **SetNull**로 `Snapshot.gitSessionId` / `Analysis.gitSessionId` / `Trace.gitSessionId`를 `NULL`로 설정합니다. `Incident`, `RecoveryPlanRecord`, `AuditEvent`는 삭제하지 **않습니다**.
- `Incident`를 삭제하면 새 모델의 자식 행도 연쇄 삭제하고, **SetNull**로 `GitSession.incidentId`를 `NULL`로 설정합니다.
- 부모 참조에 대한 CHECK 제약을 적용한 뒤에는 스냅샷마다 부모가 하나 이상 있어야 합니다. `incidentId`가 없는 스냅샷을 가진 익명 `GitSession`을 삭제하면 이 CHECK 제약에 걸립니다. 해당 행들은 애초에 마이그레이션하지 않았으므로 의도된 동작입니다.
