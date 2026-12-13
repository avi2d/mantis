import { expect, test } from "bun:test";
import { readBlobBytes } from "../src/git/objects";
import { committedTrees } from "../src/git/snapshot";
import { repository } from "./repository";

test("a full comparison keeps unchanged files, both rename paths and the original binary bytes", () => {
  using repo = repository();
  const bytes = new Uint8Array([0, 255, 13, 10, 0]);
  repo.write("data.bin", bytes);
  repo.write("before.ts", "const value = 2;");
  const base = repo.commit();
  repo.git("mv", "before.ts", "after.ts");
  repo.commit();
  repo.write("data.bin", "not the committed content");
  const trees = committedTrees(repo.root, { kind: "change", base });
  if (trees.kind !== "change") throw new Error("Missing comparison");
  expect(trees.renamedFrom.get("after.ts")).toBe("before.ts");
  expect(trees.before.get("before.ts")).toEqual(trees.head.get("after.ts"));
  const file = trees.head.get("data.bin");
  if (!file) throw new Error("Missing unchanged file");
  expect(trees.before.get("data.bin")).toEqual(file);
  const content = readBlobBytes(repo.root, new Set([file.id])).get(file.id);
  expect(content && [...content]).toEqual([...bytes]);
});
