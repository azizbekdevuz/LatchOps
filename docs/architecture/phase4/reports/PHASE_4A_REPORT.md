# 4A 단계 보고서 — 도메인과 마이그레이션 설계

[English](./PHASE_4A_REPORT.en.md)

> **세부 단계:** 4A (설계만 진행 — 마지막 집중 수정 완료)
> **날짜:** 2026-07-25
> **상태:** 완료 — 4B 단계 구현 승인 대기 중

---

## 1. 요약

4A 단계에서는 단일 사용자·세션용 프로토타입인 LatchOps를 안전한 멀티테넌트 SaaS로 전환하기 위한 기준 설계를 마련했다. `docs/architecture/phase4/`에 설계 문서 5개를 작성했고, 승인에 앞서 두 차례 설계를 수정해 검토에서 나온 문제를 모두 해결했다. 운영 코드, Prisma 스키마, 데이터베이스는 변경하지 않았다.

**확정한 주요 결정:**

| 항목 | 결정 |
|---|---|
| CLI 인증 | 조직 범위로 제한된 Bearer 토큰(`lops_live_<16-char-id>.<43-char-secret>`)을 사용하고, 전체 토큰에 HMAC-SHA256을 적용한다. |
| 토큰 조회 | `tokenId`(16자, 96비트 이상)로 직접 조회한다. 길이를 고정해 파싱하고, 알 수 없는 ID에는 더미 HMAC을 계산하며, 비교는 일정 시간에 수행한다. |
| 토큰 페퍼 | 운영 환경에서는 `LATCHOPS_TOKEN_PEPPER`가 **필수**이며, 없으면 요청을 허용하지 않는다. |
| 저장소 식별 | 절대 경로가 아닌 정규화한 원격 URL과 루트 커밋으로 지문을 만든다. |
| 인시던트 ID | 새 `Incident.id`를 사용하고 `legacyGitSessionId`로 기존 ID를 연결한다. |
| 기본 조직 | 사용자당 개인 조직 하나를 둔다. `Organization.personalOwnerUserId @unique`, 어드바이저리 락, 재시도를 사용한다. |
| 소유권 모델 | 조직마다 **소유자 한 명**만 둔다. 소유권은 `transferOwnership()`으로 원자적으로 이전한다. |
| 스냅샷 마이그레이션 | 기존 `Snapshot`을 확장한다. 부모 관계 두 개는 모두 null을 허용하고, 레거시 `gitSession` 삭제 시에는 SetNull을 적용한다. |
| 테넌트 일관성 | 복합 외래 키로 `Repository`, `Incident`, 복구 계획과 스냅샷의 관계를 맞추고, 전환 중에는 서비스에서도 이를 보장한다. |
| 수명 주기 검증 | 명시한 상태에서만 검증할 수 있다. 종료 상태에서는 다시 열어야 검증할 수 있다. |
| 감사 기록 쓰기 | 필수 감사 기록은 트랜잭션에서 처리해 실패 시 변경을 롤백한다. 텔레메트리는 가능한 범위에서만 기록한다. |
| 감사 기록의 IP 주소 | 개인정보 보호와 보존 문제로 **4단계에서는 제외**한다. |
| 익명 세션 | 일괄 백필에서 제외하고, 4C 이후 운영 환경에서는 새 익명 수집을 받지 않는다. |
| 복구 계획 저장 | JSON(`RecoveryPlanRecord.planJson`)만 사용하고, 단계별 테이블로 정규화하지 않는다. |
| 마이그레이션 전략 | 스키마 확장 → 백필 → 전환 → 정리 순으로 진행하며, 레거시 테이블은 유지한다. |
| 스키마 도구 | 4B부터 `prisma migrate`로 만든 마이그레이션을 커밋한다. |
| 테넌트 간 접근 | 다른 테넌트에 접근하면 404를 반환한다. 같은 테넌트에 속하지만 역할 권한이 부족하면 403을 반환한다. |
| 보관된 조직 | 모든 쓰기를 차단한다(403). |

---

## 2. 여러 에이전트의 작업 분담

