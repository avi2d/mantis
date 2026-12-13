import * as v from "valibot";
import { comments } from "./comments/settings";
import type { CheckResult } from "./result";
import { configPath, jsonObject, repoPath, section } from "./settings";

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

const acknowledgement = v.strictObject({
  package: v.pipe(v.string(), v.regex(/^(?:@[a-z\d._~-]+\/)?[a-z\d._~-]+$/i)),
  id: v.pipe(v.string(), v.regex(/^[a-z\d][a-z\d._-]*$/i)),
  expiresOn: v.pipe(v.string(), v.isoDate(), v.check(value => {
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  })),
  reason: v.pipe(v.string(), v.regex(/\S/u)),
});
const advisories = section({
  acknowledgements: v.exactOptional(v.pipe(
    v.array(acknowledgement),
    v.check(items => new Set(items.map(item => item.package + ":" + item.id)).size === items.length),
  )),
});

const gate = v.picklist([
  "adr-index", "advisories", "comments", "copy", "css-size", "docs", "repetition", "secrets", "suppressions",
]);
const lint = section({
  profile: v.exactOptional(v.literal("standards")),
  gates: v.exactOptional(v.pipe(v.array(gate), v.check(gates => new Set(gates).size === gates.length))),
});

const config = v.pipe(jsonObject, v.strictObject({ adrIndex, advisories, comments, copy, cssSize, docs, lint }));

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
      location: { path: configPath },
      problem: path ? "Invalid setting at " + path + "." : "Invalid configuration.",
      fix: "Remove unknown keys and supply values that match the settings schema.",
    }],
  };
}
