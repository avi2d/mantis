export type GitScope =
  | { readonly kind: "whole" }
  | { readonly kind: "changed"; readonly paths: readonly string[] };

export function readGitScope(directory: string, base: string | undefined): GitScope {
  if (base === undefined) return { kind: "whole" };
  const git = (args: readonly string[]) => Bun.spawnSync(["git", ...args], { cwd: directory, stderr: "pipe" });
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

export type CommandResult = {
  readonly kind: "passed" | "skipped" | "finding" | "refused";
  readonly report: string;
};

export function printCommandResult({ kind, report }: CommandResult): 0 | 1 | 2 {
  if (kind === "refused") {
    console.error(report);
    return 2;
  }
  console.log(report);
  return kind === "finding" ? 1 : 0;
}
