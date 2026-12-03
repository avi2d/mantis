import { parse, type ParserOptions } from "@babel/parser";
import { extname } from "node:path";
import type { CommentSettings } from "./comment-settings";
import type { Finding, GateResult } from "./gate-result";
import { regularFile, type ChangedLines, type Snapshot } from "./snapshot";

const extensions = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"]);
const suppression = /(?:@ts-(?:expect-error|ignore|nocheck)|\b(?:eslint|oxlint|stylelint)-disable(?:-\w+)*|\b(?:biome|prettier)-ignore\b|\bjscpd:ignore\b)/;
const record = /\bADR[\s-]\d+\b|\bdocs\/adr\b/;
const issue = /\b(?:issue|pr|fixes|closes)\s+#\d+\b|\b[\w.-]+\/[\w.-]+#\d+\b|\bhttps?:\/\/[^\s]+\/(?:issues|pull)\/\d+\b/i;
const license = /(?:^|\n)[\t *!]*(?:copyright\b|spdx-license-identifier:|all rights reserved\b|licen[cs]ed under\b|permission is hereby granted\b)/i;

function parsedComments(path: string, source: string) {
  const ext = extname(path);
  const typescript = ext.endsWith("ts") || ext === ".tsx";
  const plugins: NonNullable<ParserOptions["plugins"]> = ["decorators-legacy"];
  if (typescript) plugins.push(["typescript", { dts: /\.d\.[cm]?ts$/.test(path) }]);
  if (!typescript || ext === ".tsx") plugins.push("jsx");
  try {
    return parse(source, { sourceType: "unambiguous", plugins, attachComment: false, allowReturnOutsideFunction: !typescript });
  } catch {
    throw new Error(`Could not parse ${JSON.stringify(path)} as ${typescript ? "TypeScript" : "JavaScript"}.`);
  }
}

function lineCounter(source: string) {
  let line = 1;
  let newline = source.indexOf("\n");
  return (offset: number) => {
    while (newline !== -1 && newline < offset) {
      line += 1;
      newline = source.indexOf("\n", newline + 1);
    }
    return line;
  };
}

function touchesChanges(changes: readonly ChangedLines[] | undefined, first: number, last: number): boolean {
  return changes === undefined || changes.some((change) => change.kind === "added"
    ? change.first <= last && first <= change.last
    : first <= change.after && change.after < last);
}

function printablePath(path: string): string {
  if (!/[\p{C}\p{Zl}\p{Zp}]/u.test(path)) return path;
  return JSON.stringify(path).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, (char) => `\\u{${char.codePointAt(0)?.toString(16)}}`);
}

const rules = {
  suppression: "Fix what the tool reports or stop running it on this file.",
  "record-pointer": "Remove the pointer. Keep the reason in the decision log and the history in the commit message.",
  "doc-block": "Use code or a short line comment for what the types cannot express.",
} satisfies Record<Finding["rule"], string>;

function violatedRules(value: string, block: boolean, licenseHeader: boolean, tracker: RegExp | undefined): Finding["rule"][] {
  const violations: Finding["rule"][] = [];
  if (suppression.test(value)) violations.push("suppression");
  if (licenseHeader) return violations;
  if (record.test(value) || issue.test(value) || tracker?.test(value)) violations.push("record-pointer");
  if (block && value.startsWith("*")) violations.push("doc-block");
  return violations;
}

function findInFile(
  path: string, source: string, changes: readonly ChangedLines[] | undefined, tracker: RegExp | undefined,
): Finding[] {
  const ast = parsedComments(path, source);
  const lineAt = lineCounter(source);
  const display = printablePath(path);
  const findings: Finding[] = [];
  let headerEnd: number | undefined = ast.program.interpreter?.end ?? 0;
  for (const { start, end, type, value } of ast.comments ?? []) {
    if (start === undefined || end === undefined) throw new Error(`Could not locate a comment in ${display}.`);
    const opening: boolean = headerEnd !== undefined && source.slice(headerEnd, start).trim() === "";
    headerEnd = opening ? end : undefined;
    const first = lineAt(start);
    const last = lineAt(end - 1);
    if (!touchesChanges(changes, first, last)) continue;
    for (const rule of violatedRules(value, type === "CommentBlock", opening && license.test(value), tracker)) {
      findings.push({ path: display, line: first, rule, fix: rules[rule] });
    }
  }
  return findings;
}

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function* sourceFiles(snapshot: Snapshot) {
  const { scope } = snapshot;
  const paths = scope.kind === "tree" ? snapshot.entries.keys() : scope.previous.keys();
  const files = Array.from(paths).flatMap((path) => {
    const entry = snapshot.entries.get(path);
    if (!entry || !regularFile(entry) || !extensions.has(extname(path))) return [];
    const before = scope.kind === "change" ? scope.previous.get(path) : undefined;
    const changes = scope.kind === "change" && before && regularFile(before) ? scope.changedLines(before, entry) : undefined;
    return changes?.length === 0 ? [] : [{ path, entry, changes }];
  });
  const sources = snapshot.read(new Map(files.map(({ path, entry }) => [path, entry])));
  for (const { path, changes } of files) {
    const source = sources.get(path);
    if (source === undefined) throw new Error("Could not read a committed file.");
    yield { path, source, changes };
  }
}

export function checkComments(snapshot: Snapshot, config: { readonly comments?: CommentSettings }): GateResult {
  const prefixes = config.comments?.trackerKeyPrefixes ?? [];
  const tracker = prefixes.length === 0
    ? undefined
    : new RegExp(`\\b(?:${prefixes.map((prefix) => RegExp.escape(prefix)).join("|")})-\\d+\\b`);
  const findings: Finding[] = [];
  let files = 0;
  for (const { path, source, changes } of sourceFiles(snapshot)) {
    files += 1;
    findings.push(...findInFile(path, source, changes, tracker));
  }
  if (findings.length > 0) {
    findings.sort((a, b) => compare(a.path, b.path) || a.line - b.line || compare(a.rule, b.rule));
    return { kind: "finding", findings };
  }
  if (files === 0) {
    return {
      kind: "skip",
      detail: snapshot.scope.kind === "tree" ? "skipped; no tracked JavaScript or TypeScript files"
        : "skipped; no changed lines in tracked JavaScript or TypeScript files",
    };
  }
  return { kind: "pass", detail: `checked ${files} ${files === 1 ? "file" : "files"}; no findings` };
}