| 에이전트 | 역할 | 결과물 |
|---|---|---|
| 총괄 | 작업 조율, 의견 차이 정리, 문서 작성 | 이 보고서와 설계 문서 5개 |
| 스키마·저장 | Prisma 모델, JSON과 관계형 데이터의 구분, 인덱스 설계 | PHASE_4A_DESIGN.md §4–§16에 반영 |
| 권한·보안 | 역할별 권한표, 토큰 설계, 위협 분석 | PHASE_4A_DESIGN.md §5, §8–§10, §15에 반영 |
| 마이그레이션 | 스키마 확장·백필·전환·정리, 백필 도구 설계 | PHASE_4D_MIGRATION_PLAN.md |
| API·도메인 | 라우트, 서비스, 수명 주기, 저장소 지문 설계 | PHASE_4A_DESIGN.md §6–§7, §11 및 4B·4C 계획 |
| 공격 관점 검토 | 설계의 가정을 점검하고 빈틈 파악 | 아래 검토 결과와 §14 수정 사항에 반영 |

---

## 3. 결과물

| 문서 | 경로 | 상태 |
|---|---|---|
| 도메인 설계 | `docs/architecture/phase4/PHASE_4A_DESIGN.md` | ✅ (최종 수정 완료) |
| 4B 단계 계획 | `docs/architecture/phase4/PHASE_4B_IMPLEMENTATION_PLAN.md` | ✅ (최종 수정 완료) |
| 4C 단계 계획 | `docs/architecture/phase4/PHASE_4C_CLI_AUTH_PLAN.md` | ✅ (최종 수정 완료) |
| 4D 단계 계획 | `docs/architecture/phase4/PHASE_4D_MIGRATION_PLAN.md` | ✅ (최종 수정 완료) |
| 4E 단계 계획 | `docs/architecture/phase4/PHASE_4E_VALIDATION_PLAN.md` | ✅ (최종 수정 완료) |
| 이 보고서 | `docs/architecture/phase4/reports/PHASE_4A_REPORT.md` | ✅ |

---

## 4. 대상 엔티티 (설계만 완료, 미구현)

```text
Organization (personalOwnerUserId 포함)
Membership
Repository
Incident
Snapshot (기존 모델 확장 — 두 부모 관계 모두 null 허용)
RecoveryPlanRecord
VerificationRun
AuditEvent (4단계에서는 ipAddress 없음)
CliCredential (tokenId + tokenHash)
IdempotencyRecord (incident 외래 키 포함)
MigrationCheckpoint / MigrationBackfillError (백필 도구용)
```

유지하는 레거시 테이블: `GitSession`, `Analysis`, `ConflictFile`, `ConflictHunk`, `PlanStep`, `Trace`, `Event`.

---

## 5. 공격 관점 검토 — 설계에 반영한 문제

| 심각도 | 발견 사항 | 설계 반영 |
|---|---|---|
| 치명적 | 익명 수집이 계속 열려 있음 | 4C에서 운영 환경의 익명 수집을 중단한다. `LATCHOPS_ALLOW_ANONYMOUS_INGEST`는 개발 환경 전용이다. |
| 치명적 | 현재 쿼리가 조직 범위를 제한하지 않음 | 데이터 접근 계층에서 `organizationId`를 필수로 하고, 조직 범위 없는 조회를 금지한다. |
| 치명적 | 스냅샷에 원격 저장소 정보가 없으면 지문을 계산할 수 없음 | 스냅샷 v1을 `remotes[]`, `rootCommitOid`로 확장한다. 기존 데이터의 백필에는 대체 방식을 사용한다. |
| 치명적 | 두 ID를 병행하는 마이그레이션 기간에 IDOR 위험 | 병행 기간을 짧게 유지하고, 4D에서 기존 라우트도 `requireIncidentAccess`를 사용하게 한다. |
| 치명적 | `tokenPrefix`가 유효하지 않음(`lops_live_`가 앞부분을 대부분 차지함) | `tokenId` 직접 조회로 바꾼다(엔트로피 96비트 이상). |
| 높음 | 토큰에 SHA-256만 사용 | 서버 페퍼로 전체 토큰에 HMAC-SHA256을 적용한다. |
| 높음 | 로그에 토큰이 남음 | 4C에서 토큰을 가리는 정책을 명시한다. |
| 높음 | 수명 주기에서 경합 발생 | `Incident.version`에 낙관적 잠금을 적용한다. |
| 높음 | 익명 세션 보존 | 백필에서 제외하고 유효 기간(TTL) 정책을 문서화한다. 나중에 계정에 연결하는 기능은 미룬다. |
| 높음 | 동시 로그인으로 개인 조직이 중복 생성됨 | `personalOwnerUserId @unique`, 어드바이저리 락, 재시도를 사용한다. |
| 높음 | prisma migrate 초기 설정 | 기준 마이그레이션과 `migrate resolve`를 4B 계획에 문서화한다. |
| 높음 | 보관된 조직에 CLI로 수집 가능 | `assertOrgWritable`로 수집을 포함한 모든 변경을 차단한다. |
| 높음 | 감사 기록이 실패해도 예외가 없으면 필수 감사 기록의 무결성이 깨짐 | 필수 감사 기록(트랜잭션)과 텔레메트리(가능한 범위에서 기록)를 분리한다. |
| 중간 | 수집에 멱등성이 없음 | 4C에 `IdempotencyRecord` 테이블과 필수 헤더를 추가한다. |
| 중간 | 수집이 트랜잭션에서 처리되지 않음 | 4B 인시던트 서비스에서 수집 요청마다 트랜잭션 하나를 사용한다. |
| 중간 | PlanStep/ConflictFile 이중 쓰기 위험 | 레거시 테이블에 이중으로 쓰지 않고 JSON에서만 읽는다. |
| 중간 | 스냅샷 연결 모델이 일관되지 않음 | null을 허용하는 외래 키 두 개를 사용한다. `incidentSnapshotId`는 두지 않는다. |
| 중간 | 소유권 모델에 모순이 있음 | 소유자 한 명을 선택하고 `transferOwnership`으로 이전한다. |

