# Phase 4C — CLI 인증 및 저장소 식별 계획

[English](./PHASE_4C_CLI_AUTH_PLAN.en.md)

> **선행 조건:** Phase 4B 승인.
> **범위:** 조직별 CLI 인증 정보, 인증을 거치는 수집, 운영 수집 경로에서의 저장소 지문 사용, 로컬 익명 모드 플래그.

---

## 1. 목표

상시 제공하던 SaaS 익명 수집을 없애고, 조직별 CLI Bearer 토큰과 표준 수집 경로인 `POST /api/cli/incidents/ingest`를 사용한다.

---

## 2. CliCredential 구현

### 2.1 모델

`PHASE_4A_DESIGN.md` §4.10을 참고한다. **Phase 4C 스키마 마이그레이션으로 미룬다**(옵션 B — Phase 4B 보고서의 §CliCredential 참고). Phase 4B 확장 마이그레이션에는 포함하지 않고 4C에서 구현해 활성화한다.

주요 필드:
- `tokenId String @unique` — 조회 전용 키(엔트로피 96비트 이상)
- `tokenHash String` — 토큰 문자열 **전체**의 HMAC-SHA256 값을 16진수로 표현
- `createdById String?` — `onDelete: SetNull`(생성자를 삭제해도 감사를 위해 인증 정보는 유지)

### 2.2 토큰 생성

```typescript
// apps/web/src/lib/domain/cli-credential-service.ts

const PREFIX = 'lops_live_';
const TOKEN_ID_BYTES = 12;   // 96비트
const SECRET_BYTES = 32;     // 256비트

function generateToken(): { plaintext: string; tokenId: string; hash: string } {
  const tokenId = randomBytes(TOKEN_ID_BYTES).toString('base64url'); // 정확히 16자
  const secret = randomBytes(SECRET_BYTES).toString('base64url');    // 정확히 43자
  const plaintext = `${PREFIX}${tokenId}.${secret}`;
  const hash = hmacToken(plaintext);
  return { plaintext, tokenId, hash };
}

function getTokenPepper(): string {
  const pepper = process.env.LATCHOPS_TOKEN_PEPPER;
  if (process.env.NODE_ENV === 'production' && !pepper) {
    throw new Error('LATCHOPS_TOKEN_PEPPER is required in production');
  }
  return pepper ?? process.env.NEXTAUTH_SECRET!; // 개발 환경에서만 대체 값 사용
}

function hmacToken(plaintext: string): string {
  return createHmac('sha256', getTokenPepper()).update(plaintext).digest('hex');
}
```

**토큰 예시(한 번만 표시):**

```text
lops_live_k7mNpQxR2vLwY9zA.xK9mP2nQ7vR4wL8jH3fG6dS1aZ5cV0bN8yT2uI5oP7qW3eR6tY9uI0oP
```

### 2.3 검증

```typescript
const TOKEN_RE = /^lops_live_([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/;
const DUMMY_HASH = '...'; // 비교용 고정 HMAC 값. 실제 tokenHash와 길이가 같음

async function verifyCliToken(bearer: string): Promise<CliAuthContext | null> {
  const match = TOKEN_RE.exec(bearer);
  if (!match) return null;
  const tokenId = match[1];

  const cred = await prisma.cliCredential.findUnique({ where: { tokenId } });
  const active = cred && !cred.revokedAt && (!cred.expiresAt || cred.expiresAt > new Date());

  const presented = hmacToken(bearer);
  const stored = active ? cred!.tokenHash : DUMMY_HASH;
  if (!timingSafeEqual(Buffer.from(presented), Buffer.from(stored))) {
    return null;
  }
  if (!active) return null;

  return { organizationId: cred!.organizationId, credentialId: cred!.id, scopes: cred!.scopes };
}
```

**파싱 규칙:** `tokenId`가 16자가 아니거나 `secret`이 43자가 아니면 토큰을 거부한다. `tokenId`로 직접 조회하고, 해시는 비교 시간이 값에 따라 달라지지 않는 방식으로 비교한다. 등록되지 않은 `tokenId`도 비교용 고정 해시를 사용해 비교한다.

### 2.4 관리 API

| 경로 | 동작 |
|---|---|
| `POST /api/v1/organizations/[orgId]/cli-credentials` | 생성(평문 토큰은 한 번만 반환) |
| `GET /api/v1/organizations/[orgId]/cli-credentials` | 목록 조회(식별용 `tokenId`만 제공하고 해시는 제외) |
| `DELETE /api/v1/organizations/[orgId]/cli-credentials/[id]` | 폐기 |

