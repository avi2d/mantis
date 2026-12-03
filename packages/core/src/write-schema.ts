import { dirname, join } from "node:path";
import { editorSchema } from "./config";

const licenses = [`@avi2dg/checks\n\n${await Bun.file(new URL("./LICENSE-CHECKS.txt", import.meta.url)).text()}`];
for (const dependency of ["@babel/parser", "effect"]) {
  const manifest = Bun.resolveSync(`${dependency}/package.json`, import.meta.dir);
  licenses.push(`${dependency}\n\n${await Bun.file(join(dirname(manifest), "LICENSE")).text()}`);
}
await Bun.write(new URL("../dist/THIRD-PARTY-NOTICES.txt", import.meta.url), licenses.join("\n"));
await Bun.write(new URL("../dist/config.schema.json", import.meta.url), JSON.stringify(editorSchema(), null, 2) + "\n");
