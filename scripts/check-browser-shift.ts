import { equal, ok } from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { shiftFixtures } from "./browser-shift-fixtures";
import { browserCase, fixturePage, project } from "./browser-pack-harness";

export async function checkShift(): Promise<void> {
  const config = join(project, "mantis.browser.json");
  await Bun.write(join(project, "site/style.css"), "main{color:navy}");
  for (const { path, name, body, shift, expected } of shiftFixtures) {
    const file = path.slice(1) + ".html";
    await Bun.write(join(project, "site", file), fixturePage(body));
    const plan = { site: "site", routes: [{ path, file }] };
    const clean = "checked routes: " + JSON.stringify(path);
    const reported = expected.exit === 0
      ? clean
      : "route " + JSON.stringify(path) + ", rule " + JSON.stringify(expected.rule) + ", element " + JSON.stringify(expected.element);
    await Bun.write(config, JSON.stringify({ ...plan, shift }));
    const enabled = await browserCase(name, [], expected.exit, "stdout", reported);
    if (expected.exit === 0) equal(enabled.stdout, "mantis-browser: " + reported + "\n");
    else {
      equal(enabled.stdout.trim().split("\n").length, 1);
      ok(enabled.stdout.includes("over budget " + shift), name + ": finding names the threshold\n" + enabled.stdout);
      ok(enabled.stdout.includes("; moved "), name + ": finding names the elements that moved most\n" + enabled.stdout);
    }
    await Bun.write(config, JSON.stringify(plan));
    const disabled = await browserCase("plan without a shift budget skips the check on " + path, [], 0, "stdout", clean);
    console.log("Shift timing " + path + ": enabled " + enabled.elapsed + " ms, disabled " + disabled.elapsed + " ms, added " + (enabled.elapsed - disabled.elapsed) + " ms");
  }

  const shard = ["--shard=2/2"];
  const single = { site: "site", routes: [{ path: "/shift-stable", file: "shift-stable.html" }] };
  for (const shift of [false, true, "on", null, [], {}, { extra: true }, { total: 0.1 }, "big", -1, 0]) {
    await Bun.write(config, JSON.stringify({ ...single, shift }));
    const { stderr } = await browserCase(
      "malformed shift plan " + JSON.stringify(shift) + " refuses instead of skipping an empty shard",
      shard, 2, "stderr", "invalid browser plan",
    );
    equal(stderr, "mantis-browser: invalid browser plan: mantis.browser.json\n");
  }
  await rm(config);
}
