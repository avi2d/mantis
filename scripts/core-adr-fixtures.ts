import type { FixtureRepo } from "./core-pack-fixtures";

export async function adrIndexFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  const gate = ["check", "adr-index"];
  const a = "records/10-store.md";
  const b = "records/20-read.md";
  const index = "records/contents.md";
  const first = "- [Store](10-store.md)\n";
  const second = "- [Read](20-read.md)\n";
  await commit({
    "mantis.core.json": '{"adrIndex":{"directory":"records","index":"records/contents.md"}}',
    [a]: "# Store\n",
    [b]: "# Read\n",
    [index]: "# Records\n\n" + second + first,
    "records/nested/note.md": "# Nested note\n",
  });
  await check("rejects a complete index that puts 20 before 10", gate, {
    exit: 1, stdout: "mantis: adr-index [record-order] records/contents.md:4: List records in path order.\n", stderr: "",
  });
  await commit({ [index]: "# Records\n\n" + first + second });
  await check("does not count the index itself or nested notes as records", gate, {
    exit: 0, stdout: "mantis: adr-index (tree): checked 2 records; no findings\n", stderr: "",
  });
  const base = await git("rev-parse", "HEAD");
  await git("rm", b);
  await git("commit", "-qm", "Remove a record");
  await check("rejects a stale entry in an unchanged index after record deletion", [...gate, "--base", base], {
    exit: 1, stdout: 'mantis: adr-index [unexpected-record] records/contents.md:4: Remove the entry for "records/20-read.md".\n', stderr: "",
  });
  await commit({ [index]: "# Records\n\n" + first + first, [b]: "# Read\n" });
  await check("rejects both a duplicate record and an omitted record", gate, {
    exit: 1, stdout: 'mantis: adr-index [missing-record] records/contents.md:1: Add a link to "records/20-read.md".\n'
      + 'mantis: adr-index [duplicate-record] records/contents.md:4: List "records/10-store.md" only once.\n',
    stderr: "",
  });
  await git("rm", index);
  await git("commit", "-qm", "Remove index");
  await check("refuses to check a declared index missing from HEAD", gate, {
    exit: 2, stdout: "", stderr: 'mantis: adr-index (tree): adrIndex.index must name a tracked regular file: "records/contents.md".\n',
  });
}
