import { deepEqual } from "node:assert/strict";

export type CaseResult = { readonly exit: number; readonly stdout: string; readonly stderr: string };
type CoreCase = (name: string, args: readonly string[], expected: CaseResult) => Promise<void>;
export type FixtureRepo = {
  readonly commit: (files: Readonly<Record<string, string>>) => Promise<void>;
  readonly write: (path: string, text: string) => Promise<void>;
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

export async function commentsFixture({ commit, check }: FixtureRepo): Promise<void> {
  await commit({ "source.ts": 'export const text = "// @ts-ignore";\n' + directive });
  await check("rejects a real suppression without flagging the same text in a string", comments,
    finding(findingReport("source.ts", 2, "suppression", suppression)));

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

  await commit({ "same.ts": directive + "export const changed = 2;\n// eslint-disable-next-line\n" });
  await check("reports only the newly added comment after a rename", [...comments, "--scope", "change", `--base=${base}`],
    finding(findingReport("same.ts", 3, "suppression", suppression)));

  const beforeDelete = await git("rev-parse", "HEAD");
  await git("rm", "same.ts");
  await git("commit", "-qm", "Delete a file with old comments");
  await check("does not read a deleted file from HEAD", [...comments, "--base", beforeDelete], noChange);
}

export async function configFixture({ commit, check }: FixtureRepo): Promise<void> {
  await commit({ "clean.ts": "export const ok = true;\n" });
  const empty = refused("No lint gates enrolled. Run mantis check <gate> or set lint.gates in mantis.core.json.");
  await check("refuses bare lint rather than passing an empty suite", ["lint"], empty);
  await commit({ "mantis.core.json": '{"lint":{"gates":[]}}' });
  await check("does not infer enrollment from an empty gate list", ["lint"], empty);
  await commit({ "mantis.core.json": '{"lint":{"gates":["comments"]}}' });
  await check("does not skip a gate explicitly enrolled in lint", ["lint"], clean("tree", 1));

  const invalid = [
    ["refuses malformed JSON even for a standalone gate", "{", "mantis.core.json is not valid JSON."],
    ["does not run a gate twice when listed twice", '{"lint":{"gates":["comments","comments"]}}', 'lint.gates'],
    ["does not silently ignore unknown config fields", '{"comments":{"unknown":true}}', 'comments.unknown'],
    ["does not accept a gate outside this release", '{"lint":{"gates":["docs"]}}', 'lint.gates.0'],
  ] as const;
  for (const [name, source, problem] of invalid) {
    await commit({ "mantis.core.json": source });
    const message = source === "{" ? problem : `mantis.core.json has an invalid value at "${problem}". See the Core config schema.`;
    await check(name, comments, refused(message));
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
