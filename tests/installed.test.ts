import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repository } from "./repository";

const consumer = mkdtempSync(join(tmpdir(), "mantis-install-"));
const bin = join(consumer, "node_modules/.bin/mantis");

afterAll(() => rmSync(consumer, { recursive: true, force: true }));

beforeAll(() => {
  const archive = join(consumer, "mantis.tgz");
  execFileSync(process.execPath, ["pm", "pack", "--filename", archive], { cwd: join(import.meta.dir, "..") });
  writeFileSync(join(consumer, "package.json"), JSON.stringify({
    private: true, dependencies: { "@avi2dg/mantis": "file:./mantis.tgz" },
  }));
  execFileSync(process.execPath, ["install", "--ignore-scripts"], { cwd: consumer });
}, 60000);

function invoke(cwd: string, ...args: string[]) {
  const { status, stdout, stderr, error } = spawnSync(bin, args, { cwd, encoding: "utf8" });
  if (error) throw error;
  return { status, stdout, stderr };
}

test("installed help needs no checkout and an empty selection cannot report success", () => {
  const help = invoke(consumer, "--help");
  expect(help.status).toBe(0);
  expect(help.stdout).toContain("mantis check comments");
  expect(help.stderr).toBe("");
  for (const args of [[], ["check"], ["check", "comments", "--scope=change"]]) {
    const result = invoke(consumer, ...args);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("mantis");
  }
});

test("a missing optional scanner cannot block comments or pass repetition", () => {
  using repo = repository();
  repo.write(".jscpd.json", "{}");
  repo.write("source.ts", "const value = 1;");
  repo.commit();
  expect(invoke(repo.root, "check", "comments").status).toBe(0);
  const result = invoke(repo.root, "check", "repetition");
  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Install jscpd");
});

test("CSS counts blank lines but not a trailing CRLF or files outside the declared patterns", () => {
  using repo = repository();
  const policy = (maxLines: number) => JSON.stringify({ cssSize: { inputs: ["*.css", "style.css"], maxLines } });
  repo.write("mantis.core.json", policy(2));
  repo.write("empty.css", "");
  repo.write("style.css", "a {}\r\n\r\nb {}");
  repo.write("other.txt", "a\nb\nc\n");
  repo.commit();
  const check = (...args: string[]) => invoke(repo.root, "check", "css-size", ...args);
  const over = check();
  expect(over.status).toBe(1);
  expect(over.stdout.match(/\[line-limit\]/g)).toHaveLength(1);
  expect(over.stdout).toContain("style.css:3:");
  repo.write("style.css", "a {}\r\nb {}\r\n");
  const base = repo.commit();
  expect(check().stdout).toBe("css-size: passed (2 files)\n");
  repo.write("mantis.core.json", policy(1));
  repo.commit();
  repo.write("style.css", "");
  const reduced = check("--base", base);
  expect(reduced.status).toBe(1);
  expect(reduced.stdout).toContain("style.css:2:");
});

test("HTML and Markdown do not count code, destinations or neighboring table cells as prose", () => {
  using repo = repository();
  const policy = (maxSentenceWords: number) => JSON.stringify({
    copy: { inputs: ["*.md", "*.htm*"], maxSentenceWords }, cssSize: { maxLines: 0 },
  });
  repo.write("mantis.core.json", policy(5));
  repo.write("guide.md", "# Guide\n\nOne **two** [three](remote.md) four five.\n\n"
    + "One two <code>skip these words</code> three <kbd>Ctrl</kbd> four five.\n\n"
    + "| Key | Value |\n| --- | --- |\n| Note | One two three four five |\n");
  repo.write("info.html", "<p>One <em>two</em> three four five.</p><script>Do not count the script text.</script>");
  const base = repo.commit();
  const check = (...args: string[]) => invoke(repo.root, "check", "copy", ...args);
  expect(check().stdout).toBe("copy: passed (2 files)\n");
  repo.write("mantis.core.json", policy(4));
  repo.commit();
  const reduced = check("--base", base);
  expect(reduced.status).toBe(1);
  expect(reduced.stdout.match(/\[sentence-length\] [^:]+:\d+:/g)).toEqual([
    "[sentence-length] guide.md:3:", "[sentence-length] guide.md:5:",
    "[sentence-length] guide.md:9:", "[sentence-length] info.html:1:",
  ]);
  repo.git("rm", "info.html");
  repo.commit();
  const missing = check("--base", "HEAD^");
  expect(missing.status).toBe(2);
  expect(missing.stderr).toContain("*.htm*");
});

