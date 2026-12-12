import { defineConfig } from "@avi2dg/checks/dependency-cruiser";

const bundledCore = "^packages/core/src/(?:advisories|advisory-report|advisory-settings|comments|comment-settings|config|markdown|html|write-schema|policy-settings|pr-description|source|repetition|secrets|suppressions)[.]ts$";

export default defineConfig({
  orphans: [
    "^packages/browser/src/(command|index)[.]ts$",
    "^packages/core/src/(command|write-schema|oxlint|knip|dependency-policy|oxlint-plugins/(bun-test|data-shape|effect-channel|readability))[.]ts$",
    "^packages/shared/src/index[.]ts$",
  ],
  devOnly: ["^tests/", "^scripts/core-(?:oxlint|stylelint|repetition|knip)-fixtures[.]ts$", bundledCore],
  forbidden: [
    {
      name: "core-only-imports-bundled-dev-dependencies",
      severity: "error",
      from: { path: bundledCore },
      to: {
        dependencyTypes: ["npm-dev"],
        dependencyTypesNot: ["type-only", "aliased-workspace"],
        pathNot: "(^|/)node_modules/(?:@babel/parser|effect|github-slugger|mdast-util-from-markdown|mdast-util-gfm-table|micromark-extension-gfm-table|parse5)/",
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
