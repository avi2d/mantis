import { checkConfig } from "../config";
import type { Run } from "../result";
import { configPath } from "../settings";
import { GitInputError } from "./objects";
import { readConfig } from "./settings";
import { headEntry } from "./snapshot";

export function checkGitConfig(directory: string): Run {
  const check = "config";
  try {
    const input = readConfig(directory, headEntry(directory, configPath));
    switch (input.kind) {
      case "absent":
        return [{ check, status: "skipped", reason: "No " + configPath + " at HEAD." }];
      case "malformed":
        return [{
          check,
          status: "failed",
          findings: [{
            rule: "invalid-json",
            location: { path: configPath },
            problem: "Invalid JSON.",
            fix: "Correct the JSON syntax and commit the file.",
          }],
        }];
      case "loaded":
        return [checkConfig(input.value)];
    }
  } catch (error) {
    if (!(error instanceof GitInputError)) throw error;
    return [{ check, status: "refused", reason: error.message }];
  }
}
