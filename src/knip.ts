import type { KnipConfiguration } from "knip";

export const unusedSymbols = {
  include: ["exports", "types"],
} satisfies KnipConfiguration;

const entries = {
  typescript: ["dependency-cruiser.config.ts"],
  "bun-test": ["tests/**/*.test.{ts,tsx}"],
};

type Config = Omit<KnipConfiguration, "entry" | "include"> & {
  readonly presets: readonly (keyof typeof entries)[];
  readonly entry: readonly string[];
  readonly include?: KnipConfiguration["include"];
};

export function defineConfig({ presets, entry, include = [], ...config }: Config): KnipConfiguration {
  const roots = presets.flatMap((name) => {
    if (!Object.hasOwn(entries, name)) throw new TypeError(`Unknown Knip preset: ${name}`);
    return entries[name];
  });
  const checks = presets.includes("typescript") ? ["files", ...unusedSymbols.include] as const : [];
  const selected = [...new Set([...checks, ...include])];
  return {
    ...config,
    entry: [...new Set([...entry, ...roots])],
    ...(selected.length > 0 ? { include: selected } : {}),
  };
}
