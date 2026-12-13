# LatchOps CLI

[English](./README.en.md)

Git 저장소를 읽기 전용으로 진단하고, 같은 입력에 대해 항상 같은 복구 계획을 생성하며 복구 결과를 검증하는 CLI입니다. 이 명령은 LLM이나 네트워크 연결 없이 로컬에서 실행됩니다.

<a name="installation"></a>

## 설치

Node.js 20.9 이상과 Git이 필요합니다. 다음 명령으로 독립 실행형 패키지를 설치하거나 실행할 수 있습니다.

```sh
npm install -g latchops
lops --help
npx --package=latchops lops --help
```

전역 설치 후에는 `latchops`와 `lops`를 모두 사용할 수 있습니다.

## 소스 코드에서 실행

```bash
# From repository root
pnpm install
pnpm build:cli

# Read-only SnapshotV1 JSON
pnpm cli snapshot --pretty
pnpm cli snapshot -o diagnostics.json

# Deterministic diagnosis / plan / verify, all local
pnpm cli diagnose --json
pnpm cli plan --output plan.json
pnpm cli verify --plan plan.json
pnpm cli doctor

```

## 공개 인시던트 룸과 비공개 Review

확인하려는 저장소에서 `lops snapshot --output snapshot.json`을 실행하세요. 호스팅된 대시보드에 로그인한 뒤 JSON 파일을 업로드하세요. 인시던트 룸에서는 진단 결과와 복구 계획을 볼 수 있으며, 후속 스냅샷을 올리면 검증 결과도 확인할 수 있습니다. [대시보드 열기](https://latchops.dev/dashboard)

근거에 기반한 AI 설명과 승인 기능을 사용하고, 지원되는 테스트 데이터에 대해 격리된 환경에서 복구를 수행하려면 비공개 Recovery Review를 사용하세요. 가져온 저장소는 읽기 전용으로 유지됩니다. [소스 ZIP과 로컬 설정 가이드 다운로드](https://github.com/azizbekdevuz/LatchOps/releases/latest/download/latchops-submission-22013143.zip)

### 토큰으로 인증하는 CLI 업로드

CLI 토큰을 발급받은 뒤 셸에서 `LATCHOPS_API_TOKEN`을 설정하고 다음 명령을 실행하세요.

```sh
lops send --api-url https://latchops.dev --open
```

`lops send`는 `POST /api/v1/cli/incidents/ingest`로 요청을 보냅니다. 조직 소유자와 관리자는 인증이 필요한 `/api/v1/organizations/{orgId}/cli-credentials` API로 토큰을 관리합니다. API는 토큰을 생성할 때만 비밀 값을 반환합니다. 현재 대시보드에서는 로그인 세션을 이용해 JSON을 업로드할 수 있으며, CLI 토큰은 필요하지 않습니다.

| 변수 | 용도 |
|---|---|
| `LATCHOPS_API_TOKEN` | Bearer 토큰 (`lops_live_<16-char-id>.<43-char-secret>`) |
| `LATCHOPS_API_URL` | API 기본 URL (기본값: `http://localhost:3000`) |

`lops doctor`는 토큰이 설정되어 있는지와 형식이 올바른지 확인합니다. 토큰이 없거나 유효하지 않으면 `send`는 종료 코드 **2**를 반환합니다.

### 재시도 시 멱등성 보장 (클라이언트 상태)

`lops send`는 업로드하기 전에 **전송 대기 기록**을 저장합니다. 네트워크 오류 후 재시도할 때 같은 `Idempotency-Key`를 사용하기 위해서입니다.

| 플랫폼 | 상태 파일 위치 |
|---|---|
| Linux / macOS | `~/.latchops/pending-sends.json` |
| Windows | `%LOCALAPPDATA%\LatchOps\pending-sends.json` |

- **요청 본문의 해시**와 **API 오리진**이 전송 대기 기록과 일치하면 키를 재사용합니다.
- 성공이 확인되거나(2xx) 재시도할 수 없는 오류가 발생하면(400/401/403/413/409) 전송 대기 기록을 삭제합니다.
- 시간 초과나 5xx 응답처럼 처리 결과가 확실하지 않으면 안전하게 재시도할 수 있도록 키를 유지합니다.
- 기록을 읽을 때 **7일**이 지난 항목을 삭제합니다.
- 권한 설정이 지원되는 환경에서는 파일을 `0600`, 디렉터리를 `0700`으로 만듭니다.
- Bearer 토큰은 상태 파일에 **절대** 저장하지 않습니다.
- CI에서 키를 직접 지정하려면 `lops send --idempotency-key <key>`를 사용하세요.

루트 `package.json`의 스크립트 `"cli": "pnpm --filter latchops start"`는 인자를 빌드된 CLI(패키지 내부의 `latchops` 실행 파일)에 전달합니다.

## 명령

| 명령 | 설명 |
|---------|-------------|
| `snapshot` | 저장소 상태를 `SnapshotV1` JSON으로 캡처 |
| `diagnose` | 저장소 상태를 캡처하고 같은 입력에 대해 동일한 분류 결과(`RepoSignalsV1`)를 출력 |
| `plan` | 같은 입력에 대해 동일한 권장 복구 계획(`RecoveryPlanV1`)을 생성하며, 명령은 실행하지 않음 |
| `verify` | 이전에 저장한 계획 파일을 기준으로 복구 진행 상황을 검증 |
| `doctor` | 로컬 환경(git, 저장소, 읽기 전용 명령, 런타임)을 점검 |
| `send` | 저장소 상태를 캡처하고 `/api/v1/cli/incidents/ingest`로 POST 요청을 보냄 (`LATCHOPS_API_TOKEN` 필요) |

### 옵션

**snapshot**

- `-o, --output <file>` — JSON을 표준 출력 대신 파일에 저장
- `--pretty` — 읽기 쉽게 정렬한 JSON 출력

**diagnose**

- `--json` — 진단 신호를 JSON으로 출력

**plan**

- `--json` — 계획을 JSON으로 출력
- `-o, --output <file>` — 나중에 검증할 수 있도록 계획을 파일에 저장
- `-a, --alternative <id>` — 대안이 있는 경우 지정한 복구 경로 선택

**verify**

- `-p, --plan <file>` — `lops plan --output`으로 생성한 계획 파일의 경로
- `--json` — 검증 결과를 JSON으로 출력

**doctor**

- `--json` — 점검 결과를 JSON으로 출력
- `-u, --api-url <url>` — API URL의 형식을 검증 (선택 사항)
- `--check-api` — API에 연결할 수 있는지도 확인 (`--api-url` 필요)

**send**

- `-u, --api-url <url>` — API 기본 URL (기본값: `http://localhost:3000`)
- `-o, --open` — 브라우저에서 인시던트 URL 열기

**환경 변수:** `LATCHOPS_API_URL`을 설정하면 기본 API URL을 대신 사용합니다.

종료 코드는 고정되어 있으며 `apps/cli/src/exit-codes.ts`에 문서화되어 있습니다 (`0` 성공/문제 없음, `1` 실행 중 오류, `2` 사용법 오류, `3` 저장소가 아니거나 git이 없음, `4` 문제 발견, `5` 검증 미완료).

## 로컬 tarball에서 설치

워크스페이스 루트에서 독립 실행형 CLI를 빌드하고 패키징하세요. 내부 패키지도 함께 묶입니다.

```powershell
pnpm build:cli
pnpm --dir apps/cli pack
npm install -g ./apps/cli/latchops-1.0.3.tgz
lops --version
```
