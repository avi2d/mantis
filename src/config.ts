import * as v from "valibot";
import { comments } from "./comments/settings";
import type { CheckResult } from "./result";
import { configPath, jsonObject, repoPath, section } from "./settings";

const input = v.pipe(repoPath, v.regex(/^(?![!])[^{}[\]]+$/u, "Remove leading !, braces and brackets from the pattern."));
const inputs = v.pipe(v.array(input), v.nonEmpty("List at least one input pattern."));
const positive = "Use a positive integer.";
const limit = v.pipe(v.number(positive), v.safeInteger(positive), v.minValue(1, positive));
const cssSize = section({ inputs, maxLines: limit });
const copy = section({ inputs, maxSentenceWords: limit });

const adrIndex = section({ directory: repoPath, index: repoPath });
const templates = ["adr", "changelog", "explanation", "how-to", "readme", "reference", "tutorial", "vision"] as const;
const assignment = v.strictObject({
  path: repoPath,
  template: v.picklist(templates, "Choose a template: " + templates.join(", ") + "."),
});
const docs = section({
  templates: v.exactOptional(v.pipe(
    v.array(assignment),
    v.check(items => new Set(items.map(item => item.path)).size === items.length, "Assign each path only once."),
  )),
});

const calendarDate = "Use a valid date in YYYY-MM-DD format.";
const acknowledgement = v.strictObject({
  package: v.pipe(v.string(), v.regex(/^(?:@[a-z\d._~-]+\/)?[a-z\d._~-]+$/i, "Use a package name such as @org/tool.")),
  id: v.pipe(v.string(), v.regex(/^[a-z\d][a-z\d._-]*$/i, "Use the advisory ID without spaces.")),
  expiresOn: v.pipe(v.string(), v.isoDate(calendarDate), v.check(value => {
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  }, calendarDate)),
  reason: v.pipe(v.string(), v.regex(/\S/u, "Give a reason for accepting this advisory.")),
});
const advisories = section({
  acknowledgements: v.exactOptional(v.pipe(
    v.array(acknowledgement),
    v.check(items => new Set(items.map(item => item.package + ":" + item.id)).size === items.length,
      "Acknowledge each package and advisory pair only once."),
  )),
});

const gates = [
  "adr-index", "advisories", "comments", "copy", "css-size", "docs", "repetition", "secrets", "suppressions",
] as const;
const lint = section({
  profile: v.exactOptional(v.literal("standards")),
  gates: v.exactOptional(v.pipe(
    v.array(v.picklist(gates, "Choose a gate: " + gates.join(", ") + ".")),
    v.check(names => new Set(names).size === names.length, "List each gate only once."),
  )),
});

const config = v.pipe(jsonObject, v.strictObject({ adrIndex, advisories, comments, copy, cssSize, docs, lint }));

export function checkConfig(value: unknown): CheckResult {
  const check = "config";
  const result = v.safeParse(config, value, {
    abortEarly: true,
    message(issue) {
      if (issue.expected === "never") return "Remove the unknown key.";
      if (issue.path?.at(-1)?.origin === "key") return "Add the missing setting.";
      if (issue.type === "literal") return "Use " + issue.expected + ".";
      if (issue.type === "array") return "Use an array.";
      if (issue.type === "string") return "Use a string.";
      return "Use a JSON object.";
    },
  });
  if (result.success) return { check, status: "passed" };
  const path = v.getDotPath(result.issues[0]);
  return {
    check,
    status: "failed",
    findings: [{
      rule: "invalid-setting",
      location: { path: configPath },
      problem: path ? "Invalid setting at " + path + "." : "Invalid configuration.",
      fix: result.issues[0].message,
    }],
  };
}
