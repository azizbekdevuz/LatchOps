# 4D 단계 보고서 — 레거시 데이터 백필과 호환성 마이그레이션

[English](./PHASE_4D_REPORT.en.md)

> **세부 단계:** 4D
> **날짜:** 2026-09-10
> **상태:** 구현 완료 — 4E 단계 진행 승인 대기 중
> **선행 조건:** 4C 단계 승인 완료

---

## 1. 요약

4D 단계에서는 기존 테이블을 삭제하지 않고 소유자가 있는 `GitSession` 행을 표준 인시던트 모델로 옮긴다. 호환성 라우트는 도메인 서비스를 사용하도록 바꾸고, 인증된 요청의 쓰기에는 최종적으로 `incidentId`만 사용한다.

**4E 단계는 시작하지 않았다.**

---

## 2. 백필 도구

```
apps/web/scripts/migrate-phase4/
```

| 명령 | 쓰기 동작 | 비고 |
|---|---|---|
| `pnpm migrate:phase4 --dry-run` | 없음(세션별 트랜잭션을 롤백) | 기본값 |
| `CONFIRM_PHASE4_BACKFILL=yes pnpm migrate:phase4 --apply` | 트랜잭션당 GitSession 하나를 커밋 | `--resume`, `--limit`, `--git-session-id` |
| `pnpm migrate:phase4 --reconcile` | 없음 | 소유자가 있는 세션의 차이가 하나라도 0이 아니면 종료 코드 1 |

- 어드바이저리 락: `pg_advisory_lock(hashtext('latchops_phase4_backfill'))`
- 체크포인트 ID: `phase4_backfill_v1`
- 오류는 `MigrationBackfillError`에 기록한다. 원본 테이블, ID, 오류 코드만 남기며 스냅샷 본문은 기록하지 않는다.
- 익명 세션(`userId IS NULL`)은 건너뛰며, 어떤 조직에도 배정하지 않는다.

### JSON 품질

| 조건 | 품질 |
|---|---|
| `signalsJson`과 `planJson`이 모두 유효 | `canonical` |
| JSON은 유효하지 않지만 스냅샷은 유효 | `analyzeSnapshot`으로 다시 계산해 `recomputed` 처리 |
| JSON과 스냅샷이 모두 유효하지 않음 | 최소 정보만 담은 인시던트 생성, `unrecoverable` 처리, 오류 행 기록 |

### 상태 매핑

`pending` / `analyzing` / `error` → `detected`; `ready` → `plan_ready`; 마지막 `verification_completed`가 성공이면 → `resolved`.

---

## 3. 미반영 데이터와 전환 제약 조건

소유자가 있는 세션의 차이가 모두 0이 되면 `--apply`가 `prisma/manual-migrations/20260910_phase4d_switch.sql`을 실행한다.

- `Snapshot_parent_present_chk`
- `RecoveryPlanRecord(sourceSnapshotId, incidentId) → Snapshot(id, incidentId)`
- `VerificationRun(afterSnapshotId, incidentId) → Snapshot(id, incidentId)`

이 SQL은 `prisma migrate deploy`에 포함하지 않는다. 그래야 스키마 확장만 적용한 데이터베이스도 백필 전에 마이그레이션을 실행할 수 있다.

---

## 4. 호환성 라우트

모든 `/api/sessions*` 라우트와 `GET /api/incident/[id]`는 먼저 인증한다. 그런 다음 `resolveIncidentRecord`(`Incident.id` → `legacyGitSessionId` → `GitSession.incidentId`)로 인시던트를 찾고, `requireIncidentAccess`로 접근 권한을 확인한다.

`authorizeSessionAccess`는 더 이상 사용하지 않는다.

지원 종료 안내 헤더: `Deprecation: true`, `Sunset: Sat, 25 Jan 2027 00:00:00 GMT`, 후속 v1 인시던트 URL을 가리키는 `Link`.

`POST /api/sessions`에는 세션 인증이 필요하다. 이중 쓰기 플래그가 켜져 있지 않으면 사용자 개인 조직을 통해 `ingestIncident`를 호출한다.

---

## 5. 이중 쓰기 전환 (4D 종료 시점)

| 플래그 | 기본값 | 동작 |
|---|---|---|
| `PHASE4_READ_SOURCE` | `new` | 표준 모델에서 읽는다. |
| `PHASE4_LEGACY_WRITES` | `false` | 인증된 새 스냅샷에는 `incidentId`만 설정한다. |
| `PHASE4_DUAL_WRITE` | `false` | **`PHASE4_LEGACY_WRITES=true`도 함께 설정한 경우에만** 이중 쓰기를 한다. |

개발 환경 전용인 익명 레거시 수집은 여전히 `GitSession`에 기록한다. CLI 수집은 이미 표준 모델에만 기록하고 있었다.

---

## 6. 테스트

| 범위 | 파일 |
|---|---|
| 모의 실행 / 적용 / 멱등성 / 익명 세션 건너뛰기 / 재개 / CHECK 제약 / 삭제 안전성 / URL 조회 | `phase4-backfill.integration.test.ts` |
| 플래그, CLI 인수, 지원 종료 안내 헤더 | `phase4-flags.test.ts` |

---

## 7. 검증

| 명령 | 결과 |
|---|---|
| `pnpm run lint` | ✅ |
| `pnpm -r typecheck` | ✅ |
| `pnpm -r test` (단위) | ✅ **230개 통과** (web 83개, state-engine 45개, recovery 73개, cli 29개) |
| `pnpm --filter @latchops/web run test:integration` | ⚠️ 실행하지 않음 — Docker/Postgres가 실행 중이지 않고 `TEST_DATABASE_URL`도 설정되지 않았다. 백필 통합 테스트 **4개를 새로 추가**했다(DB를 사용할 수 있으면 총 59개). |
| `pnpm build:web` | ✅ |

**단위 테스트:** 230개\
**추가된 통합 테스트:** 4개(`phase4-backfill.integration.test.ts`). DB가 실행 중이면 기존 55개도 실행할 수 있다.

---

## 8. 남은 제약 사항

| 항목 | 예정 단계 또는 대응 |
|---|---|
| 익명 세션을 사용자 계정에 연결하는 토큰 | 5단계 이후 |
| 레거시 테이블 삭제 | 7단계 이후 |
| Redis 기반 요청 제한 | 11단계 |
| 전환 SQL은 `migrate deploy`가 아닌 백필 도구로 적용 | 운영 절차서에 기록 |
| 운영 환경 롤백 | `pg_dump` 백업에서 복원하는 방식만 지원 |

---

## 9. 승인 절차

```text
Phase 4D approved. Continue with Phase 4E.
```
