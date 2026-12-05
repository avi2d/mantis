import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { Result, Schema } from "effect";
import type { Finding, GateResult, LineRange, MatchingRanges } from "./gate-result";
import { regularFile, type Snapshot } from "./snapshot";

const configFile = ".jscpd.json";
const scanOptions = new Set([
  "minTokens", "minLines", "maxLines", "maxGapLines", "similarity", "minNodes", "kind", "mode",
  "format", "formats", "ignore", "ignorePattern", "pattern", "maxSize", "workers", "ignoreCase",
  "ignoreIdentifiers", "ignoreLiterals", "ignoreAnnotations", "formatsExts", "formatsNames", "crossFormats",
  "skipIsolated",
]);
const nativeReportOptions = new Set([
  "reporters", "output", "reportName", "threshold", "exitCode", "noColors", "absolute", "noTips", "silent",
]);
const decodeConfig = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));
const decodePaths = Schema.decodeUnknownResult(Schema.Array(Schema.NonEmptyString));
const lineNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));
const fragment = Schema.Struct({ name: Schema.NonEmptyString, start: lineNumber, end: lineNumber });
const sourceCount = Schema.Struct({ sources: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)) });
const decodeReport = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Struct({
  duplicates: Schema.Array(Schema.Struct({ firstFile: fragment, secondFile: fragment })),
  statistics: Schema.Struct({ total: sourceCount, formats: Schema.Record(Schema.NonEmptyString, sourceCount) }),
})));

function isolatedPath(path: string): boolean {
  return !/^(?:\/|[a-z]:)/iu.test(path) && !path.includes("\\") && !path.includes("\0") && !path.split("/").includes("..");
}

function readPolicy(snapshot: Snapshot) {
  const entry = snapshot.entries.get(configFile);
  if (!entry || !regularFile(entry)) throw new Error(`Commit a regular ${configFile} at HEAD to check repetition.`);
  const decoded = decodeConfig(snapshot.read(new Map([[configFile, entry]])).get(configFile));
  if (Result.isFailure(decoded)) throw new Error(`${configFile} must contain a JSON object.`);
  const { path = [], ...options } = decoded.success;
  const paths = decodePaths(path);
  if (Result.isFailure(paths) || !paths.success.every(isolatedPath)) {
    throw new Error(`${configFile} path must list paths inside the repository.`);
  }
  const settings = Object.entries(options).filter(([key]) => {
    const name = key.replace(/-([a-z])/gu, (_, letter: string) => letter.toUpperCase());
    if (scanOptions.has(name)) return true;
    if (nativeReportOptions.has(name)) return false;
    throw new Error(`Unsupported option ${JSON.stringify(key)} in ${configFile}. Use jscpd directly for options outside Core's duplicate scan.`);
  });
  const roots = [...new Set(paths.success.map((root) => posix.normalize(root).replace(/\/$/u, "")))];
  return { roots: roots.length === 0 ? ["."] : roots, settings: Object.fromEntries(settings) };
}

function filterDescription({ roots, settings }: ReturnType<typeof readPolicy>): string {
  const { format, formats } = settings;
  const filters = format !== undefined && formats !== undefined ? { format, formats } : format ?? formats;
  return `paths: ${JSON.stringify(roots)}; formats: ${filters === undefined ? "all" : JSON.stringify(filters)}`;
}

function installedJscpd(): string {
  try {
    return Bun.resolveSync("jscpd/run-jscpd.js", import.meta.dir);
  } catch {
    throw new Error("Install jscpd 5.4 in the same project as Core.");
  }
}

function selectedTree(entries: Snapshot["entries"], roots: readonly string[]) {
  const present = new Set<string>();
  const files = new Map([...entries].filter(([path, entry]) => {
    if (!regularFile(entry)) return false;
    let selected = false;
    for (const root of roots) {
      if (root === "." || path === root || path.startsWith(`${root}/`)) {
        present.add(root);
        selected = true;
      }
    }
    return selected;
  }));
  return { files, present };
}

type Repetition = { readonly line: number; readonly count: number; readonly matches: readonly MatchingRanges[] };

function measure(matches: readonly MatchingRanges[]): Repetition {
  const ranges = matches.flatMap(([local, other]) => local.path === other.path ? [local, other] : [local]);
  const ordered = ranges.toSorted((a, b) => a.start - b.start);
  let end = 0;
  let count = 0;
  for (const range of ordered) {
    count += Math.max(0, range.end - Math.max(end, range.start - 1));
    end = Math.max(end, range.end);
  }
  return { line: ordered[0].start, count, matches };
}

function toLineRange({ name, start, end }: typeof fragment.Type, tree: string, files: Snapshot["entries"]): LineRange {
  const path = relative(tree, resolve(tree, name)).split(sep).join("/");
  if (!isolatedPath(name) || !files.has(path) || start > end) {
    throw new Error("Could not read the jscpd duplicate report.");
  }
  return { path, start, end };
}

type ScanReport = {
  readonly repetition: ReadonlyMap<string, Repetition>;
  readonly sources: number;
  readonly formats: readonly string[];
};

const emptyScan: ScanReport = { repetition: new Map<string, Repetition>(), sources: 0, formats: [] };

