# LatchOps Anthropic 사용량과 비용 대조 · 2026-12-07 KST

[English](./ANTHROPIC_USAGE_RECONCILIATION_2026-12-07.en.md)

**서로 다른 Anthropic 요청 10건**에 **입력 토큰 85,792개**, **출력 토큰 4,962개**가 기록됐다. **추정 사용 비용은 $0.442408**이며, 반환 모델은 모두 `claude-opus-5-5`였다. 계획된 별도 검증 세트 요청 6건은 로컬에서 확인한 $2 한도 안에 들어간다. 보수적으로 예약액을 잡아도 **$0.013508**이 남지만, 제공사에서 실제로 쓸 수 있는 금액은 아직 확인하지 못했다. 이 대조 과정에서 API를 호출하거나 원장에 새 기록을 쓰지 않았다.

## 확인 범위와 중복 제거

저장소의 실험 아카이브, 벤치마크 결과, 캠페인 원장에서 Anthropic 직접 요청과 중계 경로를 통한 Claude 요청을 확인했다. 응답 결과가 기록된 Anthropic 요청은 [동일 조건 프리미엄 비교](./results/benchmarks/experiment-bb3fcf49-a470-4700-8802-ff6ce3576546.json) 4건과 [구조화 후속 평가](./results/benchmarks/experiment-c46a5b1f-0b2d-47ca-af70-5bdaf02c9a48.json) 6건뿐이다. 다른 아키텍처 아카이브 6개에는 Anthropic 사례 30건이 계획돼 있지만 전송한 요청은 0건이다. OpenRouter 아키텍처 파일럿은 Groq가 제공하는 GPT-OSS를 사용했다. 따라서 Anthropic 요청에 포함되는 건은 없다.

고정 식별 키는 제공사 + 실행 UUID + 사례 UUID다. Anthropic의 각 사례 UUID는 예약 1건과 정산 1건에 정확히 대응한다. 캠페인 전체의 대조에는 OpenAI 결과 4건도 포함하며, 대응하는 기록이 없는 예약이나 정산은 없다. 제공사의 메시지 ID는 보관하지 않았다. 재검사, 검토용 내보내기, 요약 파일은 기존 결과를 재사용한다. 후속 평가의 Direct와 RAG 프롬프트가 같아도 사례 ID, 예약 시각, 정산 기록이 다르므로 별도 호출로 계산한다. 검증에서 탈락한 설명에도 사용량은 발생했다.

## 사용량과 단가

