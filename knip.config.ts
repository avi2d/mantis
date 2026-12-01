import { DEFAULT_ENTRY, defineConfig } from "@avi2dg/checks/knip";

export default defineConfig({
  entry: [],
  workspaces: {
    ".": { entry: [...DEFAULT_ENTRY] },
    "packages/browser": { entry: ["src/index.ts", "src/command.ts", "src/hooks.ts"] },
    "packages/shared": { entry: ["src/index.ts"] },
  },
});
