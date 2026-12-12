import { DEFAULT_ENTRY, defineConfig } from "@avi2dg/checks/knip";

export default defineConfig({
  entry: [],
  workspaces: {
    ".": { entry: [...DEFAULT_ENTRY] },
    "packages/browser": { entry: ["src/index.ts", "src/command.ts", "src/hooks.ts"] },
    "packages/core": { entry: ["src/command.ts", "src/write-schema.ts", "src/oxlint.ts", "src/knip.ts", "src/dependency-policy.ts",
      "src/oxlint-plugins/{bun-test,data-shape,effect-channel,readability}.ts"] },
    "packages/shared": { entry: ["src/index.ts"] },
  },
});