- Anthropic 입력 토큰 수는 어댑터가 기본 입력, 캐시 생성, 캐시 읽기를 합산해 보관한 값이다. 출력 토큰 수는 제공사가 보고한 합계다. 어댑터가 값을 정규화한 뒤 기록한 캐시 생성 토큰 수는 10건 모두 0이다. 단, 어댑터는 캐시 생성 필드가 없는 경우도 0으로 기록한다. 캐시 읽기 토큰 수, 캐시를 쓰지 않은 입력 토큰 수, 사고 토큰 수는 아카이브에 따로 없다. 모델의 출력 텍스트만으로는 이 값을 복원할 수 없다.
- 보관된 요청은 표준 Messages 경로를 사용했다. 프롬프트 캐시 설정, 빠른 서비스 등급, 미국 전용 라우팅, Batch API는 사용하지 않았다. 가장 큰 입력은 토큰 19,846개였다. 추정 비용에는 입력 토큰 100만 개당 $4, 출력 토큰 100만 개당 $20을 적용했다. Opus 5.5의 공개 캐시 단가는 토큰 100만 개당 5분 캐시 쓰기 $5, 1시간 캐시 쓰기 $8, 읽기 $0.20이다. 요청 설정과 확인 가능한 집계를 근거로 캐시 사용이 없었다고 가정했다. 기록되지 않은 캐시 읽기가 있다면 공개 표준 단가를 적용한 비용은 이 추정치보다 낮아진다. 요금이 부과되는 사고 토큰은 이미 출력 사용량에 포함돼 있으므로 더하지 않는다. [Opus 5.5 모델과 가격](https://platform.claude.com/docs/en/models/opus-5-5/overview) · [Anthropic 가격과 캐시 단가](https://platform.claude.com/docs/en/about-claude/pricing)
- 비용은 `(input × 4 + output × 20) / 1,000,000` USD로 다시 계산했다. 보고된 소수 자릿수까지 보관된 추정치 및 정산액 10건과 모두 정확히 일치했다. Anthropic 호출에는 요금 대상 입력과 출력 토큰 합계가 모두 있다. 10건 모두 별도 캐시 읽기·사고 토큰 수, 반환된 서비스 등급 표시, 청구서 수준의 비용 정보는 없다. 정규화한 캐시 생성 기록의 0과 추정에 따른 캐시 읽기 0은 근거의 성격이 다르다.

## 실험·모델·제공사별 합계

| 구분 | 요청 | 입력 토큰 | 출력 토큰 | 추정 비용(USD) | 예약액(USD) |
| --- | ---: | ---: | ---: | ---: | ---: |
| 동일 조건 프리미엄 비교 · Anthropic `claude-opus-5-5` | 4 | 32,498 | 2,672 | $0.183432 | $0.643552 |
| 구조화 후속 평가 · Anthropic `claude-opus-5-5` | 6 | 53,294 | 2,290 | $0.258976 | $1.007336 |
| **보관된 Anthropic 전체 · `claude-opus-5-5`** | 10 | 85,792 | 4,962 | $0.442408 | $1.650888 |
| 동일 조건 프리미엄 비교 · OpenAI `gpt-6.2-astra` | 4 | 20,614 | 1,766 | $0.235552 | $1.289920 |
| 동일 조건 프리미엄 비교 · 두 제공사 | 8 | 53,112 | 4,438 | $0.418984 | $1.933472 |
| 프리미엄 캠페인 · 두 제공사 | 14 | 106,406 | 6,728 | $0.677960 | $2.940808 |

OpenAI 행은 캠페인 전체의 수치를 대조하기 위해 포함했다. 기록된 토큰 100만 개당 표준 단가 $8/$40을 적용했으며, Anthropic 비용에는 포함되지 않는다. Anthropic의 추정 비용은 **입력 $0.343168**, **출력 $0.099240**이며, 총 사용량은 **토큰 90,754개**다. Anthropic 기록에서 정규화 후 캐시 생성 합계는 0이다. 캐시 읽기와 사고 토큰의 합계는 알 수 없다.

## 요청별 점검

각 행의 사례 UUID 전체 값은 해당 정산 기록에 연결된다. 대응하는 `<case UUID>.reserved.json`에는 실험 ID 전체 값, 모델, 금액, 시각이 들어 있다. 프리미엄 비교와 후속 평가에는 위에서 연결한 아카이브를 사용했다. 금액 단위는 모두 USD다. 대시는 해당 항목의 별도 값이 없음을 뜻한다.

표에는 기록과 대조하기 쉽도록 원래 실험 이름과 판정값을 사용했다. `Premium`은 프리미엄 비교, `Follow-up`은 후속 평가, `accepted`는 통과, `rejected`는 탈락이다.

| 실험 · 시나리오 · 모드 · 파이프라인 | 사례 UUID | 실제 모델 | 입력 | 출력 | 캐시 생성 | 캐시 읽기 | 사고 토큰 | 판정 | 추정 비용(USD) | 예약액(USD) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| Premium · S03 · direct · v3 | [`99381c9b-66ab-4f40-a94d-a13d3dc6a9ed`](./results/benchmarks/campaign-premium-final-submission/99381c9b-66ab-4f40-a94d-a13d3dc6a9ed.settled.json) | `claude-opus-5-5` | 4,345 | 928 | 0 | — | — | rejected | $0.035940 | $0.133116 |
| Premium · S03 · direct · structured | [`674584a0-ed4f-490c-8587-62c5fd61404d`](./results/benchmarks/campaign-premium-final-submission/674584a0-ed4f-490c-8587-62c5fd61404d.settled.json) | `claude-opus-5-5` | 3,593 | 423 | 0 | — | — | accepted | $0.022832 | $0.121032 |
| Premium · S10 · direct · v3 | [`05538f4d-1946-44bc-b358-e7abb781fe47`](./results/benchmarks/campaign-premium-final-submission/05538f4d-1946-44bc-b358-e7abb781fe47.settled.json) | `claude-opus-5-5` | 9,035 | 968 | 0 | — | — | rejected | $0.055500 | $0.166896 |
| Premium · S10 · direct · structured | [`46314f97-6bbe-4ab8-93cf-875c2c952f03`](./results/benchmarks/campaign-premium-final-submission/46314f97-6bbe-4ab8-93cf-875c2c952f03.settled.json) | `claude-opus-5-5` | 15,525 | 353 | 0 | — | — | accepted | $0.069160 | $0.222508 |
| Premium · S03 · direct · v3 | [`23591bee-05d8-44a4-8a6c-2ef9c87159b8`](./results/benchmarks/campaign-premium-final-submission/23591bee-05d8-44a4-8a6c-2ef9c87159b8.settled.json) | `gpt-6.2-astra` | 2,488 | 437 | 0 | — | 0 | accepted | $0.037384 | $0.266936 |
| Premium · S03 · direct · structured | [`8d135324-5790-4943-88ce-0695e8e1d87f`](./results/benchmarks/campaign-premium-final-submission/8d135324-5790-4943-88ce-0695e8e1d87f.settled.json) | `gpt-6.2-astra` | 2,033 | 423 | 0 | — | 0 | accepted | $0.033184 | $0.242768 |
| Premium · S10 · direct · v3 | [`0d53939f-fe5a-4086-81ae-76cf0c75b16c`](./results/benchmarks/campaign-premium-final-submission/0d53939f-fe5a-4086-81ae-76cf0c75b16c.settled.json) | `gpt-6.2-astra` | 5,571 | 599 | 0 | — | 0 | rejected | $0.068528 | $0.334496 |
| Premium · S10 · direct · structured | [`1e68c8d7-5c43-4cfb-90ae-d74fdfd4f179`](./results/benchmarks/campaign-premium-final-submission/1e68c8d7-5c43-4cfb-90ae-d74fdfd4f179.settled.json) | `gpt-6.2-astra` | 10,522 | 307 | 0 | — | 0 | accepted | $0.096456 | $0.445720 |
| Follow-up · S01 · direct · structured | [`ac84d6d6-6f33-415a-9c8f-d5ea41df69d1`](./results/benchmarks/campaign-premium-final-submission/ac84d6d6-6f33-415a-9c8f-d5ea41df69d1.settled.json) | `claude-opus-5-5` | 3,054 | 409 | 0 | — | — | accepted | $0.020396 | $0.115872 |
| Follow-up · S01 · rag · structured | [`61543dc0-9184-44d0-8a66-fa27bae52ef3`](./results/benchmarks/campaign-premium-final-submission/61543dc0-9184-44d0-8a66-fa27bae52ef3.settled.json) | `claude-opus-5-5` | 3,054 | 409 | 0 | — | — | accepted | $0.020396 | $0.115872 |
| Follow-up · S06 · direct · structured | [`9402322d-4ca1-46f3-a7be-2291c018e7a9`](./results/benchmarks/campaign-premium-final-submission/9402322d-4ca1-46f3-a7be-2291c018e7a9.settled.json) | `claude-opus-5-5` | 3,747 | 388 | 0 | — | — | accepted | $0.022748 | $0.122384 |
| Follow-up · S06 · rag · structured | [`3643b65d-2f0d-4fa9-83e1-a4e70d6a7c4e`](./results/benchmarks/campaign-premium-final-submission/3643b65d-2f0d-4fa9-83e1-a4e70d6a7c4e.settled.json) | `claude-opus-5-5` | 3,747 | 388 | 0 | — | — | accepted | $0.022748 | $0.122384 |
| Follow-up · S21 · direct · structured | [`3ae4a8e4-7e65-4f59-9057-bef609ce2471`](./results/benchmarks/campaign-premium-final-submission/3ae4a8e4-7e65-4f59-9057-bef609ce2471.settled.json) | `claude-opus-5-5` | 19,846 | 325 | 0 | — | — | accepted | $0.085884 | $0.265412 |
| Follow-up · S21 · rag · structured | [`e62eb8d3-cfb2-476d-88c2-715b01961c75`](./results/benchmarks/campaign-premium-final-submission/e62eb8d3-cfb2-476d-88c2-715b01961c75.settled.json) | `claude-opus-5-5` | 19,846 | 371 | 0 | — | — | accepted | $0.086804 | $0.265412 |

원장 지문은 `a649044e520fdb3cdbf52ffc01a4f47ec668e0afccca6714987400077a1284be`다. 예약 및 정산 파일의 `[filename, SHA-256 of file bytes]` 쌍을 정렬한 뒤, 그 UTF-8 JSON 배열의 SHA-256을 계산한 값이다. 동일 조건 비교 아카이브의 SHA-256은 `25d5c4538cf422a143a90c363759d2c4699101e394d77009251a05864e03aa0a`다. 후속 평가 아카이브의 SHA-256은 `de88e2f4819d7c2795f5825b7c746863e8194b7613d05cd80e4cb4bf0be5451a`다.

## 예약액과 $2 한도

- **기록된 사용 비용만 기준으로** $2.00에서 $0.442408을 빼면 **$1.557592**가 남는다. 아직 쓰지 않은 예정 예약액 $0.335604를 더하면 기존 추정 비용과 신규 예약액 합계가 **$0.778012**가 되고 **$1.221988**이 남는다.
- **기존 캠페인 한도 검사 기준으로** $2.00에서 Anthropic의 기존 예약액 $1.650888을 빼면 **$0.349112**가 남는다. $0.335604를 추가로 예약하면 Anthropic 예약액은 **$1.986492**, 남은 한도는 **$0.013508**이다. 캠페인 전체의 예약액은 **$3.276412**가 되어, 승인액 $5에 설정된 예약 상한 $4까지 **$0.723588**이 남는다.
- Anthropic 예약액과 추정 사용 비용의 차이 $1.208480은 호출마다 프롬프트 바이트 수를 바탕으로 넉넉하게 계산한 입력 토큰 상한에 여유분을 더하고, 설정한 출력 예산 전액도 예약했기 때문이다. 실제로 앞선 호출은 그보다 적은 토큰을 썼다. 기록을 추가만 하는 캠페인 한도 검사는 정산 뒤에도 최초 예약액을 유지한다.
- **실행 전에** 자격 증명이 속한 전용 워크스페이스에 강제 한도 $2가 설정돼 있고, 조직 차원 한도까지 고려해 최소 **$0.335604**를 실제로 사용할 수 있는지 확인한다. 한도가 $2라면 현재 청구액과 결제 처리 중인 금액의 합이 **$1.664396 이하**여야 한다. 로컬 기록에는 보관된 LatchOps 호출만 들어 있다. 이 기록만으로는 Anthropic 계정 전체의 청구 내역, 다른 작업의 사용량, 처리 중인 요금, 청구 조정을 확인할 수 없다. Admin API 키 없이도 최신 Console 화면을 읽기 전용으로 확인하거나 내보낸 자료로 증빙할 수 있다. [Anthropic Console 비용 보고](https://support.claude.com/en/articles/9534590-cost-and-usage-reporting-in-the-claude-console) · [확정된 별도 검증 평가 절차](./HELD_OUT_PROTOCOL_2026-12-07.md)
