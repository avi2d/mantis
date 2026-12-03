import { deepStrictEqual, equal, ok, rejects } from "node:assert/strict";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { browserCase, fixturePage, project } from "./browser-pack-harness";

const config = join(project, "mantis.browser.json");
const routes = [
  { path: "/pixel-clean", file: "pixel-clean.html" },
  { path: "/pixel-changed", file: "pixel-changed.html" },
];
const pixel = { baselines: "pixel", threshold: 0.01 };
const clean = "checked routes: \"/pixel-clean\", \"/pixel-changed\"";
const cleanBaseline = "route-084305adcbe9cee7001dd8f08b2b05bf19d70a4c992209f4e4c5cd28f3704f8e@1280x720.png";
const changedBaseline = "route-d28cc0ab28eb316e1f197190da4f0d825695b8c16ba2a92495d5d12d44061b92@1280x720.png";
const newBaseline = "route-b422e614aab82695cc20716da646beb33924904bce804a4769c5284ddc9c5c92@1280x720.png";

async function platformFiles(): Promise<string[]> {
  return readdir(join(project, "pixel", process.platform));
}

async function checkMissing(): Promise<void> {
  await Bun.write(config, JSON.stringify({ site: "site", routes, pixel }));
  const missing = await browserCase("pages without baselines name the missing files", [], 1, "stdout",
    ["pixel-missing", join("pixel", process.platform)]);
  equal(missing.stdout.trim().split("\n").length, 2);
  await rejects(platformFiles(), { code: "ENOENT" }, "normal check must not create baselines");
}

async function checkUpdate(): Promise<void> {
  await Bun.write(config, JSON.stringify({ site: "site", routes, pixel }));
  const updated = await browserCase("pixel update writes baselines without leaving stale actual or diff images", ["--pixel-update"], 0, "stdout",
    "checked routes:");
  equal(updated.stdout, "mantis-browser: " + clean + "\n");
  deepStrictEqual((await platformFiles()).sort(), [cleanBaseline, changedBaseline]);
}

async function checkClean(): Promise<void> {
  const enabled = await browserCase("pages matching their baselines pass", [], 0, "stdout", clean);
  equal(enabled.stdout, "mantis-browser: " + clean + "\n");
  await Bun.write(config, JSON.stringify({ site: "site", routes }));
  const disabled = await browserCase("plan without a pixel field skips the check", [], 0, "stdout", clean);
  console.log("Pixel timing unsharded: enabled " + enabled.elapsed + " ms, disabled " + disabled.elapsed + " ms, added " + (enabled.elapsed - disabled.elapsed) + " ms");
}

async function checkChanged(): Promise<void> {
  const baseline = Bun.file(join(project, "pixel", process.platform, changedBaseline));
  const before = await baseline.bytes();
  await Bun.write(config, JSON.stringify({ site: "site", routes, pixel }));
  await Bun.write(join(project, "site/pixel-changed.html"),
    fixturePage("<button>Start</button><div style=\"width:400px;height:400px;background:navy\"></div>"));
  const changed = await browserCase("page with a changed block names the route and the viewport", [], 1, "stdout",
    ["route \"/pixel-changed\"", "rule \"pixel\"", "\"1280x720\"", "over threshold 0.01", "share "]);
  equal(changed.stdout.trim().split("\n").length, 1);
  deepStrictEqual(await baseline.bytes(), before, "normal check must not replace a baseline");
  const outputs = await platformFiles();
  ok(outputs.some((file) => file.endsWith(".actual.png")), "changed page writes the actual image\n" + outputs.join("\n"));
  ok(outputs.some((file) => file.endsWith(".diff.png")), "changed page writes the difference image\n" + outputs.join("\n"));
  await Bun.write(config, JSON.stringify({ site: "site", routes }));
  const skipped = await browserCase("plan without a pixel field passes a changed page", [], 0, "stdout", clean);
  console.log("Pixel timing changed: enabled " + changed.elapsed + " ms, disabled " + skipped.elapsed + " ms, added " + (changed.elapsed - skipped.elapsed) + " ms");
}

