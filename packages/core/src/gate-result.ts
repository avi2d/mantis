export type LineRange = {
  readonly path: string;
  readonly start: number;
  readonly end: number;
};

export type MatchingRanges = readonly [inFile: LineRange, match: LineRange];

export type Finding = {
  readonly path: string;
  readonly line?: number;
  readonly rule: string;
  readonly fix: string;
  readonly matches?: readonly MatchingRanges[];
};

export type GateResult =
  | { readonly kind: "pass" | "skip"; readonly detail: string }
  | { readonly kind: "finding"; readonly findings: readonly Finding[]; readonly detail?: string };
