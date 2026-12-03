import type { FixtureRepo } from "./core-pack-fixtures";

export async function standardsFixture({ commit, check }: FixtureRepo): Promise<void> {
  const comments = "mantis: comments [suppression] source.ts:1: Fix what the tool reports or stop running it on this file.\n";
  const docs = 'mantis: docs [broken-link] guide.md:1: Resolve the local link "missing.md" at HEAD.\n';
  await commit({
    "mantis.core.json": '{"lint":{"profile":"standards"},"copy":{"inputs":["missing.html"],"maxSentenceWords":1}}',
    "source.ts": "// @ts-ignore\n",
    "guide.md": "[Missing](missing.md)\n",
  });
  await check("rejects both a banned comment and a broken link without enrolling copy", ["lint"], {
    exit: 1, stdout: comments + docs, stderr: "",
  });
  await check("does not apply standards when one gate is requested", ["check", "docs"], {
    exit: 1, stdout: docs, stderr: "",
  });
  await commit({
    "mantis.core.json": '{"lint":{"profile":"standards","gates":["docs","css-size","comments"]}}',
  });
  await check("runs each enrolled gate once and preserves findings when an added gate refuses", ["lint"], {
    exit: 2, stdout: comments + docs,
    stderr: "mantis: css-size (tree): Declare cssSize.inputs and cssSize.maxLines in mantis.core.json.\n"
      + "mantis: lint did not finish checking.\n",
  });
}
