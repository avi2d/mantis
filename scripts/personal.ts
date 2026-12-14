import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { type Check, type Diagnostic, isRequest, languageOf, withOxlint } from "./personal-lsp.ts";

const usage = `Usage: personal [--json] FILE...
       personal [--json] --stdin ts|d.ts|tsx|js|jsx
       personal --stream

Advisory Oxlint review of complete files, not a diff or a type check.
Use paths inside the current directory. Send unsaved text via --stdin.
Exit 0: review complete (possibly with findings). Exit 2: incomplete.`;
const limit = 512 * 1024;
const hints = new Map([
  ["typescript(no-explicit-any)", "Use a specific type or narrow unknown."],
  ["typescript(ban-ts-comment)", "Check the suppressed TypeScript error."],
  ["eslint(no-debugger)", "Remove the debugger statement."],
  ["eslint(no-async-promise-executor)", "Avoid an async Promise executor; its rejection can be lost."],
  ["eslint(no-unsafe-finally)", "Control flow in finally can override an earlier return or throw."],
  ["eslint(no-dupe-keys)", "A duplicate object key can overwrite an earlier value."],
  ["syntax", "Fix the syntax and check again."],
]);

type Language = Parameters<Check>[0];
type Input = { kind: "file"; path: string } | { kind: "stdin"; language: Language };
type Result =
  | { status: "checked"; path: string; findings: readonly Diagnostic[] }
  | { status: "incomplete"; path: string; reason: string; findings: readonly Diagnostic[] };

function incompleteReason(text: string, findings: readonly Diagnostic[]) {
  if (findings.some(f => f.rule === "syntax")) return "Syntax prevents a full review.";
  if (/\b(?:eslint|oxlint)-disable\b/i.test(text)) return "Possible inline suppression; findings may be hidden.";
  return undefined;
}

async function inspect(check: Check, language: Language, text: string) {
  const findings = await check(language, text);
  if (!findings) return { findings: [], reason: "Unrecognized Oxlint diagnostic." };
  return { findings, reason: incompleteReason(text, findings) };
}

async function respond(line: string, check: Check) {
  const request: unknown = JSON.parse(line);
  if (!isRequest(request) || Object.keys(request).length !== 3) throw new Error();
  const { id, language, text } = request;
  if (id < 1 || !text.isWellFormed() || text.includes("\0") ||
    Buffer.byteLength(text) > limit) throw new Error();
  const { findings, reason } = await inspect(check, language, text);
  const status = reason ? "incomplete" : "checked";
  const reply = { id, status, findings: findings.slice(0, 5), total: findings.length };
  await new Promise<void>((done, reject) => {
    process.stdout.write(JSON.stringify(reply) + "\n", error => error ? reject(error) : done());
  });
}

async function stream(check: Check) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let line = "";
  for await (const chunk of process.stdin) {
    if (!Buffer.isBuffer(chunk)) throw new Error();
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start);
      const bytes = chunk.subarray(start, end < 0 ? undefined : end);
      line += decoder.decode(bytes, { stream: end < 0 });
      if (line.length > 6 * limit + 256) throw new Error();
      if (end === -1) break;
      await respond(line, check);
      line = "";
      start = end + 1;
    }
  }
  if (line + decoder.decode()) throw new Error();
}

function safePath(path: string) {
  if (path.split(/[/\\]/).includes("..")) throw new Error();
  const local = relative(process.cwd(), path);
  const excluded = /^(?:\.git|node_modules|\.env(?:\..*)?|\.?credentials?(?:\..*)?|\.?secrets?(?:\..*)?)$/i;
  if (!local || isAbsolute(local) || local.split(sep).some(part => part === ".." || excluded.test(part)) ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path)) throw new Error();
  return local;
}

async function fileBytes(path: string) {
  const absolute = resolve(path);
  if (await realpath(absolute) !== absolute) throw new Error();
  const file = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error();
    const bytes = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead !== stat.size) throw new Error();
    return bytes.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

async function stdinBytes() {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    if (!Buffer.isBuffer(chunk)) throw new Error();
    size += chunk.length;
    if (size > limit) throw new Error();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function review(input: Input, check: Check): Promise<Result> {
  let path = input.kind === "stdin" ? "<stdin>" : "<excluded>";
  let reason = "Use an allowed JS or TS file inside the current directory.";
  try {
    if (input.kind === "file") path = safePath(input.path);
    const language = input.kind === "stdin" ? input.language
      : languageOf(path.endsWith(".d.ts") ? "d.ts" : extname(path).slice(1));
    reason = "Expected readable UTF-8 up to 512 KiB, without links or binary data.";
    const bytes = input.kind === "file" ? await fileBytes(path) : await stdinBytes();
    if (bytes.includes(0)) throw new Error();
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    reason = "No reliable Oxlint reply. Check the Mantis installation and retry.";
    const { findings, reason: incomplete } = await inspect(check, language, text);
    reason = "File changed or became unreadable during review. Retry.";
    if (input.kind === "file" && !bytes.equals(await fileBytes(path))) throw new Error();
    if (incomplete) return { status: "incomplete", path, findings, reason: incomplete };
    return { status: "checked", path, findings };
  } catch {
    return { status: "incomplete", path, reason, findings: [] };
  }
}

function show(results: readonly Result[], json: boolean) {
  const checked = results.filter(r => r.status === "checked").length;
  if (checked !== results.length) process.exitCode = 2;
  if (json) {
    console.log(JSON.stringify({ scope: "whole-file", results }));
    return;
  }
  let count = 0;
  for (const result of results) {
    for (const { line, column, rule } of result.findings) {
      count++;
      console.log(`${result.path}:${line}:${column}  ${rule}  ${hints.get(rule) ?? ""}`);
    }
    if (result.status === "incomplete") console.error(`${result.path}: incomplete: ${result.reason}`);
  }
  console.log(`Personal review: ${checked}/${results.length} complete, ${count} ${count === 1 ? "finding" : "findings"} (whole files).`);
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    json: { type: "boolean" }, stdin: { type: "string" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) return console.log(usage);
  const inputs: Input[] = positionals.map(path => ({ kind: "file", path }));
  if (values.stdin !== undefined) {
    if (inputs.length || process.stdin.isTTY) throw new Error();
    inputs.push({ kind: "stdin", language: languageOf(values.stdin) });
  }
  if (!inputs.length) throw new Error();
  const results: Result[] = [];
  try {
    await withOxlint(async check => {
      for (const input of inputs) results.push(await review(input, check));
    });
  } catch {
    if (values.stdin !== undefined) process.stdin.destroy();
    results.push({ status: "incomplete", path: "<server>", findings: [], reason: "Oxlint session failed." });
  }
  show(results, values.json === true);
}

try {
  if (process.argv.length === 3 && process.argv[2] === "--stream") {
    process.stdout.on("error", () => {
      process.exitCode = 2;
      process.stdin.destroy();
    });
    await withOxlint(stream);
  } else {
    await main();
  }
} catch {
  process.stdin.destroy();
  console.error(usage);
  process.exitCode = 2;
}
