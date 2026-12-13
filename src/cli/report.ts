import type { Finding, Run } from "../result";

type Report = {
  readonly exitCode: 0 | 1 | 2;
  readonly stdout: string;
  readonly stderr: string;
};

function findingLine(check: string, { rule, location, problem, fix }: Finding): string {
  const line = location?.line === undefined ? "" : `:${location.line}`;
  const where = location ? ` ${location.path}${line}` : "";
  return `${check} [${rule}]${where}: ${problem} ${fix}`;
}

function terminalText(lines: readonly string[]): string {
  return lines.map(line => line.replace(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu,
    char => `\\u{${char.codePointAt(0)?.toString(16)}}`)).join("\n");
}

export function renderRun(run: Run): Report {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const passes = new Map<string, number>();
  for (const { check, status } of run) {
    if (status === "passed") passes.set(check, (passes.get(check) ?? 0) + 1);
  }
  let exitCode: Report["exitCode"] = 0;
  for (const result of run) {
    switch (result.status) {
      case "passed": {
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
