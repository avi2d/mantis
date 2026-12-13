import { defineConfig } from "./packages/core/src/oxlint.ts";

export default defineConfig({ presets: ["typescript", "bun-test"] });
