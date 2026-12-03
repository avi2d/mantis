import { equal } from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { browserCase, fixturePage, project } from "./browser-pack-harness";

export async function checkLiveHook(): Promise<void> {
  const config = join(project, "mantis.browser.json");
  const plan = { site: "site", routes: [{ path: "/", file: "live-hook.html" }], hooks: "./hooks.ts" };
  let heading = "Ready";
  const live = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(`<!doctype html><title>Live fixture</title><h1>${heading}</h1>`, {
      headers: { "content-type": "text/html" },
    }),
  });
  try {
    await Bun.write(join(project, "site/live-hook.html"), fixturePage(""));
    await Bun.write(join(project, "live-scenario.ts"), `
import type { Checks } from "@avi2dg/mantis-browser/hooks";

export async function runLiveScenario(page: Parameters<Checks>[0], url: string) {
  await page.goto(url);
  if ((await page.locator("h1").textContent()) !== "Ready") {
    throw new Error("Expected the live heading to be Ready");
  }
}
`);
    await Bun.write(join(project, "hooks.ts"), `
import type { Checks } from "@avi2dg/mantis-browser/hooks";
import { runLiveScenario } from "./live-scenario";

export const checks: Checks = async (page) => {
  const url = process.env.LIVE_URL;
  if (!url) throw new Error("Set LIVE_URL to the live page URL");
  const browser = page.context().browser();
  if (!browser) throw new Error("The live scenario needs a browser");

  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  try {
    await runLiveScenario(await context.newPage(), url);
    return [];
  } finally {
    await context.close();
  }
};
`);
    await Bun.write(config, JSON.stringify(plan));
    const env = { LIVE_URL: live.url.href };
    const passing = await browserCase("passing live scenario exits cleanly instead of refusing the hook", [], 0, "stdout",
      'checked routes: "/"', env);
    equal(passing.stdout, 'mantis-browser: checked routes: "/"\n');

    heading = "Not ready";
    const finding = 'route "/", rule "hook", element "document": Expected the live heading to be Ready';
    const failing = await browserCase("a thrown live assertion reports a finding instead of passing or refusing", [], 1, "stdout", finding, env);
    equal(failing.stdout, `mantis-browser: ${finding}\n`);
  } finally {
    await live.stop(true);
    await rm(config, { force: true });
  }
}
