import type { CheckResult, Finding } from "../result";
import { changedComments } from "./changes";
import { commentSettings } from "./settings";
import { createCommentParser, language, type ParsedComment, type Source } from "./source";

type Evidence =
  | (Source & { readonly original?: Source; readonly deleted?: never })
  | { readonly deleted: string; readonly path?: never; readonly text?: never; readonly original?: never };

const suppression = /(?:@ts-(?:expect-error|ignore|nocheck)|\b(?:eslint|oxlint|stylelint)-disable(?:-\w+)*|\b(?:biome|prettier)-ignore\b|\bjscpd:ignore\b)/;
const record = /\bADR[\s-]\d+\b|\bdocs\/adr\b/;
const issue = /\b(?:issue|pr|fixes|closes)\s+#\d+\b|\b[\w.-]+\/[\w.-]+#\d+\b|\bhttps?:\/\/[^\s]+\/(?:issues|pull)\/\d+\b/i;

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

const check = "comments";

function violations({ block, value, licenseHeader }: ParsedComment, tracker: RegExp | undefined) {
  const rules: (keyof typeof messages)[] = [];
  if (suppression.test(value)) rules.push("suppression");
  if (licenseHeader) return rules;
  if (block && value.startsWith("*")) rules.push("doc-block");
  if (record.test(value) || issue.test(value) || tracker?.test(value)) rules.push("record-pointer");
  return rules;
}

export function checkComments(evidence: Evidence, config: unknown = {}): CheckResult {
  const run = createCommentCheck(config);
  return run.status === "ready" ? run.inspect(evidence) : run;
}

export function createCommentCheck(config: unknown = {}) {
  const settings = commentSettings(config);
  if (!settings) return { check, status: "refused", reason: "Invalid comment settings." } as const;
  const parse = createCommentParser();
  return {
    status: "ready",
    appliesTo: (path: string) => language(path) !== undefined && !settings.generatedFiles.has(path),
    inspect: (evidence: Evidence) => checkFile(evidence, settings, parse),
  } as const;
}

function checkFile(
  evidence: Evidence,
  settings: NonNullable<ReturnType<typeof commentSettings>>,
  parse: ReturnType<typeof createCommentParser>,
): CheckResult {
  if (evidence.deleted !== undefined) return { check, status: "skipped", reason: evidence.deleted + " was deleted." };

  const { path, text, original } = evidence;
  if (settings.generatedFiles.has(path)) {
    return { check, status: "skipped", reason: path + " is declared generated." };
  }
  const mode = language(path);
  if (!mode) return { check, status: "skipped", reason: "Not a JavaScript or TypeScript file." };
  const previousMode = original && !settings.generatedFiles.has(original.path) ? language(original.path) : undefined;
  if (previousMode === mode && original?.text === text) {
    return { check, status: "skipped", reason: "No changes to " + path + "." };
  }

  const comments = parse(mode, text);
  if (!comments) return { check, status: "refused", reason: "Could not parse " + path + "." };
  const candidates = comments.flatMap(comment =>
    violations(comment, settings.tracker).map(rule => ({ comment, rule })));
  if (!candidates.length) return { check, status: "passed" };

  let changed: ReadonlySet<ParsedComment> | undefined;
  if (original && previousMode) {
    const previous = parse(previousMode, original.text);
    if (!previous) {
      return { check, status: "refused", reason: "Cannot compare comments. Could not parse the original " + original.path + "." };
    }
    if (previous.length) changed = changedComments({ text: original.text, comments: previous }, { text, comments });
  }

  const findings: Finding[] = [];
  for (const { comment, rule } of candidates) {
    if (changed && !changed.has(comment)) continue;
    findings.push({ rule, ...messages[rule], location: { path, line: comment.line } });
  }
  const [first, ...rest] = findings;
  return first
    ? { check, status: "failed", findings: [first, ...rest] }
    : { check, status: "passed" };
}
