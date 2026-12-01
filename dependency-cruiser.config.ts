import { defineConfig } from "@avi2dg/checks/dependency-cruiser";

export default defineConfig({
  orphans: ["^packages/browser/src/(command|index)[.]ts$", "^packages/shared/src/index[.]ts$"],
  forbidden: [
    {
      name: "shared-does-not-import-check-packages",
      severity: "error",
      from: { path: "^packages/shared/" },
      to: { path: "(^|/)packages/(?!shared/)|(^|/)node_modules/@avi2dg/mantis-(?!shared/)" },
    },
    {
      name: "browser-and-shared-do-not-import-checks",
      severity: "error",
      from: { path: "^packages/(browser|shared)/" },
      to: { path: "(^|/)node_modules/@avi2dg/checks(/|$)" },
    },
  ],
});
