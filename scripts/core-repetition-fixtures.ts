import { deepEqual, equal, match } from "node:assert/strict";
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { Schema } from "effect";
import { assertCase, type CaseResult } from "./core-pack-fixtures";

type Run = (args: readonly string[], cwd: string, extraEnv?: Readonly<Record<string, string>>) => Promise<CaseResult>;

const decodeDependencies = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)));
const configFile = ".jscpd.json";
const config = { path: ["src"], format: ["typescript"], ignore: ["**/*.generated.ts", "**/tmp/**"], minTokens: 12, minLines: 3, threshold: 0 };
const fragment = [
  "export function total(values: number[]) {",
  "  const present = values.filter(Number.isFinite);",
  "  const sum = present.reduce((left, right) => left + right, 0);",
  "  const rounded = Math.round(sum * 100) / 100;",
  "  return { sum, rounded, size: present.length };",
  "}",
  "",
].join("\n");

async function installedConsumer(scratch: string, archive: string, run: Run) {
  const cwd = join(scratch, "jscpd-consumer");
  await mkdir(cwd);
  await Bun.write(join(cwd, "package.json"), '{"private":true}\n');

  async function command(args: readonly string[]) {
    const result = await run(args, cwd);
    equal(result.exit, 0, `${args.join(" ")}\n${result.stderr}`);
    return result.stdout.trim();
  }
  await command(["npm", "install", "--no-audit", "--no-fund", "--cache", join(scratch, "peer-npm"), archive, "jscpd@5.4.3"]);
  const dependencies = decodeDependencies(await command(["npm", "pkg", "get", "dependencies"]));
  deepEqual(Object.keys(dependencies).sort(), ["@avi2dg/mantis", "jscpd"]);

  const git = (...args: string[]) => command(["git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
    "-c", "user.name=Pack fixture", "-c", "user.email=pack@example.invalid", ...args]);
  await git("init", "-q");
  const write = (path: string, text: string) => Bun.write(join(cwd, path), text);
  return {
    cwd, git, write,
    async commit(this: void, ...paths: string[]) {
      await git("add", "--", ...paths);
      await git("commit", "-qm", "Add fixture");
      return git("rev-parse", "HEAD");
    },
    async mantis(this: void, name: string, args: readonly string[], expected: CaseResult) {
      assertCase(name, await run([join(cwd, "node_modules/.bin/mantis"), ...args], cwd), expected);
    },
    async native(this: void, name: string, exit: 0 | 1) {
      const result = await run([join(cwd, "node_modules/.bin/jscpd"), "--config", configFile, "--no-colors"], cwd);
      console.log(`${name}: exit=${result.exit}\n${result.stdout}${result.stderr}`);
      equal(result.exit, exit, name);
      if (exit === 1) {
        match(result.stdout, /\ba\.ts \[1:1 - 6:2\]/u);
        match(result.stdout, /\bb\.ts \[1:1 - 6:2\]/u);
      }
    },
  };
}

function scanSummary(head: number, base?: number): string {
  const files = (count: number) => `${count} ${count === 1 ? "file" : "files"} (typescript).`;
  return `mantis: repetition (${base === undefined ? "tree" : "change"}): HEAD: ${files(head)}`
    + (base === undefined ? "" : ` Merge base: ${files(base)}`);
}

function growth(head: number, base: number | undefined, matchingFiles: Readonly<Record<string, readonly string[]>>): CaseResult {
  return {
    exit: 1, stderr: "",
    stdout: `${scanSummary(head, base)}\n` + Object.entries(matchingFiles).map(([path, others]) => {
      const pairs = others.map((other) => `src/${path}:1-6 matches src/${other}:1-6`).join("; ");
      return `mantis: repetition [duplicate-growth] src/${path}:1: Repeated lines rose from 0 to 6. Remove the repeated code. Matching ranges: ${pairs}.\n`;
    }).join(""),
  };
}

function noGrowth(head: number, base: number): CaseResult {
  return { exit: 0, stdout: `${scanSummary(head, base)} No duplicate growth.\n`, stderr: "" };
}

