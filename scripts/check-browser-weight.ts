import { equal, ok } from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { weightEntrance, weightFixtures, weightPhotoBytes, weightScript } from "./browser-weight-fixtures";
import { browserCase, fixturePage, project } from "./browser-pack-harness";

export async function checkWeight(): Promise<void> {
  const config = join(project, "mantis.browser.json");
  await Bun.write(join(project, "site/style.css"), "main{color:navy}");
  await Bun.write(join(project, "site/weight-big.js"), weightScript);
  await Bun.write(join(project, "site/weight-photo.png"), new Uint8Array(weightPhotoBytes).fill(7));
  for (const { path, name, body, budget, expected } of weightFixtures) {
    const plan = { site: "site", routes: [{ path, file: `${path.slice(1)}.html` }] };
    await Bun.write(join(project, "site", `${path.slice(1)}.html`), fixturePage(body));
    const clean = `checked routes: ${JSON.stringify(path)}`;
    const reported = expected.exit === 0
      ? clean
      : `route ${JSON.stringify(path)}, rule ${JSON.stringify(expected.rule)}, element ${JSON.stringify(expected.element)}`;
    await Bun.write(config, JSON.stringify({ ...plan, weight: budget }));
    const wanted = expected.exit === 0 ? reported : [reported, "bytes over budget"];
    const enabled = await browserCase(name, [], expected.exit, "stdout", wanted);
    if (expected.exit === 0) equal(enabled.stdout, `mantis-browser: ${reported}\n`);
    else {
      equal(enabled.stdout.trim().split("\n").length, 1);
      ok(enabled.stdout.includes("largest"), `${name}: finding names the largest resources\n${enabled.stdout}`);
    }
    await Bun.write(config, JSON.stringify(plan));
    const disabled = await browserCase(`plan without a weight budget skips the check on ${path}`, [], 0, "stdout", clean);
    console.log(`Weight timing ${path}: enabled ${enabled.elapsed} ms, disabled ${disabled.elapsed} ms, added ${enabled.elapsed - disabled.elapsed} ms`);
  }

  await Bun.write(join(project, "site", `${weightEntrance.path.slice(1)}.html`), fixturePage(weightEntrance.body));
  await Bun.write(config, JSON.stringify({
    site: "site",
    routes: [{ path: weightEntrance.path, file: `${weightEntrance.path.slice(1)}.html` }],
    weight: { total: 1000000 },
  }));
  await browserCase("weight budget does not hide a 300 ms entrance transform from the motion check", [], 1, "stdout",
    `route ${JSON.stringify(weightEntrance.path)}, rule "motion", element ${JSON.stringify(weightEntrance.element)}`);

  const shard = ["--shard=2/2"];
  const single = { site: "site", routes: [{ path: "/weight-light", file: "weight-light.html" }] };
  for (const weight of [false, true, "on", null, {}, { extra: true }, { total: "big" }, { total: -1 }, { total: 0 }, { total: 1.5 }, { video: 10 }]) {
    await Bun.write(config, JSON.stringify({ ...single, weight }));
    const { stderr } = await browserCase(
      `malformed weight plan ${JSON.stringify(weight)} refuses instead of skipping an empty shard`,
      shard, 2, "stderr", "invalid browser plan",
    );
    equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  }
  await rm(config);
}
