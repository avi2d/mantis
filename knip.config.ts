import { defineConfig } from "./packages/core/src/knip.ts";

const { entry, include } = defineConfig({ presets: ["typescript", "bun-test"], entry: [] });

export default {
  include,
  workspaces: {
    ".": { entry },
    "packages/core": { entry: ["src/oxlint.ts", "src/knip.ts", "src/dependency-policy.ts",
      "src/oxlint-plugins/{bun-test,data-shape,effect-channel,readability}.ts"] },
  },
};
