import type { FixtureRepo } from "./core-pack-fixtures";

export async function copyFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  const gate = ["check", "copy"];
  const policy = (words: number) => JSON.stringify({ copy: { inputs: ["text/**/*.md", "text/*.html"], maxSentenceWords: words } });
  await commit({
    "mantis.core.json": policy(4),
    "text/guide.md": "# Guide\n\nOne **two** [three](remote.md) four five.\n\n```text\nThis text is not part of the word count.\n```\n",
    "text/info.html": "<div>One <em>two</em> three four five.</div><script>Do not count the script text.</script>\n",
    "outside.md": "This undeclared file has more than four words.\n",
  });
  await check("rejects five visible words at a four-word budget without counting markup or code", gate, {
    exit: 1, stdout: "mantis: copy [sentence-length] text/guide.md:3: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/info.html:1: Split the 5-word sentence to fit the 4-word limit.\n", stderr: "",
  });
  await commit({ "mantis.core.json": policy(5) });
  await check("does not reject prose exactly at the declared limit", gate, {
    exit: 0, stdout: "mantis: copy (tree): checked 2 files; no findings\n", stderr: "",
  });
  const base = await git("rev-parse", "HEAD");
  await commit({ "mantis.core.json": policy(4) });
  await check("does not skip unchanged prose when the budget decreases", [...gate, "--base", base], {
    exit: 1, stdout: "mantis: copy [sentence-length] text/guide.md:3: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/info.html:1: Split the 5-word sentence to fit the 4-word limit.\n", stderr: "",
  });
  await git("rm", "text/info.html");
  await git("commit", "-qm", "Remove the last matched HTML input");
  await check("refuses an unmatched input even when another copy glob still matches", [...gate, "--base", base], {
    exit: 2, stdout: "", stderr: 'mantis: copy (change): copy.inputs pattern "text/*.html" matches no tracked HTML or Markdown file.\n',
  });
}