function readReport(source: string, tree: string, files: Snapshot["entries"]): ScanReport {
  const report = decodeReport(source);
  if (Result.isFailure(report)) throw new Error("Could not read the jscpd duplicate report.");
  const byFile = new Map<string, MatchingRanges[]>();
  function addPair(local: LineRange, other: LineRange) {
    const pairs = byFile.get(local.path) ?? [];
    pairs.push([local, other]);
    byFile.set(local.path, pairs);
  }
  for (const { firstFile, secondFile } of report.success.duplicates) {
    const first = toLineRange(firstFile, tree, files);
    const second = toLineRange(secondFile, tree, files);
    addPair(first, second);
    if (first.path !== second.path) addPair(second, first);
  }
  const { total, formats } = report.success.statistics;
  return {
    repetition: new Map([...byFile].map(([path, matches]) => [path, measure(matches)])),
    sources: total.sources,
    formats: Object.keys(formats).filter((format) => formats[format].sources > 0).sort(),
  };
}

const scannerErrorLine = /^(?:Error: --(?:format|kind): |Error: path does not exist: |Reporter 'json' error: |jscpd: (?:no prebuilt binary for this platform: |Platform package |binary not found: ))/u;

function scannerDiagnostic(stderr: Uint8Array, configPath: string): string | undefined {
  const configPrefix = `config file ${configPath}`;
  for (const line of new TextDecoder().decode(stderr).split(/\r?\n/u)) {
    if (line.length > 512 || /[\p{C}\p{Zl}\p{Zp}]/u.test(line)) continue;
    if (scannerErrorLine.test(line)) return line.replace(/^Error: /u, "");
    if (line.startsWith(configPrefix)) {
      const detail = line.slice(configPrefix.length);
      if (/^ line \d+: /u.test(detail)) return `${configFile}${detail}`;
    }
  }
  return undefined;
}

async function scan(
  snapshot: Snapshot, entries: Snapshot["entries"], policy: ReturnType<typeof readPolicy>,
  scratch: string, jscpd: string, revision: "HEAD" | "merge base",
): Promise<ScanReport> {
  const { files, present } = selectedTree(entries, policy.roots);
  if (files.size === 0) return emptyScan;
  const missing = revision === "HEAD" && policy.roots.find((root) => root !== "." && !present.has(root));
  if (missing) {
    throw new Error(`Path ${JSON.stringify(missing)} has no regular files at HEAD (${filterDescription(policy)}).`);
  }
  const directory = await mkdtemp(join(scratch, "tree-"));
  const tree = await realpath(directory);
  for (const [path, content] of snapshot.readBytes(files)) {
    if (!isolatedPath(path)) throw new Error("Cannot copy a committed path for jscpd.");
    const destination = join(tree, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content, { flag: "wx" });
  }
  const output = await mkdtemp(join(scratch, "report-"));
  const configPath = join(scratch, configFile);
  const result = Bun.spawnSync([
    process.execPath, jscpd, "--config", configPath, "--reporters", "json",
    "--output", output, "--no-gitignore", "--silent", "--no-tips", "--no-colors", ".",
  ], { cwd: tree, stdout: "ignore", stderr: "pipe", timeout: 120_000 });
  if (!result.success) {
    const reason = scannerDiagnostic(result.stderr, configPath) ?? `Check ${configFile} and the installed jscpd binary.`;
    throw new Error(`jscpd could not scan ${revision}. ${reason}`);
  }
  const report = await Bun.file(join(output, "jscpd-report.json")).text();
  return readReport(report, tree, files);
}

function describeScan(revision: "HEAD" | "Merge base", { sources, formats }: ScanReport): string {
  return `${revision}: ${sources} ${sources === 1 ? "file" : "files"} (${formats.join(", ") || "no formats"}).`;
}

export async function checkRepetition(snapshot: Snapshot): Promise<GateResult> {
  const policy = readPolicy(snapshot);
  const jscpd = installedJscpd();
  const scratch = await mkdtemp(join(tmpdir(), "mantis-repetition-"));
  try {
    await Bun.write(join(scratch, configFile), JSON.stringify(policy.settings));
    const after = await scan(snapshot, snapshot.entries, policy, scratch, jscpd, "HEAD");
    if (after.sources === 0) throw new Error(`jscpd analyzed no files at HEAD (${filterDescription(policy)}).`);
    const scope = snapshot.scope;
    const before = scope.kind === "change" ? await scan(snapshot, scope.before, policy, scratch, jscpd, "merge base") : undefined;
    const headDetail = describeScan("HEAD", after);
    const detail = before === undefined ? headDetail : `${headDetail} ${describeScan("Merge base", before)}`;
    const findings: Finding[] = [];
    for (const [path, { line, count, matches }] of after.repetition) {
      const prior = scope.kind === "change" ? scope.renamedFrom.get(path) ?? path : path;
      const oldCount = before?.repetition.get(prior)?.count ?? 0;
      if (count > oldCount) {
        findings.push({
          path, line, matches, rule: "duplicate-growth",
          fix: `Repeated lines rose from ${oldCount} to ${count}. Remove the repeated code.`,
        });
      }
    }
    return findings.length > 0 ? { kind: "finding", findings, detail } : { kind: "pass", detail: `${detail} No duplicate growth.` };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
