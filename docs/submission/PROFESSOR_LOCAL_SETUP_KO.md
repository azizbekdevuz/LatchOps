# LatchOps 로컬 설치와 검증

[English](./PROFESSOR_LOCAL_SETUP_KO.en.md)

과제 제출용 [소스 ZIP](https://github.com/azizbekdevuz/LatchOps/releases/latest/download/latchops-submission-22013143.zip)을 풀거나 아래 명령으로 [GitHub main](https://github.com/azizbekdevuz/LatchOps/tree/main)을 내려받습니다. PowerShell을 열고 `pnpm-workspace.yaml`이 있는 폴더로 이동합니다. Git, Node.js 24, pnpm 9.15.0 및 의존성을 설치할 인터넷 연결이 필요합니다.

```powershell
git clone https://github.com/azizbekdevuz/LatchOps.git
cd LatchOps
```

## 1. 개인 PC에서 비공개 Recovery Review 열기

```powershell
git --version
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm review:setup
pnpm --filter @latchops/web db:generate
$env:AUTH_URL = 'http://127.0.0.1:3000'
$env:AUTH_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
pnpm review:dev
```

브라우저에서 [127.0.0.1:3000/review](http://127.0.0.1:3000/review)를 엽니다. 기본 실습에는 PostgreSQL, Docker, VPS 계정, API 키가 필요하지 않습니다. 처음 사용할 때 SQLite 파일 `apps/web/.review-data/review.db`와 테이블이 자동으로 생성됩니다. 기존 운영 환경 파일을 복사할 필요는 없습니다. `db:generate`는 웹 인증 코드에서 사용하는 Prisma 클라이언트를 생성하며 PostgreSQL에 접속하지 않습니다.

프로덕션 빌드를 시험할 때는 개발 서버를 종료하고 `pnpm build:vercel`을 실행한 뒤 같은 환경에서 `pnpm review:start`를 실행합니다. 일반 `pnpm start`는 공개 웹 모드이므로 로컬에서도 `/review`가 404입니다. 포트를 바꾸려면 실행 전에 `$env:PORT = '3100'`과 `$env:AUTH_URL = 'http://127.0.0.1:3100'`을 같은 창에 설정하고 URL의 포트도 바꿉니다.

## 2. 샘플과 본인 저장소로 검증

- **격리 복구 실습.** 내장 S03(결제 설정과 소스 두 파일)을 요청자 Minji로 엽니다. 승인 없이 격리 실행을 요청해 차단을 확인합니다. 별도 승인자 Jun으로 전환해 사유를 적고 병합 완료 대안을 승인합니다. Minji로 다시 전환해 격리 실행을 요청합니다. 임시 Git 저장소의 충돌 파일 수가 2에서 0으로 줄고 검증이 완료됐는지 확인합니다.
- **실제 병합 충돌 검토.** npm CLI 설치 후 두 번째 PowerShell에서 현재 병합 충돌이 있는 저장소로 이동합니다. 아래 명령으로 스냅샷을 만든 뒤 `/review`의 **CLI 스냅샷 가져오기**에서 요청자나 승인자로 **JSON 파일 선택**을 누르고 **스냅샷 가져오기**를 누릅니다. 파일을 선택하면 입력란에 JSON이 채워지고 가져오기 버튼을 눌러야 검토가 열립니다. 원본 저장소는 읽기 전용입니다. 실제 저장소의 충돌은 개발자가 직접 해결합니다.

```powershell
npm install -g latchops@1.0.3
lops --version
git status --short
lops snapshot --output "$env:TEMP\latchops-snapshot.json"
```

PowerShell이 npm의 스크립트 실행을 막으면 `lops.cmd`를 사용합니다. 충돌 저장소가 없다면 프로젝트 루트에서 `node demos/campus-checkout/create-payments-conflict.mjs`를 실행하세요. 이 명령은 영상의 두 파일 충돌을 임시 저장소에 만들고 해당 경로를 출력합니다. 별도 준비 없이 Review의 내장 S03을 열어도 됩니다. 스냅샷에는 민감한 정보가 포함될 수 있으므로 외부에 공개하지 않습니다.

## 3. 설명 선택 사항

**무료 재현.** 근거와 승인 실습에는 모델이 필요하지 않습니다. 설명 전송과 검증까지 확인하려면 별도 창에서 아래 로컬 테스트 응답 서버를 실행합니다.

```powershell
$env:REVIEW_E2E_MODEL_PORT = '11435'
node apps/web/e2e/review-model.mjs
```

Review 서버를 실행하는 창에서 아래 설정을 적용한 뒤 서버를 다시 시작합니다. 이 설정은 현재 PowerShell 세션에만 적용됩니다.

```powershell
$env:REVIEW_MODEL_PROVIDER = 'ollama'
$env:REVIEW_OLLAMA_URL = 'http://127.0.0.1:11435'
$env:REVIEW_OLLAMA_MODEL = 'offline-review-fixture'
$env:REVIEW_ACTORS = ''
pnpm review:dev
```

S03에서 근거 사용에 동의한 뒤 **설명 생성**을 선택합니다. 이 모드는 미리 정의된 로컬 테스트 응답을 사용합니다. 실제 Ollama를 쓰려면 Ollama를 로컬에서 실행하고 이미 설치된 모델 이름을 `REVIEW_OLLAMA_MODEL`에 지정합니다.

**실제 Claude 설명.** 기존 설정을 유지하거나, `apps/web/.env.local`에 아래 키를 설정합니다. 꺾쇠괄호 값은 예시이며 실제 값으로 바꿉니다. 전용 Anthropic 워크스페이스를 사용하고 공급자 한도와 남은 금액을 확인합니다. 파일은 Git이나 제출물에 넣지 않습니다.

```dotenv
REVIEW_MODEL_PROVIDER=anthropic
REVIEW_ANTHROPIC_API_KEY=<전용 Anthropic API 키>
REVIEW_ANTHROPIC_VERIFIED_ALLOWANCE_USD=<확인한 가용 금액, 0 초과 10 USD 이하>
REVIEW_ACTORS=[{"id":"requester","name":"Requester","role":"requester","token":"<서로 다른 임의 토큰 1>"},{"id":"approver","name":"Approver","role":"approver","token":"<서로 다른 임의 토큰 2>"}]
```

토큰마다 PowerShell의 `[guid]::NewGuid().ToString('N')`을 새로 실행해 별도 값을 만듭니다. 부모 셸의 `REVIEW_*` 값은 파일보다 우선합니다. 무료 테스트에 사용한 셸을 닫고 새 창을 쓰세요. 서버를 재시작하고 **검토 계정 토큰**에 요청자 토큰을 입력한 뒤 다른 곳을 클릭해 적용합니다. API 키를 이 입력란에 넣지 않습니다. 검토를 연 후 별도로 동의하고 설명을 요청합니다. 일반 `ANTHROPIC_API_KEY`만 있거나 데모 계정으로 접속하면 Claude가 활성화되지 않습니다. 비용이 발생할 수 있으며, 사용량 검증과 지출 한도가 적용됩니다. 결과가 점검만 요청하는 경우 원본 파일의 양쪽 변경을 확인합니다.

## 4. 공개 웹과 같은 계정 흐름을 로컬에서 시험하는 경우

이 경로는 위 SQLite 실습과 별개입니다. 로컬 PostgreSQL에서 빈 `latchops` 데이터베이스와 사용자를 준비하고, `apps/web/.env.local`에 아래 값을 지정합니다. 기존에 만든 파일이 있으면 필요한 키만 추가합니다.

```dotenv
DATABASE_URL=postgresql://<사용자>:<암호>@127.0.0.1:5432/latchops
AUTH_URL=http://127.0.0.1:3000
AUTH_SECRET=<임의의 긴 비밀값>
```

```powershell
pnpm --filter @latchops/web db:generate
pnpm --filter @latchops/web run db:migrate
pnpm dev:web
```

Prisma CLI가 `.env.local`을 자동으로 읽지 않는 경우 마이그레이션을 실행하는 PowerShell에도 동일한 `$env:DATABASE_URL`을 설정합니다. 로컬 웹에서 이메일로 가입하고 로그인한 뒤 대시보드에 JSON을 올립니다. 브라우저 파일 업로드에는 CLI 토큰이 필요하지 않습니다. Google/Kakao 소셜 로그인은 선택 사항이며 제공자별 앱 설정과 콜백 등록이 필요합니다. `apps/web/.env.example`을 참고하세요.
