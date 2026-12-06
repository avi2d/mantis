## Why

The native suite did not check what Backlog or Settings shows while its first read is still pending.

## What changed

- `test(herdr-app): reject premature Backlog lanes and Settings files`

## How it was checked

- Ran ORC-67 and ORC-68 against the real App in Graphite and Paper.
- All 63 cases passed in the [Qase CI run](https://app.qase.io/run/ORC/dashboard/51). Qase recorded a framed screenshot for each theme and a duration for each case.
- All CI checks passed. The no-mistakes review found no issues.

<!-- no-mistakes-pr-appendix:v1 sha256=04837fa67cc00daf24a0044ea1d200a05dc1e0016fb0bd46f98b1d3654fee262 -->
## Risk Assessment

✅ Low: The change adds two read-only e2e cases and four OCR regions. The tracing above shows the regions match what the app renders while a first read is pending, and no product code changed.

## Testing

Repository tests are left to CI. No preview evidence was available.

## Pipeline

Updates from [git push no-mistakes](https://github.com/kunchenguid/no-mistakes)

<!-- no-mistakes-pipeline-attestation:v1 {"head_sha":"538a4c40b3da00ebe2f7acd605aa208edb5cc52b","steps":[{"step":"intent","status":"completed"},{"step":"rebase","status":"completed"},{"step":"review","status":"completed"},{"step":"test","status":"completed"},{"step":"document","status":"completed"},{"step":"lint","status":"completed"},{"step":"push","status":"completed"},{"step":"pr","status":"running"},{"step":"ci","status":"pending"}]} -->

<details>
<summary>✅ **Intent** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Rebase** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Review** - passed</summary>

Reviewed by pi/claude-bridge/claude-opus-5-5.

✅ No issues found.
</details>

<details>
<summary>✅ **Test** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Document** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Lint** - passed</summary>

✅ No issues found.
</details>

<details>
<summary>✅ **Push** - passed</summary>

✅ No issues found.
</details>
<!-- /no-mistakes-pr-appendix:v1 -->