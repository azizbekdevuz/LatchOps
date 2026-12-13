# 시나리오: 분리된 HEAD 또는 리베이스 복구

[English](./README.en.md)

HEAD가 분리된 상태와 리베이스가 진행 중인 상태를 재현하는 절차입니다.

**사전 준비:** LatchOps 모노레포를 빌드하고(`pnpm install && pnpm build`), 웹 서버를 실행합니다(`pnpm dev:web`).

1. 테스트 저장소에서 HEAD를 분리하거나 리베이스를 시작한 뒤 도중에 멈춥니다.
2. 테스트 저장소를 대상으로 LatchOps 모노레포 루트에서 다음 명령을 실행합니다.

   ```bash
   pnpm cli send --open
   ```

3. 인시던트 룸에서 분류 결과(`detached_head` 또는 `rebase_in_progress`)와 reflog 기반 롤백 단계를 확인합니다.
