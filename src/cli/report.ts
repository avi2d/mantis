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

function terminalText(lines: readonly string[]): string {
  return lines.map(line => line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    char => `\\u{${char.codePointAt(0)?.toString(16)}}`)).join("\n");
}

export function renderRun(run: Run): Report {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const passes = new Map<string, number>();
  for (const result of run) {
    if (result.status !== "passed" || result.scans) continue;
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
        const summary = count > 1 ? ` (${count} files)` : "";
        stdout.push(`${result.check}: passed${summary}`);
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