**생성 응답(201):**

```typescript
{
  id: string;
  name: string;
  token: string;        // 평문 토큰 — 한 번만 표시
  tokenId: string;      // 나중에 목록에서 식별할 때 사용
  scopes: string[];
  expiresAt: string | null;
  createdAt: string;
}
```

**목록 응답(평문과 해시 제외):**

```typescript
{
  credentials: Array<{
    id: string;
    name: string;
    tokenId: string;    // 비밀 값에 해당하는 부분이 아님
    scopes: string[];
    lastUsedAt: string | null;
    expiresAt: string | null;
    revokedAt: string | null;
    createdAt: string;
  }>;
}
```

**권한:** 관리자 이상만 허용한다. 보관된 조직에는 403을 반환한다.

**생성·폐기 트랜잭션:** 인증 정보 생성 또는 폐기와 필수 감사 이벤트인 `AuditEvent` 기록을 같은 트랜잭션에서 처리한다. 감사 기록 저장이 실패하면 변경 사항을 롤백한다.

### 2.5 보안 요구 사항

- Bearer 토큰이나 `Authorization` 헤더를 로그에 남기지 않는다.
- 운영 환경에서는 `LATCHOPS_TOKEN_PEPPER`가 필수다. 없으면 애플리케이션을 시작하지 않는다.
- `lastUsedAt`은 텔레메트리 계층에서 갱신 빈도를 줄여 인증 정보당 60초에 최대 한 번만 갱신한다.
- 검증 실패는 IP당 분당 10회로 제한한다(메모리 내 Map을 사용하고 Phase 11에서 Redis로 전환).
- 해시는 상수 시간 방식으로 비교한다.
- 권한 범위를 검사한다. 수집에는 `ingest:write`가 필요하다.

---

## 3. CLI에서 토큰 보관

### 3.1 기본 방식: 환경 변수

```bash
export LATCHOPS_API_TOKEN=lops_live_k7mNpQxR2vLwY9zA.xK9mP2nQ7vR4wL8jH3fG6dS1aZ5cV0bN...
latchops send
```

CLI는 `send.ts`에서 `process.env.LATCHOPS_API_TOKEN`을 읽는다.

### 3.2 선택 사항: `latchops auth` 명령

여러 운영체제에서 안전하게 토큰을 저장할 수 있을 **때만** 구현한다.

| 명령 | 동작 |
|---|---|
| `latchops auth login` | 토큰 입력을 요청해 OS 키체인이나 자격 증명 관리자에 저장 |
| `latchops auth status` | 토큰 조회 엔드포인트에서 얻은 조직 이름만 보여주고 토큰은 공개하지 않음 |
| `latchops auth logout` | 저장된 인증 정보 삭제 |

**Windows:** `keytar` 또는 `@napi-rs/keyring`(4C에서 검토하고 의존성에 위험이 있으면 미룸).

**대체 방식:** 환경 변수만 사용한다. `~/.latchops/config.json`에 평문 토큰을 저장하지 않는다.

### 3.3 토큰을 찾는 순서

```
1. --token 플래그(직접 지정하며 저장하지 않음)
2. LATCHOPS_API_TOKEN 환경 변수
3. OS 자격 증명 저장소(auth login을 사용한 경우)
```

---

## 4. 표준 수집 경로

### 4.1 `POST /api/v1/cli/incidents/ingest`

**인증:** `Authorization: Bearer <token>`(운영 환경에서 필수).

**헤더:**

```
Authorization: Bearer lops_live_k7mNpQxR2vLwY9zA.xK9mP2nQ7vR4wL8jH3fG6dS1aZ5cV0bN...
Idempotency-Key: <uuid>          # 필수
Content-Type: application/json
X-LatchOps-CLI-Version: 1.0.0
```

**요청:**

```typescript
{
  snapshot: SnapshotV1;
  clientRequestId?: string;
  metadata?: { hostname?: string; ci?: { provider?: string; runId?: string } };
}
```

**응답 `201` / `200`(기존 결과를 다시 반환할 때):**

```typescript
{
  incidentId: string;
  repositoryId: string;
  organizationId: string;
  lifecycleStatus: IncidentStatus;
  url: string;
  analysis: { incidentType: string; summary: string; risk: string };
  idempotency: { key: string; replayed: boolean };
  legacySessionId?: string;  // 마이그레이션 기간에만 사용
}
```

### 4.2 수집 흐름

