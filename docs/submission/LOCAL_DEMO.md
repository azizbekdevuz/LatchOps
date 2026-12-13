# 로컬에서 재현하는 Recovery Review 시연

[English](./LOCAL_DEMO.en.md)

Git, Node 24, pnpm 9.15.0을 사용한다. [소스 ZIP에 포함된 설정 명령](./PROFESSOR_LOCAL_SETUP_KO.md)에 따라 Prisma 클라이언트 두 개를 모두 생성하고, 로컬 인증의 오리진과 비밀값을 설정한다. `http://127.0.0.1:3000/review`를 연다. 로컬 Review에서 근거를 보고 승인하는 데는 PostgreSQL 서버나 모델이 필요하지 않다. 프로덕션 빌드를 사용하려면 같은 로컬 환경에서 `pnpm build:vercel`과 `pnpm review:start`를 실행한다.

1. Minji를 선택하고 S09를 연다. 충돌 경로를 확인한다. 인덱스에 base와 ours 단계는 있지만 theirs 단계는 없고, Git blob 내용은 알 수 없는 상태인지 확인한다. 복구 계획의 대안 목록을 펼친다.
2. Jun으로 전환해 `Complete the merge`를 선택하고, 테스트 저장소에서 수정된 라우트 파일을 유지할 이유를 명시한다. Minji로 바꿔 격리 실행을 요청한 뒤 스테이징된 경로, 명령의 출처, 검증에 나타난 변경 사항, 감사 기록의 연결 관계를 확인한다.
3. S07을 열고 한국어 발췌문을 비교한다. Jun으로 해결안을 거절하고 이유를 적는다. Minji로 실행을 요청해 차단되는지 확인한다. S21은 근거가 충분히 캡처되지 않아 중단되는 사례이고, S04는 충돌 마커 검사에서 실패하는 사례다.
4. 직접 충돌이 발생한 저장소를 살펴보려면 `pnpm build:cli`로 LatchOps를 빌드한다. 해당 저장소의 디렉터리에서 `node <LatchOps>/apps/cli/dist/index.js snapshot --output snap.json`을 실행하고, 파일을 가져와 근거를 비교한다. 스냅샷 원본은 공개하지 않는다. 가져온 스냅샷으로 원본 저장소에 명령을 실행할 수는 없다.

외부 API를 쓰거나 모델 가중치를 내려받지 않고도 모델 요청 과정을 시연할 수 있다. 별도의 PowerShell 터미널에서 LatchOps 루트로 이동한 뒤 포함된 **오프라인 테스트 모델**을 시작한다.

```powershell
$env:REVIEW_E2E_MODEL_PORT = '11435'
node apps/web/e2e/review-model.mjs
```

그다음 다른 터미널에서 Review를 시작한다.

```powershell
$env:REVIEW_MODEL_PROVIDER = 'ollama'
$env:REVIEW_OLLAMA_URL = 'http://127.0.0.1:11435'
$env:REVIEW_OLLAMA_MODEL = 'offline-review-fixture'
pnpm review:dev
```

S05, S07, S09, S20 중 하나를 연다. 동의한 뒤 설명을 생성하고, 오프라인 테스트 모델의 응답임을 명시한다. 동의를 철회하면 모델 요청이 차단되는 것을 보여 줄 수 있다. 시연이 끝나면 테스트 모델을 실행한 터미널을 닫는다. 실제 로컬 추론은 선택 사항이다. 호환되는 Ollama 모델이 이미 설치돼 있어야 하고, 환경 변수에 해당 모델 ID를 설정해야 한다.

자동 브라우저 테스트는 새 SQLite 데이터베이스, 테스트 후 폐기하는 PostgreSQL, 루프백 테스트 모델, 프로덕션 번들을 사용한다. 웹과 CLI를 빌드한 뒤 Chrome이 설치된 Windows에서 `$env:AUTH_E2E_CHANNEL='chrome'; pnpm --filter @latchops/web run test:auth-origin`을 실행한다. 유료 호출 없이 인증, 동의, 잘못된 형식의 응답, 승인, 거절, 가져오기, 복구를 확인한다.
