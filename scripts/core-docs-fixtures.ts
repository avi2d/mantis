import type { FixtureRepo } from "./core-pack-fixtures";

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
}
