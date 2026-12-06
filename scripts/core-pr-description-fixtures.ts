import { createHash } from "node:crypto";
import { join } from "node:path";
import { assertCase, type CaseResult } from "./core-pack-fixtures";

const standard = [
  "Why",
  "What changed",
  "Before and After",
  "How it was checked",
  "What is out of scope or left",
];

const markdown = (headings: readonly string[]): string => headings.map((heading) => `## ${heading}\n`).join("\n");
const pass: CaseResult = { exit: 0, stdout: "mantis: pr-description: all required headings are in order.\n", stderr: "" };
const findings = (...messages: readonly string[]): CaseResult => ({
  exit: 1,
  stdout: messages.map((message) => `mantis: pr-description: ${message}\n`).join(""),
  stderr: "",
});

type Run = (args: readonly string[], env: Readonly<Record<string, string>>) => Promise<CaseResult>;

async function ownedRecordCases(sharedFixtures: string, directory: string, run: Run): Promise<void> {
  const command = ["check", "pr-description"];
  const eventPath = join(directory, "pull-request.json");
  const bodyPath = join(directory, "description.md");
  const eventEnv = { GITHUB_EVENT_PATH: eventPath };
  const owned = await Bun.file(join(sharedFixtures, "owned.md")).text();
  await Bun.write(eventPath, JSON.stringify({ pull_request: { body: owned.replaceAll("\n", "\r\n") } }));
  assertCase("a web-edited body with CRLF line endings keeps the owned record intact", await run(command, eventEnv), pass);

  await Bun.write(bodyPath, owned.replace("Problem.", "Problem with `<summary>Validation</summary>`.\n\n```md\n<!-- /no-mistakes-pr-appendix:v1 -->\n```"));
  assertCase("record markup quoted in inline code or a fence is not counted as a second record",
    await run([...command, bodyPath], {}), pass);

  await Bun.write(bodyPath, owned.replace("## What changed", "## Why\n\n## What changed"));
  assertCase("a duplicate author heading before the record does not also report the record as misplaced",
    await run([...command, bodyPath], {}), findings('duplicate heading "Why"'));

  const [, appendix = ""] = /sha256=[a-f0-9]{64} -->\n([\s\S]*)\n<!-- \/no-mistakes-pr-appendix/.exec(owned) ?? [];
  const pending = appendix.replace(/"head_sha":"[0-9a-f]+"/, '"head_sha":"pending"');
  const pendingDigest = createHash("sha256").update(pending).digest("hex");
  await Bun.write(bodyPath, owned.replace(appendix, pending).replace(/sha256=[a-f0-9]{64}/, `sha256=${pendingDigest}`));
  assertCase("an attestation whose head is not a commit SHA is not head-bound", await run([...command, bodyPath], {}),
    findings("Validation record must contain one head-bound attestation"));
}

export async function prDescriptionFixture(directory: string, run: Run): Promise<void> {
  const command = ["check", "pr-description"];
  const eventPath = join(directory, "pull-request.json");
  const bodyPath = join(directory, "description.md");
  const eventEnv = { GITHUB_EVENT_PATH: eventPath };
  const [why, changed, beforeAfter, checked, left] = standard;
  const sharedFixtures = join(import.meta.dir, "../fixtures/pr-description");
  const sharedCases = [
    ["author.md", pass],
    ["owned.md", pass],
    ["duplicate.md", findings("expected exactly one owned Validation record")],
    ["misplaced.md", findings("Validation record must follow all author headings")],
    ["edited.md", findings("Validation record was edited or malformed")],
    ["unclosed.md", findings("expected one closed Validation record")],
    ["missing-author.md", findings('missing heading "Why"')],
    ["published-mantis-33.md", pass],
    ["published-orc-553.md", findings('missing heading "Before and After"', 'missing heading "What is out of scope or left"')],
    ["published-tampered.md", findings("Validation record was edited or malformed")],
  ] as const;
  for (const [file, expected] of sharedCases) {
    assertCase(`shared PR description ${file}`, await run([...command, join(sharedFixtures, file)], {}), expected);
  }

  await ownedRecordCases(sharedFixtures, directory, run);

  await Bun.write(eventPath, JSON.stringify({ pull_request: { body: null } }));
  assertCase("an empty GitHub description does not pass or omit any missing heading", await run(command, eventEnv),
    findings(...standard.map((heading) => `missing heading "${heading}"`)));

  await Bun.write(bodyPath, markdown([why, changed, "Extra details", beforeAfter, checked, left]));
  assertCase("a Markdown file takes precedence over the event and allows extra headings",
    await run([...command, bodyPath], eventEnv), pass);

  await Bun.write(eventPath, JSON.stringify({ pull_request: { body: markdown(standard) } }));
  assertCase("a pull_request event with all five headings passes outside Git", await run(command, eventEnv), pass);

  await Bun.write(eventPath, JSON.stringify({ pull_request: { body: markdown([why, checked, beforeAfter, left]) } }));
  assertCase("reports each swapped heading and the missing heading without flagging correctly ordered headings",
    await run(command, eventEnv), findings(
      'missing heading "What changed"',
      'out-of-order heading "Before and After"',
      'out-of-order heading "How it was checked"',
    ));

  await Bun.write(bodyPath, markdown([why, why, changed, beforeAfter, checked, left]));
  assertCase("a duplicate required heading does not pass", await run([...command, bodyPath], {}),
    findings('duplicate heading "Why"'));

  await Bun.write(bodyPath, `${markdown([why, changed])}
### ${beforeAfter}

\`\`\`md
## ${checked}
\`\`\`

<!--
## ${left}
-->
`);
  assertCase("heading text in a lower level, fenced code, or an HTML comment does not fill a block",
    await run([...command, bodyPath], {}), findings(
      'missing heading "Before and After"',
      'missing heading "How it was checked"',
      'missing heading "What is out of scope or left"',
    ));

  await Bun.write(eventPath, JSON.stringify({ pull_request: { body: 123 } }));
  assertCase("a non-text event body is refused rather than coerced", await run(command, eventEnv), {
    exit: 2, stdout: "", stderr: "mantis: GITHUB_EVENT_PATH must contain a pull_request event with a string or null body.\n",
  });
}
