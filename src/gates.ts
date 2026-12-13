export const gates = [
  "adr-index", "advisories", "comments", "copy", "css-size", "docs", "repetition", "secrets", "suppressions",
] as const;
export type Gate = typeof gates[number];

export function isGate(value: string | undefined): value is Gate {
  return gates.some(name => name === value);
}