async function checkCleared(): Promise<void> {
  await Bun.write(join(project, "site/pixel-changed.html"), fixturePage("<button>Start</button>"));
  await Bun.write(config, JSON.stringify({ site: "site", routes, pixel }));
  await browserCase("page matching its baseline again passes and clears the outputs", [], 0, "stdout", clean);
  const cleared = await platformFiles();
  ok(!cleared.some((file) => file.endsWith(".actual.png") || file.endsWith(".diff.png")),
    "passing page clears the actual and difference images\n" + cleared.join("\n"));
}

async function checkNewRoute(): Promise<void> {
  await Bun.write(join(project, "site/pixel-new.html"), fixturePage("<button>Start</button>"));
  await Bun.write(config, JSON.stringify({ site: "site", routes: [{ path: "/pixel-new", file: "pixel-new.html" }], pixel }));
  await browserCase("route without a baseline names the baseline file", [], 1, "stdout",
    ["route \"/pixel-new\"", "rule \"pixel-missing\"", join("pixel", process.platform, newBaseline)]);
  await Bun.write(config, JSON.stringify({ site: "site", routes: [{ path: "/pixel-new", file: "pixel-new.html" }] }));
  await browserCase("pixel update without a pixel field changes nothing", ["--pixel-update"], 0, "stdout",
    "checked routes: \"/pixel-new\"");
  equal(await Bun.file(join(project, "pixel", process.platform, newBaseline)).exists(), false,
    "update without a pixel field must not create a baseline");
}

async function checkResized(): Promise<void> {
  const route = { path: "/pixel-resized", file: "pixel-resized.html" };
  const sizedPage = (width: number, height: number) => fixturePage(
    `<style>html,body{margin:0;min-width:${width}px;min-height:${height}px;background:white}h1{margin:0}</style>`,
  );
  await Bun.write(config, JSON.stringify({
    site: "site", routes: [route], pixel: { ...pixel, threshold: 0.99 },
  }));
  for (const [name, before, after] of [
    ["width growth", [1280, 720], [1680, 720]],
    ["width shrinkage", [1680, 720], [1280, 720]],
    ["height growth", [1280, 720], [1280, 1120]],
    ["height shrinkage", [1280, 1120], [1280, 720]],
    ["width growth with height shrinkage", [1280, 1120], [1680, 720]],
    ["width shrinkage with height growth", [1680, 720], [1280, 1120]],
  ] as const) {
    await Bun.write(join(project, "site", route.file), sizedPage(before[0], before[1]));
    await browserCase(name + " baseline update", ["--pixel-update"], 0, "stdout", 'checked routes: "/pixel-resized"');
    await browserCase(name + " unchanged dimensions pass", [], 0, "stdout", 'checked routes: "/pixel-resized"');
    await Bun.write(join(project, "site", route.file), sizedPage(after[0], after[1]));
    await browserCase(name + " cannot pass as matching white padding", [], 1, "stdout", [
      'route "/pixel-resized", rule "pixel"',
      "size " + after.join("x") + " differs from baseline " + before.join("x"),
    ]);
  }
}

function recordNewOutputs(outputs: readonly string[], outputNames: Set<string>): void {
  equal(outputs.length, 2, "only the changed route's actual and diff images remain");
  for (const suffix of [".actual.png", ".diff.png"]) {
    const output = outputs.find((name) => name.endsWith(suffix));
    ok(output !== undefined, "changed route writes " + suffix);
    ok(!outputNames.has(output), "changed route cannot reuse another route's output: " + output);
    outputNames.add(output);
  }
}

