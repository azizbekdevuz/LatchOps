# 시나리오: 병합 충돌 복구

[English](./README.en.md)

병합 충돌을 재현해 LatchOps가 어떻게 동작하는지 검증하는 절차입니다.

**사전 준비:** LatchOps 모노레포를 빌드하고(`pnpm install && pnpm build`), 웹 서버를 실행합니다(`pnpm dev:web`).

1. 테스트 저장소를 만들고 충돌을 일으킵니다(유지 관리하는 스크립트가 있다면 여기에 추가하세요).
2. 테스트 저장소 루트에서 다음 명령을 실행합니다.

   ```bash
   # In the LatchOps monorepo root:
   pnpm cli snapshot --pretty
   # or, with web running:
   pnpm cli send --open
   ```

3. 인시던트 룸에서 다음 항목을 확인합니다.

   - 문제 유형이 `merge_conflict`로 표시됨
   - 복구 트리에서 단계별로 되돌리기 명령을 확인할 수 있음
   - Verify 탭에서 후속 스냅샷을 받을 수 있음(`pnpm cli send` 다시 실행)
