# LatchOps 복구 검토 로컬 재현 안내

교수자께서는 [수업 제출용 소스 ZIP](https://github.com/azizbekdevuz/LatchOps/releases/latest/download/latchops-source-22013143.zip)을 내려받아 압축을 푸신 뒤, `pnpm-workspace.yaml`이 있는 폴더에서 아래 명령을 실행하시면 됩니다. Windows PowerShell 기준입니다. 이미 이 파일을 소스 ZIP에서 열었다면 다시 내려받을 필요는 없습니다.

[공개 서비스](https://latchops.dev)에서는 로그인한 뒤 스냅샷 JSON을 올리고 사고 기록, 복구 계획, 새 스냅샷의 검증 결과를 확인할 수 있습니다. 브라우저에서 파일을 올릴 때 CLI 토큰은 필요하지 않습니다. 복구 검토는 저장소 접근과 Git 실행을 포함하므로 교수자 PC에서 아래 절차로 테스트합니다. VPS 계정이나 학생 계정은 필요하지 않습니다.

## 준비

- Git, Node.js 24, pnpm 9.15.0
- 의존성 설치와 첫 화면 빌드를 위한 인터넷 연결
- 기본 시연에는 Docker, PostgreSQL, SSH, 유료 모델 키가 필요하지 않습니다. 검토 기록은 로컬 SQLite에 저장됩니다.

## 로컬 검토 화면

```powershell
pnpm install --frozen-lockfile
pnpm review:setup
pnpm --filter @latchops/web db:generate
$env:AUTH_URL = 'http://127.0.0.1:3000'
$env:AUTH_SECRET = 'latchops-local-demo-only-do-not-use-in-production'
pnpm review:dev
```

브라우저에서 `http://127.0.0.1:3000/review`를 엽니다. S09 사례를 열고 근거와 복구 대안을 확인합니다. 승인 없이 실행을 요청하면 `BLOCKED`가 표시됩니다. 승인자 Jun이 사유를 적고 병합 완료를 승인한 후 요청자 Minji가 실행하면 임시 저장소에서 복구하고 `VERIFIED` 결과를 확인할 수 있습니다.

첫 접속에서는 화면과 API를 컴파일하므로 사례 목록이 나타날 때까지 잠시 기다립니다. `db:generate`는 웹 인증이 불러오는 Prisma 클라이언트를 생성하기 위한 명령입니다. 로컬 검토를 위해 PostgreSQL에 접속하거나 마이그레이션할 필요는 없습니다.

## 영상의 결제 충돌 재현

소스 폴더에서 `node demos/campus-checkout/create-conflict.mjs`를 실행합니다. 별도 임시 Git 저장소에서 현재 브랜치의 한도 5,000원과 들어오는 브랜치의 한도 2,500원이 충돌합니다. 스크립트가 출력한 폴더에서 `npx --package=latchops lops snapshot --output snapshot.json`을 실행해 로컬 복구 검토에 가져옵니다. npm 설치 대신 소스에서 `pnpm build:cli`로 CLI를 빌드한 뒤 `node <소스 경로>/apps/cli/dist/index.js snapshot --output snapshot.json`을 실행해도 됩니다. 가져온 저장소는 읽기 전용입니다. 승인과 실제 격리 실행은 위의 내장 S09 사례에서 시험합니다.

## 설명 화면도 체험하려는 경우

별도의 PowerShell 창에서 같은 폴더로 이동한 뒤, 로컬 테스트 모델 서버를 시작합니다.

```powershell
$env:REVIEW_E2E_MODEL_PORT = '11435'
node apps/web/e2e/review-model.mjs
```

검토 서버를 실행할 창에서 기존 서버를 Ctrl+C로 중지한 뒤, 아래 값을 지정하고 다시 실행합니다. `AUTH_URL`과 `AUTH_SECRET`은 해당 창에 설정되어 있어야 합니다.

```powershell
$env:REVIEW_MODEL_PROVIDER = 'ollama'
$env:REVIEW_OLLAMA_URL = 'http://127.0.0.1:11435'
$env:REVIEW_OLLAMA_MODEL = 'offline-review-fixture'
pnpm review:dev
```

S09에서 설명에 동의한 뒤 [설명 생성]을 누릅니다. 이 경로는 설명 전송, 동의, 검증과 표시를 재현하는 테스트 응답으로, 실시간 Claude 추론을 실행하지 않습니다. 실모델 평가 결과는 ZIP 안의 `docs/submission/FINAL_RELIABILITY_LIVE_2026-12-10.md` 및 평가 기록에서 확인할 수 있습니다. 포트 3000이 사용 중이라면 다른 포트에서 앱을 시작하고 `AUTH_URL`도 같은 포트로 맞춥니다.