async function checkRouteIsolation(): Promise<void> {
  const pages = [
    { path: "/", file: "pixel-root.html", color: "black" },
    { path: "/index", file: "pixel-index.html", color: "white" },
    { path: "/docs/", file: "pixel-docs.html", color: "black" },
    { path: "/docs/index", file: "pixel-docs-index.html", color: "white" },
  ] as const;
  const distinctRoutes = pages.map(({ path, file }) => ({ path, file }));
  const baselines = "pixel-by-route";
  const directory = join(project, baselines, process.platform);
  const pngs = new Bun.Glob("**/*.png");
  const files = async () => (await Array.fromAsync(pngs.scan(directory))).sort();
  const paint = (file: string, color: "black" | "white") => Bun.write(join(project, "site", file),
    fixturePage(`<div style="width:320px;height:180px;background:${color}"></div>`));
  const checked = "checked routes: " + distinctRoutes.map(({ path }) => JSON.stringify(path)).join(", ");

  await Promise.all(pages.map(({ file, color }) => paint(file, color)));
  await Bun.write(config, JSON.stringify({ site: "site", routes: distinctRoutes, pixel: { ...pixel, baselines } }));
  await browserCase("updating colliding route names checks all four pages", ["--pixel-update"], 0, "stdout", checked);
  await browserCase("unchanged routes cannot read another route's baseline", [], 0, "stdout", checked);
  const baselineNames = await files();
  equal(baselineNames.length, pages.length, "each route has its own baseline");
  const baselineBytes = () => Promise.all(baselineNames.map((name) => Bun.file(join(directory, name)).bytes()));
  const before = await baselineBytes();

  const outputNames = new Set<string>();
  for (const { path, file, color } of pages) {
    await paint(file, color === "black" ? "white" : "black");
    const changed = await browserCase("changing " + path + " cannot fail any other route", [], 1, "stdout", [
      "route " + JSON.stringify(path) + ', rule "pixel"',
      "share 0.062500 over threshold 0.01",
    ]);
    equal(changed.stdout.trim().split("\n").length, 1);
    const outputs = (await files()).filter((name) => !baselineNames.includes(name));
    recordNewOutputs(outputs, outputNames);
    await paint(file, color);
  }

  await browserCase("restored routes pass and clear only their own outputs", [], 0, "stdout", checked);
  deepStrictEqual(await files(), baselineNames);
  deepStrictEqual(await baselineBytes(), before, "normal checks cannot replace any route's baseline");
}

async function checkInvalid(): Promise<void> {
  const shard = ["--shard=2/2"];
  const single = { site: "site", routes: [{ path: "/pixel-clean", file: "pixel-clean.html" }] };
  for (const bad of [false, true, "on", null, [], {}, { extra: true }, { baselines: "", threshold: 0.01 }, { baselines: "pixel" }, { threshold: 0.01 }, { baselines: "pixel", threshold: -1 }, { baselines: "pixel", threshold: 1 }, { baselines: "pixel", threshold: "x" }, { baselines: "/abs", threshold: 0.01 }, { baselines: "../out", threshold: 0.01 }, { baselines: "pixel", threshold: 0.01, viewports: [] }]) {
    await Bun.write(config, JSON.stringify({ ...single, pixel: bad }));
    const { stderr } = await browserCase(
      "malformed pixel plan " + JSON.stringify(bad) + " refuses instead of skipping an empty shard",
      shard, 2, "stderr", "invalid browser plan",
    );
    equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  }
  await rm(config);
}

export async function checkPixel(): Promise<void> {
  await Bun.write(join(project, "site/style.css"), "main{color:navy}");
  await Bun.write(join(project, "site/pixel-clean.html"), fixturePage("<button>Start</button>"));
  await Bun.write(join(project, "site/pixel-changed.html"), fixturePage("<button>Start</button>"));
  await checkMissing();
  await checkUpdate();
  await checkClean();
  await checkChanged();
  await checkCleared();
  await checkChanged();
  await checkUpdate();
  await checkNewRoute();
  await checkResized();
  await checkRouteIsolation();
  await checkInvalid();
}
