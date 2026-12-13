# LatchOps 모델 제공업체 실험

[English](./PROVIDER_EXPERIMENT.en.md)

실행기는 Git 테스트 저장소를 각각 한 번만 캡처하고, 민감 정보를 가린 같은 근거를 v3와 structured-facts-v1에 사용한다. 두 방식의 프롬프트와 스키마는 다르다. RAG는 기존 BM25 방식으로 근거를 고른다. v3는 이렇게 선택한 운영 절차서 본문도 받지만, 구조화 응답 규격은 사건에 관한 사실만 인용한다.

## 첫 실험 조합

예시 계획은 제공업체당 요청 4개를 보낸다. S03과 S10을 direct 모드에서 두 파이프라인으로 각각 실행한다. 제공업체별로 요청 순서를 정하고, 같은 시나리오의 요청을 짝지어 실행한다. 먼저 같은 모델로 한 쌍을 비교한다. 동일한 모델을 사용한 별도 비교로 라우팅의 영향만 분리하지 않는 한, 제공업체 간 비교에는 모델 차이와 제공업체 차이가 모두 반영된다.

- OpenRouter GPT-OSS 120B(Groq 경유): 약 **$0.0357**을 예산에 미리 잡는다. 엔드포인트 목록에서 구조화 출력 지원과 적용 요금을 확인할 수 있다. 실행 전에 다시 확인한다. 실행기는 해당 상위 제공업체로만 요청을 보내고 대체 경로는 사용하지 않는다. [엔드포인트 목록](https://openrouter.ai/api/v1/models/openai/gpt-oss-120b/endpoints) · [라우팅과 요금 한도](https://openrouter.ai/docs/guides/routing/provider-selection)
- Claude Haiku 5.5: 공개된 입출력 요금 중 높은 구간을 적용해 약 **$0.0768**을 미리 잡는다. 요청 계획에서는 적응형 추론의 강도를 낮게 설정한다. [모델과 요금](https://platform.claude.com/docs/en/models/haiku-5-5/overview) · [Messages 구조화 출력](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
- OpenAI GPT-6 Luna: 공개된 긴 컨텍스트의 높은 요금을 적용해 약 **$0.0267**을 미리 잡는다. 예시에서는 표준 서비스와 낮은 추론 강도를 사용하고, 자동 프롬프트 캐싱을 끈다. 현재 모델 목록에는 스냅샷으로 별칭만 표시돼 있다. API가 다른 모델 ID를 보고하면 실행기는 중단한다. [모델과 요금](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)

실제 요청 없이 계산한 예상치는 **요청 12개에 $0.1393**이며, 소수점 넷째 자리까지 올림한 값이다. 저장소에 있는 계획을 기준으로 미리 잡아 둘 예산의 추정치다. 요금, 프롬프트, 한도, 모드, 모델이 바뀌면 실제 요청 없이 계획을 다시 계산한다.

## 설정 및 실제 호출 없는 사전 실행

PowerShell에서 저장소 루트부터 시작한다.

~~~powershell
Set-Location apps/web
$env:REVIEW_EXPERIMENT_CONFIG = 'scripts/review/experiment.example.json'
Remove-Item Env:REVIEW_EXPERIMENT_LIVE, Env:REVIEW_EXPERIMENT_CAPS_CONFIRMED -ErrorAction SilentlyContinue
node node_modules/vitest/vitest.mjs run --config vitest.review.config.ts scripts/review/benchmark-providers.eval.ts
~~~

첫 실험에서 OpenRouter만 사용하고 전체 예산을 줄이려면 다음과 같이 실행한다.

~~~powershell
$cfg = Get-Content scripts/review/experiment.example.json -Raw | ConvertFrom-Json
$cfg.providers = @($cfg.providers | Where-Object provider -eq 'openrouter')
$cfg.pipelines = @('v3', 'structured-facts-v1')
$cfg.modes = @('direct')
$cfg.budgetUsd = 0.25
$cfg.maxRequests = 4
$cfg.externalCapsUsd = [pscustomobject]@{ openrouter = 0.10 }
$trial = Join-Path $env:TEMP ('latchops-experiment-' + [guid]::NewGuid() + '.json')
$cfg | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $trial -Encoding utf8
$env:REVIEW_EXPERIMENT_CONFIG = $trial
node node_modules/vitest/vitest.mjs run --config vitest.review.config.ts scripts/review/benchmark-providers.eval.ts
~~~

모델을 바꿀 때는 모델 ID와 확인한 요금을 함께 설정한다. API가 다른 공식 모델 ID를 반환하면 `actualModel`을 설정한다. OpenRouter에는 `pin`과 `servedBy`도 필요하다. v3 프롬프트를 비교하려면 `promptVariant`를 `few-shot`으로 설정한다. 이 설정은 구조화 파이프라인에는 영향을 주지 않는다. `modes`에 `rag`를 추가하기 전에 추가했을 때의 예상 비용과 요청 수를 확인한다.

구조화 파이프라인의 `structuredPromptRevision` 기본값은 `structured-facts-v1-eligible-refs`다. 초기 실험 프롬프트를 재현하려면 `structured-facts-v1-original`을 설정한다. 개정된 추출 방식, 응답 규격, 화면 표시를 사용하려면 `structured-facts-v1-evidence-v2`를 명시적으로 선택한다. 모델을 비교할 때는 프롬프트 버전별로 결과를 구분한다. 정확한 입력과 과거 판정은 보관된 실행 기록에서 확인한다.

## 승인 후 실제 호출

실험 전용 인증 정보를 사용한다. 제공업체가 실제로 강제하는 지출 한도를 확인한다. 제공업체별로 쓸 수 있는 남은 한도의 합계는 실험 예산을 넘으면 안 된다. 예시에서는 OpenRouter에 $0.10, Anthropic에 $0.20, OpenAI에 $0.20을 배정한다. 계정에 충분히 낮은 강제 한도를 설정할 수 없다면 그 제공업체는 실제 실행에서 제외한다. 추론용 키로는 대시보드 설정을 확인할 수 없다. [Anthropic 워크스페이스 한도](https://support.claude.com/en/articles/9796807-create-and-manage-workspaces-in-the-claude-console) · [OpenAI 강제 지출 한도](https://developers.openai.com/api/docs/guides/spend-limits) · [OpenRouter 키 크레딧 한도](https://learn.openrouter.ai/courses/first-request/create-an-api-key)

선택한 계획에 필요한 키만 입력한다. 이 값은 PowerShell 프로세스와 그 자식 프로세스에만 남는다.

~~~powershell
$env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Anthropic API key' -AsSecureString)).Password
$env:OPENAI_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'OpenAI API key' -AsSecureString)).Password
$env:OPENROUTER_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'OpenRouter API key' -AsSecureString)).Password
~~~

