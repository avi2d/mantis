import type { FixtureRepo } from "./core-pack-fixtures";

export async function cssSizeFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  const gate = ["check", "css-size"];
  await commit({
    "mantis.core.json": '{"cssSize":{"inputs":["ui/**/*.css"],"maxLines":2}}',
    "ui/page.css": ".one {}\r\n\r\n.two {}",
    "ui/empty.css": "",
    "other.css": "one\ntwo\nthree\nfour\n",
  });
  await check("counts an interior blank line and an unterminated last line", gate, {
    exit: 1, stdout: "mantis: css-size [line-limit] ui/page.css:3: Reduce this file from 3 lines to at most 2.\n", stderr: "",
  });
  await commit({ "ui/page.css": ".one {}\r\n.two {}\r\n" });
  await check("does not count a final CRLF as an extra line or read undeclared CSS", gate, {
    exit: 0, stdout: "mantis: css-size (tree): checked 2 files; no findings\n", stderr: "",
  });
  const base = await git("rev-parse", "HEAD");
  await commit({ "mantis.core.json": '{"cssSize":{"inputs":["ui/**/*.css"],"maxLines":1}}' });
  await check("does not skip unchanged CSS after a limit reduction or report the empty file", [...gate, "--base", base], {
    exit: 1, stdout: "mantis: css-size [line-limit] ui/page.css:2: Reduce this file from 2 lines to at most 1.\n", stderr: "",
  });
  await commit({ "mantis.core.json": '{"cssSize":{"inputs":["missing.css"],"maxLines":2}}' });
  await check("does not use unrelated tracked CSS when a declared input is missing", gate, {
    exit: 2, stdout: "", stderr: 'mantis: css-size (tree): cssSize.inputs pattern "missing.css" matches no tracked CSS file.\n',
  });
}

export async function copyFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  const gate = ["check", "copy"];
  const policy = (words: number) => JSON.stringify({ copy: { inputs: ["text/**/*.md", "text/*.html"], maxSentenceWords: words } });
  await commit({
    "mantis.core.json": policy(4),
    "text/guide.md": "# Guide\n\nOne **two** [three](remote.md) four five.\n\n```text\nThis text is not part of the word count.\n```\n\n"
      + "One two <code>skip these code words</code> three <kbd>Ctrl C</kbd> four five.\n",
    "text/info.html": "<div>One <em>two</em> three four five.</div><script>Do not count the script text.</script>\n",
    "outside.md": "This undeclared file has more than four words.\n",
    "text/table.md": "| Key | Value |\n| --- | --- |\n| Scope | Tree or change |\n| Base | Any Git ref name |\n| Note | One two three four five |\n",
  });
  await check("rejects five visible words at a four-word budget without counting markup or code", gate, {
    exit: 1, stdout: "mantis: copy [sentence-length] text/guide.md:3: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/guide.md:9: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/info.html:1: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/table.md:5: Split the 5-word sentence to fit the 4-word limit.\n", stderr: "",
  });
  await commit({ "mantis.core.json": policy(5) });
  await check("does not reject prose at the declared limit or sum Markdown table cells into one sentence", gate, {
    exit: 0, stdout: "mantis: copy (tree): checked 3 files; no findings\n", stderr: "",
  });
  const base = await git("rev-parse", "HEAD");
  await commit({ "mantis.core.json": policy(4) });
  await check("does not skip unchanged prose when the budget decreases", [...gate, "--base", base], {
    exit: 1, stdout: "mantis: copy [sentence-length] text/guide.md:3: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/guide.md:9: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/info.html:1: Split the 5-word sentence to fit the 4-word limit.\n"
      + "mantis: copy [sentence-length] text/table.md:5: Split the 5-word sentence to fit the 4-word limit.\n", stderr: "",
  });
  await git("rm", "text/info.html");
  await git("commit", "-qm", "Remove the last matched HTML input");
  await check("refuses an unmatched input even when another copy glob still matches", [...gate, "--base", base], {
    exit: 2, stdout: "", stderr: 'mantis: copy (change): copy.inputs pattern "text/*.html" matches no tracked HTML or Markdown file.\n',
  });
}
