import { matchComments } from "./changes";
import { suppression, suppressionTargets } from "./suppressions";
import { language, parseComments, type ParsedComment, type Source } from "./source";

const advice = {
  suppression: "Fix the reported problem or exclude the file from that tool.",
  "doc-block": "Express the contract in code or state the invariant in a line comment.",
  "record-pointer": "Keep the history in the commit and remove the reference.",
};

type Rule = keyof typeof advice;
type Policy = {
  readonly rules: readonly Rule[];
  readonly generatedFiles?: ReadonlySet<string>;
  readonly trackerKeyPrefixes?: readonly string[];
};
type Finding = { readonly rule: Rule; readonly line: number; readonly fix: string };
type Report =
  | { readonly status: "checked"; readonly path: string; readonly findings: readonly Finding[] }
  | { readonly status: "skipped"; readonly path: string; readonly reason: "generated" | "unsupported" | "unchanged" | "no-rules" }
  | { readonly status: "timeout"; readonly path: string }
  | { readonly status: "unreadable"; readonly path: string; readonly source: "original" | "proposed" };

const record = /\bADR[\s-]\d+\b|\bdocs\/adr\b/;
const ticket = /\b(?:ticket|issue)(?:\s+#?|[:#-]\s*)\d+\b|\b(?:tickets?|issues?)\/\d+\b/i;
const issue = /\b(?:pr|fixes|closes)\s+#\d+\b|\b[\w.-]+\/[\w.-]+#\d+\b|\bhttps?:\/\/[^\s]+\/(?:issues|pull)\/\d+\b/i;

function literalPrefix(prefix: string) {
  return prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matches(rule: Rule, { block, licenseHeader, value }: ParsedComment, tracker?: RegExp) {
  switch (rule) {
    case "suppression": return suppression.test(value);
    case "doc-block": return !licenseHeader && block && value.startsWith("*");
    case "record-pointer": return !licenseHeader && (record.test(value) || ticket.test(value) || issue.test(value) || tracker?.test(value));
  }
}

export function inspectComments(
  { path, text, original }: Source & { readonly original?: Source },
  { rules, generatedFiles, trackerKeyPrefixes }: Policy,
): Report {
  if (!rules.length) return { status: "skipped", path, reason: "no-rules" };
  if (generatedFiles?.has(path)) return { status: "skipped", path, reason: "generated" };
  const mode = language(path);
  if (!mode) return { status: "skipped", path, reason: "unsupported" };
  const previous = original && !generatedFiles?.has(original.path) ? language(original.path) : undefined;
  if (previous === mode && original?.text === text) return { status: "skipped", path, reason: "unchanged" };

  const comments = parseComments(mode, text);
  if (!comments) return { status: "unreadable", path, source: "proposed" };
  const tracker = trackerKeyPrefixes?.length
    ? new RegExp(`\\b(?:${trackerKeyPrefixes.map(literalPrefix).join("|")})-\\d+\\b`)
    : undefined;
  const selected = [...new Set(rules)];
  let candidates = comments.flatMap(comment => selected
    .filter(rule => matches(rule, comment, tracker))
    .map(rule => ({ comment, rule })));

  if (candidates.length && original && previous) {
    const before = parseComments(previous, original.text);
    if (!before) return { status: "unreadable", path: original.path, source: "original" };
    const matches = matchComments({ text: original.text, comments: before }, { text, comments });
    if (!matches) return { status: "timeout", path };
    const checkTargets = candidates.some(({ rule }) => rule === "suppression");
    const oldTargets = checkTargets ? suppressionTargets(original.text, before) : undefined;
    const newTargets = checkTargets ? suppressionTargets(text, comments) : undefined;
    candidates = candidates.filter(({ comment, rule }) => {
      const prior = matches.get(comment);
      return !prior || (rule === "suppression" && oldTargets?.get(prior) !== newTargets?.get(comment));
    });
  }
  const findings = candidates.map(({ comment, rule }) => ({ rule, line: comment.line, fix: advice[rule] }));
  return { status: "checked", path, findings };
}