사전 실행 보고서, 모델 사용 가능 여부, 현재 요금, 실험 전용 강제 한도를 모두 확인한 뒤에만 다음 명령을 실행한다.

~~~powershell
$env:REVIEW_EXPERIMENT_CAPS_CONFIRMED = '1'
$env:REVIEW_EXPERIMENT_LIVE = '1'
try {
  node node_modules/vitest/vitest.mjs run --config vitest.review.config.ts scripts/review/benchmark-providers.eval.ts
  if ($LASTEXITCODE -ne 0) { throw 'Benchmark halted. Inspect its checkpoint before considering another run.' }
} finally {
  Remove-Item Env:REVIEW_EXPERIMENT_LIVE, Env:REVIEW_EXPERIMENT_CAPS_CONFIRMED, Env:ANTHROPIC_API_KEY, Env:OPENAI_API_KEY, Env:OPENROUTER_API_KEY -ErrorAction SilentlyContinue
}
~~~

실행 결과를 확인하고 별도로 생성한 검토 자료 파일을 찾는다.

~~~powershell
$dir = '../../docs/submission/results/benchmarks'
$file = Get-ChildItem $dir -Filter 'experiment-*.json' |
  Where-Object Name -NotLike 'experiment-review-*' |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
$report = Get-Content $file.FullName -Raw | ConvertFrom-Json
$report.projection
$report.groups | Format-List
Get-Item (Join-Path $dir ("experiment-review-" + $report.runId + ".json")) -ErrorAction SilentlyContinue
~~~

