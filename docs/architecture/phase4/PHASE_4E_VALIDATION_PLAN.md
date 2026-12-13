# 4E 단계 — 최소한의 UI 전환, 보안 검토 및 전체 회귀 테스트 계획

[English](./PHASE_4E_VALIDATION_PLAN.en.md)

> **선행 조건:** 4D 단계 승인 완료.
> **범위:** 조직 정보를 반영하기 위한 최소한의 UI 변경, 보안 검토, 적대적 입력과 상황에 대한 테스트, 문서 업데이트, 4단계 최종 보고서.

---

## 1. 목표

현재 UI가 새 도메인 모델을 사용하도록 바꿉니다. 7단계의 인시던트 룸 재설계는 **이번에 하지 않습니다.** 보안 검토와 전체 회귀 테스트를 마칩니다.

---

## 2. 최소한의 UI 변경

### 2.1 변경 범위

| 영역 | 변경 내용 |
|---|---|
| 조직 선택 | 사용자가 여러 조직에 속해 있으면 헤더나 사이드바에 조직 선택 메뉴 표시 |
| 인시던트 목록 | `/history`와 대시보드에서 `/api/v1/organizations/[orgId]/incidents` 사용 |
| 인시던트 상세 | `GitSession.status` 대신 `lifecycleStatus` 배지 표시 |
| 저장소 | `displayName`과 `primaryRemote` 표시(절대 경로는 표시하지 않음) |
| 검증 이력 | `VerificationRun` 기록을 목록으로 표시 |
| 멤버 역할 | 조직에서 현재 사용자의 역할 표시 |
| 조직이 없는 상태 | 빈 화면에 조직 생성 또는 로그인 안내 표시 |
| CLI 토큰 관리 | 간단한 관리자 페이지에서 생성(토큰은 한 번만 표시), `tokenId`로 목록 표시, 폐기 |
| 계획 탭 | 구조는 유지하고 새 모델에서 `RecoveryPlanV1`을 읽음 |
| 충돌 탭 | 스냅샷 JSON에서 읽음(레거시 `ConflictFile`에 의존하지 않음) |

### 2.2 변경 범위에서 제외

- 인시던트 룸 전면 재설계(7단계)
- 가짜 분석 데이터나 지표
- 결제 UI
- GitHub 연동 UI
- 정책 엔진 UI

### 2.3 페이지별 변경

| 페이지 | 변경 내용 |
|---|---|
| `/dashboard` | 현재 조직 정보 표시, v1 라우트로 가져오기, 토큰 관리 링크 제공 |
| `/history` | 테넌트 범위로 제한한 인시던트 목록, `lifecycleStatus` 필터 |
| `/incident/[id]` | `lifecycleStatus` 배지, 저장소 정보, 검증 이력 |
| `/auth/signin` | 로그인 → 개인 조직 확인 또는 생성 → 대시보드로 이동 |
| `/settings/tokens` (신규) | CLI 자격 증명 관리(관리자 이상) |
| `/settings/organization` (신규) | 조직 이름과 구성원 목록(관리자 이상) |

### 2.4 API 클라이언트 변경

`/api/sessions`를 직접 호출하는 대신 조직 범위가 지정된 v1 엔드포인트를 사용합니다. `/incident/[id]` 페이지 라우트는 유지합니다. 레거시 ID 연결 덕분에 URL은 바뀌지 않습니다.

---

## 3. 보안 검토 체크리스트

권한 및 보안 검토 에이전트는 4E 단계를 승인하기 전에 모든 항목을 검토해야 합니다.

### 3.1 라우트

- [ ] 모든 `/api/v1/*` 라우트가 적절한 `require*` 권한 검사 함수를 호출함
- [ ] 어떤 라우트도 요청 본문의 `organizationId`로 권한을 판단하지 않음
- [ ] CLI 수집 라우트에 CORS를 허용하지 않음(CLI 전용)
- [ ] 레거시 호환 라우트가 v1과 동일한 권한 검사 로직에 위임함

### 3.2 테넌트 쿼리