test("identical bytes keep separate paths and cannot share a measurement across languages", () => {
  using repo = repository();
  const policy = { copy: { inputs: ["*"], maxSentenceWords: 2 } };
  repo.write("mantis.core.json", JSON.stringify(policy));
  for (const name of ["a.md", "b.html", "c.htm"]) repo.write(name, "[Two words](url)");
  const base = repo.commit();
  const result = invoke(repo.root, "check", "copy");
  expect(result.status).toBe(1);
  expect(result.stdout).not.toContain("a.md:");
  expect(result.stdout).toContain("b.html:1:");
  expect(result.stdout).toContain("c.htm:1:");
  repo.write("mantis.core.json", JSON.stringify({ ...policy, comments: {} }));
  repo.commit();
  expect(invoke(repo.root, "check", "copy", "--base", base).stdout).toContain("skipped:");
});

test("config checks the committed policy, not staged fixes or only the settings comments use", () => {
  using repo = repository();
  const path = "mantis.core.json";
  const config = () => invoke(repo.root, "check", "config");
  repo.write("source.ts", "const value = 1;");
  repo.commit();
  const absent = config();
  expect(absent.status).toBe(0);
  expect(absent.stdout).toContain("skipped:");
  repo.write(path, '{"cssSize":{"inputs":["styles.css"],"maxLines":0}}');
  repo.commit();
  repo.write(path, '{"lint":{"profile":"standards"}}');
  repo.git("add", path);
  const invalid = config();
  expect(invalid.status).toBe(1);
  expect(invalid.stdout).toContain("[invalid-setting] mantis.core.json:");
  expect(invalid.stdout).toContain("cssSize.maxLines");
  expect(invalid.stdout).toContain("positive integer");
  expect(invalid.stderr).toBe("");
  expect(invoke(repo.root, "check", "comments").status).toBe(0);
  repo.commit();
  expect(config()).toEqual({ status: 0, stdout: "config: passed\n", stderr: "" });
  expect(invoke(repo.root, "check", "config", "--base", "HEAD").status).toBe(2);
});

test("config explains duplicate and unknown keys without echoing invalid values", () => {
  using repo = repository();
  for (const [lint, fix] of [
    [{ gates: ["comments", "comments"] }, "only once"],
    [{ gate: "private-value" }, "unknown key"],
    [{ profile: "private-value" }, "standards"],
  ] as const) {
    repo.write("mantis.core.json", JSON.stringify({ lint }));
    repo.commit();
    const result = invoke(repo.root, "check", "config");
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(fix);
    expect(result.stdout).not.toContain("private-value");
  }
});

test("broken JSON is a config finding, but unreadable bytes cannot count as a completed check", () => {
  using repo = repository();
  const path = "mantis.core.json";
  repo.write(path, "{");
  repo.commit();
  const syntax = invoke(repo.root, "check", "config");
  expect(syntax.status).toBe(1);
  expect(syntax.stdout).toContain("[invalid-json] mantis.core.json:");
  expect(syntax.stderr).toBe("");
  expect(invoke(repo.root, "check", "comments").status).toBe(2);
  repo.write(path, new Uint8Array([255]));
  repo.commit();
  const unreadable = invoke(repo.root, "check", "config");
  expect(unreadable.status).toBe(2);
  expect(unreadable.stdout).toBe("");
  expect(unreadable.stderr).toContain(path);
});

test("the installed command distinguishes a skipped change, a clean tree and a new violation", () => {
  using repo = repository();
  repo.write("file.ts", "const value = 1;\n");
  const base = repo.commit();
  const clean = invoke(repo.root, "check", "comments", "--scope=tree");
  expect(clean).toEqual({ status: 0, stdout: "comments: passed\n", stderr: "" });
  const unchanged = invoke(repo.root, "check", "comments", "--base", base);
  expect(unchanged.status).toBe(0);
  expect(unchanged.stdout).toContain("skipped:");
  repo.write("file.ts", "const value = 1;\n// @ts-ignore\n");
  repo.commit();
  const changed = invoke(repo.root, "check", "comments", "--scope", "change", "--base=" + base);
  expect(changed.status).toBe(1);
  expect(changed.stdout).toContain("[suppression] file.ts:2:");
  expect(changed.stdout).toContain("Fix what the tool reports");
  expect(changed.stderr).toBe("");
});

test("an installed check preserves findings on stdout when another source refuses on stderr", () => {
  using repo = repository();
  repo.write("bad.ts", "const x = ;");
  repo.write("file\nother.ts", "/** note */");
  repo.commit();
  const result = invoke(repo.root, "check", "comments");
  expect(result.status).toBe(2);
  expect(result.stdout.trimEnd().split("\n")).toHaveLength(1);
  expect(result.stdout).toContain("[doc-block] file\\u{a}other.ts:1:");
  expect(result.stderr).toContain("refused:");
  expect(result.stderr).toContain("bad.ts");
});