## 결과 해석과 한계

- 하나의 비용 기록으로 선택한 모델과 사례를 모두 관리한다. 기본 총예산 $0.50에서 허용하는 예상 지출은 최대 $0.40이다. 더 적은 예산에서도 20%를 남긴다. 실행기는 요청을 보내기 전에 비용을 미리 잡아 기록하며, 해당 실행이 진행되는 동안 그 금액을 돌려놓지 않는다. 실행기를 호출할 때마다 새 비용 기록을 만든다. 다시 실행하기 전에는 이전 요청을 반영해 제공업체 쪽의 남은 허용 금액을 줄인다.
- 입력에 배정할 예산은 UTF-8 요청 본문의 바이트 수에 메시지 형식 오버헤드를 고려한 여유분을 더해 계산한다. 이는 계획용 상한이며 제공업체의 토크나이저로 직접 계산한 값이 아니다. 출력 예산에는 과금되는 추론도 포함된다. 비용 기록은 할인 없는 입력 요금을 적용한다. 예상하지 못한 캐시 쓰기, 호스팅 제공업체의 사용량 누락, 예상과 다른 모델이나 상위 제공업체, 또는 사전에 배정한 비용을 넘는 사용량이 확인되면 중단한다. 요금을 알 수 없어도 실행을 막는다. 실패한 요청에 배정한 비용은 그대로 남고, 실행기가 재시도하지 않는다.
- 제공업체 쪽 한도는 로컬 비용 기록과 별개다. 제공업체의 사용량 집계는 늦게 반영될 수 있다. 요청 전에 한도가 실제로 강제되는지, 적용 요금 구간과 수수료는 무엇인지 확인한다. 추정치는 추론 비용을 대상으로 하며 세금이나 크레딧 구매 수수료는 포함하지 않는다.
- Groq는 엄격한 채팅 기본 설정을 유지하며 이 실행기에서는 재시도하지 않는다. OpenRouter는 상위 제공업체 허용 목록과 토큰 요금 상한을 사용한다. Ollama는 localhost에 설치된 모델을 확인할 뿐, 새 모델을 내려받지 않는다. 제공업체는 기능 조합에 따라 요청을 거부할 수 있다. 실행기는 스키마, 제공업체, 모델을 바꾸지 않고 오류를 보고한다. 제공업체 하나만 지정하던 이전 환경 변수로도 v3 계획을 실제 호출 없이 점검할 수 있다.
- JSON 문법, 스키마 적합성, 제공업체의 응답 완료 여부, 검증기의 판정은 서로 다른 지표다. Anthropic의 추론 요약으로 전체 추론 토큰 수를 추정하지 않는다. 제공업체가 전송용 스키마를 더 단순하게 요구해도 로컬 검증 규격이 최종 기준이다.
- 검토 자료에는 무작위 사례 ID, 원본 근거, 독립 채점 기준이 들어 있으며 모델과 파이프라인은 명시하지 않는다. 다만 표현이나 잘못된 응답 형식으로 방식을 짐작할 수 있다. 잘못 통과시킨 답변, 잘못 거절한 답변, 중요한 누락을 측정하려면 사례 ID로 결과를 합치기 전에 채점한다. 구조화 판정에는 참조한 파일과 키의 범위가 담긴다. 고정된 추론 용어가 적절한지는 여전히 사람이 직접 평가해야 한다.
