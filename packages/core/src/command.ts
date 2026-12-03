#!/usr/bin/env bun
import { printCommandResult, type CommandResult } from "@avi2dg/mantis-shared";
import { parseInvocation } from "./arguments";
import type { Config } from "./config";
import { gateNames, isGateName, loadGate, type GateName } from "./registry";
import { readSnapshot, regularFile, type Snapshot } from "./snapshot";

async function readConfig(snapshot: Snapshot): Promise<Config> {
  const entry = snapshot.entries.get("mantis.core.json");
  if (!entry) return {};
  if (!regularFile(entry)) throw new Error("mantis.core.json must be a regular file at HEAD.");
  const { decodeConfig } = await import("./config");
  const source = snapshot.read(new Map([["mantis.core.json", entry]])).get("mantis.core.json");
  if (source === undefined) throw new Error("Could not read mantis.core.json at HEAD.");
  return decodeConfig(source);
}

function selectedGates(gate: GateName | undefined, config: Config): readonly GateName[] {
  if (gate !== undefined) return [gate];
  const enrolled = new Set(config.lint?.gates);
  if (enrolled.size === 0) {
    throw new Error("No lint gates enrolled. Run mantis check <gate> or set lint.gates in mantis.core.json.");
  }
  return gateNames.filter(isGateName).filter((name) => enrolled.has(name));
}

type RunOutput = { readonly notes: string[]; readonly findings: string[]; readonly refusals: string[] };

async function runGate(name: GateName, snapshot: Snapshot, config: Config, output: RunOutput): Promise<void> {
  const label = `mantis: ${name} (${snapshot.scope.kind})`;
  try {
    const check = await loadGate(name);
    const result = check(snapshot, config);
    if (result.kind !== "finding") {
      output.notes.push(`${label}: ${result.detail}`);
      return;
    }
    for (const { path, line, rule, fix } of result.findings) {
      output.findings.push(`mantis: ${name} [${rule}] ${path}:${line}: ${fix}`);
    }
  } catch (error) {
    output.refusals.push(`${label}: ${error instanceof Error ? error.message : "Could not run the gate."}`);
  }
}

function summarize({ notes, findings, refusals }: RunOutput, lint: boolean): CommandResult {
  if (refusals.length > 0) {
    if (lint) refusals.push("mantis: lint did not finish checking.");
    const result = { kind: "refused", report: refusals.join("\n") } as const;
    return findings.length === 0 ? result : { ...result, findings: findings.join("\n") };
  }
  return { kind: findings.length > 0 ? "finding" : "skipped", report: [...notes, ...findings].join("\n") };
}

async function execute(args: readonly string[]): Promise<CommandResult> {
  try {
    const invocation = parseInvocation(args);
    if (invocation.kind === "help") {
      return {
        kind: "skipped",
        report: "mantis: usage: mantis check <gate> | mantis lint | mantis --help\n"
          + "Scope options: [--scope change|tree] [--base <git-ref>]\n"
          + `Gates: ${gateNames.join(", ")}`,
      };
    }

    const gate = invocation.kind === "check" ? invocation.gate : undefined;
    if (gate !== undefined && !isGateName(gate)) throw new Error(`Unknown gate ${JSON.stringify(gate)}. Use mantis --help.`);
    const snapshot = readSnapshot(process.cwd(), invocation.scope);
    const config = await readConfig(snapshot);
    const output: RunOutput = { notes: [], findings: [], refusals: [] };
    for (const name of selectedGates(gate, config)) await runGate(name, snapshot, config, output);
    return summarize(output, invocation.kind === "lint");
  } catch (error) {
    return { kind: "refused", report: `mantis: ${error instanceof Error ? error.message : "Could not run the command."}` };
  }
}

process.exitCode = printCommandResult(await execute(process.argv.slice(2)));
