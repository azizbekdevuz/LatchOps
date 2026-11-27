# Explanation batch (generated)

Generated: 2026-11-26T06:41:19.273Z. Provider: groq. Model: openai/gpt-oss-20b.
Settings for every mode: temperature 0, seed 7, max output tokens 4096, reasoning effort low, include reasoning false.
Preserved calls were loaded from docs/submission/results/eval-s01-evidence.json.

## Coverage

21 scenarios were inspected. 11 have their own conflict evidence and are sent to the model. 8 are deterministic control tests. 2 repeat a conflict that is already in the explanation set.
Planned model calls: 22. Attempted: 16. Complete: no.
The batch stopped after a Groq HTTP 429. Completed calls were kept.

## Targets

Accepted explanations: 8/16 (50.0%). Target: at least 80.0%. Met: no.
Unsupported key claims on schema-valid output: 9/44 (20.5%). Target: at most 10.0%. Met: no.
Of those unsupported key claims, 7 are span-format mismatches and 2 are other grounding failures. A span-format mismatch is an abbreviated or extended span. An unknown evidence id remains a grounding failure.
Groq returned HTTP 429 before every planned call. Targets are not applied to a partial run.
Schema failures and other provider failures stay in the acceptance denominator. They are excluded from the unsupported-key denominator because that rate counts schema-valid output only.

## First pass

Accepted explanations: 6/16 (37.5%).
Unsupported key claims: 9/41 (22.0%). Span-format key claims: 7. Other grounding key claims: 2.
Schema failures: 5. Other provider failures: 2. Span-format rejections: 1. Grounding rejections: 2.
These first-pass numbers come from the earliest attempt of each mode and stay in place when a later resume replaces a failed call.

## Tokens and latency

Prompt tokens 25016. Output tokens 6536. Mean latency ms 11509 on calls that returned without an error.

## Schema failures

- S03 direct: Groq HTTP 400 code=json_validate_failed failed_generation_chars=959 missing_properties=claims
- S05 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=2455 invalid_fields=uncertainties.count=5>4
- S07 direct: Groq HTTP 400 code=json_validate_failed failed_generation_chars=1013 missing_properties=claims
- S10 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=2452 schema_gap=none_detected_in_keys

## Provider failures

- S10 direct: Groq HTTP 429 code=rate_limit_exceeded

## Validation rejections

- S08 direct (span-format): unsupported key claims 3/3; 3 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S08 rag (span-format): unsupported key claims 4/4; 4 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S09 direct (grounding): unsupported key claims 2/6; 2 key claim(s) not supported by cited evidence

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
- S03 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=959 missing_properties=claims
- S03 rag: accepted; unsupported key claims 0/2; latency ms 1211; prompt tokens 2087; output tokens 647; error none
- S05 direct: accepted; unsupported key claims 0/6; latency ms 1260; prompt tokens 2882; output tokens 581; error none
- S05 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=2455 invalid_fields=uncertainties.count=5>4
- S06 direct: accepted; unsupported key claims 0/4; latency ms 19239; prompt tokens 2718; output tokens 647; error none
- S06 rag: accepted; unsupported key claims 0/3; latency ms 12439; prompt tokens 2119; output tokens 680; error none
- S07 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=1013 missing_properties=claims
- S07 rag: accepted; unsupported key claims 0/2; latency ms 17366; prompt tokens 1764; output tokens 578; error none
- S08 direct: rejected; unsupported key claims 3/3; latency ms 15667; prompt tokens 2536; output tokens 568; error none
- S08 rag: rejected; unsupported key claims 4/4; latency ms 20872; prompt tokens 1953; output tokens 571; error none
- S09 direct: rejected; unsupported key claims 2/6; latency ms 14521; prompt tokens 2487; output tokens 548; error none
- S09 rag: accepted; unsupported key claims 0/6; latency ms 21496; prompt tokens 1935; output tokens 525; error none
- S10 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 429 code=rate_limit_exceeded
- S10 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=2452 schema_gap=none_detected_in_keys
- S11: not run
- S20: not run
- S21: not run
