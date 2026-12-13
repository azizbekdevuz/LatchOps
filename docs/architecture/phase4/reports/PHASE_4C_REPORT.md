# 4C 단계 보고서 — CLI 인증과 저장소 식별 (전송 대기 상태 처리 개선)

[English](./PHASE_4C_REPORT.en.md)

> **세부 단계:** 4C (구현, 검증, 전송 대기 상태 처리 개선)
> **날짜:** 2026-07-26
> **상태:** 전송 대기 상태 처리 개선 완료 — 4D 단계 진행 승인 대기 중

---

## 1. 요약

4C 단계 승인에 앞서 전송 대기 항목의 처리 방식 세 가지를 바로잡았다.

1. **오래된 전송 대기 항목을 보존한다.** 일정 시간이 지나면 `stale`로 표시하지만, 전송 결과를 알 수 없는 요청 본문을 자동 삭제하지 않는다.
2. **저장 한도에 도달하면 새 항목을 거절한다.** 기존 전송 대기 항목은 자동으로 삭제하지 않는다.
3. **저장소를 안정적으로 식별한다.** `repoRoot`만으로 구분하지 않고, 정규화한 원격 주소와 루트 커밋을 바탕으로 `apiOrigin + repositoryFingerprint`를 사용한다.

**4D 단계는 별도로 시작했다. 이 보고서는 4C 단계 기록으로 남긴다.**

---

## 2. 동일한 요청 본문으로 재시도 (핵심 동작 유지)

전송 대기 처리는 `fetch` 전에 직렬화된 요청 바이트를 그대로 저장한다. 실패 후 서버 처리 여부를 알 수 없으면 CLI는 같은 본문을 다시 읽어 같은 멱등성 키로 전송한다. Bearer 토큰은 디스크에 저장하지 않는다.

---

## 3. 오래된 전송 대기 항목 처리

| 규칙 | 동작 |
|---|---|
| 시간 기준 | 7일(`STALE_PENDING_MS`) |
| 읽을 때 | 기준을 넘긴 항목에 `stale: true`와 `staleSince`를 설정한다. |
| 삭제 | 오래됐다는 이유만으로는 **절대** 자동 삭제하지 않는다. |
| 일반 `latchops send` | 오래된 항목도 포함해 대기 중인 요청 본문을 그대로 읽어 재시도한다. |
| 오래된 항목 경고 | CLI는 전송 대기 항목이 오래됐음을 알리고, 새 인시던트를 만들려면 `--discard-pending`을 사용하라고 안내한다. |
| 충돌 | 같은 저장소 지문에 **다른** 요청 본문을 저장하려 하면 `PendingSubmissionExistsError`를 발생시킨다. |
| 삭제 조건 | 명시적 `--discard-pending`, HTTP 2xx 성공, 또는 재시도가 불가능하다고 확정된 4xx 응답일 때만 삭제한다. |

**이유:** 오래됐다는 사실만으로 서버가 인시던트를 저장하지 않았다고 볼 수 없다. 오래된 전송 대기 항목을 삭제하면 인시던트가 중복 생성될 수 있다.

**테스트:** 8일 된 전송 대기 항목이 원래 요청 본문과 키를 유지하고 재사용한다(`pending-send.test.ts`).

---

## 4. 자동 삭제 금지

이전에는 항목 수가 10개를 넘으면 가장 오래된 요청 본문 파일부터 삭제했다. **이 동작을 제거했다.**

### 저장 한도 초과 시 새 항목 거절

| 한도 | 값 |
|---|---|
| 최대 전송 대기 항목 수 | 10개(`MAX_PENDING_SUBMISSIONS`) |
| 전체 요청 본문의 최대 용량 | 50 MB(`MAX_PENDING_TOTAL_BYTES`) |

**새** 전송 대기 항목을 만들 때 한도 중 하나라도 초과하게 되면 다음과 같이 처리한다.

- `PendingStorageFullError`를 발생시킨다.
- 안전한 식별 정보만 출력한다: `displayName`, `apiOrigin`, 멱등성 키의 앞부분, 저장소 지문의 앞부분, `createdAt`, 오래된 항목 여부.
- 스냅샷 내용은 **출력하지 않는다**.
- 기존 항목은 **삭제하지 않는다**.

**테스트:** 11번째 전송 대기 항목은 거절되고 기존 지문 10개는 모두 디스크에 남는다(`pending-send.test.ts`).

---

## 5. 경로가 바뀌어도 같은 저장소 찾기

### 기본 식별 기준

```text
apiOrigin + repositoryFingerprint
```

`repositoryFingerprint`는 서버와 동일한 `@latchops/schema`의 공통 로직으로 계산한다.

| 상황 | 지문 계산에 쓰는 값 |
|---|---|
| 원격 저장소가 있음 | `remote:<normalized-url>\nroot:<rootCommitOid>` |
| 원격 저장소는 없지만 커밋은 있음 | `local:<rootCommitOid>\nroot:<rootCommitOid>` |
| 초기 커밋이 없거나 루트 커밋이 없음 | `local:unborn\nroot:none` |

`repoRoot`는 화면에 표시하거나 기존 v2 항목을 보조 방식으로 조회할 때만 사용한다. **기본 키로는 사용하지 않는다.**

### 스냅샷 캡처 전 최소한의 정보 조회

