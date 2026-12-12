import cycles from "./dependency-cruiser.json" with { type: "json" };
import type { IConfiguration, IRegularForbiddenRuleType } from "dependency-cruiser";

const tests = "[.](?:spec|test)[.](?:js|mjs|cjs|jsx|ts|mts|cts|tsx)$";
const configs = "(^|/)[^/]*[.]config[.](?:js|cjs|mjs|ts|cts|mts)$";
const relative = { dependencyTypes: ["local"], dependencyTypesNot: ["aliased-workspace"] } satisfies IRegularForbiddenRuleType["to"];

type Config = {
  readonly presets: readonly ["typescript"];
  readonly devOnly?: readonly string[];
  readonly orphans?: readonly string[];
  readonly builtInModules?: readonly string[];
  readonly forbidden?: IConfiguration["forbidden"];
  readonly options?: Omit<NonNullable<IConfiguration["options"]>, "builtInModules">;
};

function projectRules(devOnly: readonly string[], orphans: readonly string[]): NonNullable<IConfiguration["forbidden"]> {
  return [
    { name: "no-folder-cycle", severity: "error", scope: "folder", from: {}, to: { circular: true } },
    {
      name: "no-orphans",
      severity: "error",
      from: {
        orphan: true,
        pathNot: [
          "(^|/)[.][^/]+[.](?:js|cjs|mjs|ts|cts|mts|json)$",
          "[.]d[.]ts$",
          "(^|/)tsconfig[.]json$",
          "(^|/)(?:babel|webpack)[.]config[.](?:js|cjs|mjs|ts|cts|mts|json)$",
          configs,
          tests,
          ...orphans,
        ],
      },
      to: {},
    },
    {
      name: "not-to-dev-dep",
      severity: "error",
      from: { pathNot: [tests, configs, "^tests/", ...devOnly] },
      to: { dependencyTypes: ["npm-dev"], dependencyTypesNot: ["type-only", "npm-peer"] },
    },
    {
      name: "no-non-package-json",
      severity: "error",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"], dependencyTypesNot: ["npm", "npm-dev", "npm-optional", "npm-peer"] },
    },
    { name: "not-to-unresolvable", severity: "error", from: {}, to: { couldNotResolve: true } },
    { name: "no-deep-imports", severity: "error", from: {}, to: { couldNotResolve: true, path: "^(@[^/]+/[^/]+|[^@./#][^/]*)/" } },
    {
      name: "no-relative-into-other-package",
      severity: "error",
      from: { path: "^packages/([^/]+)/" },
      to: { path: "^packages/", pathNot: "^packages/$1/", ...relative },
    },
    { name: "no-relative-into-node-modules", severity: "error", from: {}, to: { path: "(^|/)node_modules/", ...relative } },
  ];
}

type Policy = {
  forbidden: NonNullable<IConfiguration["forbidden"]>;
  options: Config["options"] & { builtInModules: { add: string[] } };
};

function validatePresets(presets: readonly string[]) {
  if (presets.length !== 1 || presets[0] !== "typescript") throw new TypeError("Select the typescript dependency-cruiser preset.");
}

export function defineConfig({ presets, devOnly = [], orphans = [], builtInModules = [], forbidden = [], options }: Config): Policy {
  validatePresets(presets);
  return {
    forbidden: [...cycles.forbidden.map((rule): IRegularForbiddenRuleType => ({ ...rule, severity: "error" })), ...projectRules(devOnly, orphans), ...forbidden],
    options: {
      ...cycles.options,
      enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["types", "import", "require", "node", "default"] },
      ...options,
      builtInModules: { add: [...builtInModules] },
    },
  };
}
