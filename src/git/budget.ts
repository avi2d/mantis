import { isDeepStrictEqual } from "node:util";
import { createBudgetCheck } from "../budget/check";
import { budgetPolicy, type Budget, type BudgetCheck } from "../budget/settings";
import type { CheckResult, Run } from "../result";
import { configPath } from "../settings";
import { GitInputError, readBlobs } from "./objects";
import { readConfig } from "./settings";
import { inputTree, type Scope, type Trees } from "./snapshot";

type Inputs = ReturnType<typeof inputTree>;

function changedOnly(directory: string, tree: Inputs, policy: Budget) {
  if (tree.kind === "tree") return undefined;
  if (!tree.changed.has(configPath)) return tree.changed;
  if (!tree.previous?.regular) return undefined;
  const before = readConfig(directory, tree.previous);
  return before.kind === "loaded" && isDeepStrictEqual(budgetPolicy(policy.check, before.value), policy)
    ? tree.changed : undefined;
}

async function checkInputs(directory: string, tree: Inputs, policy: Budget): Promise<Run> {
  const { check } = policy;
  const rule = await createBudgetCheck(policy);
  const changed = changedOnly(directory, tree, policy);
  const unmatched = new Map(policy.inputs.map(pattern => [pattern, new Bun.Glob(pattern)]));
  const patterns = [...unmatched];
  const files = [];
  for (const [path, entry] of tree.head) {
    const inspect = rule.forPath(path);
    if (!inspect) continue;
    let selected = false;
    for (const [pattern, glob] of patterns) {
      if (!glob.match(path)) continue;
      unmatched.delete(pattern);
      selected = true;
    }
    if (!selected) continue;
    if (!entry.regular) {
      throw new GitInputError(policy.key + ".inputs matched a non-regular file: " + JSON.stringify(path) + ".");
    }
    if (!changed || changed.has(path)) files.push({ path, id: entry.id, inspect });
  }
  const [missing] = unmatched.keys();
  if (missing !== undefined) {
    throw new GitInputError(policy.key + ".inputs pattern " + JSON.stringify(missing)
      + " matches no tracked " + rule.description + " file.");
  }
  const sources = readBlobs(directory, new Set(files.map(file => file.id)));
  const results: CheckResult[] = [];
  for (const { path, id, inspect } of files) {
    const text = sources.get(id);
    results.push(text === undefined
      ? { check, status: "refused", reason: "Could not read " + path + " as UTF-8." }
      : inspect(path, text));
  }
  const [first, ...rest] = results;
  return first ? [first, ...rest] : [{ check, status: "skipped", reason: "No selected files changed." }];
}

export async function checkGitBudget(directory: string, scope: Scope | Trees, check: BudgetCheck): Promise<Run> {
  try {
    const tree = inputTree(directory, scope, configPath);
    const config = readConfig(directory, tree.head.get(configPath));
    if (config.kind === "malformed") return [{ check, status: "refused", reason: config.problem }];
    const policy = config.kind === "loaded" ? budgetPolicy(check, config.value) : undefined;
    if (!policy) {
      const fields = check === "css-size" ? "cssSize.inputs and cssSize.maxLines" : "copy.inputs and copy.maxSentenceWords";
      return [{ check, status: "refused", reason: "Declare " + fields + " in " + configPath + "." }];
    }
    return await checkInputs(directory, tree, policy);
  } catch (error) {
    if (!(error instanceof GitInputError)) throw error;
    return [{ check, status: "refused", reason: error.message }];
  }
}
