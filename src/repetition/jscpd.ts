import { posix } from "node:path";
import * as v from "valibot";
import { jsonObject } from "../settings";
import type { Scan } from "./check";

export class ScanError extends Error {}

export const policyFile = ".jscpd.json";

const scanOptions = new Set([
  "minTokens", "minLines", "maxLines", "maxGapLines", "similarity", "minNodes", "kind", "mode",
  "format", "formats", "ignore", "ignorePattern", "pattern", "maxSize", "workers", "ignoreCase",
  "ignoreIdentifiers", "ignoreLiterals", "ignoreAnnotations", "formatsExts", "formatsNames", "crossFormats",
  "skipIsolated",
]);
const reportOptions = new Set([
  "reporters", "output", "reportName", "threshold", "exitCode", "noColors", "absolute", "noTips", "silent",
]);

export function inside(path: string) {
  return path.length > 0 && !/^(?:\/|[a-z]:)/iu.test(path) && !path.includes("\\")
    && !path.includes("\0") && !path.split("/").includes("..");
}

const roots = v.array(v.pipe(v.string(), v.check(inside), v.transform(path => posix.normalize(path).replace(/\/$/u, ""))));

export function readPolicy(text: string) {
  const decoded = v.safeParse(v.pipe(v.string(), v.parseJson(), jsonObject), text);
  if (!decoded.success) throw new ScanError(policyFile + " must contain a JSON object.");
  const { path = [], ...options } = decoded.output;
  const paths = v.safeParse(roots, path);
  if (!paths.success) throw new ScanError(policyFile + " path must list paths inside the repository.");
  const settings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    const name = key.replace(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase());
    if (scanOptions.has(name)) settings[key] = value;
    else if (!reportOptions.has(name)) {
      throw new ScanError("Unsupported option " + JSON.stringify(key) + " in " + policyFile
        + ". Use jscpd directly for options outside Core's duplicate scan.");
    }
  }
  return { roots: new Set(paths.output.length ? paths.output : ["."]), settings };
}

export type Policy = ReturnType<typeof readPolicy>;

export function filters({ roots, settings }: Policy) {
  const { format, formats } = settings;
  const selected = format !== undefined && formats !== undefined ? { format, formats } : format ?? formats;
  const names = selected === undefined ? "all" : JSON.stringify(selected);
  return "paths: " + JSON.stringify([...roots]) + "; formats: " + names + "; ignore and size limits also apply";
}

const line = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const fragment = v.pipe(
  v.object({ name: v.pipe(v.string(), v.check(inside)), start: line, end: line }),
  v.check(part => part.start <= part.end),
  v.transform(({ name, start, end }) => ({ path: posix.normalize(name), start, end })),
);
const counts = v.object({ sources: v.pipe(v.number(), v.safeInteger(), v.minValue(0)) });
const report = v.object({
  duplicates: v.array(v.object({ firstFile: fragment, secondFile: fragment })),
  statistics: v.object({
    total: counts,
    formats: v.pipe(jsonObject, v.record(v.pipe(v.string(), v.nonEmpty()), counts)),
  }),
});

export function readReport(value: unknown, files: ReadonlyMap<string, unknown>): Scan {
  const decoded = v.safeParse(report, value);
  const problem = "Could not read the jscpd duplicate report.";
  if (!decoded.success) throw new ScanError(problem);
  const { duplicates, statistics } = decoded.output;
  const sources = statistics.total.sources;
  const formats = Object.entries(statistics.formats).filter(([, info]) => info.sources > 0).map(([name]) => name).sort();
  if (sources > files.size || Boolean(sources) !== Boolean(formats.length) || (!sources && duplicates.length)) {
    throw new ScanError(problem);
  }
  return {
    coverage: { sources, formats },
    matches: duplicates.map(({ firstFile, secondFile }) => {
      if (!files.has(firstFile.path) || !files.has(secondFile.path)) throw new ScanError(problem);
      return [firstFile, secondFile];
    }),
  };
}
