# LatchOps Recovery Review — 최종 제출물

[English](./README.en.md)

Git 병합 충돌 사고 한 종류를 대상으로 **증거 → 근거 있는 AI 설명 → 사람의 명시적 승인 → 격리 실행** 순서를 강제하는 로컬 전용 검토 도구입니다.

## 여기서 시작하세요

LMS에는 세 파일을 각각 제출합니다. 채점은 [서식3] Word 보고서, 시연은 영상, 로컬 재현은 이 소스 ZIP을 참고하세요.

- **[서식3] 최종 보고서** `프로젝트최종보고서_22013143ArzikulovAzizbek.docx`
- **시연 영상** `프로젝트시연영상_22013143ArzikulovAzizbek.mp4`
- **소스 ZIP** `프로젝트소스코드_22013143ArzikulovAzizbek.zip`. [교수자용 로컬 재현 안내](./PROFESSOR_LOCAL_SETUP_KO.md)를 따르세요.

최종 평가 결과는 [12월 10일 Claude 평가](./FINAL_RELIABILITY_LIVE_2026-12-10.md)를 참고하세요. 아래 Markdown 보고서와 체크리스트는 당시 기록입니다.

## 문서 목록

| 문서 | 내용 |
|---|---|
| [FINAL_REPORT_KO.md](./FINAL_REPORT_KO.md) | 11월 당시 작성한 보고서 초안 |
| [FEATURE_MATRIX_KO.md](./FEATURE_MATRIX_KO.md) | 기존 모듈 / 신규 모듈 구분표 |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 아키텍처·시퀀스·데이터 모델·신뢰 경계 다이어그램(Mermaid), 실행 정책 |
| [EVALUATION_KO.md](./EVALUATION_KO.md) | 평가 방법, 시나리오 목록, 측정 결과, 재현 명령 |
| [DEMO_SCRIPT_KO.md](./DEMO_SCRIPT_KO.md) | 이전 시연의 녹화 대본 |
| [SUBMISSION_CHECKLIST_KO.md](./SUBMISSION_CHECKLIST_KO.md) | 당시 제출 준비 체크리스트 |
| [SUBMISSION_AUDIT_2026-12-07.md](./SUBMISSION_AUDIT_2026-12-07.md) | 최종 검증 및 프리미엄 평가의 남은 조건 |
| [FINAL_EVIDENCE_2026-12-07.md](./FINAL_EVIDENCE_2026-12-07.md) | 프리미엄 결과 재검토, 요구사항별 근거, 최종 검증 상태 |
| [HELD_OUT_PROTOCOL_2026-12-07.md](./HELD_OUT_PROTOCOL_2026-12-07.md) | 별도 평가 시나리오, 채점 기준, 고정 입력, 호출 비용 상한 |
| [HELD_OUT_EVALUATION_2026-12-07.md](./HELD_OUT_EVALUATION_2026-12-07.md) | 고정 평가 원본 결과, 실제 1/5 통과, 비용 및 근거 검토 |
| [STRUCTURED_EVIDENCE_REVISION_2026-12-07.md](./STRUCTURED_EVIDENCE_REVISION_2026-12-07.md) | 구조화 증거 개선과 별도 오프라인 재검증 |
| [RECOVERY_ORACLE_EVALUATION.md](./RECOVERY_ORACLE_EVALUATION.md) | 격리 Git 복구 과제 및 독립 판정 설계 |
| [LOCAL_DEMO.md](./LOCAL_DEMO.md) | 로컬 실행, 브라우저 데모, CLI 가져오기 및 오프라인 모델 픽스처 |
| [LOCAL_SUBMISSION_VERIFICATION.md](./LOCAL_SUBMISSION_VERIFICATION.md) | 실제 로컬 UI 검증, 원본 평가 결과와 제출 범위 |
| [FINAL_AI_RELIABILITY_2026-12-08.md](./FINAL_AI_RELIABILITY_2026-12-08.md) | 운영 설명 경로 검증, 5개 오프라인 사례, 실시간 평가 비용 차단 근거 |
| [FINAL_AI_RELIABILITY_STAGE_A_2026-12-08.md](./FINAL_AI_RELIABILITY_STAGE_A_2026-12-08.md) | Claude 실호출 두 건, 독립 근거 검토, 비용, 후속 렌더링 수정 |
| [DECISION_QUALITY_2026-12-08.md](./DECISION_QUALITY_2026-12-08.md) | 21개 시나리오 의사결정 검사, 새 품질 기준, 오프라인 재생 및 비용 정산 |
| [FINAL_RELIABILITY_LIVE_2026-12-10.md](./FINAL_RELIABILITY_LIVE_2026-12-10.md) | Stage B 3/3, 새 Git 평가 17/20, 실패 원인과 실제 토큰 비용 |
| [REFERENCES_KO.md](./REFERENCES_KO.md) | 참고문헌 (국내 법령·지침·연구 포함, 링크 확인) |
| [results/](./results/) | 결정론적 평가, 모델 벤치마크 원본, 별도로 표시한 오프라인 재생 결과(JSON/Markdown) |

'media/'의 내레이션과 자막은 이전 시연 기록입니다. 최종 시연은 LMS에 별도로 제출하는 MP4를 참고하세요.

## 교수자용 재현 안내

소스 ZIP을 한 번 내려받아 압축을 풀고, 안에 포함된 [복구 검토 로컬 재현 안내](./PROFESSOR_LOCAL_SETUP_KO.md)를 따릅니다. 공개 사이트는 계정과 사고 기록을 제공하며, 복구 검토는 교수자 PC의 로컬 주소에서 시험합니다. [소스 ZIP 다운로드](https://github.com/azizbekdevuz/LatchOps/releases/latest/download/latchops-submission-22013143.zip)
