import type { FixtureRepo } from "./core-pack-fixtures";

export async function suppressionsFixture({ commit, check, git }: FixtureRepo): Promise<void> {
  const gate = ["check", "suppressions"];
  const oxlint = "oxlint-suppressions.json";
  const stylelint = "stylelint-suppressions.json";
  const ox = (count: number) => JSON.stringify({ "fixture.js": { "no-debugger": { count } } });
  const style = (count: number) => JSON.stringify({ "fixture.css": { "color-hex-length": { count } } });
  await commit({ [oxlint]: ox(1), [stylelint]: style(2) });
  const base = await git("rev-parse", "HEAD");
  await commit({ [oxlint]: ox(2), [stylelint]: style(1) });
  await check("rejects growth in one native count even when another falls by the same amount", [...gate, "--base", base], {
    exit: 1, stdout: 'mantis: suppressions [suppression-count] fixture.js: Reduce "no-debugger" in oxlint-suppressions.json from 2 to at most 1.\n',
    stderr: "",
  });
  await check("reports each positive native count in tree scope", gate, {
    exit: 1, stdout: 'mantis: suppressions [suppression-count] fixture.css: Reduce "color-hex-length" in stylelint-suppressions.json from 1 to at most 0.\n'
      + 'mantis: suppressions [suppression-count] fixture.js: Reduce "no-debugger" in oxlint-suppressions.json from 2 to at most 0.\n',
    stderr: "",
  });
  await commit({ [oxlint]: ox(0) });
  await check("does not report retained or lowered counts in change scope", [...gate, "--base", base], {
    exit: 0, stdout: "mantis: suppressions (change): checked 2 native suppression files; no findings\n", stderr: "",
  });
  await commit({ [oxlint]: '{"fixture.js":{"no-debugger":{"count":-1}}}' });
  await check("refuses a negative native count instead of treating it as clean", gate, {
    exit: 2, stdout: "", stderr: "mantis: suppressions (tree): oxlint-suppressions.json at HEAD must contain nonnegative integer counts by file and rule.\n",
  });
  await git("rm", oxlint, stylelint);
  await git("commit", "-qm", "Remove both native suppression files");
  await check("explains that it skipped rather than checking missing files", gate, {
    exit: 0, stdout: "mantis: suppressions (tree): skipped; no tracked native suppression files\n", stderr: "",
  });
}
