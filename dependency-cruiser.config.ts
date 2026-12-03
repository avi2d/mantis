import { defineConfig } from "@avi2dg/checks/dependency-cruiser";

export default defineConfig({
  orphans: [
    "^packages/browser/src/(command|index)[.]ts$",
    "^packages/core/src/(command|write-schema)[.]ts$",
    "^packages/shared/src/index[.]ts$",
  ],
  devOnly: ["^tests/", "^packages/core/src/(?:comments|comment-settings|config)[.]ts$"],
  forbidden: [
    {
      name: "core-only-imports-bundled-dev-dependencies",
      severity: "error",
      from: { path: "^packages/core/src/(?:comments|comment-settings|config)[.]ts$" },
      to: {
        dependencyTypes: ["npm-dev"],
        dependencyTypesNot: ["type-only", "aliased-workspace"],
        pathNot: "(^|/)node_modules/(?:@babel/parser|effect)/",
      },
    },
    {
      name: "shared-does-not-import-check-packages",
      severity: "error",
      from: { path: "^packages/shared/" },
      to: { path: "(^|/)packages/(?!shared/)|(^|/)node_modules/@avi2dg/mantis(?!-shared/)(/|-)" },
    },
    {
      name: "packages-do-not-import-checks",
      severity: "error",
      from: { path: "^packages/(browser|core|shared)/" },
      to: { path: "(^|/)node_modules/@avi2dg/checks(/|$)" },
    },
  ],
});