export async function repetitionFixture(scratch: string, archive: string, run: Run): Promise<void> {
  const temporary = join(scratch, "tmp");
  await mkdir(temporary);
  const { cwd, git, write, commit, mantis, native } = await installedConsumer(
    scratch, archive, (args, directory) => run(args, directory, { TMPDIR: temporary }),
  );
  await write(configFile, JSON.stringify(config));
  await write("src/a.ts", fragment);
  await write("src/ignored.generated.ts", fragment);
  const base = await commit(configFile, "src");

  await native("Native jscpd does not report the identical generated file excluded by ignore", 0);
  const range = (ref: string) => ["check", "repetition", "--base", ref];
  await write("src/b.ts", fragment);
  await native("Native jscpd fails at threshold zero and identifies both six-line fragments", 1);
  await mantis("Core does not compare an untracked copy against the base", range(base), noGrowth(1, 1));

  const duplicated = await commit("src/b.ts");
  const twoCopies = { "a.ts": ["b.ts"], "b.ts": ["a.ts"] };
  await mantis("Core does not drop either range when ignore matches a scratch ancestor", range(base), growth(2, 1, twoCopies));
  await mantis("Tree scope does not grandfather committed copies", ["check", "repetition"], growth(2, undefined, twoCopies));
  await mantis("Core does not fail on inherited repeated lines despite the native threshold", range(duplicated), noGrowth(2, 2));
  await write("src/c.ts", fragment);
  const triplicated = await commit("src/c.ts");
  await mantis("A third copy does not count the same lines twice in earlier files", range(duplicated), growth(3, 2, { "c.ts": ["a.ts"] }));
  await git("mv", "src/c.ts", "src/renamed.ts");
  await git("commit", "-qm", "Rename a copy");
  await mantis("Core does not treat a tracked rename as new duplicate lines", range(triplicated), noGrowth(3, 3));

  await checkCommittedMinLines({ write, commit, mantis, native }, range(base));
  await checkPeerIsolation(cwd, mantis, range(base));
  await checkRejectedKeys({ write, commit, mantis }, range(base));
  await checkCoverage({ write, commit, mantis }, range(base));
  await checkScannerFailures({ cwd, write, commit, mantis }, range(base));
  await checkRangeOrdering({ write, commit, mantis }, range(base));
}

type FixtureWrites = Pick<Awaited<ReturnType<typeof installedConsumer>>, "write" | "commit" | "mantis">;

async function checkCommittedMinLines(
  { write, commit, mantis, native }: FixtureWrites & Pick<Awaited<ReturnType<typeof installedConsumer>>, "native">,
  args: readonly string[],
) {
  await write(configFile, JSON.stringify({ ...config, minLines: 20 }));
  await native("Native jscpd does not report six-line copies when only minLines is raised", 0);
  await mantis("Core does not use a working edit to the native configuration or drop the second pair", args, growth(3, 1, {
    "a.ts": ["b.ts", "renamed.ts"], "b.ts": ["a.ts"], "renamed.ts": ["a.ts"],
  }));
  await commit(configFile);
  await mantis("Core does not pass when the committed minLines excludes every file", args, {
    exit: 2, stdout: "",
    stderr: 'mantis: repetition (change): jscpd analyzed no files at HEAD (paths: ["src"]; formats: ["typescript"]; ignore and size limits also apply).\n',
  });
}

