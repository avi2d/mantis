#!/usr/bin/env bun
import { printCommandResult, type CommandResult } from "@avi2dg/mantis-shared";
import { parseInvocation } from "./arguments";
import type { Config } from "./config";
import type { LineRange } from "./gate-result";
import { gateNames, isGateName, lintProfiles, loadGate, type GateName } from "./registry";
import { configPath } from "./settings-change";
import { readSnapshot, regularFile, type Snapshot } from "./snapshot";

async function readConfig(snapshot: Snapshot): Promise<Config> {
  const entry = snapshot.entries.get(configPath);
  if (!entry) return {};
  if (!regularFile(entry)) throw new Error("mantis.core.json must be a regular file at HEAD.");
  const { decodeConfig } = await import("./config");
  const source = snapshot.read(new Map([[configPath, entry]])).get(configPath);
  if (source === undefined) throw new Error("Could not read mantis.core.json at HEAD.");
  return decodeConfig(source);
}

function selectedGates(gate: GateName | undefined, config: Config): readonly GateName[] {
  if (gate !== undefined) return [gate];
  const { gates = [], profile } = config.lint ?? {};
  const enrolled = new Set<GateName>([...gates, ...(profile === undefined ? [] : lintProfiles[profile])]);
  if (enrolled.size === 0) {
    throw new Error("No lint gates enrolled. Run mantis check <gate> or set lint.gates or lint.profile in mantis.core.json.");
  }
  return gateNames.filter(isGateName).filter((name) => enrolled.has(name));
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function printablePath(path: string): string {
  if (!/[\p{C}\p{Zl}\p{Zp}]/u.test(path)) return path;
  return JSON.stringify(path).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, (char) => "\\u{" + char.codePointAt(0)?.toString(16) + "}");
}

function printableRange({ path, start, end }: LineRange): string {
  return `${printablePath(path)}:${start}-${end}`;
}

type RunOutput = { readonly notes: string[]; readonly findings: string[]; readonly refusals: string[] };

async function runGate(name: GateName, snapshot: Snapshot, config: Config, output: RunOutput): Promise<void> {
  const label = `mantis: ${name} (${snapshot.scope.kind})`;
  try {
    const check = await loadGate(name);
    const result = await check(snapshot, config);
    if (result.detail !== undefined) output.notes.push(`${label}: ${result.detail}`);
    if (result.kind !== "finding") return;
    const ordered = [...result.findings].sort((a, b) =>
      compareText(a.path, b.path) || (a.line ?? 0) - (b.line ?? 0) || compareText(a.rule, b.rule));
    for (const { path, line, rule, fix, matches = [] } of ordered) {
      const location = line === undefined ? printablePath(path) : `${printablePath(path)}:${line}`;
      const pairs = matches.toSorted(([localA, otherA], [localB, otherB]) =>
        localA.start - localB.start || compareText(otherA.path, otherB.path) || otherA.start - otherB.start)
        .map(([local, other]) => `${printableRange(local)} matches ${printableRange(other)}`);
      const detail = pairs.length === 0 ? "" : ` Matching ranges: ${pairs.join("; ")}.`;
      output.findings.push(`mantis: ${name} [${rule}] ${location}: ${fix}${detail}`);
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
        report: "mantis: usage: mantis check <gate> | mantis check pr-description [body.md] | mantis source <package> <repository> <tag-template> [manifest] | mantis lint | mantis --help\n"
          + "Scope options: [--scope change|tree] [--base <git-ref>]\n"
          + `Gates: ${gateNames.join(", ")}`,
      };
    }

    if (invocation.kind === "source") {
      const { linkSource } = await import("./source");
      return linkSource(invocation.args);
    }

    if (invocation.kind === "pr-description") {
      const { checkPrDescription } = await import("./pr-description");
      return await checkPrDescription(invocation.bodyPath, process.env.GITHUB_EVENT_PATH);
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