```
1. verifyCliToken → organizationId(요청 본문에서 가져오지 않음)
2. assertOrgWritable(organizationId)
3. Idempotency-Key 헤더가 있는지 확인
4. parseSnapshot(body.snapshot)
5. 멱등성 기록 확인(orgId + key + requestHash)
6. repositoryService.upsertRepository(orgId, snapshot)
7. incidentService.ingest({ orgId, repositoryId, snapshot, source: 'cli' })
   — 필수 감사 이벤트와 멱등성 기록을 포함해 단일 트랜잭션으로 처리
8. 응답 반환(이중 쓰기가 켜져 있으면 legacySessionId 포함)
```

### 4.3 멱등성

`PHASE_4A_DESIGN.md` §4.11을 참고한다. `IdempotencyRecord.incidentId`에는 `Incident`를 참조하는 실제 외래 키 제약이 있다. 키와 요청 본문의 해시가 모두 같으면 기존 인시던트를 다시 반환한다(HTTP 200). 키는 같은데 본문이 다르면 409를 반환한다.

### 4.4 요청 크기 제한

요청 본문은 최대 **5 MB**다. 초과하면 `413 PAYLOAD_TOO_LARGE`로 거부한다.

---

## 5. 로컬 익명 모드

### 5.1 설정

```bash
# apps/web/.env.local (개발 환경에서만 사용)
LATCHOPS_ALLOW_ANONYMOUS_INGEST=true
LATCHOPS_TOKEN_PEPPER=dev-only-pepper-change-me   # 개발 환경에서는 선택 사항
```

기본값은 `LATCHOPS_ALLOW_ANONYMOUS_INGEST=false`다. 운영 환경에서는 익명 수집을 허용하지 않는다(`NODE_ENV=production`이면 익명 플래그를 무시하며 pepper가 필수다).

### 5.2 동작

| 모드 | `/api/snapshots/ingest` | `/api/v1/cli/incidents/ingest` |
|---|---|---|
| 운영 환경(기본값) | **410 Gone**을 반환하거나 토큰을 요구하는 경로에 위임 | Bearer 토큰 필수 |
| 로컬 개발 환경, 플래그 켬 | 기존 익명 수집 허용 | Bearer 토큰 필수(테스트 토큰 사용) |
| 로컬 개발 환경, 플래그 끔 | 401 | 401 |

**이유:** 개발 환경에서도 CLI는 항상 토큰 인증 경로를 사용하므로 연동이 올바른지 확인할 수 있다. 기존 웹 익명 수집은 대시보드 테스트에만 사용한다.

---

## 6. 기존 경로 변경

### 6.1 `POST /api/snapshots/ingest`

Phase 4C 구현 시 다음 옵션 중 하나를 선택한다.

**옵션 A(권장):** 운영 환경에서는 전환 안내 메시지와 함께 `410 Gone`을 반환한다.

**옵션 B:** 유효한 Bearer 토큰이 있으면 v1 수집 경로에 위임하고, 없으면 401을 반환한다.

`apps/cli/src/commands/send.ts`를 다음과 같이 변경한다.

- `Authorization: Bearer $LATCHOPS_API_TOKEN` 헤더를 보낸다.
- `Idempotency-Key: cli-${uuid}` 헤더를 보낸다.
- `/api/v1/cli/incidents/ingest`로 요청을 보낸다.
- 기존 결과가 `200`으로 반환되는 응답을 처리한다.
- `401`이면 오류 원인과 설정 방법을 명확히 안내한다.

---

## 7. 저장소 식별(운영 경로)

### 7.1 상태 엔진 캡처

다음 수집기를 추가한다(Phase 4B 선행 작업).

- `git remote -v` → `remotes[]`
- `git rev-list --max-parents=0 HEAD` → `rootCommitOid`

### 7.2 수집 과정에서 지문 사용

`repositoryService.upsertRepository(orgId, snapshot)`:

1. `computeFingerprint(snapshot)`으로 지문을 계산한다. 부수 효과가 없는 순수 함수이며 테스트 입력과 기대 결과를 준비한다.
2. `(organizationId, fingerprint)`를 기준으로 `upsert`한다.
3. `lastSeenAt`, `displayName`, `primaryRemote`를 갱신한다.

### 7.3 목록 응답에서 민감한 값 제외

저장소 목록 응답에서 절대 경로를 **제외**한다. 응답에는 `id`, `fingerprint`, `displayName`, `primaryRemote`, `missingRemote`, `lastSeenAt`, `incidentCount`를 포함한다.

---

## 8. 필수 테스트