- [ ] 데이터 접근 계층에서 테넌트 모델을 조회할 때 테넌트 범위 없이 `findUnique({ where: { id } })`를 호출하지 않음
- [ ] 목록 엔드포인트가 인증 컨텍스트의 `organizationId`로 결과를 제한함
- [ ] 다른 테넌트의 ID로 요청하면 404를 반환함(자동화된 테스트 매트릭스)

### 3.3 데이터 변경

- [ ] 보관 처리된 조직에 대한 쓰기 요청은 403을 반환함
- [ ] 조회자 역할은 POST/PATCH/DELETE를 할 수 없음
- [ ] 마지막 소유자를 제거하거나 더 낮은 역할로 변경할 수 없음
- [ ] 상태를 전환하려면 해당 권한이 있는 역할이 필요함

### 3.4 토큰 관리

- [ ] 생성 시 토큰 원문을 한 번만 표시함
- [ ] 목록 엔드포인트에는 `tokenId`만 포함하며 비밀값과 해시는 포함하지 않음
- [ ] 후보 수를 제한해서 검색하지 않고 `tokenId`로 직접 조회함
- [ ] 운영 환경에 `LATCHOPS_TOKEN_PEPPER`가 없으면 시작하지 않음
- [ ] 폐기된 토큰으로 수집 요청을 하면 실패함
- [ ] 로그, 트레이스, 오류 응답에 토큰을 포함하지 않음
- [ ] 토큰 생성·폐기와 감사 기록 저장이 같은 트랜잭션에서 처리됨(실패하면 변경도 롤백)

### 3.5 목록 응답에서 민감한 내용 제외

- [ ] 목록 응답에 `repoRoot` 절대 경로가 없음
- [ ] 목록 엔드포인트 응답에 스냅샷 JSON이 없음
- [ ] 목록 엔드포인트 응답에 충돌 파일의 내용이 없음
- [ ] 감사 이벤트에 IP 주소를 저장하지 않음(4단계에서 제외)

### 3.6 인시던트 상세

- [ ] 권한이 있는 구성원만 전체 산출물을 볼 수 있음
- [ ] JSON이 손상된 경우 DB 원본을 담은 500 응답 대신 409를 반환함

### 3.7 레거시 호환성

- [ ] 레거시 ID로 조회해도 조직 권한 검사를 우회할 수 없음
- [ ] 레거시 호환 라우트에서 익명 레거시 세션이 노출되지 않음

### 3.8 감사 기록의 트랜잭션 무결성

- [ ] 필수 감사 기록 저장에 실패하면 데이터 변경도 롤백함(소유권 이전, 역할 변경, 보관 처리, 상태 전환, 계획 재생성, 자격 증명 생성·폐기)
- [ ] 관측용 감사 기록 저장에 실패해도 파이프라인은 롤백하지 않음
- [ ] 개인 조직 생성에 `personalOwnerUserId @unique`를 사용하고, 동시 요청 시 재시도를 테스트함

---

## 4. 마이그레이션 에이전트 검증

- [ ] 빈 데이터베이스에서 `prisma migrate deploy` 성공
- [ ] 기준 마이그레이션을 적용 완료로 표시한 뒤 3단계 스키마에서 `prisma migrate deploy` 성공
- [ ] 백필 미리 실행에서 예상한 보고서가 생성됨
- [ ] 백필 적용 후 정합성 검사에서 차이가 0
- [ ] 백필을 다시 실행해도 중복이 없음
- [ ] 롤백 문서의 내용이 정확함(일회용 DB에서 확인)

---

## 5. 적대적 상황 테스트 매트릭스

테스트 에이전트는 다음 테스트를 실행하고 결과를 기록해야 합니다.

