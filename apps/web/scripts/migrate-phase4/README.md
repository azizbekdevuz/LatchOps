# Phase 4D 데이터 백필 도구

[English](./README.en.md)

기존 테이블을 삭제하지 않고 소유자가 있는 `GitSession` 행을 `Incident`로 마이그레이션합니다.

## 명령

```bash
# Dry run (default) — no writes
pnpm migrate:phase4 --dry-run [--limit 100] [--verbose]

# Apply (requires confirmation)
CONFIRM_PHASE4_BACKFILL=yes pnpm migrate:phase4 --apply [--resume] [--limit N]

# Single session
CONFIRM_PHASE4_BACKFILL=yes pnpm migrate:phase4 --apply --git-session-id <id>

# Reconciliation only
pnpm migrate:phase4 --reconcile
```

`--apply`를 사용하려면 `CONFIRM_PHASE4_BACKFILL=yes`를 설정해야 합니다.

워커는 하나만 실행되며 `pg_advisory_lock(hashtext('latchops_phase4_backfill'))`으로 잠금을 획득합니다.

## 안전성

처리 대기 중인 페이로드와 스냅샷에는 저장소 경로가 포함될 수 있습니다. 오류 행에는 ID와 코드만 저장하며, 스냅샷 본문은 저장하지 않습니다.

익명 `GitSession` 행(`userId IS NULL`)은 건너뛰며, 어떤 조직에도 할당하지 않습니다.

CLI 전송 대기 항목의 경과 시간이나 개수는 이 작업과 무관합니다. 이 도구는 데이터베이스에서만 데이터를 읽습니다.

## 롤백

`docs/architecture/phase4/MIGRATION_RUNBOOK.md`를 참고하세요.
