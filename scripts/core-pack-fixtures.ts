import { deepEqual } from "node:assert/strict";

export type CaseResult = { readonly exit: number; readonly stdout: string; readonly stderr: string };
type CoreCase = (name: string, args: readonly string[], expected: CaseResult, maxGitProcesses?: number) => Promise<void>;
export type FixtureRepo = {
  readonly commit: (files: Readonly<Record<string, string>>) => Promise<void>;
  readonly write: (path: string, text: string | Uint8Array) => Promise<void>;
  readonly git: (...args: string[]) => Promise<string>;
  readonly check: CoreCase;
};

const findingReport = (path: string, line: number, rule: string, fix: string): string =>
  `mantis: comments [${rule}] ${path}:${line}: ${fix}\n`;

export function assertCase(name: string, actual: CaseResult, expected: CaseResult): void {
  console.log(`${name}: exit=${actual.exit} stdout=${JSON.stringify(actual.stdout)} stderr=${JSON.stringify(actual.stderr)}`);
  deepEqual(actual, expected, name);
}

const comments = ["check", "comments"] as const;
const directive = "// @ts-ignore\n";
const suppression = "Fix what the tool reports or stop running it on this file.";
const pointer = "Remove the pointer. Keep the reason in the decision log and the history in the commit message.";
const docBlock = "Use code or a short line comment for what the types cannot express.";
const clean = (scope: "tree" | "change", files: number): CaseResult => ({
  exit: 0, stdout: `mantis: comments (${scope}): checked ${files} ${files === 1 ? "file" : "files"}; no findings\n`, stderr: "",
});
const refused = (message: string): CaseResult => ({ exit: 2, stdout: "", stderr: `mantis: ${message}\n` });
const finding = (...reports: readonly string[]): CaseResult => ({ exit: 1, stdout: reports.join(""), stderr: "" });
const noChange: CaseResult = {
  exit: 0, stdout: "mantis: comments (change): skipped; no changed lines in tracked JavaScript or TypeScript files\n", stderr: "",
};

export async function recordPointersFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  await commit({
    "source.ts": "export const value = 1;\n",
    "mantis.core.json": '{"lint":{"gates":["comments"]},"comments":{"trackerKeyPrefixes":["APP"]}}',
  });
  const cases = [
    ["does not flag hexadecimal colours", "#000 on #fff", false],
    ["does not flag a numbered step", "step #2 runs first", false],
    ["does not flag lowercase adr prose", "adr 3 of the ladder", false],
    ["does not miss a hyphenated uppercase ADR", "ADR-3", true],
    ["does not miss a spaced uppercase ADR", "ADR 3", true],
    ["does not miss a decision record path", "docs/adr/3.md", true],
    ["does not miss a repository issue shorthand", "owner/repo#12", true],
    ["does not miss an issue reference", "issue #12", true],
    ["does not miss a numbered ticket", "Ticket #23", true],
    ["does not miss a PR reference", "PR #12", true],
    ["does not miss a fixes reference", "fixes #12", true],
    ["does not miss a closes reference", "closes #12", true],
    ["does not miss a full issue URL", "https://github.com/owner/repo/issues/12", true],
    ["does not miss a full pull request URL", "https://github.com/owner/repo/pull/12", true],
    ["does not miss a configured ticket key", "APP-12", true],
    ["does not infer an undeclared ticket prefix", "TASK-12", false],
  ] as const;
  for (const [name, text, banned] of cases) {
    const base = await git("rev-parse", "HEAD");
    await commit({ "source.ts": `// ${text}\n` });
    const result = banned ? finding(findingReport("source.ts", 1, "record-pointer", pointer)) : clean("tree", 1);
    await check(`${name} in tree scope`, comments, result);
    await check(`${name} in lint`, ["lint"], result);
    await check(`${name} in change scope`, [...comments, "--base", base],
      banned ? result : clean("change", 1));
  }
}

export async function generatedFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  const declaration = 'interface Bounds extends import("kit").Point {}\n';
  await commit({ "types/generated.d.ts": declaration });
  await check("does not skip undeclared generated files", comments,
    refused('comments (tree): Could not parse "types/generated.d.ts" as TypeScript.'));
  const base = await git("rev-parse", "HEAD");
  await commit({
    "mantis.core.json": '{"comments":{"generatedFiles":["types/generated.d.ts"]}}',
    "types/generated.d.ts": declaration + directive,
    "other/generated.d.ts": directive,
  });
  const result = finding(findingReport("other/generated.d.ts", 1, "suppression", suppression));
  await check("does not exclude a namesake in another folder", comments, result);
  await check("does not parse generated changes or miss authored ones", [...comments, "--base", base], result);
}

