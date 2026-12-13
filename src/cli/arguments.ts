import { parseArgs } from "node:util";
import type { Scope } from "../git/snapshot";
import { isGate, type Gate } from "../gates";

type Invocation =
  | { readonly kind: "help" }
  | { readonly kind: "config" }
  | { readonly kind: "pr-description"; readonly bodyPath: string | undefined }
  | { readonly kind: Gate | "lint" | "private-secrets"; readonly scope: Scope }
  | { readonly kind: "invalid"; readonly reason: string };

export function parseInvocation(args: readonly string[]): Invocation {
  const [command, check, ...flags] = args;
  if (command === "--help" && args.length === 1) return { kind: "help" };
  if (command === "check" && check === "pr-description") {
    const [bodyPath] = flags;
    return flags.length > 1 || bodyPath?.startsWith("-")
      ? { kind: "invalid", reason: "Use mantis check pr-description [body.md]." }
      : { kind: "pr-description", bodyPath };
  }
  if (command === "check" && check === "config") {
    return flags.length === 0
      ? { kind: "config" }
      : { kind: "invalid", reason: "Use mantis check config without options. It checks the file at HEAD." };
  }
  if (command === "lint") return scoped("lint", args.slice(1));
  if (command !== "check" || !isGate(check)) {
    return { kind: "invalid", reason: "Use mantis --help to choose a check." };
  }

  return scoped(check, flags);
}

function scoped(check: Gate | "lint", flags: readonly string[]): Invocation {
  const option = { type: "string", multiple: true } as const;
  try {
    const { values } = parseArgs({
      args: flags,
      options: { scope: option, base: option, "private-pack": { type: "boolean", multiple: true } },
    });
    const { scope: scopes = [], base: bases = [], "private-pack": packs = [] } = values;
    if (packs.length && check !== "secrets") {
      return { kind: "invalid", reason: "Use --private-pack only with mantis check secrets." };
    }
    if (scopes.length > 1 || bases.length > 1 || packs.length > 1) {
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
    return { kind: packs.length ? "private-secrets" : check, scope: base ? { kind: "change", base } : { kind: "tree" } };
  } catch {
    return { kind: "invalid", reason: "Invalid options. Use mantis --help for the accepted syntax." };
  }
}