| 테스트 상황 | 예상 결과 |
|---|---|
| 다른 테넌트의 인시던트 ID(조직 A의 토큰, 조직 B의 인시던트) | 404 |
| 다른 테넌트의 인시던트 ID(조직 A의 사용자, 조직 B의 인시던트) | 404 |
| 조회자가 POST로 계획 재생성 요청 | 403 |
| 조회자가 POST로 검증 요청 | 403 |
| 구성원이 사유 없이 인시던트를 기각 | 400 |
| 관리자가 유일한 소유자를 제거 | 409/403 (`transferOwnership`을 먼저 해야 함) |
| `transferOwnership` 동시 요청 | 하나만 성공, 다른 요청은 409 |
| `ensurePersonalOrganization` 동시 요청 | 조직 하나만 생성 |
| 보관 처리된 조직에 수집 요청 | 403 |
| 보관 처리된 조직에서 상태 전환 요청 | 403 |
| 허용되지 않은 상태 전환(`resolved` → `detected`) | 409 |
| `detected`에서 검증 요청 | 409 |
| `triaged`에서 검증 요청 | 409 |
| `resolved`를 다시 열지 않고 검증 요청 | 409 |
| `dismissed`를 다시 열지 않고 검증 요청 | 409 |
| `plan_ready`에서 검증 요청 | 200 → `verification_pending` |
| `recovery_in_progress`에서 검증 요청 | 200 → `verification_pending` |
| `verification_pending`에서 검증 재요청 | 200 (새 `VerificationRun` 생성) |
| 다시 연 뒤 검증 요청 | `resolved → triaged → ...` 이후 200 |
| 인시던트 생성 시 다른 조직의 `repositoryId` 지정 | 409 또는 DB가 거부 |
| 형식이 잘못된 CLI 토큰(구간 길이 오류) | 401 |
| 등록되지 않은 `tokenId`(더미 HMAC 처리 경로) | 401 |
| 상태 전환 동시 요청 | 하나만 성공, 다른 요청은 409 |
| 폐기된 토큰으로 수집 요청 | 401 |
| 만료된 토큰으로 수집 요청 | 401 |
| 토큰을 폐기한 뒤 같은 토큰으로 다시 요청 | 401 |
| 운영 환경에서 익명 수집 요청(플래그 없음) | 401/410 |
| 수집 요청 본문에 악의적으로 지정한 `organizationId` | 무시하고 토큰에서 조직을 확인 |
| 요청 본문에 위조된 저장소 지문을 넣음 | 무시하고 서버에서 직접 계산 |
| 손상된 `planJson` 조회 | 409 |
| 크기 제한을 초과한 수집 페이로드(5MB 초과) | 413 |
| 같은 멱등성 키로 재요청(본문 동일) | 200, 동일한 인시던트 |
| 멱등성 키 충돌(본문 다름) | 409 |
| 잘못된 토큰으로 요청해 호출 제한을 초과함 | 429 |
| 유효한 `tokenId`와 잘못된 비밀값 | 401 |
| `LATCHOPS_TOKEN_PEPPER` 없이 운영 환경 시작 | 프로세스 종료 또는 시작 오류 |
| 필수 감사 기록 저장 실패 | 데이터 변경 롤백 |
| 수집 시 이중 쓰기의 원자성 | `Snapshot`의 외래 키 둘 다 설정되거나 둘 다 설정되지 않음 |

---

## 6. CLI 스모크 테스트

```bash
# 준비
export LATCHOPS_API_TOKEN=lops_live_k7mNpQxR2vLwY9zA.xK9mP2nQ7vR4wL8jH3fG6dS1aZ5cV0bN8yT2uI5oP7qW3eR6tY9uI0oP
export LATCHOPS_API_URL=http://localhost:3000

# 유효한 토큰으로 전송
pnpm cli send

# 인증 상태 확인(구현되어 있는 경우)
pnpm cli auth status

# 유효하지 않은 토큰
LATCHOPS_API_TOKEN=invalid pnpm cli send  # 실패해야 함

# 폐기된 토큰(UI에서 폐기한 뒤 사용)
LATCHOPS_API_TOKEN=<revoked> pnpm cli send  # 401 반환 예상

# 익명 수집(운영 모드)
curl -X POST $LATCHOPS_API_URL/api/snapshots/ingest \
  -H 'Content-Type: application/json' \
  -d '{"snapshot":{}}'  # 401/410 반환 예상

# 로컬 익명 수집(개발 환경 전용)
LATCHOPS_ALLOW_ANONYMOUS_INGEST=true pnpm dev:web
# 레거시 수집은 대시보드 테스트에 한해 동작할 수 있음
```

---

## 7. 데이터베이스 테스트 매트릭스

