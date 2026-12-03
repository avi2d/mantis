import { Schema } from "effect";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { editorSchema } from "./config";
import { renderTemplate, templateNames } from "./templates";

const licenses = [
  `@avi2dg/checks\n\n${await Bun.file(new URL("./LICENSE-CHECKS.txt", import.meta.url)).text()}`,
  await Bun.file(new URL("./LICENSE-ANTI-SLOP.txt", import.meta.url)).text(),
];
const bundle = new URL("../dist/bundle.json", import.meta.url);
const metadata = Schema.decodeUnknownSync(Schema.Struct({ inputs: Schema.Record(Schema.String, Schema.Unknown) }))(
  await Bun.file(bundle).json(),
);
const dependencies = new Map<string, string>();
for (const input of Object.keys(metadata.inputs)) {
  const match = /^(.*\/node_modules\/(?:@[^/]+\/)?([^/]+))\//.exec(resolve(input));
  if (!match) continue;
  const directory = match[1];
  const name = directory.slice(directory.lastIndexOf("/node_modules/") + "/node_modules/".length);
  dependencies.set(directory, name);
}
for (const [directory, name] of [...dependencies].sort((a, b) => a[1].localeCompare(b[1], "en"))) {
  const files = [...new Bun.Glob("{LICENSE,LICENSE.*,license,license.*,COPYING}").scanSync({ cwd: directory, absolute: true })].sort();
  if (files.length === 0) throw new Error(`No license file found for bundled dependency ${name}.`);
  for (const file of files) licenses.push(`${name}\n\n${await Bun.file(file).text()}\n`);
}
await rm(bundle);
for (const name of templateNames) {
  await Bun.write(new URL(`../dist/templates/${name}.md`, import.meta.url), renderTemplate(name));
}
await Bun.write(new URL("../dist/THIRD-PARTY-NOTICES.txt", import.meta.url), licenses.join("\n"));
await Bun.write(new URL("../dist/config.schema.json", import.meta.url), JSON.stringify(editorSchema(), null, 2) + "\n");
