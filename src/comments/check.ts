import { parse, type ParserOptions } from "@babel/parser";
import type { CheckResult, Finding } from "../result";
import { commentSettings } from "./settings";

type Source = { readonly path: string; readonly text: string };

const suppression = /(?:@ts-(?:expect-error|ignore|nocheck)|\b(?:eslint|oxlint|stylelint)-disable(?:-\w+)*|\b(?:biome|prettier)-ignore\b|\bjscpd:ignore\b)/;
const record = /\bADR[\s-]\d+\b|\bdocs\/adr\b/;
const issue = /\b(?:issue|pr|fixes|closes)\s+#\d+\b|\b[\w.-]+\/[\w.-]+#\d+\b|\bhttps?:\/\/[^\s]+\/(?:issues|pull)\/\d+\b/i;
const license = /(?:^|\n)[\t *!]*(?:copyright\b|spdx-license-identifier:|all rights reserved\b|licen[cs]ed under\b|permission is hereby granted\b)/i;

const messages = {
  suppression: {
    problem: "This comment suppresses a tool.",
    fix: "Fix what the tool reports or stop running it on this file.",
  },
  "doc-block": {
    problem: "This is a documentation block.",
    fix: "Use code or a short line comment for what the types cannot express.",
  },
  "record-pointer": {
    problem: "This comment points to a record.",
    fix: "Remove the pointer. Keep the reason in the decision log and the history in the commit message.",
  },
};

function parseSource({ path, text }: Source) {
  const typescript = /\.(?:[cm]?ts|tsx)$/.test(path);
  const plugins: NonNullable<ParserOptions["plugins"]> = ["decorators-legacy"];
  if (typescript) plugins.push(["typescript", { dts: /\.d\.[cm]?ts$/.test(path) }]);
  if (!typescript || path.endsWith(".tsx")) plugins.push("jsx");
  try {
    return parse(text, { sourceType: "unambiguous", plugins, attachComment: false, allowReturnOutsideFunction: !typescript });
  } catch {
    return undefined;
  }
}

const check = "comments";

export function checkComments(source: Source, config: unknown = {}): CheckResult {
  const settings = commentSettings(config);
  if (!settings) return { check, status: "refused", reason: "Invalid comment settings." };
  const { path, text } = source;
  if (settings.generatedFiles.has(path)) {
    return { check, status: "skipped", reason: path + " is declared generated." };
  }
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) {
    return { check, status: "skipped", reason: "Not a JavaScript or TypeScript file." };
  }
  const ast = parseSource(source);
  if (!ast?.comments) return { check, status: "refused", reason: "Could not parse " + path + "." };

  const findings: Finding[] = [];
  let headerEnd: number | undefined = ast.program.interpreter?.end ?? 0;
  for (const { type, value, loc } of ast.comments) {
    if (!loc) return { check, status: "refused", reason: "Could not locate a comment in " + path + "." };
    const header: boolean = headerEnd !== undefined && text.slice(headerEnd, loc.start.index).trim() === "";
    headerEnd = header ? loc.end.index : undefined;
    function report(rule: keyof typeof messages) {
      findings.push({ rule, ...messages[rule], location: { path, line } });
    }
    const line = loc.start.line;
    if (suppression.test(value)) report("suppression");
    if (header && license.test(value)) continue;
    if (type === "CommentBlock" && value.startsWith("*")) report("doc-block");
    if (record.test(value) || issue.test(value) || settings.tracker?.test(value)) report("record-pointer");
  }

  const [first, ...rest] = findings;
  return first
    ? { check, status: "failed", findings: [first, ...rest] }
    : { check, status: "passed" };
}
