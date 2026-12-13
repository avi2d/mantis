import * as v from "valibot";
import { advisories } from "./advisories/settings";
import { copy, cssSize } from "./budget/settings";
import { adrIndex, docs } from "./docs/settings";
import { comments } from "./comments/settings";
import type { CheckResult } from "./result";
import { configPath, jsonObject, section } from "./settings";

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
