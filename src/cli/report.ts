import { terminalText } from "./terminal";
import type { Coverage, Finding, LineRange, Run } from "../result";

type Report = {
  readonly exitCode: 0 | 1 | 2;
  readonly stdout: string;
  readonly stderr: string;
};

function range({ path, start, end }: LineRange) {
  return `${path}:${start}-${end}`;
}

function coverage({ sources, formats }: Coverage) {
  return `${sources} ${sources === 1 ? "file" : "files"} (${formats.join(", ") || "no formats"}).`;
}

function findingLine(check: string, { rule, location, problem, fix }: Finding): string {
  const line = location?.line === undefined ? "" : `:${location.line}`;
  const where = location ? ` ${location.path}${line}` : "";
  const matches = location?.matches?.map(([local, other]) => range(local) + " matches " + range(other));
  const evidence = matches ? " Matching ranges: " + matches.join("; ") + "." : "";
  return `${check} [${rule}]${where}: ${problem} ${fix}${evidence}`;
}

export function renderRun(run: Run): Report {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const passes = new Map<string, number>();
  const partial = new Set<string>();
  for (const result of run) {
    if (result.status !== "passed") {
      partial.add(result.check);
      continue;
    }
    if (result.scans) continue;
    passes.set(result.check, (passes.get(result.check) ?? 0) + 1);
  }
  let exitCode: Report["exitCode"] = 0;
  for (const result of run) {
    if ((result.status === "passed" || result.status === "failed") && result.scans) {
      const { head, base } = result.scans;
      const before = base ? " Merge base: " + coverage(base) : "";
      const verdict = result.status === "passed" ? " Passed." : "";
      stdout.push(result.check + ": HEAD: " + coverage(head) + before + verdict);
    }
    switch (result.status) {
      case "passed": {
        if (result.scans) break;
        const count = passes.get(result.check);
        if (count === undefined) break;
        passes.delete(result.check);
        const files = count === 1 ? "1 file" : count + " files";
        const summary = partial.has(result.check) ? files + " passed" : count > 1 ? "passed (" + files + ")" : "passed";
        stdout.push(result.check + ": " + summary);
        break;
      }
      case "skipped":
        stdout.push(`${result.check}: skipped: ${result.reason}`);
        break;
      case "failed":
        if (exitCode === 0) exitCode = 1;
        for (const finding of result.findings) stdout.push(findingLine(result.check, finding));
        break;
      case "refused":
        exitCode = 2;
        stderr.push(`${result.check}: refused: ${result.reason}`);
        break;
    }
  }
  return { exitCode, stdout: terminalText(stdout), stderr: terminalText(stderr) };
}
