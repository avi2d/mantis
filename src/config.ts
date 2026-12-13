import * as v from "valibot";
import { comments } from "./comments/settings";
import type { CheckResult } from "./result";
import { jsonObject, repoPath } from "./settings";

const input = v.pipe(repoPath, v.regex(/^(?![!])[^{}[\]]+$/u));
const cssSize = v.exactOptional(v.pipe(jsonObject, v.strictObject({
  inputs: v.pipe(v.array(input), v.nonEmpty()),
  maxLines: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
})));

const config = v.pipe(jsonObject, v.strictObject({ comments, cssSize }));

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
