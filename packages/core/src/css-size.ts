import { budgetInputs } from "./budget-inputs";
import type { Policies } from "./policy-settings";
import type { Finding, GateResult } from "./gate-result";
import { settingsChanged } from "./settings-change";
import type { Snapshot } from "./snapshot";

function physicalLines(source: string): number {
  if (source.length === 0) return 0;
  const breaks = [...source.matchAll(/\r\n|\n|\r/g)].length;
  return source.endsWith("\n") || source.endsWith("\r") ? breaks : breaks + 1;
}

export function checkCssSize(snapshot: Snapshot, config: Pick<Policies, "cssSize">): GateResult {
  const policy = config.cssSize;
  if (!policy) throw new Error("Declare cssSize.inputs and cssSize.maxLines in mantis.core.json.");
  const inputs = budgetInputs(snapshot, {
    key: "cssSize.inputs",
    globs: policy.inputs,
    description: "CSS",
    supports: (path) => /\.css$/i.test(path),
  }, settingsChanged(snapshot, "cssSize", policy));
  if (inputs.size === 0) return { kind: "skip", detail: "skipped; no change to selected CSS files" };
  const findings: Finding[] = [];
  for (const [path, source] of inputs) {
    const lines = physicalLines(source);
    if (lines > policy.maxLines) findings.push({
      path,
      line: policy.maxLines + 1,
      rule: "line-limit",
      fix: `Reduce this file from ${lines} lines to at most ${policy.maxLines}.`,
    });
  }
  if (findings.length > 0) return { kind: "finding", findings };
  return { kind: "pass", detail: `checked ${inputs.size} ${inputs.size === 1 ? "file" : "files"}; no findings` };
}
