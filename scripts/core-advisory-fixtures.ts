import { deepEqual, equal } from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { advisoryFindings, readOsvReport } from "../packages/core/src/advisory-report";
import type { FixtureRepo } from "./core-pack-fixtures";

type RepoFactory = (env?: Readonly<Record<string, string>>) => Promise<FixtureRepo>;
const advisories = ["check", "advisories"] as const;
const id = "GHSA-whgm-jr23-g3j9";
const name = "ansi-html";
const expiry = "2030-01-15";
const acknowledgement = { package: name, id, expiresOn: expiry, reason: "The fixture does not use the affected operation." };
const finding = {
  path: "bun.lock", rule: "advisory", fix: "Update ansi-html to resolve GHSA-whgm-jr23-g3j9.",
};
const expired = {
  path: "bun.lock", rule: "expired-acknowledgement",
  fix: "Update ansi-html to resolve GHSA-whgm-jr23-g3j9, or review the acknowledgement that expired on 2030-01-15.",
};

function fixedReportAndClock(): void {
  const path = "/fixture/bun.lock";
  const report = JSON.stringify({ results: [{
    source: { path, type: "lockfile" },
    packages: ["0.0.6", "0.0.7"].map((version) => ({
      package: { name, version, ecosystem: "npm" },
      vulnerabilities: [{ id }],
      groups: [{ ids: [id] }],
    })),
  }] });
  const observed = readOsvReport(report, path);
  const tree = { kind: "tree" } as const;
  const acknowledgements = { before: [], after: [acknowledgement] };
  deepEqual(advisoryFindings(observed, tree, { before: [], after: [] }, expiry), [finding],
    "does not report the same package and advisory ID twice for two affected versions");
  deepEqual(advisoryFindings(observed, tree, acknowledgements, expiry), [],
    "does not expire an acknowledgement at the start of its last UTC day");
  deepEqual(advisoryFindings(observed, tree, acknowledgements, "2030-01-16"), [expired],
    "does not hide an advisory after its acknowledgement expires");
  deepEqual(advisoryFindings(observed, { kind: "change", previous: observed }, { before: [acknowledgement], after: [] }, expiry),
    [finding], "does not lose an inherited advisory when its acknowledgement is removed");
  console.log("Fixed OSV report and UTC dates: duplicate, inclusive expiry, expired, and removed acknowledgement cases passed");
}

function stubLock(version: "0.0.6" | "0.0.7" | "0.0.8"): string {
  return JSON.stringify({
    lockfileVersion: 2,
    configVersion: 1,
    workspaces: { "": { name: "fixture", dependencies: { [name]: version } } },
    packages: { [name]: [`${name}@${version}`, "", {}] },
  });
}

async function pinnedDatabase(scratch: string, repoFor: RepoFactory): Promise<string> {
  const db = join(scratch, "advisory-db");
  const npm = join(db, "osv-scalibr", "npm");
  await mkdir(npm, { recursive: true });
  const repo = await repoFor();
  const record = {
    id,
    modified: "2024-02-16T08:18:37Z",
    affected: [{
      package: { name, ecosystem: "npm" },
      ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "0.0.8" }] }],
    }],
  };
  await repo.commit({ [`${id}.json`]: JSON.stringify(record) });
  await repo.git("archive", "--format=zip", `--output=${join(npm, "all.zip")}`, "HEAD");
  return db;
}

const checkFinding = {
  exit: 1, stdout: "mantis: advisories [advisory] bun.lock: Update ansi-html to resolve GHSA-whgm-jr23-g3j9.\n", stderr: "",
};
const pass = (scope: "tree" | "change") => ({
  exit: 0, stdout: `mantis: advisories (${scope}): checked bun.lock; no unacknowledged advisories in scope\n`, stderr: "",
});
const refuse = (message: string) => ({ exit: 2, stdout: "", stderr: `mantis: ${message}\n` });

