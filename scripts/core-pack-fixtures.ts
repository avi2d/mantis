import { deepEqual } from "node:assert/strict";

export type CaseResult = { readonly exit: number; readonly stdout: string; readonly stderr: string };
export type CoreCase = (name: string, args: readonly string[], expected: CaseResult) => Promise<void>;
export type FixtureRepo = {
  readonly commit: (files: Readonly<Record<string, string>>) => Promise<void>;
  readonly check: CoreCase;
};

export const findingReport = (path: string, line: number, rule: string, fix: string) =>
  `mantis: comments [${rule}] ${path}:${line}: ${fix}\n`;

export function assertCase(name: string, actual: CaseResult, expected: CaseResult) {
  console.log(`${name}: exit=${actual.exit} stdout=${JSON.stringify(actual.stdout)} stderr=${JSON.stringify(actual.stderr)}`);
  deepEqual(actual, expected, name);
}

export async function commentsFixture({ commit, check }: FixtureRepo) {
  await commit({ "source.ts": 'export const text = "// @ts-ignore";\n// @ts-ignore\n' });
  await check("rejects a real suppression without flagging the same text in a string", ["check", "comments"], {
    exit: 1,
    stdout: findingReport("source.ts", 2, "suppression", "Fix what the tool reports or stop running it on this file."),
    stderr: "",
  });
}
