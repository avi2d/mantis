import { spawn } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Schema } from "effect";
import { createMessageConnection, type MessageConnection } from "vscode-jsonrpc/node";

const languageSchema = Schema.Literals(["ts", "d.ts", "tsx", "js", "jsx"]);
export const languageOf = Schema.decodeUnknownSync(languageSchema);
export const isRequest = Schema.is(Schema.Struct({
  id: Schema.Natural,
  language: languageSchema,
  text: Schema.String,
}));
const languages = {
  ts: "typescript", "d.ts": "typescript", tsx: "typescriptreact", js: "javascript", jsx: "javascriptreact",
} satisfies Record<typeof languageSchema.Type, string>;
const rules = {
  "typescript/no-explicit-any": "error",
  "typescript/ban-ts-comment": "error",
  "eslint/no-debugger": "error",
  "eslint/no-async-promise-executor": "error",
  "eslint/no-unsafe-finally": "error",
  "eslint/no-dupe-keys": "error",
};
const codes = Object.keys(rules).map((name) => name.replace("/", "(") + ")");
const position = Schema.Struct({ line: Schema.Natural, character: Schema.Natural });
const range = Schema.Struct({ start: position, end: position });
const isPublication = Schema.is(Schema.Struct({
  uri: Schema.String,
  version: Schema.Natural,
  diagnostics: Schema.Array(Schema.Struct({
    source: Schema.Literal("oxc"),
    severity: Schema.Literals([1, 2, 3, 4]),
    code: Schema.optionalKey(Schema.String),
    message: Schema.String,
    range,
  })),
}));
const isRelatedHint = Schema.is(Schema.Struct({
  relatedInformation: Schema.Tuple([Schema.Struct({
    message: Schema.Literal("original diagnostic"),
    location: Schema.Struct({ uri: Schema.String, range }),
  })]),
}));
const syntax = /^(?:Unexpected token|Expected `.+` but found `.+`|Unterminated (?:string|multiline comment)|Missing initializer in const declaration)$/;

export type Diagnostic = { line: number; column: number; rule: string };
export type Check = (language: keyof typeof languages, text: string) => Promise<readonly Diagnostic[] | undefined>;

function ruleFor(code: string | undefined, message: string) {
  if (code) return codes.includes(code) ? code : undefined;
  return syntax.test(message) ? "syntax" : undefined;
}

function findings(value: unknown, uri: string, version: number): readonly Diagnostic[] | undefined {
  if (!isPublication(value) || value.uri !== uri || value.version !== version) {
    throw new Error("Invalid Oxlint publication");
  }
  const results: Diagnostic[] = [];
  for (const diagnostic of value.diagnostics) {
    const { severity, code, message, range: { start } } = diagnostic;
    if (severity === 4 && code === undefined && isRelatedHint(diagnostic)) {
      const { location } = diagnostic.relatedInformation[0];
      const { line, character } = location.range.start;
      const linked = value.diagnostics.some((item) =>
        item.severity === 1 && item.range.start.line === line && item.range.start.character === character
      );
      if (location.uri !== uri) throw new Error("Mismatched Oxlint hint URI");
      if (linked) continue;
    }
    const rule = ruleFor(code, message);
    if (severity !== 1 || !rule) return undefined;
    results.push({ line: start.line + 1, column: start.character + 1, rule });
  }
  return results;
}

const isOxlint = Schema.is(Schema.Struct({
  serverInfo: Schema.Struct({ name: Schema.Literal("oxlint"), version: Schema.Literal("1.95.0") }),
  capabilities: Schema.Struct({ textDocumentSync: Schema.Struct({ openClose: Schema.Literal(true) }) }),
}));

async function initialize(rpc: MessageConnection, root: string, configPath: string) {
  const rootUri = pathToFileURL(root).href;
  const response = await rpc.sendRequest<unknown>("initialize", {
    processId: process.pid,
    rootUri,
    workspaceFolders: [{ uri: rootUri, name: "virtual" }],
    capabilities: { workspace: { workspaceFolders: true }, textDocument: { publishDiagnostics: { versionSupport: true } } },
    initializationOptions: { run: "onType", configPath },
  });
  if (!isOxlint(response)) throw new Error("Unexpected Oxlint server");
  await rpc.sendNotification("initialized", {});
}

