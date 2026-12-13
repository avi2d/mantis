export function runGit(directory: string, args: readonly string[], input?: Uint8Array): { readonly success: boolean; readonly stdout: Uint8Array } {
  return Bun.spawnSync(["git", ...args], { cwd: directory, stdin: input, stderr: "pipe" });
}

export type CommandResult =
  | { readonly kind: "skipped" | "finding"; readonly report: string }
  | { readonly kind: "refused"; readonly report: string; readonly findings?: string };

export function printCommandResult(result: CommandResult): 0 | 1 | 2 {
  const { kind, report } = result;
  if (kind === "refused") {
    if (result.findings !== undefined) console.log(result.findings);
    console.error(report);
    return 2;
  }
  console.log(report);
  return kind === "finding" ? 1 : 0;
}