| 확인할 내용 | 파일 |
|---|---|
| 유효한 토큰으로 수집 | `cli-ingest.test.ts` |
| 유효하지 않거나 형식이 잘못된 토큰 | `cli-credential-service.test.ts` |
| 형식이 잘못된 토큰(길이 불일치) | `cli-credential-service.test.ts` |
| 등록되지 않은 tokenId에 대한 비교용 HMAC 처리 시간 | `cli-credential-service.test.ts` |
| 유효한 tokenId와 잘못된 secret | `cli-credential-service.test.ts` |
| 만료된 토큰 | `cli-credential-service.test.ts` |
| 폐기된 토큰 | `cli-credential-service.test.ts` |
| 해시만 저장하고 DB에 평문을 남기지 않음 | `cli-credential-service.test.ts` |
| 유일성 제약을 적용해 tokenId를 저장 | `cli-credential-service.test.ts` |
| 생성 시 토큰을 한 번만 표시 | `cli-credential-service.test.ts` |
| 로그에 토큰이 남지 않음 | 수동 확인 및 로그 내용 검증 테스트 |
| 운영 환경에서 pepper 없이 시작 | `cli-credential-service.test.ts` → 시작하지 않음 |
| 요청 본문으로 다른 조직을 지정할 수 없음 | `cli-ingest.test.ts` |
| 기본적으로 익명 접근 거부 | `cli-ingest.test.ts` |
| 로컬에서 `LATCHOPS_ALLOW_ANONYMOUS_INGEST=true`가 동작 | `cli-ingest.test.ts` |
| 멱등성 키로 기존 결과를 다시 반환 | `idempotency.test.ts` |
| 멱등성 충돌(같은 키, 다른 본문) | `idempotency.test.ts` |
| 크기 제한을 초과한 요청 거부 | `cli-ingest.test.ts` |
| 원격 저장소 URL 정규화 | `fingerprint.test.ts` |
| URL에서 인증 정보 제거 | `fingerprint.test.ts` |
| 원격이 없는 저장소 | `fingerprint.test.ts` |
| 인증 실패 요청의 빈도 제한 | `cli-credential-service.test.ts` |
| 인증 정보 생성·폐기와 감사 기록을 같은 트랜잭션에서 처리 | `cli-credential-service.test.ts` |
| 사용자 삭제 시 createdBy에 SetNull 적용 | `cli-credential-service.test.ts` |

---

## 9. CLI 변경 사항

### 9.1 `send.ts`

```typescript
const token = process.env.LATCHOPS_API_TOKEN;
if (!token) {
  console.error('LATCHOPS_API_TOKEN is required. Create a token in the dashboard or run: latchops auth login');
  process.exit(2);
}

const idempotencyKey = `cli-${randomUUID()}`;
const response = await fetch(`${apiUrl}/api/v1/cli/incidents/ingest`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    'Idempotency-Key': idempotencyKey,
    'X-LatchOps-CLI-Version': '1.0.0',
  },
  body: JSON.stringify({ snapshot }),
});
```

### 9.2 `doctor.ts`

`LATCHOPS_API_TOKEN`이 설정되어 있고 형식이 올바른지 검사한다(`/^lops_live_[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/`).

### 9.3 종료 코드

| 코드 | 의미 |
|---|---|
| 0 | 성공 |
| 1 | 실행 오류 |
| 2 | 토큰이 없거나 유효하지 않음 |
| 3 | Git 저장소가 아님 |
| 4 | 진단에서 문제 발견 |
| 5 | 검증이 끝나지 않음 |

---

## 10. 문서 업데이트(4C)

- `apps/cli/README.md` — 토큰 설정, 환경 변수, 인증 명령, 토큰 형식
- `apps/web/.env.example` — `LATCHOPS_ALLOW_ANONYMOUS_INGEST`, `LATCHOPS_TOKEN_PEPPER`(운영 환경에서 필수)
- `DEPLOYMENT_GUIDE.md` — 토큰 생성, pepper 요구 사항, 운영 환경에서 익명 수집 금지
- 루트 `README.md` — CLI 인증 선행 조건

---

## 11. 검증(Phase 4C 완료 기준)

전체 검증을 실행하고 아래 명령으로 실제 CLI가 기본 동작을 하는지도 확인한다.

```bash
# 유효한 토큰 사용
latchops send

# 잘못된 토큰 사용(종료 코드 2 또는 API 401 예상)
LATCHOPS_API_TOKEN=invalid latchops send

# 기본 설정에서 익명 요청 거부
curl -X POST http://localhost:3000/api/snapshots/ingest -d '{}'  # 401/410 예상
```

---

## 12. 승인 절차

```text
Phase 4C approved. Continue with Phase 4D.
```