`@latchops/state-engine`의 `collectRepositoryIdentity()`는 다음 정보만 읽는다.

- 저장소 루트(`discoverRepository` 사용)
- 원격 저장소 정보(`git remote -v`)
- 루트 커밋 OID(`git rev-list --max-parents=0 HEAD`)

이 조회는 `captureSnapshot()`을 건너뛸지 결정하기 **전에** 실행한다.

### 예외 상황

| 상황 | 처리 방식 |
|---|---|
| 저장소 경로 이동 | 지문이 같으면 기존 전송 대기 항목을 찾아 같은 요청 본문을 재사용한다. |
| 원격 저장소 없음 | 로컬 루트 커밋으로 지문을 계산한다. |
| 초기 커밋이 없는 저장소 | `local:unborn` 지문을 사용한다. 충돌할 수 있으며, 항목을 교체하려면 사용자가 `--discard-pending`을 실행해야 한다. |
| 지문 충돌 | 서로 다른 저장소의 원격 주소와 루트 커밋이 모두 같은 경우는 매우 드물다. 서버의 중복 제거 규칙을 그대로 적용한다. |
| 기존 v2 저장 데이터 | 읽을 때 마이그레이션하며, 이전 항목은 필요하면 `repoRoot`로 조회한다. |

### 테스트 (`pending-send.test.ts`)

- 같은 저장소를 다른 경로로 옮기면 전송 대기 항목을 재사용한다.
- API 오리진과 지문이 모두 같으면 요청 본문을 재사용한다.
- 지문이 다르면 서로 다른 항목으로 구분한다.
- API 오리진이 다르면 서로 다른 항목으로 구분한다.
- 원격 저장소가 없어도 로컬 지문을 사용할 수 있다.
- 경로를 옮긴 뒤 명시적으로 폐기하면 새 전송 식별자가 만들어진다.

---

## 6. 수정된 요청 제한 키 (이전 점검 결과 유지)

| 인증 상황 | 키 |
|---|---|
| 신뢰하는 프록시 + 유효한 토큰 | `trusted-ip:<ip>:<tokenId>` |
| 신뢰하지 않는 경로 + 유효한 토큰 | `unknown:<tokenId>` |
| 형식이 잘못된 토큰 | `malformed-token:global` |
| Bearer 토큰 없음 | `missing-bearer:global` |

11단계에서 Redis 기반 분산 요청 제한을 도입하기 전까지는 프로세스별로 제한한다.

---

## 7. 검증 명령

| 명령 | 결과 |
|---|---|
| `pnpm run lint` | ✅ |
| `pnpm -r typecheck` | ✅ |
| `pnpm -r test` (단위) | ✅ **225개 통과** (web 78개, state-engine 45개, recovery 73개, cli 29개) |
| `pnpm --filter @latchops/web run test:integration` | ⚠️ 다시 실행하지 않음 — 검증 환경에서 Docker/Postgres를 사용할 수 없었다(`localhost:5433`에 연결 불가). 이전 점검에서는 55개가 통과했으며, 이번에는 지문 계산을 공통 로직으로 분리한 것 외에 수집 경로 로직을 바꾸지 않았다. |
| `pnpm run build:cli` | ✅ |
| `pnpm build:web` | ✅ |

**전체 단위 테스트:** **225개**\
**이전에 검증한 통합 테스트:** **55개** → DB를 사용할 수 있으면 합계 **280개**

### 이번에 추가하거나 수정한 테스트

| 범위 | 파일 | 개수 |
|---|---|---:|
| 전송 대기 상태(오래된 항목, 저장 한도 거절, 지문) | `apps/cli/src/send/pending-send.test.ts` | 13 |
| 프로세스가 달라도 재시도 가능한지 확인 | `apps/cli/src/send/pending-send.cross-process.test.ts` | 4 |
| 공통 지문 계산 | `apps/web/src/lib/domain/fingerprint.test.ts` | 22 (개수는 그대로이며, 이제 `@latchops/schema` 사용) |

---

## 8. 주요 파일 (전송 대기 상태 처리 개선)

```
packages/schema/src/fingerprint.ts
packages/state-engine/src/collectors/repository-identity.ts
apps/cli/src/send/pending-send.ts
apps/cli/src/send/pending-send.test.ts
apps/cli/src/commands/send.ts
apps/web/src/lib/domain/fingerprint.ts          # @latchops/schema에서 가져와 다시 내보냄
```

---

## 9. 남은 제약 사항

| 항목 | 예정 단계 또는 대응 |
|---|---|
| OS 키체인을 사용하는 `latchops auth` 명령 | 추후 개선 |
| Redis 기반 분산 요청 제한 | 11단계 |
| 프로세스별 요청 제한기 | 11단계 |
| CLI 수집 경로의 `PHASE4_DUAL_WRITE` | 4D 단계 |
| 초기 커밋이 없는 저장소의 지문 충돌 | 문서에 기록. `--discard-pending` 사용 |
| 전송 대기 요청 본문에 민감한 저장소 데이터가 포함될 수 있음 | 사용자가 `~/.latchops/` 관리 |
| 통합 테스트에는 5433 포트에서 실행되는 Docker Postgres가 필요 | 로컬 CI 설정 |

---

## 10. 승인 절차

4D 단계는 **시작하지 않았다**.

```text
Phase 4C approved. Continue with Phase 4D.
```