export async function batchFixture({ commit, write, check, git }: FixtureRepo): Promise<void> {
  const files = Object.fromEntries(Array.from({ length: 32 }, (_, index) =>
    [`file-${index}.ts`, index === 0 ? "" : `export const value = ${index % 2};\n`]));
  await commit(files);
  await check("does not spawn Git for each tracked source file", comments, clean("tree", 32), 16);
  const oldPath = 'old\t"\\\nλ.ts';
  const newPath = 'new\t"\\\nλ.ts';
  const original = directive + Array.from({ length: 20 }, (_, index) => `export const value${index} = ${index};\n`).join("");
  await commit({ [oldPath]: original });
  const base = await git("rev-parse", "HEAD");
  await git("mv", oldPath, newPath);
  await git("rm", "file-0.ts");
  await write("image.png", new Uint8Array([0, 255, 254, 10]));
  await git("add", "image.png");
  await commit({
    ".gitattributes": "*.ts -diff\n",
    ...Object.fromEntries(Array.from({ length: 31 }, (_, index) =>
      [`file-${index + 1}.ts`, `export const value = ${index + 101};\n`])),
    [newPath]: original + directive,
    "added.ts": 'export const text = "// @ts-ignore";\n',
  });
  await check("does not spawn Git per change or lose renamed unusual paths", [...comments, "--base", base],
    finding(findingReport(JSON.stringify(newPath), 22, "suppression", suppression)), 16);
}

export async function commentsFixture({ commit, check }: FixtureRepo): Promise<void> {
  await commit({ "source.ts": 'export const text = "// @ts-ignore";\n' + directive });
  await check("rejects a real suppression without flagging the same text in a string", comments,
    finding(findingReport("source.ts", 2, "suppression", suppression)));

  await commit({ "source.ts": "/** @license MIT */\nexport const ok = 1;\n" });
  await check("does not mistake a license tag for a doc block", comments, clean("tree", 1));

  await commit({
    "source.ts": "/**\n * Copyright (c) 2026 Pack fixture\n * SPDX-License-Identifier: MIT\n */\nexport const ok = 1;\n",
    "view.tsx": 'const view = <span title="/** not a doc block */">// @ts-ignore</span>;\n',
  });
  await check("does not mistake a license header or JSX text for a banned comment", comments, clean("tree", 2));

  await commit({
    "view.tsx": 'const value = `// @ts-ignore ${1 /* prettier-ignore */}`;\n/** Records: ADR-7 */\n',
    "source.ts": "// TODO APP-8\n",
  });
  const reports = [
    findingReport("view.tsx", 1, "suppression", suppression),
    findingReport("view.tsx", 2, "doc-block", docBlock),
    findingReport("view.tsx", 2, "record-pointer", pointer),
  ];
  await check("checks a template expression but does not assume a tracker prefix", comments, finding(...reports));

  await commit({ "mantis.core.json": '{"comments":{"trackerKeyPrefixes":["APP"]}}' });
  await check("does not ignore the configured tracker prefix", comments,
    finding(findingReport("source.ts", 1, "record-pointer", pointer), ...reports));

  await commit({ "view.tsx": 'const incomplete = "fixture";\nconst broken = ;\n' });
  await check("refuses unreadable source without forwarding parser diagnostics", comments,
    refused('comments (tree): Could not parse "view.tsx" as TypeScript.'));
}

export async function snapshotFixture({ commit, write, check, git }: FixtureRepo): Promise<void> {
  await commit({ "staged.ts": "export const value = 1;\n", "unstaged.ts": "export const value = 2;\n" });
  const base = await git("rev-parse", "HEAD");
  await commit({ "staged.ts": "export const value = 3;\n" });
  await write("staged.ts", directive);
  await git("add", "staged.ts");
  await write("unstaged.ts", directive);
  await write("untracked.ts", directive);
  await write("mantis.core.json", "{");
  const dirty = await git("status", "--porcelain=v1");

  await check("ignores staged, unstaged, and untracked findings in tree scope", comments, clean("tree", 2));
  await check("compares commits rather than the staged diff in change scope", [...comments, "--base", base], clean("change", 1));
  const after = await git("status", "--porcelain=v1");
  deepEqual(after, dirty, "checking does not alter the index or checkout");
}

