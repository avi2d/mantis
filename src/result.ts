type NonEmpty<T> = readonly [T, ...T[]];

export type Finding = {
  readonly rule: string;
  readonly problem: string;
  readonly fix: string;
  readonly location?: {
    readonly path: string;
    readonly line?: number;
  };
};

type Outcome =
  | { readonly status: "passed"; readonly reason?: never; readonly findings?: never }
  | { readonly status: "skipped"; readonly reason: string; readonly findings?: never }
  | { readonly status: "failed"; readonly reason?: never; readonly findings: NonEmpty<Finding> }
  | { readonly status: "refused"; readonly reason: string; readonly findings?: never };

export type CheckResult = { readonly check: string } & Outcome;

export type Run = NonEmpty<CheckResult>;
