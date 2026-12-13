type NonEmpty<T> = readonly [T, ...T[]];

export type LineRange = { readonly path: string; readonly start: number; readonly end: number };
export type Match = readonly [local: LineRange, other: LineRange];

export type Coverage = { readonly sources: number; readonly formats: readonly string[] };
type Scans = { readonly head: Coverage; readonly base?: Coverage };

export type Finding = {
  readonly rule: string;
  readonly problem: string;
  readonly fix: string;
  readonly location?: {
    readonly path: string;
    readonly line?: number;
    readonly matches?: NonEmpty<Match>;
  };
};

type Outcome =
  | { readonly status: "passed"; readonly scans?: Scans; readonly reason?: never; readonly findings?: never }
  | { readonly status: "skipped"; readonly reason: string; readonly findings?: never }
  | { readonly status: "failed"; readonly scans?: Scans; readonly reason?: never; readonly findings: NonEmpty<Finding> }
  | { readonly status: "refused"; readonly reason: string; readonly findings?: never };

export type CheckResult = { readonly check: string } & Outcome;

export type Run = NonEmpty<CheckResult>;

export function verdict(check: string, findings: readonly Finding[]): CheckResult {
  const [first, ...rest] = findings;
  return first ? { check, status: "failed", findings: [first, ...rest] } : { check, status: "passed" };
}