export async function changesFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  await commit({ "old.ts": directive, "same.ts": directive + "export const unchanged = 1;\n" });
  const base = await git("rev-parse", "HEAD");
  await git("mv", "old.ts", "new\tname.ts");
  await git("commit", "-qm", "Rename the unchanged blob");
  await check("does not report old comments in a pure rename", [...comments, "--base", base], noChange);

  await commit({ "same.ts": directive + "export const unchanged = 1;\n// eslint-disable-next-line\n" });
  await check("reports only the newly added comment after a rename", [...comments, "--scope", "change", `--base=${base}`],
    finding(findingReport("same.ts", 3, "suppression", suppression)));

  await commit({ "same.ts": directive + "export const changed: number = true;\n" });
  await check("does not overlook the old directive hiding a new type error", [...comments, "--base", base],
    finding(findingReport("same.ts", 1, "suppression", suppression)));

  const beforeDelete = await git("rev-parse", "HEAD");
  await git("rm", "same.ts");
  await git("commit", "-qm", "Delete a file with old comments");
  await check("does not read a deleted file from HEAD", [...comments, "--base", beforeDelete], noChange);
}

export async function configFixture({ commit, check }: FixtureRepo): Promise<void> {
  await commit({ "clean.ts": "export const ok = true;\n" });
  const empty = refused("No lint gates enrolled. Run mantis check <gate> or set lint.gates or lint.profile in mantis.core.json.");
  await check("refuses bare lint rather than passing an empty suite", ["lint"], empty);
  await commit({ "mantis.core.json": '{"lint":{"gates":[]}}' });
  await check("does not infer enrollment from an empty gate list", ["lint"], empty);
  await commit({ "mantis.core.json": '{"lint":{"gates":["comments"]}}' });
  await check("does not skip a gate explicitly enrolled in lint", ["lint"], clean("tree", 1));

  await commit({ "mantis.core.json": '{"lint":{"gates":["comments"]},"cssSize":{"inputs":42,"maxLines":100}}' });
  await check("an invalid CSS input cannot block a standalone comment check", comments, clean("tree", 1));
  const cssError = refused('mantis.core.json has an invalid value at "cssSize.inputs". See the Core config schema.');
  await check("the CSS check cannot ignore its own invalid inputs", ["check", "css-size"], cssError);
  await check("lint cannot ignore invalid settings for an unenrolled gate", ["lint"], cssError);

  await commit({ "mantis.core.json": "{" });
  await check("a standalone gate cannot ignore malformed JSON", comments, refused("mantis.core.json is not valid JSON."));
  await commit({ "mantis.core.json": "[]" });
  await check("a standalone gate cannot treat an array as empty settings", comments,
    refused("mantis.core.json has an invalid value. See the Core config schema."));
  await commit({ "mantis.core.json": '{"comments":{"unknown":true}}' });
  const unknown = refused('mantis.core.json has an invalid value at "comments.unknown". See the Core config schema.');
  await check("comments cannot ignore unknown fields in its own settings", comments, unknown);
  await check("lint cannot ignore unknown comment settings", ["lint"], unknown);

  const invalid = [
    ["does not silently ignore unknown top-level fields", '{"typo":true}', 'typo'],
    ["does not run a gate twice when listed twice", '{"lint":{"gates":["comments","comments"]}}', 'lint.gates'],
    ["does not accept a gate outside this release", '{"lint":{"gates":["not-a-gate"]}}', 'lint.gates.0'],
  ] as const;
  for (const [name, source, problem] of invalid) {
    await commit({ "mantis.core.json": source });
    const error = refused(`mantis.core.json has an invalid value at "${problem}". See the Core config schema.`);
    await check(name, ["lint"], error);
    await check(`${problem} cannot block a standalone comment check`, comments, clean("tree", 1));
  }
}

export async function historyFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  await commit({ "base.ts": "export const base = true;\n" });
  const root = await git("rev-parse", "HEAD");
  const tree = await git("rev-parse", "HEAD^{tree}");
  await check("does not fall back to tree scope when a ref is missing", [...comments, "--base=not-a-ref"],
    refused('Base "not-a-ref" does not resolve to a commit.'));
  await check("does not infer a base for explicit change scope", [...comments, "--scope=change"],
    refused("--scope=change requires --base."));
  await check("does not accept a base in explicit tree scope", [...comments, "--scope=tree", "--base", root],
    refused("--base cannot be used with --scope=tree."));

  const unrelated = await git("commit-tree", tree, "-m", "Unrelated root");
  await check("refuses unrelated histories instead of checking the tree", [...comments, "--base", unrelated],
    refused("Could not find a merge base between the base and HEAD."));

  const left = await git("commit-tree", tree, "-p", root, "-m", "Left");
  const right = await git("commit-tree", tree, "-p", root, "-m", "Right");
  const leftMerge = await git("commit-tree", tree, "-p", left, "-p", right, "-m", "Left merges right");
  const rightMerge = await git("commit-tree", tree, "-p", right, "-p", left, "-m", "Right merges left");
  await git("update-ref", "HEAD", leftMerge);
  await check("refuses crisscross history instead of choosing one merge base", [...comments, "--base", rightMerge],
    refused("More than one merge base exists between the base and HEAD."));
}
