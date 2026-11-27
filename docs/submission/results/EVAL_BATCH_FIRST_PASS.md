# Explanation batch (generated)

Generated: 2026-11-26T06:24:59.902Z. Provider: groq. Model: openai/gpt-oss-20b.
Settings for every mode: temperature 0, seed 7, max output tokens 4096, reasoning effort low, include reasoning false.
Preserved calls were loaded from docs/submission/results/eval-s01-evidence.json.

## Coverage

21 scenarios were inspected. 11 have their own conflict evidence and are sent to the model. 8 are deterministic control tests. 2 repeat a conflict that is already in the explanation set.
Planned model calls: 22. Attempted: 12. Complete: no.
The batch stopped after a Groq HTTP 429. Completed calls were kept.

## Targets

Accepted explanations: 5/12 (41.7%). Target: at least 80.0%. Met: no.
Unsupported key claims on schema-valid output: 7/29 (24.1%). Target: at most 10.0%. Met: no.
Groq returned HTTP 429 before every planned call. Targets are not applied to a partial run.
Provider failures stay in the acceptance denominator. They are excluded from the unsupported-key denominator because that rate counts schema-valid output only.

## Tokens and latency

Prompt tokens 16761. Output tokens 4155. Mean latency ms 9180 on calls that returned without an error.

## Provider failures

- S03 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=776 missing_properties=claims
- S06 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=2891 invalid_fields=claims.count=8>6
- S07 direct: Groq HTTP 400 code=json_validate_failed failed_generation_chars=2399 schema_gap=none_detected_in_keys
- S08 direct: Groq HTTP 429 code=rate_limit_exceeded
- S08 rag: Groq HTTP 400 code=json_validate_failed failed_generation_chars=927 missing_properties=claims

## Validation rejections

- S03 direct: unsupported key claims 3/3; 3 key claim(s) not supported by cited evidence; structured assignment or span mismatch
- S05 rag: unsupported key claims 4/6; 4 key claim(s) not supported by cited evidence; structured assignment or span mismatch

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
- S03 direct: rejected; unsupported key claims 3/3; latency ms 1212; prompt tokens 2645; output tokens 586; error none
- S03 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=776 missing_properties=claims
- S05 direct: accepted; unsupported key claims 0/6; latency ms 1260; prompt tokens 2882; output tokens 581; error none
- S05 rag: rejected; unsupported key claims 4/6; latency ms 22648; prompt tokens 2217; output tokens 572; error none
- S06 direct: accepted; unsupported key claims 0/4; latency ms 19239; prompt tokens 2718; output tokens 647; error none
- S06 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=2891 invalid_fields=claims.count=8>6
- S07 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=2399 schema_gap=none_detected_in_keys
- S07 rag: accepted; unsupported key claims 0/2; latency ms 17366; prompt tokens 1764; output tokens 578; error none
- S08 direct: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 429 code=rate_limit_exceeded
- S08 rag: error; unsupported key claims 0/0; latency ms n/a; prompt tokens n/a; output tokens n/a; error Groq HTTP 400 code=json_validate_failed failed_generation_chars=927 missing_properties=claims
- S09: not run
- S10: not run
- S11: not run
- S20: not run
- S21: not run
