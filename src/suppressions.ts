import * as v from "valibot";
import { jsonObject } from "./settings";
import type { Finding } from "./result";

const key = v.pipe(v.string(), v.nonEmpty());
const count = v.strictObject({ count: v.pipe(v.number(), v.safeInteger(), v.minValue(0)) });
const entries = v.pipe(jsonObject, v.transform(value => Object.entries(value)));
const rules = v.pipe(entries, v.array(v.tuple([key, count])), v.transform(items => new Map(items)));
const counts = v.pipe(entries, v.array(v.tuple([key, rules])), v.transform(items => new Map(items)));
export type Counts = v.InferOutput<typeof counts>;

export function readCounts(text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = v.safeParse(counts, value);
  return parsed.success ? parsed.output : undefined;
}

export function growth(file: string, current: Counts, previous: Counts | undefined, renamed: ReadonlyMap<string, string>) {
  const findings: Finding[] = [];
  for (const [path, rules] of current) {
    const before = previous?.get(renamed.get(path) ?? path);
    for (const [rule, { count }] of rules) {
      const limit = before?.get(rule)?.count ?? 0;
      if (count > limit) findings.push({
        rule: "suppression-count", location: { path }, problem: "The suppression count increased.",
        fix: `Reduce ${JSON.stringify(rule)} in ${file} from ${count} to at most ${limit}.`,
      });
    }
  }
  return findings;
}