async function checkPackedPolicy({ check, commit, git }: FixtureRepo): Promise<void> {
  await commit({ "bun.lock": stubLock("0.0.7") });
  const affected = await git("rev-parse", "HEAD");
  await commit({ "bun.lock": stubLock("0.0.6") });
  await check("does not call an inherited package and advisory pair new when only its version changes",
    [...advisories, "--base", affected], pass("change"));
  await commit({ "mantis.core.json": JSON.stringify({ advisories: {
    acknowledgements: [{ ...acknowledgement, expiresOn: "9999-12-31" }],
  } }) });
  const acknowledged = await git("rev-parse", "HEAD");
  await check("does not report an advisory with a valid acknowledgement", advisories, pass("tree"));
  await commit({ "mantis.core.json": "{}" });
  await check("does not skip an acknowledgement removal when bun.lock is unchanged",
    [...advisories, "--base", acknowledged], checkFinding);
  const unchanged = await git("rev-parse", "HEAD");
  await commit({ "note.txt": "Unrelated change\n" });
  await check("does not scan unchanged inputs", [...advisories, "--base", unchanged], {
    exit: 0, stdout: "mantis: advisories (change): bun.lock and acknowledgement policy did not change\n", stderr: "",
  });
  const invalid = [
    ["does not accept impossible calendar dates", [{ ...acknowledgement, expiresOn: "2030-02-30" }],
      "advisories.acknowledgements.0.expiresOn"],
    ["does not accept two acknowledgements for one pair", [acknowledgement, { ...acknowledgement, reason: "A second reason" }],
      "advisories.acknowledgements"],
  ] as const;
  for (const [label, acknowledgements, key] of invalid) {
    await commit({ "mantis.core.json": JSON.stringify({ advisories: { acknowledgements } }) });
    await check(label, advisories, refuse(`mantis.core.json has an invalid value at "${key}". See the Core config schema.`));
  }
}

export async function advisoryFixture(scratch: string, repoFor: RepoFactory): Promise<void> {
  fixedReportAndClock();
  const database = await pinnedDatabase(scratch, repoFor);
  const env = { XDG_CACHE_HOME: join(scratch, "osv-cache"), OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: database };
  const repo = await repoFor(env);
  await repo.commit({ "README.md": "A clean repo with no lockfile.\n" });
  await repo.check("does not pass a selected gate without a tracked Bun lockfile", advisories,
    refuse("advisories (tree): A tracked regular bun.lock at HEAD is required."));
  await repo.commit({ "bun.lock": stubLock("0.0.8") });
  const base = await repo.git("rev-parse", "HEAD");
  await repo.check("cold scanner does not report the first fixed version in the pinned database", advisories, pass("tree"));
  await repo.commit({ "bun.lock": stubLock("0.0.7") });
  await repo.write("bun.lock", stubLock("0.0.8"));
  await repo.check("does not read an uncommitted fix or defer an introduced advisory", [...advisories, "--base", base], checkFinding);

  const offline = { HTTPS_PROXY: "http://127.0.0.1:1", NO_PROXY: "" };
  const warm = await repoFor({ ...env, ...offline });
  await checkPackedPolicy(warm);
  const unavailable = await repoFor({ ...env, ...offline, OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: join(scratch, "no-database") });
  await unavailable.commit({ "bun.lock": stubLock("0.0.7") });
  await unavailable.check("does not call a scan clean or print diagnostics when the advisory database is unavailable",
    advisories, refuse("advisories (tree): OSV-Scanner could not scan bun.lock. Check the lockfile and OSV database access."));
  equal(await unavailable.git("status", "--porcelain"), "", "scanner failure leaves the checkout and index alone");

  const coreDatabase = { ...env, OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY: "" };
  const databaseHostOnly = await repoFor({ ...coreDatabase, ...offline, NO_PROXY: "osv-vulnerabilities.storage.googleapis.com" });
  await databaseHostOnly.commit({ "bun.lock": stubLock("0.0.7") });
  await databaseHostOnly.check("does not send bun.lock packages to the OSV service when Core downloads the advisory database",
    advisories, checkFinding);
  const noDatabaseHost = await repoFor({ ...coreDatabase, ...offline });
  await noDatabaseHost.commit({ "bun.lock": stubLock("0.0.7") });
  await noDatabaseHost.check("does not scan with an unverified cached database when the database download is unreachable",
    advisories, refuse("advisories (tree): OSV-Scanner could not scan bun.lock. Check the lockfile and OSV database access."));
}