**채택하지 않은 안:** `RecoveryStepRecord` 정규화(전체 지시와 4A 단계 범위에 따름).

---

## 6. 에이전트 간 의견 차이와 결론

| 쟁점 | 결론 |
|---|---|
| ApiToken 또는 CliCredential | **CliCredential** |
| IncidentSnapshot 추가 또는 기존 Snapshot 확장 | 부모 관계 두 개에 null을 허용하도록 **기존 Snapshot을 확장**한다. |
| 수집 시 자동 상태: detected 또는 plan_ready | 계획 생성에 성공하면 **detected → plan_ready**로 전환한다. |
| 토큰 해시에 SHA-256 또는 HMAC | **페퍼로 전체 토큰에 HMAC-SHA256을 적용**한다. |
| 토큰 접두사 또는 tokenId로 조회 | **tokenId로 직접 조회**한다. |
| 단일 소유자 또는 여러 소유자 | **소유자 한 명**과 `transferOwnership`을 사용한다. |
| 익명 수집을 4A 또는 4C에서 중단 | **4A에서는 수집 인증을 바꾸지 않고** 4C에서 중단한다. |
| ConflictFile 이중 쓰기 | **이중으로 쓰지 않는다.** 사용 중단 대상으로 두고 읽기만 허용한다. |
| 감사 기록에서 예외를 발생시키지 않을지, 트랜잭션을 사용할지 | **필수 감사 기록은 트랜잭션에서 처리**한다. |
| IP 주소 저장 | **4단계에서는 제외**한다. |

---

## 7. 기존 상태 점검 요약

### 7.1 Prisma (4A에서 변경하지 않음)

- 애플리케이션 모델 11개와 NextAuth 테이블
- `Analysis`에 저장하는 3단계 표준 JSON: `signalsJson`, `planJson`, `risk`, `engineVersion`
- `db push`만 사용하며 `migrations/` 디렉터리는 없음
- PostgreSQL 공급자 사용

### 7.2 API 라우트 (파일 9개)

모든 세션 및 인시던트 라우트는 임시 권한 확인 함수 `authorizeSessionAccess`를 사용한다. 수집 라우트에서는 익명 쓰기를 허용한다.

### 7.3 CLI

`send.ts`는 인증 없이 `/api/snapshots/ingest`에 POST 요청을 보낸다.

### 7.4 테스트

143개 통과(state-engine 45개, recovery-engine 73개, cli 9개, web 16개). DB 통합 테스트는 없다.

---

## 8. 검증 결과

4A 단계 필수 검증 항목(마이그레이션과 `db push`는 실행하지 않음):

