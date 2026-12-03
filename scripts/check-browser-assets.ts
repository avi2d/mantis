import { rm } from "node:fs/promises";
import { join } from "node:path";
import { browserCase, fixturePage, project } from "./browser-pack-harness";

export async function checkAssets(): Promise<void> {
  const config = join(project, "mantis.browser.json");
  const site = join(project, "site");
  const plan = { site: "site", routes: [{ path: "/", file: "assets.html" }] };
  const clean = 'checked routes: "/"';

  await Bun.write(join(site, "style.css"), "main { color: navy; }");
  await Bun.write(join(site, "assets.html"), fixturePage('<link rel="stylesheet" href="/comparison-missing.css">'));
  await Bun.write(config, JSON.stringify(plan));
  await browserCase("a missing stylesheet does not fail without opt-in", [], 0, "stdout", clean);
  await Bun.write(config, JSON.stringify({ ...plan, assets: true }));
  await browserCase("opt-in reports a missing stylesheet instead of passing or refusing", [], 1, "stdout", [
    'route "/", rule "asset-http-error"',
    '/comparison-missing.css": HTTP 404',
    'route "/", rule "asset-request-failed"',
    '/comparison-missing.css": net::ERR_ABORTED',
  ]);
  await Bun.write(config, JSON.stringify({ ...plan, assets: false }));
  await browserCase("assets false does not report a missing stylesheet", [], 0, "stdout", clean);
  const stylesheet = join(site, "comparison-missing.css");
  await Bun.write(stylesheet, "main { color: navy; }");
  await Bun.write(config, JSON.stringify({ ...plan, assets: true }));
  await browserCase("restoring the stylesheet clears the asset findings", [], 0, "stdout", clean);
  await rm(stylesheet);

  for (const assets of ["true", null, {}]) {
    await Bun.write(config, JSON.stringify({ ...plan, assets }));
    await browserCase(`non-boolean assets value ${JSON.stringify(assets)} refuses instead of skipping an empty shard`,
      ["--shard=2/2"], 2, "stderr", "invalid browser plan");
  }
  await rm(config);
}
