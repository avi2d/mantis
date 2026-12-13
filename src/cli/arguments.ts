import { parseArgs } from "node:util";
import type { Scope } from "../git/snapshot";

const scopedChecks = ["adr-index", "advisories", "comments", "copy", "css-size", "docs", "repetition", "secrets", "suppressions"] as const;
export type ScopedCheck = typeof scopedChecks[number];

function isScopedCheck(value: string | undefined): value is ScopedCheck {
  return scopedChecks.some(name => name === value);
}

type Invocation =
  | { readonly kind: "help" }
  | { readonly kind: "config" }
  | { readonly kind: ScopedCheck; readonly scope: Scope }
  | { readonly kind: "invalid"; readonly reason: string };

export function parseInvocation(args: readonly string[]): Invocation {
  const [command, check, ...flags] = args;
  if (command === "--help" && args.length === 1) return { kind: "help" };
  if (command === "check" && check === "config") {
    return flags.length === 0
      ? { kind: "config" }
      : { kind: "invalid", reason: "Use mantis check config without options. It checks the file at HEAD." };
  }
  if (command !== "check" || !isScopedCheck(check)) {
    return { kind: "invalid", reason: "Use mantis --help to choose a check." };
  }

  const option = { type: "string", multiple: true } as const;
  try {
    const { values } = parseArgs({ args: flags, options: { scope: option, base: option } });
    const { scope: scopes = [], base: bases = [] } = values;
    if (scopes.length > 1 || bases.length > 1) {
      return { kind: "invalid", reason: "Use each option only once." };
    }
    const [scope] = scopes;
    const [base] = bases;
    if (scope !== undefined && scope !== "tree" && scope !== "change") {
      return { kind: "invalid", reason: "Use --scope tree or --scope change." };
    }
    if (scope === "tree" && base !== undefined) {
      return { kind: "invalid", reason: "Remove --base when using --scope tree." };
    }
    if (base === "" || (scope === "change" && !base)) {
      return { kind: "invalid", reason: "Specify a Git revision with --base <ref>." };
    }
    return { kind: check, scope: base ? { kind: "change", base } : { kind: "tree" } };
  } catch {
    return { kind: "invalid", reason: "Invalid options. Use mantis --help for the accepted syntax." };
  }
}