| 데이터베이스 상태 | 테스트 |
|---|---|
| 빈 DB(마이그레이션 배포만 적용) | 조직 생성, 수집, 상태 전환 |
| 3단계의 대표 테스트 데이터 | 백필 미리 실행, 적용, 정합성 검사 |
| 일부만 마이그레이션됨(백필 도중 중단) | 재개, 정합성 검사 |
| 4D 이후(레거시 모델과 새 모델 공존) | 호환 라우트와 v1 라우트 |

**CI:** 임시 Postgres 서비스 컨테이너와 `TEST_DATABASE_URL`을 사용합니다. 공통 초기화 단계에서 `prisma migrate deploy`를 실행합니다.

---

## 8. 전체 검증 명령

```bash
pnpm install
pnpm --filter @latchops/web exec prisma format
pnpm --filter @latchops/web exec prisma validate
pnpm --filter @latchops/web exec prisma generate
pnpm run lint
pnpm -r typecheck
pnpm -r test
pnpm run build:cli
pnpm build:web
```

**4E 추가 검증:**

```bash
pnpm migrate:phase4 --dry-run
pnpm migrate:phase4 --reconcile  # 백필을 적용한 테스트 DB에서 실행
```

---

## 9. 문서 업데이트

| 파일 | 변경 내용 |
|---|---|
| `README.md` | 멀티테넌트 개요, CLI 토큰 설정, 조직 모델 |
| `apps/cli/README.md` | `LATCHOPS_API_TOKEN`, 인증 명령, 멱등성 |
| `DEPLOYMENT_GUIDE.md` | `prisma migrate deploy`, 토큰 페퍼, 운영 환경의 익명 수집 차단 |
| `apps/web/.env.example` | 새 환경 변수 |
| `docs/architecture/TARGET_ARCHITECTURE.md` | 4단계 완료 상태 |
| `docs/architecture/MIGRATION_PLAN.md` | 4단계 완료 표시 |
| `docs/architecture/phase4/MIGRATION_RUNBOOK.md` | 백필, 롤백, 정합성 검사 |
| 토큰 보안 지침 | `DEPLOYMENT_GUIDE` 또는 별도 섹션에 작성 |
| 조직 및 역할 문서 | README 또는 `docs/architecture/phase4/ROLES.md`에 작성 |

---

## 10. 4단계 최종 보고서에 담을 내용

`docs/architecture/phase4/reports/PHASE_4_FINAL_REPORT.md`에 저장합니다.

1. 최종 도메인 모델 요약
2. 적용한 마이그레이션(이름 목록)
3. 관계형 데이터와 JSON으로 각각 저장할 항목(확정안)
4. 실제 구현한 상태 전환 모델
5. 권한 모델(역할, 기본 권한 검사 함수)
6. 실제 구현한 CLI 토큰 설계
7. 실제 구현한 저장소 지문과 테스트 입력 예시 수
8. 백필 결과(스테이징 실행 집계)
9. 호환 라우트(호환 계층의 동작)
10. UI 전환(변경한 페이지)
11. 테스트 수(4단계 전후)
12. 마이그레이션 검증 결과
13. 보안 검토에서 발견한 문제와 수정 사항
14. 남은 위험 요소
15. 롤백 절차(운영 절차 문서 링크)
16. 5단계 진행 가능 여부에 대한 권고

---

## 11. 테스트 수 목표

| 패키지 | 3단계 기준 | 4단계 목표(예상) |
|---|---|---|
| state-engine | 45 | 50+ (원격 저장소 및 루트 수집기) |
| recovery-engine | 73 | 73 (변경 없음) |
| cli | 9 | 15+ (인증 및 전송 변경) |
| web | 16 | 80+ (도메인, 권한 검사, 통합 테스트) |
| **합계** | **143** | **220+** |

---

## 12. 승인 문구

`PHASE_4_FINAL_REPORT.md`를 완료한 뒤 다음과 같이 승인합니다.

```text
Phase 4 approved. Continue with Phase 5.
```

(5단계 범위는 별도로 정합니다. GitHub App과 설치 모델을 다룰 가능성이 높습니다.)