| 명령 | 결과 |
|---|---|
| `pnpm run lint` | ✅ 종료 코드 0 |
| `pnpm -r typecheck` | ✅ 프로젝트 5개 모두 오류 없음 |
| `pnpm -r test` | ✅ 143개 통과, 종료 코드 0 |
| `pnpm --filter @latchops/web exec prisma format` | ✅ 서식 정리 완료 |
| `pnpm --filter @latchops/web exec prisma validate` | ✅ 스키마 검증 통과 |

**실행하지 않은 명령(4A 범위에 따름):** `prisma migrate dev`, `db push`, `build:cli`, `build:web` (코드 변경 없음).

---

## 9. 마이그레이션 위험

| 위험 | 완화 방법 |
|---|---|
| 기존 DB에 기준 마이그레이션 적용 | 0_baseline을 `migrate resolve --applied`로 적용된 것으로 표시한다. |
| 이중 쓰기 결과가 서로 달라짐 | 기능 플래그를 기본으로 끄고, 단일 트랜잭션으로 원자적 이중 쓰기를 처리하며, 4D에서 양쪽 데이터를 대조한다. |
| 익명 데이터에 소유자가 없음 | 백필에서 제외한다고 문서화하고, 임의의 조직에 할당하지 않는다. |
| 저장소 지문 충돌(템플릿 저장소) | 조직별 고유성을 적용하고, 제약을 문서화한다. |
| SSH와 HTTPS에서 지문이 달라짐 | 제약을 문서화하고 5단계에서 표준화한다. |
| 대용량 데이터 백필 | 체크포인트를 두고 배치로 처리하며, 어드바이저리 락을 사용한다. |
| 롤백이 복잡함 | 적용 전 덤프에서 DB를 복원하고, 테이블 비우기 및 연결 열의 null 처리를 사용한다. |
| 부분 인덱스와 Prisma의 호환성 | migration.sql에 SQL을 직접 작성하고, CI에서 pg_indexes를 검사한다. |

---

## 10. 로컬 데이터 호환성

- 스키마를 확장하고 연결 열을 추가하여 기존 `GitSession`/`Analysis`/`Snapshot` 행을 보존한다.
- 3단계 표준 JSON(`signalsJson`, `planJson`)은 Zod로 검증한 뒤 `RecoveryPlanRecord`로 백필한다.
- 유효하지 않은 JSON이 있는 행은 최소 정보만 담은 인시던트를 `incomplete=true`로 생성하고, 백필 오류 로그에 남긴다.
- 익명 세션은 레거시 테이블에 남긴다. 마이그레이션하거나 노출하지 않는다.
- 스냅샷 행은 기존 `Snapshot.id`를 보존하고, 백필 시 같은 행에 `incidentId`를 설정한다.

---

## 11. 남은 보안 위험 (4A 설계 이후)

| 위험 | 대응 시점 또는 방식 |
|---|---|
| 공개 가입을 악용한 스팸 | 9단계에서 초대 전용으로 전환할 수 있는 옵션 제공 |
| 요청 제한 인프라 부재 | 4C에서 임시 구현, 11단계에서 Redis 적용 |
| 스냅샷 내용(경로, diff)에 민감한 정보 포함 | 11단계에서 민감한 정보를 가리는 계층 추가 |
| OAuth 계정 연결 | 표준 NextAuth 동작을 따르고 모니터링 |
| SSH/HTTPS 지문 불일치 | 5단계에서 호스트 매핑 표준화 |
| 감사 이력에 IP 주소 기록 | 보존 정책과 함께 11단계에서 검토 |

---

## 12. 4B 단계 준비 상태

승인 즉시 4B 단계를 시작할 수 있다. 먼저 할 일은 다음과 같다.

1. `prisma/migrations/0_baseline_phase3`으로 기준 마이그레이션을 설정한다.
2. `phase4b_expand_domain` 마이그레이션으로 4단계 모델을 추가한다.
3. 조직 범위를 필수로 적용하는 데이터 접근 계층을 구현한다.
4. `authz-org-core`와 도메인 서비스를 구현하고, 필수 감사 기록과 텔레메트리도 분리한다.
5. `SnapshotV1`을 확장하여 선택 필드 `remotes`/`rootCommitOid`를 추가한다.
6. `TEST_DATABASE_URL`을 사용하는 통합 테스트 환경을 추가한다.

---

