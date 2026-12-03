import { fileURLToPath } from "node:url";
import type { OxlintConfig, OxlintOverride } from "oxlint";

const families = ["readability", "effect-channel", "data-shape", "bun-test"] as const;

function selectedFamilies(rules: OxlintOverride["rules"]) {
  const names = Object.keys(rules ?? {});
  return families.filter((family) => names.some((name) => name.startsWith(`${family}/`)));
}

function wirePlugins(override: OxlintOverride): OxlintOverride {
  const plugins = selectedFamilies(override.rules);
  if (plugins.length === 0) return override;
  if (!Array.isArray(override.files) || override.files.length === 0) {
    throw new TypeError("Mantis Oxlint: set files on every override that uses a Mantis rule.");
  }
  return {
    ...override,
    jsPlugins: [
      ...override.jsPlugins ?? [],
      ...plugins.map((plugin) => fileURLToPath(new URL(`./oxlint-plugins/${plugin}.js`, import.meta.url))),
    ],
  };
}

export function defineConfig(config: OxlintConfig): OxlintConfig {
  if (selectedFamilies(config.rules).length > 0) {
    throw new TypeError("Mantis Oxlint: put Mantis rules in overrides with explicit files.");
  }
  if (config.overrides === undefined) return config;
  return { ...config, overrides: config.overrides.map(wirePlugins) };
}
