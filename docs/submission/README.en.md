# LatchOps Recovery Review — Final Submission

[한국어](./README.md)

A local-only review tool for one type of Git incident, merge conflicts. It enforces this sequence: **evidence → grounded AI explanation → explicit human approval → isolated execution**.

## Start here

The LMS submission has three separate files. Use the Form 3 Word report for grading, the video for the walkthrough, and this source ZIP for local reproduction.

- **Form 3 report:** `프로젝트최종보고서_22013143ArzikulovAzizbek.docx`
- **Demonstration video:** `프로젝트시연영상_22013143ArzikulovAzizbek.mp4`
- **Source archive:** `프로젝트소스코드_22013143ArzikulovAzizbek.zip`. Follow the [instructor’s local setup guide](./PROFESSOR_LOCAL_SETUP_KO.en.md).

For the final evaluation, see the [December 10 Claude evaluation](./FINAL_RELIABILITY_LIVE_2026-12-10.en.md). The Markdown report and checklist below are historical records.

## Documentation

| Document | Contents |
|---|---|
| [FINAL_REPORT_KO.en.md](./FINAL_REPORT_KO.en.md) | Historical November draft |
| [FEATURE_MATRIX_KO.en.md](./FEATURE_MATRIX_KO.en.md) | Matrix distinguishing existing modules from new modules |
| [ARCHITECTURE.en.md](./ARCHITECTURE.en.md) | Architecture, sequence, data model, and trust boundary diagrams (Mermaid), plus execution policy |
| [EVALUATION_KO.en.md](./EVALUATION_KO.en.md) | Evaluation methods, scenario catalog, measurements, and reproduction commands |
| [DEMO_SCRIPT_KO.en.md](./DEMO_SCRIPT_KO.en.md) | Historical recording script |
| [SUBMISSION_CHECKLIST_KO.en.md](./SUBMISSION_CHECKLIST_KO.en.md) | Historical checklist |
| [SUBMISSION_AUDIT_2026-12-07.en.md](./SUBMISSION_AUDIT_2026-12-07.en.md) | Final verification and remaining conditions for the premium evaluation |
| [FINAL_EVIDENCE_2026-12-07.en.md](./FINAL_EVIDENCE_2026-12-07.en.md) | Review of premium results, evidence by requirement, and final verification status |
| [HELD_OUT_PROTOCOL_2026-12-07.en.md](./HELD_OUT_PROTOCOL_2026-12-07.en.md) | Separate evaluation scenarios, scoring criteria, fixed inputs, and call cost cap |
| [HELD_OUT_EVALUATION_2026-12-07.en.md](./HELD_OUT_EVALUATION_2026-12-07.en.md) | Raw results from the fixed evaluation, actual pass rate of 1/5, and review of cost and evidence |
| [STRUCTURED_EVIDENCE_REVISION_2026-12-07.en.md](./STRUCTURED_EVIDENCE_REVISION_2026-12-07.en.md) | Structured evidence improvements and separate offline revalidation |
| [RECOVERY_ORACLE_EVALUATION.en.md](./RECOVERY_ORACLE_EVALUATION.en.md) | Isolated Git recovery tasks and independent verdict design |
| [LOCAL_DEMO.en.md](./LOCAL_DEMO.en.md) | Local execution, browser demo, CLI import, and offline model fixture |
| [LOCAL_SUBMISSION_VERIFICATION.en.md](./LOCAL_SUBMISSION_VERIFICATION.en.md) | Verification in the actual local UI, original evaluation results, and submission scope |
| [FINAL_AI_RELIABILITY_2026-12-08.en.md](./FINAL_AI_RELIABILITY_2026-12-08.en.md) | Verification of the production explanation path, five offline cases, and evidence of the cost block on live evaluation |
| [FINAL_AI_RELIABILITY_STAGE_A_2026-12-08.en.md](./FINAL_AI_RELIABILITY_STAGE_A_2026-12-08.en.md) | Two live Claude calls, independent evidence review, cost, and follow-up rendering fix |
| [DECISION_QUALITY_2026-12-08.en.md](./DECISION_QUALITY_2026-12-08.en.md) | Decision checks across 21 scenarios, new quality criteria, offline replay, and cost reconciliation |
| [FINAL_RELIABILITY_LIVE_2026-12-10.en.md](./FINAL_RELIABILITY_LIVE_2026-12-10.en.md) | Stage B 3/3, new Git evaluation 17/20, causes of failures, and actual token costs |
| [REFERENCES_KO.en.md](./REFERENCES_KO.en.md) | References (including Korean laws, guidelines, and research; links checked) |
| [results/](./results/) | Deterministic evaluation, raw model benchmarks, and separately labeled offline replay results (JSON/Markdown) |

The narration and subtitles in 'media/' are archived demo assets. Use the separately submitted video for the final walkthrough.

## Reproduction Guide for Instructors

Download and extract the source ZIP, then follow the included [local reproduction guide for Recovery Review](./PROFESSOR_LOCAL_SETUP_KO.en.md). The public website provides accounts and incident records. Test Recovery Review at a local address on the instructor's PC. [Download the source ZIP](https://github.com/azizbekdevuz/LatchOps/releases/latest/download/latchops-submission-22013143.zip)
