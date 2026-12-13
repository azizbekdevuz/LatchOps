# LatchOps VPS 배포

[English](./README.en.md)

Compose 프로젝트는 호스트의 루프백 포트 3100에서 공개 웹 서비스를, 루프백 포트 3101에서 별도의 Recovery Review를 실행합니다. PostgreSQL은 호스트 포트를 열지 않고 비공개 네트워크에서 실행됩니다. 서비스마다 별도의 비밀 값을 사용하며, LatchOps Nginx 가상 호스트를 통해 공개되는 것은 웹 서비스뿐입니다.

## 배포 준비 및 활성화

1. 두 포트와 LatchOps용 Nginx 경로가 사용 중이 아닌지 확인하세요. 기존 가상 호스트의 상태 점검 결과를 저장하세요. 로컬에서 `python ops/vps/package-source.py`를 실행하세요. 생성된 `source.tar.gz`를 SSH로 권한이 700인 배포 디렉터리에 전송한 뒤 SHA-256을 확인하세요.
2. 해당 디렉터리에서 아카이브의 `ops/vps/stage.sh`를 `stage.sh`로 추출하고 `bash stage.sh`를 실행하세요. 이 스크립트는 서버 전용 설정을 생성하고, Node 및 PostgreSQL 이미지의 다이제스트를 기록하고, 고정된 의존성으로 빌드한 뒤 Prisma 마이그레이션을 적용하고 상태 점검이 설정된 서비스를 시작합니다.
3. 준비된 파일들 옆에 `activate.sh`를 두고 실행하세요. 이 스크립트는 LatchOps 전용 HTTP-01 가상 호스트를 만든 다음 `latchops.dev`의 HTTPS를 활성화합니다. 루트 도메인의 DNS가 이 VPS를 가리켜야 하며, Nginx는 기존 연결을 끊지 않고 설정을 다시 불러옵니다. `www` 별칭은 DNS와 인증서가 준비된 뒤에만 추가하세요.
4. 배포 디렉터리에 `smoke.py`와 `backup-check.sh`를 두고 `python3 smoke.py`와 `bash backup-check.sh`를 실행하세요. 첫 번째 스크립트는 테스트용 인시던트 데이터를 사용하고, 임시 CLI 자격 증명을 폐기한 뒤 로그아웃합니다. 두 번째 스크립트는 임시 데이터베이스에서 PostgreSQL 복사본을 테스트합니다. 운영 데이터를 이 VPS에 장기 보관하기 전에 암호화한 백업을 별도 호스트에 보관하고 백업 교체 주기를 정하세요.

공개 사이트에서는 로그인 후 JSON 스냅샷을 가져올 수 있으며, 인시던트 기록, 복구 계획, 후속 스냅샷 검증을 지원합니다. 권한 범위가 제한된 API 토큰으로 CLI에서 업로드할 수도 있습니다. Google 및 Kakao 로그인을 사용하려면 공개 서비스의 `web.env`에 각 제공자의 자격 증명 쌍을 넣고, 각 제공자에 정확한 HTTPS 콜백 URL인 `https://latchops.dev/api/auth/callback/google`과 `https://latchops.dev/api/auth/callback/kakao`를 등록해야 합니다. 공개 프로세스에서는 Review를 비활성화하며, 프록시도 별도로 `/review`와 `/api/review`를 차단합니다. 비공개 인스턴스는 이름이 지정된 Review 액터, 영구 저장소를 사용하는 SQLite, 제공자 자격 증명이 없는 격리 컨테이너를 사용합니다. 권한이 있는 SSH 계정에서 `ssh -N -L 3101:127.0.0.1:3101 ubuntu@trainium.shop`을 실행하고 `http://127.0.0.1:3101/review`를 여세요. 필요한 액터 토큰은 권한이 있는 사람만 접근할 수 있는 비공개 채널에서 공유하세요. 모델을 사용해 응답을 생성하려면 별도 설정이 필요합니다.

비공개 Review의 기본 모델 제공자는 Claude입니다. 로컬 추론을 사용하려면 Compose 프로젝트의 `.env`에 `LATCHOPS_REVIEW_PROVIDER=ollama`를 설정하세요. Claude를 활성화하려면 [로컬 설정 가이드](../../docs/submission/PROFESSOR_LOCAL_SETUP_KO.md)에 따라 비공개 `review.env`에 전용 키와 확인한 사용 한도를 설정하세요.

`www.latchops.dev`의 DNS가 이 VPS를 가리키면 배포 소스에서 `bash enable-www.sh`를 실행하세요. 이 스크립트는 webroot 방식으로 별도 인증서를 발급받고, 경로와 쿼리를 유지하면서 HTTPS로 대표 루트 도메인에 리디렉션되는지 확인합니다. OAuth 콜백은 그대로 루트 도메인을 사용합니다. 이 명령은 롤백에 사용할 수 있도록 이전 LatchOps 가상 호스트 설정 파일의 경로를 출력합니다.

## 롤백

`/etc/nginx/sites-enabled/latchops.dev` 심볼릭 링크만 제거한 뒤 Nginx 설정을 검증하고 기존 연결을 끊지 않고 다시 불러오세요. 보관해 둔 사이트 설정과 PostgreSQL 및 Review 볼륨은 유지하세요. 앱 업데이트를 롤백하려면 배포 디렉터리에서 `LATCHOPS_IMAGE`를 이전 값으로 되돌린 뒤 LatchOps Compose 프로젝트로 `web`과 `review`만 다시 생성하세요. 스키마 롤백이 필요한 변경이고 백업 검증을 마친 경우에만 데이터베이스 백업을 복원하세요. 다른 가상 호스트와 서비스는 그대로 두세요.