test("removing a heading breaks an unchanged reference but does not revive an inherited failure", () => {
  using repo = repository();
  repo.write("guide.md", "[Old](gone.md)\n\n[Second][start]\n\n[start]: manual.md#start-1\n");
  const original = "# Start\n\n## Start\n";
  repo.write("manual.md", original);
  const base = repo.commit();
  repo.write("manual.md", "# Start\n");
  repo.commit();
  repo.write("manual.md", original);
  const result = invoke(repo.root, "check", "docs", "--base", base);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("[broken-link] guide.md:3:");
  expect(result.stdout).not.toContain("gone.md");
});

test("a new template assignment cannot skip an unchanged record or impose its outline on notes", () => {
  using repo = repository();
  repo.write("decision.md", "# Store configs\n\n## Status\n\n## Context\n");
  repo.write("notes.md", "No outline.");
  const base = repo.commit();
  repo.write("mantis.core.json", JSON.stringify({ docs: { templates: [{ path: "decision.md", template: "adr" }] } }));
  repo.commit();
  const result = invoke(repo.root, "check", "docs", "--base", base);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('Add the "Decision" section');
  expect(result.stdout).not.toContain("notes.md");
});

test("a deleted record cannot leave a stale link in an unchanged index", () => {
  using repo = repository();
  repo.write("mantis.core.json", JSON.stringify({ adrIndex: { directory: "records", index: "index.md" } }));
  repo.write("index.md", "[First](records/first.md)\n");
  mkdirSync(join(repo.root, "records"));
  repo.write("records/first.md", "# First");
  repo.write("records/note.txt", "Not a record");
  const base = repo.commit();
  expect(invoke(repo.root, "check", "adr-index").status).toBe(0);
  repo.git("rm", "records/first.md");
  repo.commit();
  const result = invoke(repo.root, "check", "adr-index", "--base", base);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("[unexpected-record] index.md:1:");
});

test("renaming a file neither creates suppression growth nor hides a new count under a reserved key", () => {
  using repo = repository();
  const file = "oxlint-suppressions.json";
  const counts = (path: string, count: number) => JSON.stringify({ [path]: { prototype: { count } } });
  repo.write("old", "source");
  repo.write(file, counts("old", 1));
  const base = repo.commit();
  repo.git("mv", "old", "constructor");
  repo.write(file, counts("constructor", 1));
  repo.commit();
  const check = () => invoke(repo.root, "check", "suppressions", "--base", base);
  expect(check().status).toBe(0);
  repo.write(file, counts("constructor", 2));
  repo.commit();
  expect(check().stdout).toContain('[suppression-count] constructor:');
  repo.write(file, counts("constructor", -1));
  repo.commit();
  expect(check().status).toBe(2);
});

test("a clean final tree cannot hide a removed secret or print its match in a history finding", () => {
  using repo = repository();
  const synthetic = "ghp_" + new Bun.CryptoHasher("sha256").update("mantis synthetic detector fixture").digest("hex").slice(0, 36);
  repo.write("note.txt", "clean\n");
  const base = repo.commit();
  repo.write("note.txt", synthetic + "\n");
  const introduced = repo.commit();
  repo.write("note.txt", "clean\n");
  repo.commit();
  const result = invoke(repo.root, "check", "secrets", "--base", base);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("[github-pat] note.txt:1:");
  expect(result.stdout).toContain(introduced);
  expect(result.stdout + result.stderr).not.toContain(synthetic);
  expect(invoke(repo.root, "check", "secrets").status).toBe(0);
}, 90000);

test("lint refuses empty enrollment and reports each profile finding once even if another gate refuses", () => {
  using repo = repository();
  repo.write("guide.md", "[Missing](missing.md)");
  repo.write("source.ts", "// " + "@ts-ignore\n");
  repo.commit();
  expect(invoke(repo.root, "lint").status).toBe(2);
  repo.write("mantis.core.json", JSON.stringify({
    lint: { profile: "standards", gates: ["docs", "comments", "css-size"] },
  }));
  repo.commit();
  const result = invoke(repo.root, "lint");
  expect(result.status).toBe(2);
  expect(result.stdout.match(/\[suppression\]/g)).toHaveLength(1);
  expect(result.stdout.match(/\[broken-link\]/g)).toHaveLength(1);
  expect(result.stderr).toContain("css-size: refused:");
  expect(invoke(repo.root, "check", "docs").status).toBe(1);
});

