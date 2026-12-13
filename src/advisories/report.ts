import * as v from "valibot";
import type { Finding } from "../result";
import { ScannerError } from "../scanners/pinned";
import { advisoryId, advisoryKey, packageName, type Advisory, type Acknowledgement } from "./settings";

const report = v.object({
  results: v.pipe(v.array(v.object({
    source: v.object({ path: v.string(), type: v.literal("lockfile") }),
    packages: v.array(v.object({
      package: v.object({ name: packageName, ecosystem: v.literal("npm") }),
      vulnerabilities: v.exactOptional(v.array(v.object({ id: advisoryId }))),
    })),
  })), v.length(1)),
});

export function readOsvReport(source: string, path: string): readonly Advisory[] {
  const invalid = "OSV-Scanner returned an invalid report.";
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new ScannerError(invalid);
  }
  const parsed = v.safeParse(report, value);
  const result = parsed.success ? parsed.output.results[0] : undefined;
  if (!result) throw new ScannerError(invalid);
  if (result.source.path !== path) throw new ScannerError("OSV-Scanner reported a different lockfile.");
  return result.packages.flatMap(({ package: { name }, vulnerabilities = [] }) =>
    vulnerabilities.map(({ id }) => ({ package: name, id })));
}

type Policy = {
  readonly before: readonly Acknowledgement[];
  readonly after: readonly Acknowledgement[];
};

type Scope =
  | { readonly kind: "tree" }
  | { readonly kind: "change"; readonly previous: readonly Advisory[] };

export function advisoryFindings(
  detected: readonly Advisory[], scope: Scope, policy: Policy, today: string,
): readonly Finding[] {
  const inherited = new Set(scope.kind === "change" ? scope.previous.map(advisoryKey) : []);
  const before = new Map(policy.before.map((entry) => [advisoryKey(entry), entry]));
  const after = new Map(policy.after.map((entry) => [advisoryKey(entry), entry]));
  const unique = new Map(detected.map((advisory) => [advisoryKey(advisory), advisory]));
  const findings: Finding[] = [];
  for (const [key, { package: name, id }] of unique) {
    const ack = after.get(key);
    if (ack !== undefined) {
      if (ack.expiresOn >= today) continue;
      findings.push({ location: { path: "bun.lock" }, rule: "expired-acknowledgement", problem: "The acknowledgement expired.",
        fix: `Update ${name} to resolve ${id}, or review the acknowledgement that expired on ${ack.expiresOn}.` });
    } else if (scope.kind === "tree" || !inherited.has(key) || before.has(key)) {
      findings.push({ location: { path: "bun.lock" }, rule: "advisory", problem: "An advisory applies to this package.", fix: `Update ${name} to resolve ${id}.` });
    }
  }
  return findings;
}
