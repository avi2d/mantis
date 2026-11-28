import { defineConfig } from "@avi2dg/checks/dependency-cruiser";

export default defineConfig({ orphans: ["^packages/(browser|shared)/src/index[.]ts$"] });
