import { Result, Schema } from "effect";
import { AdvisoryId, advisoryKey, PackageName, type Acknowledgement } from "./advisory-settings";
import type { Finding } from "./gate-result";

const NpmPackage = Schema.Struct({
  package: Schema.Struct({ name: PackageName, ecosystem: Schema.Literal("npm") }),
  vulnerabilities: Schema.optionalKey(Schema.Array(Schema.Struct({ id: AdvisoryId }))),
});

const GitDependency = Schema.Struct({
  package: Schema.Struct({
    ecosystem: Schema.Literal("GIT"),
    name: Schema.NonEmptyString,
    commit: Schema.String.check(Schema.isPattern(/^[a-f0-9]{7,64}$/i)),
  }),
  vulnerabilities: Schema.optionalKey(Schema.Tuple([])),
});

const OsvReport = Schema.Struct({
  results: Schema.Array(Schema.Struct({
    source: Schema.Struct({ path: Schema.String, type: Schema.Literal("lockfile") }),
    packages: Schema.Array(Schema.Union([NpmPackage, GitDependency])),
  })).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
const decode = Schema.decodeUnknownResult(Schema.fromJsonString(OsvReport));

export type Advisory = Pick<Acknowledgement, "package" | "id">;

export function readOsvReport(source: string, path: string): readonly Advisory[] {
  const decoded = decode(source);
  if (Result.isFailure(decoded)) throw new Error("OSV-Scanner returned an invalid report.");
  const [result] = decoded.success.results;
  if (result.source.path !== path) throw new Error("OSV-Scanner reported a different lockfile.");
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
      findings.push({ path: "bun.lock", rule: "expired-acknowledgement",
        fix: `Update ${name} to resolve ${id}, or review the acknowledgement that expired on ${ack.expiresOn}.` });
    } else if (scope.kind === "tree" || !inherited.has(key) || before.has(key)) {
      findings.push({ path: "bun.lock", rule: "advisory", fix: `Update ${name} to resolve ${id}.` });
    }
  }
  return findings;
}
