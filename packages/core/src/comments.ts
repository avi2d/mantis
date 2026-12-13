import { inspectComments } from "mantis-toolkit/src/comments";
import { language, type Source } from "mantis-toolkit/src/source";
import type { CommentSettings } from "./comment-settings";
import type { Finding, GateResult } from "./gate-result";
import { regularFile, type Entry, type Snapshot } from "./snapshot";

const rules = {
  suppression: "Fix what the tool reports or stop running it on this file.",
  "record-pointer": "Remove the pointer. Keep the reason in the decision log and the history in the commit message.",
  "doc-block": "Use code or a short line comment for what the types cannot express.",
};

function source(texts: ReadonlyMap<string, string>, path: string): Source {
  const text = texts.get(path);
  if (text === undefined) throw new Error("Could not read a committed file.");
  return { path, text };
}

function originalFile(scope: Snapshot["scope"], path: string, generatedFiles: ReadonlySet<string>) {
  if (scope.kind === "tree") return undefined;
  const oldPath = scope.renamedFrom.get(path) ?? path;
  const entry = scope.previous.get(path);
  const mode = language(oldPath);
  if (!entry || !regularFile(entry) || !mode || generatedFiles.has(oldPath)) return undefined;
  return { path: oldPath, mode, entry };
}

function* sourceFiles(snapshot: Snapshot, generatedFiles: ReadonlySet<string>) {
  const { scope } = snapshot;
  const paths = scope.kind === "tree" ? snapshot.entries.keys() : scope.previous.keys();
  const files = Array.from(paths).flatMap((path) => {
    const entry = snapshot.entries.get(path);
    const mode = language(path);
    if (!mode || !entry || !regularFile(entry) || generatedFiles.has(path)) return [];
    const original = originalFile(scope, path, generatedFiles);
    if (original?.mode === mode && original.entry.oid === entry.oid) return [];
    return [{ path, entry, original }];
  });
  const current = new Map<string, Entry>();
  const originals = new Map<string, Entry>();
  for (const { path, entry, original } of files) {
    current.set(path, entry);
    if (original) originals.set(original.path, original.entry);
  }
  const sources = snapshot.read(current);
  const previous = snapshot.read(originals);
  for (const { path, original } of files) {
    const file = source(sources, path);
    yield original ? { ...file, original: source(previous, original.path) } : file;
  }
}

function checked(report: ReturnType<typeof inspectComments>) {
  if (report.status === "timeout") throw new Error(`Comment comparison timed out for ${JSON.stringify(report.path)}.`);
  if (report.status === "unreadable") {
    const syntax = language(report.path) === "javascript" ? "JavaScript" : "TypeScript";
    throw new Error(`Could not parse ${JSON.stringify(report.path)} as ${syntax}.`);
  }
  return report;
}

export function checkComments(snapshot: Snapshot, config: { readonly comments?: CommentSettings }): GateResult {
  const policy = {
    rules: ["suppression", "record-pointer", "doc-block"],
    trackerKeyPrefixes: config.comments?.trackerKeyPrefixes ?? [],
  } as const;
  const findings: Finding[] = [];
  let files = 0;
  const generatedFiles = new Set(config.comments?.generatedFiles);
  for (const file of sourceFiles(snapshot, generatedFiles)) {
    const report = checked(inspectComments(file, policy));
    if (report.status === "skipped") continue;
    files += 1;
    for (const { line, rule } of report.findings) {
      findings.push({ path: file.path, line, rule, fix: rules[rule] });
    }
  }
  if (findings.length > 0) return { kind: "finding", findings };
  if (files === 0) {
    return {
      kind: "skip",
      detail: snapshot.scope.kind === "tree" ? "skipped; no tracked JavaScript or TypeScript files"
        : "skipped; no changed lines in tracked JavaScript or TypeScript files",
    };
  }
  return { kind: "pass", detail: `checked ${files} ${files === 1 ? "file" : "files"}; no findings` };
}
