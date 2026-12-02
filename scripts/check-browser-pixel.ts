import { equal, ok } from "node:assert/strict";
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

async function platformFiles(): Promise<string[]> {
  return readdir(join(project, "pixel", process.platform));
}

async function checkMissing(): Promise<void> {
  await Bun.write(config, JSON.stringify({ site: "site", routes, pixel }));
  const missing = await browserCase("pages without baselines name the missing files", [], 1, "stdout",
    ["pixel-missing", join("pixel", process.platform)]);
  equal(missing.stdout.trim().split("\n").length, 2);
}

async function checkUpdate(): Promise<void> {
  const updated = await browserCase("pixel update writes the current platform baselines", ["--pixel-update"], 0, "stdout",
    "checked routes:");
  equal(updated.stdout, "mantis-browser: " + clean + "\n");
  const baselines = (await platformFiles()).filter((file) => file.endsWith(".png") && !file.includes(".actual") && !file.includes(".diff"));
  equal(baselines.length, 2);
}

async function checkClean(): Promise<void> {
  const enabled = await browserCase("pages matching their baselines pass", [], 0, "stdout", clean);
  equal(enabled.stdout, "mantis-browser: " + clean + "\n");
  await Bun.write(config, JSON.stringify({ site: "site", routes }));
  const disabled = await browserCase("plan without a pixel field skips the check", [], 0, "stdout", clean);
  console.log("Pixel timing unsharded: enabled " + enabled.elapsed + " ms, disabled " + disabled.elapsed + " ms, added " + (enabled.elapsed - disabled.elapsed) + " ms");
}

async function checkChanged(): Promise<void> {
  await Bun.write(config, JSON.stringify({ site: "site", routes, pixel }));
  await Bun.write(join(project, "site/pixel-changed.html"),
    fixturePage("<button>Start</button><div style=\"width:400px;height:400px;background:navy\"></div>"));
  const changed = await browserCase("page with a changed block names the route and the viewport", [], 1, "stdout",
    ["route \"/pixel-changed\"", "rule \"pixel\"", "\"1280x720\"", "over threshold 0.01", "share "]);
  equal(changed.stdout.trim().split("\n").length, 1);
  const outputs = await platformFiles();
  ok(outputs.some((file) => file.endsWith(".actual.png")), "changed page writes the actual image\n" + outputs.join("\n"));
  ok(outputs.some((file) => file.endsWith(".diff.png")), "changed page writes the difference image\n" + outputs.join("\n"));
  await Bun.write(config, JSON.stringify({ site: "site", routes }));
  const skipped = await browserCase("plan without a pixel field passes a changed page", [], 0, "stdout", clean);
  console.log("Pixel timing changed: enabled " + changed.elapsed + " ms, disabled " + skipped.elapsed + " ms, added " + (changed.elapsed - skipped.elapsed) + " ms");
  await Bun.write(join(project, "site/pixel-changed.html"), fixturePage("<button>Start</button>"));
}

async function checkCleared(): Promise<void> {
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
    ["route \"/pixel-new\"", "rule \"pixel-missing\"", join("pixel", process.platform, "pixel-new@1280x720.png")]);
  await Bun.write(config, JSON.stringify({ site: "site", routes: [{ path: "/pixel-new", file: "pixel-new.html" }] }));
  await browserCase("pixel update without a pixel field changes nothing", ["--pixel-update"], 0, "stdout",
    "checked routes: \"/pixel-new\"");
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
  await checkNewRoute();
  await checkInvalid();
}
