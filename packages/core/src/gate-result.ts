export type Finding = {
  readonly path: string;
  readonly line: number;
  readonly rule: "suppression" | "record-pointer" | "doc-block";
  readonly fix: string;
};

export type GateResult =
  | { readonly kind: "pass" | "skip"; readonly detail: string }
  | { readonly kind: "finding"; readonly findings: readonly Finding[] };
