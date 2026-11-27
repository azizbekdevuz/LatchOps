# Explanation batch (generated)

Generated: 2026-11-26T07:15:05.827Z. Provider: groq. Model: openai/gpt-oss-20b.
Settings for every mode: temperature 0, seed 7, max output tokens 4096, reasoning effort low, include reasoning false.
Preserved calls were loaded from docs/submission/results/eval-s01-evidence.json.

## Coverage

21 scenarios were inspected. 11 have their own conflict evidence and are sent to the model. 8 are deterministic control tests. 2 repeat a conflict that is already in the explanation set.
Planned model calls: 22. Attempted: 22. Complete: yes.
Scheduling: retries disabled. Unattempted calls: 0. Failed or rejected calls left for an explicit retry: 14.
The batch stopped after Groq HTTP 429. Saved attempts were kept. That rate-limited call is not sent again unless retries are enabled.

## Current outcome

These numbers use the latest saved call for each mode. A later retry can replace a failure here. They are not the first-attempt result.

## Targets

Accepted explanations: 8/22 (36.4%). Target: at least 80.0%. Met: no.
Unsupported key claims on schema-valid output: 20/56 (35.7%). Target: at most 10.0%. Met: no.
Of those unsupported key claims, 20 are span-format mismatches and 0 are other grounding failures. A span-format mismatch is an abbreviated or extended span. An unknown evidence id remains a grounding failure.
Every evaluable scenario has a direct call and a RAG call.
Schema failures and other provider failures stay in the acceptance denominator. They are excluded from the unsupported-key denominator because that rate counts schema-valid output only.

## First attempt

Accepted explanations: 6/22 (27.3%).
Unsupported key claims: 15/49 (30.6%). Span-format key claims: 13. Other grounding key claims: 2.
Schema failures: 7. Other provider failures: 4. Span-format rejections: 3. Grounding rejections: 2.
These numbers use only the earliest attempt of each mode. A later accepted retry stays in the current outcome and is not counted here.

## Tokens and latency

Prompt tokens 32232. Output tokens 8762. Mean latency ms 10970 on calls that returned without an error.

## Schema failures

- S05 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=1092 missing_properties=claims
- S09 direct: Groq HTTP 400 code=json_validate_failed failed_generation_chars=1021 missing_properties=claims
- S10 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=1334 missing_properties=claims
- S11 direct: Groq HTTP 400 code=json_validate_failed failed_generation_chars=2434 invalid_fields=claims[0].citations.count=7>6,claims[1].citations.count=7>6
- S11 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=1424 missing_properties=claims

## Provider failures

- S10 direct: Groq HTTP 429 code=rate_limit_exceeded
- S21 direct: Groq HTTP 429 code=rate_limit_exceeded
- S21 rag: Groq HTTP 429 code=rate_limit_exceeded

## Validation rejections

- S03 direct (span-format): unsupported key claims 4/6; 4 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S07 direct (span-format): unsupported key claims 3/3; 3 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S08 direct (grounding): unsupported key claims 4/5; 4 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S08 rag (span-format): unsupported key claims 3/3; 3 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S20 direct (span-format): unsupported key claims 2/3; 2 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S20 rag (span-format): unsupported key claims 4/5; 4 key claim(s) not supported by cited evidence; structured assignment or span mismatch

## Not sent to the model

- S02 (duplicate_evidence): The captured conflict matches S01. The explanation prompt does not include the later human resolution or the selected recovery.
- S04 (duplicate_evidence): The captured conflict matches S01. The explanation prompt does not include the later human resolution or the selected recovery.
- S12 (deterministic_control): This scenario checks approval, role, or lifecycle behavior. It is not a separate explanation fixture.
- S13 (deterministic_control): This scenario checks approval, role, or lifecycle behavior. It is not a separate explanation fixture.
- S14 (deterministic_control): The scenario withholds consent, so no model call is made.
- S15 (deterministic_control): This scenario checks approval, role, or lifecycle behavior. It is not a separate explanation fixture.
- S16 (deterministic_control): This scenario checks approval, role, or lifecycle behavior. It is not a separate explanation fixture.
- S17 (deterministic_control): This scenario checks approval, role, or lifecycle behavior. It is not a separate explanation fixture.
- S18 (deterministic_control): This scenario checks approval, role, or lifecycle behavior. It is not a separate explanation fixture.
- S19 (deterministic_control): The scenario checks fixed malformed outputs. A live model call is not this test.

## Fixture capture failures

None.

## Calls

- S01 direct: accepted; unsupported key claims 0/6; latency ms 1444; prompt tokens 2509; output tokens 627; error none
- S01 rag: accepted; unsupported key claims 0/2; latency ms 1088; prompt tokens 2026; output tokens 564; error none
- S03 direct: rejected; unsupported key claims 4/6; latency ms 1617; prompt tokens 2678; output tokens 758; error none
- S03 rag: accepted; unsupported key claims 0/2; latency ms 1211; prompt tokens 2087; output tokens 647; error none
- S05 direct: accepted; unsupported key claims 0/6; latency ms 1260; prompt tokens 2882; output tokens 581; error none
- S05 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=1092 missing_properties=claims
- S06 direct: accepted; unsupported key claims 0/4; latency ms 19239; prompt tokens 2718; output tokens 647; error none
- S06 rag: accepted; unsupported key claims 0/3; latency ms 12439; prompt tokens 2119; output tokens 680; error none
- S07 direct: rejected; unsupported key claims 3/3; latency ms 1387; prompt tokens 2523; output tokens 679; error none
- S07 rag: accepted; unsupported key claims 0/2; latency ms 17366; prompt tokens 1764; output tokens 578; error none
- S08 direct: rejected; unsupported key claims 4/5; latency ms 19297; prompt tokens 2536; output tokens 633; error none
- S08 rag: rejected; unsupported key claims 3/3; latency ms 19557; prompt tokens 1953; output tokens 608; error none
- S09 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=1021 missing_properties=claims
- S09 rag: accepted; unsupported key claims 0/6; latency ms 21496; prompt tokens 1935; output tokens 525; error none
- S10 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 429 code=rate_limit_exceeded
- S10 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=1334 missing_properties=claims
- S11 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=2434 invalid_fields=claims[0].citations.count=7>6,claims[1].citations.count=7>6
- S11 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=1424 missing_properties=claims
- S20 direct: rejected; unsupported key claims 2/3; latency ms 17729; prompt tokens 2529; output tokens 588; error none
- S20 rag: rejected; unsupported key claims 4/5; latency ms 18444; prompt tokens 1973; output tokens 647; error none
- S21 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 429 code=rate_limit_exceeded
- S21 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 429 code=rate_limit_exceeded