## 13. 승인 문구

4A 단계는 완료됐다. 명시적인 승인 전에는 4B 단계 구현을 시작하지 않는다.

```text
Phase 4A approved. Continue with Phase 4B.
```

---

## 14. 설계 수정 (검토 후)

설계 수정 검토에서 나온 문제와 각 해결 방법은 다음과 같다.

| 번호 | 문제 | 해결 방법 |
|---|---|---|
| 1 | **CLI 인증 정보 조회:** `lops_live_`가 앞부분을 대부분 차지해서 `tokenPrefix = first 12 chars`가 유효하지 않음 | 토큰 형식을 `lops_live_<token-id>_<secret>`으로 바꿨다. 엔트로피가 96비트 이상인 `tokenId`를 `@unique` 제약으로 저장한다. `tokenHash`는 전체 토큰의 HMAC-SHA256이다. `tokenId`로 직접 조회하여 후보 수 제한 없이 일정 시간 비교를 적용한다. 운영 환경에서 `LATCHOPS_TOKEN_PEPPER`는 필수이고, 없으면 요청을 허용하지 않는다. PHASE_4A_DESIGN §4.10, §5 및 PHASE_4C §2를 수정하고 4A–4E의 모든 토큰 예시를 맞췄다. |
| 2 | **개인 조직 규칙:** 멤버십 고유성만으로는 사용자당 개인 조직 하나를 보장할 수 없음 | `Organization.personalOwnerUserId String? @unique`를 추가했다. `ensurePersonalOrganization`은 어드바이저리 락과 트랜잭션을 사용하고 고유성 제약 위반 시 재시도한다. PHASE_4A_DESIGN §4.2, §12 및 PHASE_4B §7에 문서화했다. |
| 3 | **보안 감사 기록 쓰기:** 필수 감사 기록이 필요한 변경에서도 `auditService.record()`가 예외를 발생시키지 않음 | `recordAuthoritative(tx, event)`(트랜잭션 처리, 예외 발생 시 롤백)와 `recordTelemetry(event)`(가능한 범위에서 기록)로 나눴다. 소유권 이전, 역할 변경·제거, 보관 처리, 수명 주기 전이, 계획 재생성, 인증 정보 생성·폐기, 수집은 필수 감사 대상이다. PHASE_4A_DESIGN §4.9, §10, §14, PHASE_4B §4.6, PHASE_4E §3.8을 수정했다. |
| 4 | **스냅샷 확장과 백필 방식이 일관되지 않음:** 필수 `incidentId`와 연결용 `incidentSnapshotId`를 번갈아 제시함 | 두 부모를 두는 모델로 통일했다. 전환 중에는 `Snapshot.gitSessionId`와 `Snapshot.incidentId`가 모두 null을 허용하며, 기존 세션이나 새 인시던트 중 하나 또는 둘 다 참조할 수 있다. `incidentSnapshotId`는 두지 않는다. `Analysis`와 `Trace`에도 같은 방식을 적용한다. 단계별 외래 키의 null 허용 여부를 문서화했고, 백필 전에는 필수 외래 키를 두지 않는다. PHASE_4A_DESIGN §4.6, §4.13, PHASE_4B §2.2, PHASE_4D §4.1, §8 참조. |
| 5 | **소유자를 한 명으로 둘지 여러 명으로 둘지 모순됨** | **소유자 한 명**을 선택했다. `transferOwnership()`은 원자적으로 처리한다. 부분 고유 인덱스를 유지한다. 소유권 이전 요청이 겹치면 409를 반환하며, 보관된 조직에서는 이전을 차단한다. 유일한 소유자는 그 상태로 계정을 삭제할 수 없다. PHASE_4A_DESIGN §4.3, PHASE_4B §4.1, PHASE_4E 공격 관점 테스트 참조. |
| 6a | **`CliCredential.createdBy`에 Cascade 사용** | 사용자 삭제 시 `SetNull`로 바꿨다. 감사 목적으로 인증 정보는 남긴다. PHASE_4A_DESIGN §4.10, PHASE_4C §2.1 참조. |
| 6b | **`IdempotencyRecord.incidentId`에 관계가 없음** | `Incident`를 참조하는 실제 외래 키를 추가했다. PHASE_4A_DESIGN §4.11, PHASE_4C §4.3 참조. |
| 6c | **IP 주소 보존과 개인정보 문제** | 4단계에서는 `AuditEvent`의 `ipAddress`를 제외한다. 보존 정책을 마련할 때 11단계에서 다시 검토한다. PHASE_4A_DESIGN §4.9 참조. |
| 6d | **이중 쓰기의 원자성** | 하나의 데이터베이스 트랜잭션에서 `gitSessionId`와 `incidentId`를 모두 설정해야 한다. PHASE_4A_DESIGN §4.13, §14, PHASE_4B §8, PHASE_4D §10 참조. |
| 6e | **PostgreSQL 부분 인덱스와 Prisma 작업 흐름** | 함께 제공되는 `migration.sql`에 부분 인덱스를 SQL로 선언한다. CI는 `prisma migrate deploy` 후 `pg_indexes`에서 인덱스를 확인한다. PHASE_4A_DESIGN §4.3, §4.13, §16 및 PHASE_4B §2.2 참조. |
| 6f | **4A–4E 문서의 토큰 예시가 서로 다름** | 모든 문서에서 `lops_live_k7mNpQxR2vLwY9zA.xK9mP2nQ7vR4wL8jH3fG6dS1aZ5cV0bN...` 형식을 사용한다(두 번째 수정 때 반영). |

