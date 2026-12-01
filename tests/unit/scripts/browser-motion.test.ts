import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { checkRoutes } from "../../../packages/browser/src/check";
import { motionFixtures } from "../../../scripts/browser-motion-fixtures";

setDefaultTimeout(30_000);

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(process.cwd(), ".motion-test-"));
  for (const { path, body } of motionFixtures) {
    await Bun.write(join(directory, path.slice(1) + ".html"),
      `<!doctype html><html lang="en"><head><title>Motion</title><style>body { color: #000; background: #fff; } button:focus { outline: 3px solid blue; }</style></head><body><main><h1>Motion</h1>${body}</main></body></html>`);
  }
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function check(path: string, options: {
  readonly keyboardExclusions?: readonly string[];
  readonly contrastExclusions?: readonly string[];
  readonly motionExclusions?: readonly string[];
} = { keyboardExclusions: [], motionExclusions: [] }) {
  const file = join(directory, path.slice(1) + ".html");
  return checkRoutes({ directory, pages: new Map([[path, file]]) }, [{ path, file: path.slice(1) + ".html" }], directory, {
    hookScript: undefined,
    keyboardExclusions: options.keyboardExclusions,
    contrastExclusions: options.contrastExclusions,
    motionExclusions: options.motionExclusions,
  });
}

for (const { path, name, expected } of motionFixtures) {
  test(name, async () => {
    const result = await check(path);
    expect(result.kind).toBe("checked");
    if (result.kind !== "checked") return;
    if (expected.exit === 0) expect(result.findings).toEqual([]);
    else {
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]).toContain(`rule "motion", element "${expected.element}": transform `);
    }
  });
}

test("focused contrast does not hide a middle control's 200ms motion", async () => {
  const result = await check("/motion-focus", { keyboardExclusions: [], contrastExclusions: [], motionExclusions: [] });
  expect(result.kind).toBe("checked");
  if (result.kind === "checked") {
    expect(result.findings).toEqual(['route "/motion-focus", rule "motion", element "#motion-panel": transform 200ms']);
  }
});

test("keyboard off does not sample focus motion", async () => {
  expect(await check("/motion-focus", { motionExclusions: [] })).toEqual({ kind: "checked", findings: [] });
});

test("motion off preserves a clean keyboard walk", async () => {
  expect(await check("/motion-focus", { keyboardExclusions: [] })).toEqual({ kind: "checked", findings: [] });
});

test("motion exclusions suppress load and focus findings", async () => {
  for (const path of ["/motion-spinner", "/motion-focus"]) {
    expect(await check(path, { keyboardExclusions: [], motionExclusions: ["#motion-spinner", "#motion-panel"] }))
      .toEqual({ kind: "checked", findings: [] });
  }
});

test("invalid motion and contrast selectors refuse instead of ignoring exclusions", async () => {
  for (const options of [{ motionExclusions: ["["] }, { contrastExclusions: ["["] }]) {
    expect(await check("/motion-clean", options)).toEqual({ kind: "invalid-plan" });
  }
});