async function checkCoverage({ write, commit, mantis }: FixtureWrites, args: readonly string[]) {
  await write(configFile, JSON.stringify({ ...config, path: ["missing-a", "missing-b"] }));
  await commit(configFile);
  await mantis("Core does not claim jscpd ran when every configured path is missing at HEAD", args, {
    exit: 2, stdout: "",
    stderr: 'mantis: repetition (change): No configured paths have regular files at HEAD: ["missing-a","missing-b"].\n',
  });

  await write(configFile, JSON.stringify({ ...config, format: ["rust"] }));
  await commit(configFile);
  await mantis("Core refuses an empty HEAD scan instead of passing a format mismatch", args, {
    exit: 2, stdout: "",
    stderr: 'mantis: repetition (change): jscpd analyzed no files at HEAD (paths: ["src"]; formats: ["rust"]; ignore and size limits also apply).\n',
  });

  await write(configFile, JSON.stringify({ ...config, ignore: ["**/*.ts"] }));
  await commit(configFile);
  await mantis("Core does not blame matching path and format filters when ignore excludes every file", args, {
    exit: 2, stdout: "",
    stderr: 'mantis: repetition (change): jscpd analyzed no files at HEAD (paths: ["src"]; formats: ["typescript"]; ignore and size limits also apply).\n',
  });

  await write(configFile, JSON.stringify({ ...config, path: ["src", "missing"] }));
  await commit(configFile);
  await mantis("Core does not omit exclusion limits from the missing-root refusal", args, {
    exit: 2, stdout: "",
    stderr: 'mantis: repetition (change): Path "missing" has no regular files at HEAD (paths: ["src","missing"]; formats: ["typescript"]; ignore and size limits also apply).\n',
  });

  await write(configFile, JSON.stringify({ ...config, path: ["new-src"], format: ["typescript", "tsx"] }));
  await write("new-src/a.ts", fragment);
  await write("new-src/panel.tsx", [
    "export function Panel({ title }: { title: string }) {",
    "  return <section className=\"panel\">",
    "    <h2>{title}</h2>",
    "    <p>Read the notes</p>",
    "  </section>;",
    "}",
  ].join("\n"));
  await commit(configFile, "new-src");
  await mantis("Core does not refuse an absent base path or omit TSX from the summary", args, {
    exit: 0, stdout: "mantis: repetition (change): HEAD: 2 files (tsx, typescript). Merge base: 0 files (no formats). No duplicate growth.\n",
    stderr: "",
  });
}

async function checkScannerFailures(
  { cwd, write, commit, mantis }: FixtureWrites & { readonly cwd: string }, args: readonly string[],
) {
  await write(configFile, JSON.stringify({ ...config, format: ["not-a-jscpd-format"] }));
  await commit(configFile);
  await mantis("Core does not discard the scanner's invalid-format reason or omit HEAD", args, {
    exit: 2, stdout: "",
    stderr: "mantis: repetition (change): jscpd could not scan HEAD. --format: 'not-a-jscpd-format' is not a supported format (run with --list to see supported formats)\n",
  });
  await write(configFile, JSON.stringify(config));
  await commit(configFile);
  await checkBaseFailure({ cwd, write, mantis }, args);
}

async function checkBaseFailure(
  { cwd, write, mantis }: Pick<Awaited<ReturnType<typeof installedConsumer>>, "cwd" | "write" | "mantis">, args: readonly string[],
) {
  const peer = "node_modules/jscpd";
  const runner = join(cwd, peer, "run-jscpd.js");
  const native = join(cwd, peer, "native-run-jscpd.js");
  await rename(runner, native);
  try {
    await write(join(peer, "run-jscpd.js"), `
if (require("node:fs").existsSync("src/b.ts")) {
  require("./native-run-jscpd.js");
} else {
  console.error("Error: source fragment on stderr");
  console.error("Reporter 'json' error: Permission denied (os error 13)");
  console.log("source fragment on stdout");
  process.exit(1);
}
`);
    await mantis("Core names the failed merge base without forwarding source fragments", args, {
      exit: 2, stdout: "",
      stderr: "mantis: repetition (change): jscpd could not scan merge base. Reporter 'json' error: Permission denied (os error 13)\n",
    });
    const configFailure = `
console.error("config file " + process.argv[process.argv.indexOf("--config") + 1] + " line 1: invalid minLines");
process.exit(1);
`;
    await write(join(peer, "run-jscpd.js"), configFailure);
    await mantis("Core does not present scratch config coordinates as committed HEAD coordinates", ["check", "repetition"], {
      exit: 2, stdout: "",
      stderr: "mantis: repetition (tree): jscpd could not scan HEAD. Check .jscpd.json and the installed jscpd binary.\n",
    });
    await write(join(peer, "run-jscpd.js"), `
if (require("node:fs").existsSync("src/b.ts")) {
  require("./native-run-jscpd.js");
} else {
  ${configFailure}
}
`);
    await mantis("Core does not present scratch config coordinates as committed merge-base coordinates", args, {
      exit: 2, stdout: "",
      stderr: "mantis: repetition (change): jscpd could not scan merge base. Check .jscpd.json and the installed jscpd binary.\n",
    });
  } finally {
    await rename(native, runner);
  }
}

