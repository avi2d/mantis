import type { FixtureRepo } from "./core-pack-fixtures";

export async function templatesFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  const gate = ["check", "docs"];
  const incomplete = "# Store configs\n\n## Status\n\nAccepted.\n\n## Context\n\nBuilds need a default.\n";
  const config = (path: string) => JSON.stringify({ docs: { templates: [{ path, template: "adr" }] } });
  await commit({ "decision.md": incomplete, "notes.md": "No outline required.\n" });
  const base = await git("rev-parse", "HEAD");
  await commit({ "mantis.core.json": config("decision.md") });
  await check("rejects an unchanged record missing Decision when a template assignment is added", [...gate, "--base", base], {
    exit: 1, stdout: 'mantis: docs [template-outline] decision.md:1: Add the "Decision" section required by the adr template.\n', stderr: "",
  });
  await commit({ "decision.md": incomplete + "\n## Decision\n\nUse a tracked config.\n" });
  await check("does not impose a template on unassigned notes", gate, {
    exit: 0, stdout: "mantis: docs (tree): checked 2 Markdown files; no findings\n", stderr: "",
  });
  const beforeDelete = await git("rev-parse", "HEAD");
  await git("rm", "decision.md");
  await git("commit", "-qm", "Remove the declared document");
  await check("refuses a missing assigned document instead of skipping it", [...gate, "--base", beforeDelete], {
    exit: 2, stdout: "", stderr: 'mantis: docs (change): docs.templates must name a tracked Markdown file: "decision.md".\n',
  });
  await check("does not require assigned docs when only comments runs", ["check", "comments"], {
    exit: 0, stdout: "mantis: comments (tree): skipped; no tracked JavaScript or TypeScript files\n", stderr: "",
  });
  await commit({ "mantis.core.json": '{"docs":{"templates":[{"path":"notes.md","template":"adr"},{"path":"notes.md","template":"reference"}]}}' });
  await check("refuses two different template assignments for one path", gate, {
    exit: 2, stdout: "", stderr: 'mantis: mantis.core.json has an invalid value at "docs.templates". See the Core config schema.\n',
  });
}

export async function docsFixture({ commit, check, git, write }: FixtureRepo): Promise<void> {
  await commit({
    "guide.md": "# Guide\n\n[Open][manual]\n\n[manual]: manual.md#install-now\n",
    "manual.md": "# Manual\n\n## Install Now\n",
  });
  const base = await git("rev-parse", "HEAD");
  await git("rm", "--cached", "manual.md");
  await git("commit", "-qm", "Remove a linked target");
  await check("rejects a deleted target even when its source and checkout copy are unchanged", ["check", "docs", "--base", base], {
    exit: 1, stdout: 'mantis: docs [broken-link] guide.md:3: Resolve the local link "manual.md#install-now" at HEAD.\n', stderr: "",
  });
  await commit({
    "manual.md": "# Manual\n\n## Install Now\n\n## Install Now\n",
    "guide.md": "# Guide\n\n[Second](manual.md#install-now-1)\n\n`[sample](missing.md)`\n\n![Diagram](diagram.svg)\n",
    "diagram.svg": "<svg/>\n",
  });
  const clean = { exit: 0, stdout: "mantis: docs (tree): checked 2 Markdown files; no findings\n", stderr: "" };
  await check("does not require undeclared pages or flag code spans and valid duplicate heading anchors", ["check", "docs"], clean);
  const beforeAnchorEdit = await git("rev-parse", "HEAD");
  await commit({ "manual.md": "# Manual\n\n## Install Now\n\n## Start Here\n" });
  const missingAnchor = { exit: 1, stdout: 'mantis: docs [broken-link] guide.md:3: Resolve the local link "manual.md#install-now-1" at HEAD.\n', stderr: "" };
  await check("rejects a removed heading anchor from an unchanged source", ["check", "docs", "--base", beforeAnchorEdit], missingAnchor);
  const beforeUnrelatedEdit = await git("rev-parse", "HEAD");
  await commit({ "guide.md": "# Guide\n\n[Second](manual.md#install-now-1)\n\nNew paragraph.\n" });
  await write("manual.md", "# Manual\n\n## Install Now\n\n## Install Now\n");
  await check("does not count a pre-existing broken link after an unrelated source edit", ["check", "docs", "--base", beforeUnrelatedEdit], {
    exit: 0, stdout: "mantis: docs (change): compared 2 Markdown files; no findings\n", stderr: "",
  });
  await check("does not use a dirty heading to repair a committed link", ["check", "docs"], missingAnchor);
  await write("symlink-target.txt", "manual.md");
  const symlinkBlob = await git("hash-object", "-w", "symlink-target.txt");
  await git("update-index", "--add", "--cacheinfo", `120000,${symlinkBlob},alias.md`);
  await git("update-index", "--add", "--cacheinfo", `160000,${await git("rev-parse", "HEAD")},vendor/lib`);
  await commit({
    "guide.md": "# Guide\n\n[Library](vendor/lib)\n\n[Alias](alias.md)\n\n[Library readme](vendor/lib#readme)\n\n"
      + "[Alias section](alias.md#install-now)\n\n[Inside library](vendor/lib/README.md)\n",
  });
  await check("does not reject a path-only link to a submodule or symlink or resolve a fragment through either", ["check", "docs"], {
    exit: 1,
    stdout: 'mantis: docs [broken-link] guide.md:7: Resolve the local link "vendor/lib#readme" at HEAD.\n'
      + 'mantis: docs [broken-link] guide.md:9: Resolve the local link "alias.md#install-now" at HEAD.\n'
      + 'mantis: docs [broken-link] guide.md:11: Resolve the local link "vendor/lib/README.md" at HEAD.\n',
    stderr: "",
  });
}
