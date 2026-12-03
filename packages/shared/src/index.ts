export type GitScope =
  | { readonly kind: "whole" }
  | { readonly kind: "changed"; readonly paths: readonly string[] };

export function runGit(directory: string, args: readonly string[], input?: Uint8Array): { readonly success: boolean; readonly stdout: Uint8Array } {
  return Bun.spawnSync(["git", ...args], { cwd: directory, stdin: input, stderr: "pipe" });
}

export function readGitScope(directory: string, base: string | undefined): GitScope {
  if (base === undefined) return { kind: "whole" };
  const git = (args: readonly string[]) => runGit(directory, args);
  try {
    const ancestors = git(["merge-base", "--all", "--", base, "HEAD"]);
    if (!ancestors.success) return { kind: "whole" };
    const [ancestor, ...others] = ancestors.stdout.toString().trim().split("\n");
    if (!ancestor || others.length > 0) return { kind: "whole" };
    const diff = git([
      "diff", "--ignore-submodules=none", "--no-ext-diff", "--no-relative", "--no-renames", "--name-only", "-z", ancestor, "HEAD", "--",
    ]);
    if (!diff.success) return { kind: "whole" };
    return { kind: "changed", paths: diff.stdout.toString().split("\0").slice(0, -1) };
  } catch {
    return { kind: "whole" };
  }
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