test("a fenced heading cannot fill a missing PR section and a file takes precedence over an invalid event", () => {
  const body = join(consumer, "body.md");
  const headings = ["Why", "What changed", "Before and After", "How it was checked", "What is out of scope or left"];
  const description = headings.map(title => "## " + title).join("\n\n");
  const event = join(consumer, "event.json");
  const run = (...args: string[]) => spawnSync(bin, ["check", "pr-description", ...args], {
    cwd: consumer, encoding: "utf8", env: { ...process.env, GITHUB_EVENT_PATH: event },
  });
  writeFileSync(event, JSON.stringify({ pull_request: { body: 42 } }));
  expect(run().status).toBe(2);
  writeFileSync(body, description);
  expect(run(body).status).toBe(0);
  writeFileSync(event, JSON.stringify({ pull_request: { body: description.replace("## Why", "~~~\n## Why\n~~~") } }));
  const result = run();
  expect(result.status).toBe(1);
  expect(result.stdout).toContain('missing heading "Why"');
});

test("the installed editor schema rejects extra keys and every exported template passes its own outline", async () => {
  const resolve = (path: string) => Bun.resolveSync("@avi2dg/mantis/" + path, consumer);
  const schema: unknown = await Bun.file(resolve("config.schema.json")).json();
  expect(schema).toMatchObject({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    additionalProperties: false,
    properties: {
      lint: { properties: { gates: { uniqueItems: true } } },
      cssSize: { properties: { inputs: { minItems: 1 }, maxLines: { type: "integer", minimum: 1 } } },
    },
  });
  using repo = repository();
  const names = ["adr", "changelog", "explanation", "how-to", "readme", "reference", "tutorial", "vision"];
  const templates = names.map(template => ({ template, path: template + ".md" }));
  for (const { path } of templates) repo.write(path, await Bun.file(resolve("templates/" + path)).text());
  repo.write("mantis.core.json", JSON.stringify({ docs: { templates } }));
  repo.commit();
  expect(invoke(repo.root, "check", "docs")).toEqual({ status: 0, stdout: "docs: passed (8 files)\n", stderr: "" });
});

test("a private domain cannot pass in a removed patch or a commit message, or appear in either stream", () => {
  using repo = repository();
  const domain = "employer.example";
  const input = JSON.stringify({ domains: [domain] });
  const scan = (base: string) => spawnSync(bin, ["check", "secrets", "--private-pack", "--base", base], {
    cwd: repo.root, input, encoding: "utf8",
  });
  repo.write("note.md", "Start\n");
  const base = repo.commit();
  repo.write("note.md", "Public employerXexample\n");
  const clean = repo.commit();
  expect(scan(base).status).toBe(0);
  repo.write("note.md", "See ci." + domain + "\n");
  const introduced = repo.commit();
  repo.write("note.md", "Public\n");
  repo.git("add", "note.md");
  repo.git("commit", "-qm", "Contact test@" + domain);
  const result = scan(clean);
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("[private-domain] note.md:1:");
  expect(result.stdout).toContain(introduced);
  expect(result.stdout).toContain("[private-domain] commit message:1:");
  expect(result.stdout + result.stderr).not.toContain(domain);
}, 90000);

test("a private runner in the filename stays hidden even when a different rule finds the content", () => {
  using repo = repository();
  const runner = "private-runner-07";
  repo.write(runner + ".txt", "Contact Pat\u00a0Example.\n192.0.2.15\n192.0.2.16\nbuild-01\n");
  repo.commit();
  const input = JSON.stringify({
    names: ["PAT EXAMPLE"], runners: [runner], hosts: ["build-01"], ipRanges: ["192.0.2.13/30"],
  });
  const result = spawnSync(bin, ["check", "secrets", "--private-pack"], { cwd: repo.root, input, encoding: "utf8" });
  expect(result.status).toBe(1);
  expect(result.stdout).toContain("[private-name]");
  expect(result.stdout).toContain("[private-host]");
  expect(result.stdout.match(/\[private-ip-range\]/g)).toHaveLength(1);
  expect(result.stdout + result.stderr).not.toContain(runner);
}, 90000);

test("an empty or invalid private pack cannot silently fall back to default rules, even for an empty range", () => {
  using repo = repository();
  repo.write("note.md", "Public\n");
  repo.commit();
  for (const input of ["", "{}", '{"names":[" "]}', '{"ipRanges":["192.0.2.0/33"]}', '{"extra":["hidden"]}']) {
    const result = spawnSync(bin, ["check", "secrets", "--base", "HEAD", "--private-pack"], {
      cwd: repo.root, input, encoding: "utf8",
    });
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).not.toContain("hidden");
  }
});
