import * as v from "valibot";
import { comments } from "./comments/settings";
import type { CheckResult } from "./result";
import { jsonObject, repoPath, section } from "./settings";

const input = v.pipe(repoPath, v.regex(/^(?![!])[^{}[\]]+$/u));
const inputs = v.pipe(v.array(input), v.nonEmpty());
const limit = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const cssSize = section({ inputs, maxLines: limit });
const copy = section({ inputs, maxSentenceWords: limit });

const adrIndex = section({ directory: repoPath, index: repoPath });
const assignment = v.strictObject({
  path: repoPath,
  template: v.picklist(["adr", "changelog", "explanation", "how-to", "readme", "reference", "tutorial", "vision"]),
});
const docs = section({
  templates: v.exactOptional(v.pipe(
    v.array(assignment),
    v.check(items => new Set(items.map(item => item.path)).size === items.length),
  )),
});

const gate = v.picklist([
  "adr-index", "advisories", "comments", "copy", "css-size", "docs", "repetition", "secrets", "suppressions",
]);
const lint = section({
  profile: v.exactOptional(v.literal("standards")),
  gates: v.exactOptional(v.pipe(v.array(gate), v.check(gates => new Set(gates).size === gates.length))),
});

const config = v.pipe(jsonObject, v.strictObject({ adrIndex, comments, copy, cssSize, docs, lint }));

export function checkConfig(value: unknown): CheckResult {
  const check = "config";
  const result = v.safeParse(config, value);
  if (result.success) return { check, status: "passed" };
  const path = v.getDotPath(result.issues[0]);
  return {
    check,
    status: "failed",
    findings: [{
      rule: "invalid-setting",
      problem: path ? "Invalid setting at " + path + "." : "Invalid configuration.",
      fix: "Remove unknown keys and supply values that match the settings schema.",
    }],
  };
}
