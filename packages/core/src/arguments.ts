import type { ScopeChoice } from "./snapshot";

export type Invocation =
  | { readonly kind: "help" }
  | { readonly kind: "source"; readonly args: readonly string[] }
  | { readonly kind: "pr-description"; readonly bodyPath: string | undefined }
  | ({ readonly scope: ScopeChoice } & (
    | { readonly kind: "check"; readonly gate: string }
    | { readonly kind: "lint" }
  ));

function readOptions(args: readonly string[]): ReadonlyMap<string, string> {
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    const separator = token.indexOf("=");
    const flag = separator < 0 ? token : token.slice(0, separator);
    if (flag !== "--scope" && flag !== "--base") throw new Error(`Unknown option ${JSON.stringify(flag)}.`);
    if (options.has(flag)) throw new Error(`Repeat of ${flag}.`);
    const value = separator < 0 ? args[++i] : token.slice(separator + 1);
    if (!value || (separator < 0 && value.startsWith("--"))) throw new Error(`${flag} needs a value.`);
    options.set(flag, value);
  }
  return options;
}

function parseScope(args: readonly string[]): ScopeChoice {
  const options = readOptions(args);
  const scope = options.get("--scope");
  const base = options.get("--base");
  if (scope !== undefined && scope !== "tree" && scope !== "change") throw new Error("--scope must be change or tree.");
  if (scope === "tree" && base !== undefined) throw new Error("--base cannot be used with --scope=tree.");
  if (base !== undefined) return { kind: "change", base };
  if (scope === "change") throw new Error("--scope=change requires --base.");
  return { kind: "tree" };
}

export function parseInvocation(args: readonly string[]): Invocation {
  const [command, ...rest] = args;
  if (command === "--help" && rest.length === 0) return { kind: "help" };
  if (command === "source") return { kind: "source", args: rest };
  if (command === "lint") return { kind: "lint", scope: parseScope(rest) };
  if (command === "check") {
    const [gate, ...flags] = rest;
    if (!gate || gate.startsWith("-")) throw new Error("Name a gate after mantis check.");
    if (gate === "pr-description") {
      const bodyPath = flags.at(0);
      if (flags.length > 1 || bodyPath?.startsWith("-")) throw new Error("Use mantis check pr-description [body.md].");
      return { kind: "pr-description", bodyPath };
    }
    return { kind: "check", gate, scope: parseScope(flags) };
  }
  throw new Error("Use mantis check <gate>, mantis source, mantis lint, or mantis --help.");
}
