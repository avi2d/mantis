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
    'route "/", rule "asset-console-error"',
  ]);
  await Bun.write(config, JSON.stringify({ ...plan, assets: false }));
  await browserCase("assets false does not report a missing stylesheet", [], 0, "stdout", clean);
  const stylesheet = join(site, "comparison-missing.css");
  await Bun.write(stylesheet, "main { color: navy; }");
  await Bun.write(config, JSON.stringify({ ...plan, assets: true }));
  await browserCase("restoring the stylesheet clears the asset findings", [], 0, "stdout", clean);
  await rm(stylesheet);

  const external = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("/* fixture */", { headers: { "content-type": "text/css" } }),
  });
  try {
    const externalSheet = new URL("/external.css", external.url).href;
    await Bun.write(join(site, "assets.html"), fixturePage(`
      <link rel="stylesheet" href="${externalSheet}">
      <script>console.error("asset fixture logged an error"); throw new Error("asset fixture threw");</script>
    `));
    await browserCase("opt-in reports a successful cross-origin request and both kinds of script errors", [], 1, "stdout", [
      `route "/", rule "asset-cross-origin", element "${externalSheet}"`,
      'route "/", rule "asset-console-error"',
      "asset fixture logged an error",
      'route "/", rule "asset-page-error"',
      "asset fixture threw",
    ]);
  } finally {
    await external.stop(true);
  }

  await Bun.write(join(site, "assets.html"), fixturePage('<script>console.warn("fixture warning");</script>'));
  await browserCase("opt-in does not report a console warning as an error", [], 0, "stdout", clean);
  for (const assets of ["true", null, {}]) {
    await Bun.write(config, JSON.stringify({ ...plan, assets }));
    await browserCase(`non-boolean assets value ${JSON.stringify(assets)} refuses instead of skipping an empty shard`,
      ["--shard=2/2"], 2, "stderr", "invalid browser plan");
  }
  await rm(config);
}
