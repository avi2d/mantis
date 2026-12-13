---
kind: explanation
---
# Checking behavior across TypeScript and Python

An agent changes how two programs read a retry limit. Both pass their linters and type checks.
Will they agree on whether to retry? To find out, give both programs the same inputs and an expected result that comes from neither implementation.

## One contract, two mistakes

For this trial, an absent limit defaults to three. Zero disables retries.
A supplied limit must be a whole number from zero through ten. Reject invalid input instead of falling back to the default.

Each pair below holds the exact JSON text to decode and the expected integer.
A null expectation means the decoder must reject the input, not return null.
Keep the input as text so the test runner does not normalize `1.0` or reject malformed JSON before the decoder sees it.

```json
[
  ["{}", 3],
  ["{\"limit\":0}", 0],
  ["{\"limit\":1}", 1],
  ["{\"limit\":10}", 10],
  ["{\"limit\":1.0}", 1],
  ["{\"limit\":true}", null],
  ["{\"limit\":false}", null],
  ["{\"limit\":\"1\"}", null],
  ["{\"limit\":null}", null],
  ["{\"limit\":-1}", null],
  ["{\"limit\":11}", null],
  ["{\"limit\":0.5}", null],
  ["[]", null],
  ["null", null],
  ["{", null]
]
```

The two correct decoders passed all 15 cases. I then changed one decision in each:

- In TypeScript, returning `value || 3` after validation replaced zero with three.
- In Python, removing the explicit boolean rejection let `isinstance(value, (int, float))` accept both booleans. Converting to `int` yielded one and zero.

The static checks below reported no problem in either changed decoder.
The shared cases caught all three wrong results.
Comparing just the two outputs would not suffice: both programs could agree on the wrong default.

## Test the failure path

A second task required a save operation to return true only after a successful write.
The test supplied a callback that counted calls. One run simulated success. Another raised an I/O error in Python or rejected the promise in TypeScript.
In each run the callback had to be invoked exactly once.

Changing the error handler to return true still passed the success case and the static checks in both languages.
Only the failure case detected the false success. A project that promises to propagate the error instead needs a different assertion.

## What native tools caught

These are observations from isolated examples, not required tools or defaults for a repository.
Each example had a control: narrow the value, await the operation or remove the forbidden import.

| Change | TypeScript | Python |
| --- | --- | --- |
| Pass an unchecked value to an integer helper | TypeScript rejected `unknown` | ty and Pyright rejected `object` |
| Return an unchecked field from a JSON decoder as a number | TypeScript alone allowed it. Type-aware Oxlint reported unsafe member access and return. | Neither ty nor Pyright rejected the result of `json.loads(text)["limit"]` in the annotated function. |
| Drop the result of an async operation | Oxlint reported a floating promise from a callback typed `() => Promise<void>`. | ty and Pyright reported a direct call to an async function. Both missed a dropped `Callable[[], Awaitable[None]]` result. Enabling `reportUnusedCallResult` in Pyright caught it. |
| Let core reach storage through a helper | dependency-cruiser rejected the path with `reachable: true`. | Import Linter rejected the path with a forbidden contract. |

The broader Pyright rule also flagged `items.pop()` in a function whose only job was to discard the last item of a nonempty list.
The function passed both the empty and nonempty list tests. An unused result alone is not a reason to block a write.

For the import trial, core already imported the helper.
Adding only the helper's import of storage broke the contract in both languages.
Checking just the changed file would miss the path from core.

## A baseline is not attribution

I saved a ty baseline for `return inc(value)` in a function taking `value: object`, where `inc` expects an integer.
I repaired that function and introduced the same call in another function in the same file at the same column.
Without the baseline, ty reported `invalid-argument-type` at the new call. With the baseline, it reported success.

Use a baseline to reduce existing noise, not as proof that an agent introduced no new errors.
See [personal checks](personal-checks.md) for similar cases with changed lines and suppression counts.

## Trial settings

- TypeScript 7.0.2 with `strict` and `noUncheckedIndexedAccess`; Oxlint 1.95.0 with type information, the correctness category and TypeScript rules for floating promises, explicit `any`, unsafe assignment, member access and return.
- Python 3.12.14; Ruff 0.17.7 with `E,F,ANN,ASYNC,B,RUF`; ty 1.4.0 with warnings treated as errors; Pyright 1.1.414 in strict mode. Ruff alone did not catch the dropped calls. The ty baseline feature was in preview.
- dependency-cruiser 18.9.0 with the SWC parser and Import Linter 2.17 with indirect imports forbidden.

## Who owns the evidence?

The project owns the expected behavior and allowed dependency directions.
The caller selects relevant checks and reports what ran, what failed and what could not run.
A reviewer still needs to ask whether the stated contract is right and whether the examples cover the failure that matters.

These cases do not require a Mantis test runner, a new linter or a shared configuration format.
The open question for Mantis is whether a finding belongs to the proposed edit, not whether the product should retry.
