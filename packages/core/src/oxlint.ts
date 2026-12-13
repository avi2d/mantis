import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import type { OxlintConfig, OxlintOverride } from "oxlint";

const pluginExtension = extname(fileURLToPath(import.meta.url));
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
      ...plugins.map((plugin) => fileURLToPath(new URL(`./oxlint-plugins/${plugin}${pluginExtension}`, import.meta.url))),
    ],
  };
}

const sources = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"];
const tests = ["tests/**", "**/*.test.ts", "**/*.test.tsx"];
const basePlugins = ["typescript", "oxc", "eslint", "import"] as const;
const complexity = {
  "readability/cognitive-complexity": ["error", { max: 15 }],
  "max-depth": ["error", { max: 4 }],
} satisfies OxlintOverride["rules"];

const typescript = {
  categories: { correctness: "error", suspicious: "error" },
  options: { typeAware: true },
  rules: {
    "typescript/no-explicit-any": "error",
    "typescript/ban-ts-comment": ["error", { "ts-expect-error": true }],
    "typescript/no-inferrable-types": "error",
    "typescript/explicit-module-boundary-types": "error",
    "typescript/switch-exhaustiveness-check": "error",
    "typescript/prefer-readonly": "error",
    "typescript/no-unnecessary-condition": ["error", { allowConstantLoopConditions: true }],
    "typescript/no-unnecessary-type-parameters": "error",
    "typescript/use-unknown-in-catch-callback-variable": "error",
    "eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
    "typescript/no-unsafe-type-assertion": "error",
    "typescript/no-non-null-assertion": "error",
    "typescript/no-deprecated": "error",
    "typescript/consistent-return": "off",
    "oxc/no-accumulating-spread": "error",
  },
  overrides: [
    {
      files: sources,
      rules: {
        "data-shape/no-reduce-accumulator-copy": "error",
        "data-shape/readonly-collection-param": "error",
        "data-shape/schema-twin": "error",
      },
    },
    {
      files: ["**/*.ts", "**/*.tsx"],
      excludeFiles: ["tests/**"],
      rules: {
        "typescript/no-unsafe-assignment": "error",
        "typescript/no-unsafe-member-access": "error",
        "typescript/no-unsafe-argument": "error",
        "typescript/no-unsafe-return": "error",
        "typescript/no-unsafe-call": "error",
      },
    },
    {
      files: sources,
      excludeFiles: tests,
      rules: {
        ...complexity,
        "max-lines": ["error", { max: 400 }],
        "max-lines-per-function": ["error", { max: 100 }],
        "max-statements": ["error", { max: 30 }],
      },
    },
    {
      files: tests,
      rules: {
        ...complexity,
        "max-lines": ["error", { max: 600 }],
        "max-lines-per-function": "off",
        "max-statements": ["error", { max: 50 }],
      },
    },
  ],
} satisfies OxlintConfig;

function effectRules(excludeFiles: readonly string[]): OxlintOverride[] {
  return [
    { files: sources, rules: { "effect-channel/no-error-channel-escape": "error" } },
    {
      files: sources,
      excludeFiles: [...tests, ...excludeFiles],
      plugins: [...basePlugins, "node", "promise", "unicorn"],
      rules: {
        "node/no-sync": "error",
        "oxc/no-async-await": "error",
        "promise/avoid-new": "error",
        "unicorn/no-process-exit": "error",
        "effect-channel/no-throw": "error",
        "effect-channel/no-try-catch": "error",
      },
    },
  ];
}

const policies = {
  typescript: () => typescript.overrides,
  effect: effectRules,
  "bun-test": () => [{ files: tests, rules: { "bun-test/require-assertion": "error" } }] satisfies OxlintOverride[],
  astro: () => [{ files: ["**/*.astro"], rules: { "readability/thin-astro": "error", "import/no-unassigned-import": "off" } }] satisfies OxlintOverride[],
};

type Config = OxlintConfig & {
  readonly presets?: readonly (keyof typeof policies)[];
  readonly effect?: { readonly excludeFiles?: readonly string[] };
};

function compose({ presets = [], effect, ...config }: Config): OxlintConfig {
  if (presets.length === 0) return config;
  const overrides = [...new Set(presets)].flatMap((name): OxlintOverride[] => {
    if (!Object.hasOwn(policies, name)) throw new TypeError(`Unknown Oxlint preset: ${name}`);
    return policies[name](effect?.excludeFiles ?? []);
  });
  const result = { ...config, overrides: [...overrides, ...config.overrides ?? []] };
  if (!presets.includes("typescript")) return result;
  return {
    ...result,
    plugins: [...new Set([...basePlugins, ...config.plugins ?? []])],
    categories: { ...typescript.categories, ...config.categories },
    options: { ...typescript.options, ...config.options },
    rules: { ...typescript.rules, ...config.rules },
  };
}

export function defineConfig(input: Config): OxlintConfig {
  const config = compose(input);
  if (selectedFamilies(config.rules).length > 0) {
    throw new TypeError("Mantis Oxlint: put Mantis rules in overrides with explicit files.");
  }
  if (config.overrides === undefined) return config;
  return { ...config, overrides: config.overrides.map(wirePlugins) };
}
