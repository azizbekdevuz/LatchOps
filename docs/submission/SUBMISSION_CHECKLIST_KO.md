# 당시 제출 준비 체크리스트

> 당시 기록입니다. 최종 제출 파일과 최신 평가 결과는 [제출 안내](./README.md)부터 확인하세요.

[English](./SUBMISSION_CHECKLIST_KO.en.md)

`[x]`는 이 저장소에서 확인한 항목, `[ ]`는 제출자가 직접 확인하거나 처리할 항목입니다.

## 1. 코드·실행

- [x] 엔진의 기존 분류·계획 규칙과 복구 검증을 재사용하고, 캡처와 스테이징을 보강. CLI 소스는 변경하지 않았으며, 재사용 웹 함수는 `apps/web/src/lib/isolation`으로 이동
- [x] 2026-11-22: web 단위 161 passed, review E2E 28 passed, 결정적 평가 21개 시나리오 통과, `tsc` exit 0, `pnpm lint` exit 0, state-engine 45, recovery-engine 73, `next build` exit 0
- [x] 범위 유지: 사고 유형 1개(`merge_conflict`), 로컬 전용, Next.js/TypeScript/Prisma
- [x] `pnpm review:setup` 후 `pnpm review:dev`로 `/review` 동작 확인 (시나리오 열기 → 동의 → 승인 → 격리 실행 VERIFIED, 감사 체인 정상)
- [x] 자동 push/merge 없음: 격리 저장소에 원격이 없음을 실행 전 확인, 거부 목록에 `push`/`fetch`/`remote` 등 포함
- [x] AI 생성 명령 실행 불가: 인가 함수 입력에 모델 출력이 없음, 실행 명령은 결정적 계획에서만 나옴
- [x] 타입 검사 통과 (`apps/web`: `npx tsc --noEmit -p .`)
- [x] Recovery Review 단위 테스트와 21개 시나리오 E2E. 2026-11-22 실행은 `scenarios.e2e.test.ts` 31 passed, `src/lib/review` 단위 72 passed
- [x] 2026-11-24 앞선 실행: `scenarios.e2e.test.ts` 35 passed, `src/lib/review` 76 passed
- [x] 2026-11-24 심박·compare-and-set 이후: `scenarios.e2e.test.ts` 41 passed (285.3s, S01–S21 포함). `src/lib/review` 78 passed. `apps/web` `tsc --noEmit` exit 0. 이 실행은 `next build`, 상태 엔진, 복구 엔진, CLI를 다시 돌리지 않음
- [x] web 단위 테스트, review E2E, 패키지·CLI 테스트 및 린트 결과는 `EVALUATION_KO.md` §5.3에 기록

## 2. 평가·정직성

- [x] 15개 이상 재현 가능한 시나리오: 21개 (`apps/web/src/lib/review/scenarios.ts`, S21은 캡처 천장)
- [x] 기준선 vs 최종 측정 결과가 하네스에서 자동 생성됨 (`results/EVAL_DETERMINISTIC.md`)
- [x] RAG vs 직접 주입: 전 시나리오 문자 수 + S01/S10 표본 4회 (`results/EVAL_LLM_qwen2.5_3b-sample-S01_S10.md`). 11개 전체 모델 비교는 없음. 표본 승인율 0/4를 성공으로 적지 않음
- [x] 수용 기준은 "목표"로 표기하고, 달성 여부를 측정값 그대로 보고 (미달 항목 포함)
- [x] 인터뷰·설문·사용자 연구를 수행하지 않았음을 명시, 수치 조작 없음
- [x] 참고문헌은 링크로 존재를 확인한 자료만 인용

## 3. 문서

- [x] 최종 보고서(한국어) `FINAL_REPORT_KO.md`
- [x] 기존/신규 기능 구분표 `FEATURE_MATRIX_KO.md`
- [x] 아키텍처 다이어그램 `ARCHITECTURE.md`
- [x] README/설치 방법 (루트 `README.md`의 "Recovery Review" 절, 이 폴더의 `README.md`)
- [x] 데모 시나리오 21개와 고정 모델 출력 픽스처(`fixture-responses.ts`)
- [x] 녹화 대본 `DEMO_SCRIPT_KO.md`

## 4. 제출자가 직접 할 일

- [x] 브라우저 데모 실행 절차와 환경 변수 예시. [로컬 데모](./LOCAL_DEMO.md)
- [x] 원본 held-out 결과 **1/5 (20%)**와 S11 별도 통과를 그대로 보존. evidence-v2 재생과 fixture 확인을 새 모델 결과와 분리. [원본 결과](./HELD_OUT_EVALUATION_2026-12-07.md)
- [ ] 원본 성적 기준표와 제출 지침 대조. 저장소에서 원본 제안서, 채점 기준표, 공식 제출 형식을 확인하지 못했습니다.
- [ ] 중간 발표 제안서(6쪽)와 이 보고서의 목표·범위 표현이 일치하는지 대조 (제안서 원문은 저장소에 없어 과제 요구사항 문서를 기준으로 작성함)
- [ ] `DEMO_SCRIPT_KO.md`에 따라 시연 영상 녹화 (CPU 환경에서는 모델 응답 대기 구간 편집 시 자막으로 표시)
- [ ] 제출 형식(PDF/HWP)이 필요하면 `FINAL_REPORT_KO.md`를 변환하고 Mermaid 다이어그램을 이미지로 내보내기
- [ ] 보고서 표지(학번·이름·과목·담당 교수) 작성
- [ ] 제출 직전 `pnpm review:test`와 `pnpm review:eval`을 한 번 더 실행해 결과 파일 날짜 갱신 (선택)
- [ ] `apps/web/.env.local`은 제출물에 포함하지 않기 (토큰 포함 가능, `.gitignore` 대상)