async function checkRangeOrdering({ write, commit, mantis }: FixtureWrites, args: readonly string[]) {
  const counter = [
    "export class Counter {",
    "  private value = 0;",
    "  increment(step: number): void {",
    "    this.value += step;",
    "  }",
    "  current(): number { return this.value; }",
    "}",
    "",
  ].join("\n");
  const lines = Array<string>(106).fill("");
  lines.splice(19, 6, ...fragment.trimEnd().split("\n"));
  lines.splice(99, 7, ...counter.trimEnd().split("\n"));
  await write(configFile, JSON.stringify({ ...config, path: ["ordered"] }));
  await write("ordered/a.ts", lines.join("\n"));
  await write("ordered/b.ts", fragment);
  await write("ordered/c.ts", counter);
  await commit(configFile, "ordered");
  const findings = [
    "mantis: repetition [duplicate-growth] ordered/a.ts:20: Repeated lines rose from 0 to 13. Remove the repeated code. Matching ranges: ordered/a.ts:20-25 matches ordered/b.ts:1-6; ordered/a.ts:100-106 matches ordered/c.ts:1-7.",
    "mantis: repetition [duplicate-growth] ordered/b.ts:1: Repeated lines rose from 0 to 6. Remove the repeated code. Matching ranges: ordered/b.ts:1-6 matches ordered/a.ts:20-25.",
    "mantis: repetition [duplicate-growth] ordered/c.ts:1: Repeated lines rose from 0 to 7. Remove the repeated code. Matching ranges: ordered/c.ts:1-7 matches ordered/a.ts:100-106.",
    "",
  ].join("\n");
  await mantis("Tree findings do not place line 100 before line 20", ["check", "repetition"], {
    exit: 1, stderr: "", stdout: `${scanSummary(3)}\n${findings}`,
  });
  await mantis("Change findings do not place line 100 before line 20", args, {
    exit: 1, stderr: "",
    stdout: "mantis: repetition (change): HEAD: 3 files (typescript). Merge base: 0 files (no formats).\n" + findings,
  });
}

async function checkRejectedKeys(
  consumer: FixtureWrites, args: readonly string[],
) {
  for (const key of ["gitignore", "no-gitignore", "skipLocal", "skip-local"]) {
    await consumer.write(configFile, JSON.stringify({ ...config, [key]: true }));
    await consumer.commit(configFile);
    await consumer.mantis(`Core does not hide the rejected ${key} config key`, args, {
      exit: 2, stdout: "",
      stderr: `mantis: repetition (change): Unsupported option "${key}" in ${configFile}. Use jscpd directly for options outside Core's duplicate scan.\n`,
    });
  }
}

async function checkPeerIsolation(
  cwd: string, mantis: Awaited<ReturnType<typeof installedConsumer>>["mantis"], args: readonly string[],
) {
  const peer = join(cwd, "node_modules/jscpd");
  await rename(peer, `${peer}.held`);
  try {
    await mantis("Comments does not load jscpd when the installed peer is unavailable", ["check", "comments"], {
      exit: 0, stdout: "mantis: comments (tree): checked 4 files; no findings\n", stderr: "",
    });
    await mantis("Repetition does not fall back to an unpacked jscpd outside the consumer", args, {
      exit: 2, stdout: "", stderr: "mantis: repetition (change): Install jscpd 5.4 in the same project as Core.\n",
    });
  } finally {
    await rename(`${peer}.held`, peer);
  }
}