---

## 16. 설계 수정 (마지막 집중 점검)

| 번호 | 문제 | 해결 방법 |
|---|---|---|
| 7 | **CLI 토큰 파싱이 모호함:** 구분자 `_`가 Base64URL 문자 집합에도 포함됨 | 형식을 `lops_live_<16-char-id>.<43-char-secret>`으로 바꿨다. 정규식으로 길이를 정확히 검사하고, 알 수 없는 `tokenId`에는 더미 HMAC을 계산한다. PHASE_4A_DESIGN §5, PHASE_4C §2, PHASE_4E 공격 관점 및 스모크 테스트를 수정했다. |
| 8 | **레거시 부모 삭제가 표준 모델 데이터까지 연쇄 삭제함** | `Snapshot.gitSession`, `Analysis.gitSession`, `Trace.gitSession`에는 `onDelete: SetNull`을 적용한다. 표준 모델의 `incident` 외래 키에는 `Cascade`를 적용한다. 삭제 동작 표는 PHASE_4A_DESIGN §4.6, PHASE_4B §2.2, PHASE_4D §4.2 참조. |
| 9 | **데이터베이스가 테넌트 일관성을 강제하지 않음** | 복합 외래 키 `Incident → Repository(id, organizationId)`, `IdempotencyRecord → Incident(id, organizationId)`를 적용하고, 복구 계획과 스냅샷이 같은 인시던트에 속하도록 맞춘다. null을 허용하는 전환 기간에는 서비스 검증과 데이터 대조를 함께 사용한다. PHASE_4A_DESIGN §4.14, PHASE_4B §2.2, PHASE_4D §4.3 참조. |
| 10 | **수명 주기의 와일드카드 `* → verification_pending`가 종료 상태의 재개 절차를 우회함** | 명시적인 검증 전이표로 대체했다. 종료 상태에서는 검증 전에 `reopen → triaged` 전이를 거쳐야 한다. `detected`, `triaged`, `resolved`, `dismissed`에서는 검증을 거부한다. `plan_ready`, `recovery_in_progress`, `verification_pending`(재검증)에서는 허용한다. PHASE_4A_DESIGN §7.2, PHASE_4B §9, PHASE_4E §5 참조. |

---

## 17. 수정 후 검증 (최종)

설계 수정 후 검증을 다시 실행했다(마이그레이션과 `db push`는 실행하지 않음).

| 명령 | 결과 |
|---|---|
| `pnpm run lint` | ✅ 종료 코드 0 |
| `pnpm -r typecheck` | ✅ 프로젝트 5개 모두 오류 없음 |
| `pnpm -r test` | ✅ 143개 통과, 종료 코드 0 |
| `pnpm --filter @latchops/web exec prisma format` | ✅ 서식 정리 완료 |
| `pnpm --filter @latchops/web exec prisma validate` | ✅ 스키마 검증 통과 |

**실행하지 않은 명령(4A 범위에 따름):** `prisma migrate dev`, `db push`, `build:cli`, `build:web` (코드 변경 없음).
