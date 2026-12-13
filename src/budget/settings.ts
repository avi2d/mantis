import * as v from "valibot";
import { jsonObject, repoPath, section } from "../settings";

const input = v.pipe(repoPath, v.regex(/^(?![!])[^{}[\]]+$/u, "Remove leading !, braces and brackets from the pattern."));
const inputs = v.pipe(v.array(input), v.nonEmpty("List at least one input pattern."));
const positive = "Use a positive integer.";
const limit = v.pipe(v.number(positive), v.safeInteger(positive), v.minValue(1, positive));
export const cssSize = section({ inputs, maxLines: limit });
export const copy = section({ inputs, maxSentenceWords: limit });

const cssPolicy = v.pipe(jsonObject, v.object({ cssSize }));
const copyPolicy = v.pipe(jsonObject, v.object({ copy }));

export type BudgetCheck = "css-size" | "copy";

export function budgetPolicy(check: BudgetCheck, value: unknown) {
  if (check === "css-size") {
    const result = v.safeParse(cssPolicy, value);
    return result.success && result.output.cssSize
      ? { check, key: "cssSize", ...result.output.cssSize } as const : undefined;
  }
  const result = v.safeParse(copyPolicy, value);
  return result.success && result.output.copy
    ? { check, key: "copy", ...result.output.copy } as const : undefined;
}

export type Budget = NonNullable<ReturnType<typeof budgetPolicy>>;
