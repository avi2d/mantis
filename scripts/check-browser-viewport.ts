import { deepStrictEqual } from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { browserCase, fixturePage, project } from "./browser-pack-harness";

const config = join(project, "mantis.browser.json");
const route = { path: "/viewport", file: "viewport.html" };
const page = join(project, "site", route.file);
const plan = { site: "site", routes: [route] };
const viewport = { width: 1440, height: 900 };
const clean = 'checked routes: "/viewport"';

async function checkPageSize() {
  const dimensions = join(project, "viewport.json");
  await Bun.write(join(project, "viewport-hook.ts"), `
export async function checks(page) {
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await Bun.write("viewport.json", JSON.stringify(size));
  return [];
}
`);
  await Bun.write(page, fixturePage(`
    <style>
      #viewport-button { display: none }
      @media (width: 1440px) and (height: 900px) { #viewport-button { display: inline-block } }
    </style>
    <button id="viewport-button"></button>
  `));
  const withHook = { ...plan, hooks: "./viewport-hook.ts" };
  await Bun.write(config, JSON.stringify(withHook));
  await browserCase("omitting the viewport keeps the unnamed button hidden", [], 0, "stdout", clean);
  deepStrictEqual(await Bun.file(dimensions).json(), { width: 1280, height: 720 }, "the page sees the default size");

  await Bun.write(config, JSON.stringify({ ...withHook, viewport }));
  await browserCase("the declared size reveals the unnamed button instead of checking at the default size", [], 1, "stdout",
    'route "/viewport", rule "button-name", element ["#viewport-button"]');
  deepStrictEqual(await Bun.file(dimensions).json(), viewport, "the page sees the declared size");
}

async function checkPixelSize() {
  const baselines = "viewport-pixels";
  const directory = join(baselines, process.platform);
  const baseline = "route-adfcb1fd29a0e5b19d741bc411baf71567cfffa0155c94c6524b90dfa5e1fe48@1440x900.png";
  const actual = "route-adfcb1fd29a0e5b19d741bc411baf71567cfffa0155c94c6524b90dfa5e1fe48@1440x900.actual.png";
  const diff = "route-adfcb1fd29a0e5b19d741bc411baf71567cfffa0155c94c6524b90dfa5e1fe48@1440x900.diff.png";
  await Bun.write(config, JSON.stringify({ ...plan, viewport, pixel: { baselines, threshold: 0 } }));
  await Bun.write(page, fixturePage(""));
  await browserCase("a missing baseline names the declared viewport instead of the default", [], 1, "stdout",
    ['route "/viewport", rule "pixel-missing", element "1440x900"', join(directory, baseline)]);
  await browserCase("pixel update writes a baseline at the declared viewport", ["--pixel-update"], 0, "stdout", clean);
  deepStrictEqual(await readdir(join(project, directory)), [baseline]);
  await browserCase("pixel check reads the baseline at the declared viewport", [], 0, "stdout", clean);

  await Bun.write(page, fixturePage('<div style="width:360px;height:100px;background:black"></div>'));
  await browserCase("pixel differences name the declared viewport instead of the default", [], 1, "stdout",
    ['route "/viewport", rule "pixel", element "1440x900"', join(directory, actual), join(directory, diff)]);
  deepStrictEqual((await readdir(join(project, directory))).sort(), [actual, diff, baseline]);
}

async function checkInvalidSizes() {
  for (const bad of [null, [viewport], { width: 1440 }, { height: 900 }, { width: 0, height: 900 },
    { width: 1440, height: -1 }, { width: 1440.5, height: 900 }, { width: "1440", height: 900 },
    { ...viewport, scale: 1 }, { width: 2 ** 53, height: 900 }]) {
    await Bun.write(config, JSON.stringify({ ...plan, viewport: bad }));
    await browserCase(`invalid viewport ${JSON.stringify(bad)} refuses instead of skipping an empty shard`,
      ["--shard=2/2"], 2, "stderr", "invalid browser plan");
  }
  await Bun.write(config, JSON.stringify({ ...plan, viewports: [viewport] }));
  await browserCase("multiple viewports refuse instead of skipping an empty shard",
    ["--shard=2/2"], 2, "stderr", "invalid browser plan");
}

export async function checkViewport(): Promise<void> {
  await checkPageSize();
  await checkPixelSize();
  await checkInvalidSizes();
}