async function bounded<T>(pending: Promise<T>, failure?: AbortSignal, ms = 5000) {
  const stop = Promise.withResolvers<never>();
  const fail = () => stop.reject(new Error("Oxlint transport failed"));
  failure?.addEventListener("abort", fail);
  if (failure?.aborted) fail();
  const timer = ms ? setTimeout(() => stop.reject(new Error("Oxlint timed out")), ms) : undefined;
  try {
    return await Promise.race([pending, stop.promise]);
  } finally {
    clearTimeout(timer);
    failure?.removeEventListener("abort", fail);
  }
}

function checker(rpc: MessageConnection, root: string, failure: AbortSignal): Check {
  let sequence = 0;
  return async (language, text) => {
    if (!Object.hasOwn(languages, language) || typeof text !== "string") throw new TypeError("Invalid document");
    const version = ++sequence;
    const uri = pathToFileURL(join(root, `${version}.${language}`)).href;
    const textDocument = { uri, version, languageId: languages[language], text };
    const publication = Promise.withResolvers<unknown>();
    const listener = rpc.onNotification("textDocument/publishDiagnostics", publication.resolve);
    try {
      const sent = rpc.sendNotification("textDocument/didOpen", { textDocument });
      const [, value] = await bounded(Promise.all([sent, publication.promise]), failure);
      return findings(value, uri, version);
    } finally {
      listener.dispose();
      await bounded(rpc.sendNotification("textDocument/didClose", { textDocument: { uri } }), failure);
    }
  };
}

async function session(root: string, run: (check: Check) => Promise<void>, failure: AbortController) {
  const configPath = join(root, ".oxlintrc.json");
  writeFileSync(configPath, JSON.stringify({ plugins: ["typescript"], categories: { correctness: "off" }, rules }));
  const cli = join(import.meta.dirname, "../node_modules/oxlint/bin/oxlint");
  const server = spawn(process.execPath, [cli, "--lsp"], {
    cwd: root, env: { PATH: root, HOME: root, TMPDIR: root }, stdio: ["pipe", "pipe", "ignore"],
  });
  const closed = Promise.withResolvers<number | null>();
  const fail = () => failure.abort();
  server.once("error", fail);
  server.once("close", closed.resolve);
  const rpc = createMessageConnection(server.stdout, server.stdin);
  rpc.onError(fail);
  const disconnected = rpc.onClose(fail);
  rpc.onNotification("window/showMessage", fail);
  const isError = Schema.is(Schema.Struct({ type: Schema.Literal(1) }));
  rpc.onNotification("window/logMessage", (value: unknown) => {
    if (isError(value)) fail();
  });
  try {
    rpc.listen();
    await bounded(initialize(rpc, root, configPath), failure.signal);
    await bounded(run(checker(rpc, root, failure.signal)), failure.signal, 0);
    const result = await bounded(rpc.sendRequest<unknown>("shutdown"), failure.signal, 2000);
    if (result !== null) throw new Error("Invalid Oxlint shutdown response");
    disconnected.dispose();
    await bounded(rpc.sendNotification("exit"), failure.signal, 2000);
    if (await bounded(closed.promise, failure.signal, 2000) !== 0) throw new Error("Oxlint exited abnormally");
  } finally {
    rpc.dispose();
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGKILL");
      await bounded(closed.promise);
    }
  }
}

export async function withOxlint(run: (check: Check) => Promise<void>): Promise<void> {
  const failure = new AbortController();
  const interrupt = () => failure.abort();
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  let root: string | undefined;
  try {
    root = mkdtempSync(join(realpathSync(tmpdir()), "mantis-oxlint-"));
    await session(root, run, failure);
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
    if (root) rmSync(root, { recursive: true, force: true });
  }
}
