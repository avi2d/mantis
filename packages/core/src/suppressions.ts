import { Result, Schema } from "effect";
import type { Finding, GateResult } from "./gate-result";
import { regularFile, type Entry, type Snapshot } from "./snapshot";

const nativeFiles = ["oxlint-suppressions.json", "stylelint-suppressions.json"] as const;
type NativeFile = (typeof nativeFiles)[number];
const CountsSchema = Schema.Record(Schema.NonEmptyString, Schema.Record(Schema.NonEmptyString, Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
})));
const decode = Schema.decodeUnknownResult(Schema.fromJsonString(CountsSchema), { onExcessProperty: "error" });

function readCounts(snapshot: Snapshot, entries: Snapshot["entries"], revision: "HEAD" | "the merge base") {
  const files = new Map<NativeFile, Entry>();
  for (const path of nativeFiles) {
    const entry = entries.get(path);
    if (!entry) continue;
    if (!regularFile(entry)) throw new Error(`${path} at ${revision} must be a regular file.`);
    files.set(path, entry);
  }
  const counts = new Map<NativeFile, typeof CountsSchema.Type>();
  const sources = snapshot.read(files);
  for (const path of files.keys()) {
    const decoded = decode(sources.get(path));
    if (Result.isFailure(decoded)) {
      throw new Error(`${path} at ${revision} must contain nonnegative integer counts by file and rule.`);
    }
    counts.set(path, decoded.success);
  }
  return counts;
}

function ownValue<T>(values: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return values && Object.hasOwn(values, key) ? values[key] : undefined;
}

type Rules = (typeof CountsSchema.Type)[string];

function growth(nativeFile: NativeFile, path: string, rules: Rules, previousRules: Rules | undefined): Finding[] {
  return Object.entries(rules).flatMap(([rule, { count }]) => {
    const previous = ownValue(previousRules, rule)?.count ?? 0;
    if (count <= previous) return [];
    return [{
      rule: "suppression-count",
      path,
      fix: `Reduce ${JSON.stringify(rule)} in ${nativeFile} from ${count} to at most ${previous}.`,
    }];
  });
}

export function checkSuppressions(snapshot: Snapshot): GateResult {
  const after = readCounts(snapshot, snapshot.entries, "HEAD");
  const before = snapshot.scope.kind === "change" ? readCounts(snapshot, snapshot.scope.before, "the merge base") : undefined;
  if (after.size === 0 && !before?.size) return { kind: "skip", detail: "skipped; no tracked native suppression files" };
  const renamedFrom = snapshot.scope.kind === "change" ? snapshot.scope.renamedFrom : new Map<string, string>();
  const findings: Finding[] = [];
  for (const [nativeFile, files] of after) {
    for (const [path, rules] of Object.entries(files)) {
      findings.push(...growth(nativeFile, path, rules, ownValue(before?.get(nativeFile), renamedFrom.get(path) ?? path)));
    }
  }
  if (findings.length > 0) return { kind: "finding", findings };
  const checked = new Set([...after.keys(), ...(before?.keys() ?? [])]).size;
  return { kind: "pass", detail: `checked ${checked} native suppression ${checked === 1 ? "file" : "files"}; no findings` };
}
