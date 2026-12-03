import { equal, ok } from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { browserCase, fixturePage, project } from "./browser-pack-harness";

const plan = {
  site: "site",
  routes: [{ path: "/", file: "assets.html" }],
  viewport: { width: 1440, height: 900 },
};
const clean = 'checked routes: "/"';

export async function checkAssets(): Promise<void> {
  const config = join(project, "mantis.browser.json");
  const site = join(project, "site");

  await Bun.write(join(site, "style.css"), "main { color: navy; }");
  await Bun.write(join(site, "assets.html"), fixturePage('<link rel="stylesheet" href="/comparison-missing.css">'));
  await Bun.write(config, JSON.stringify(plan));
  await browserCase("a missing stylesheet does not fail without opt-in", [], 0, "stdout", clean);
  await Bun.write(config, JSON.stringify({ ...plan, assets: true }));
  const missingFindings = [
    'route "/", rule "asset-http-error"',
    '/comparison-missing.css": HTTP 404',
    'route "/", rule "asset-request-failed"',
    '/comparison-missing.css": net::ERR_ABORTED',
  ];
  await browserCase("opt-in reports a missing stylesheet instead of passing or refusing", [], 1, "stdout", missingFindings);
  await Bun.write(config, JSON.stringify({ ...plan, assets: "strict" }));
  await browserCase("strict assets reports the browser's console error alongside the HTTP error and failed request", [], 1, "stdout", [
    ...missingFindings,
    'rule "asset-console-error", element "document": Failed to load resource: the server responded with a status of 404 (Not Found)',
  ]);
  await Bun.write(config, JSON.stringify({ ...plan, assets: false }));
  await browserCase("assets false does not report a missing stylesheet", [], 0, "stdout", clean);
  const stylesheet = join(site, "comparison-missing.css");
  await Bun.write(stylesheet, "main { color: navy; }");
  await Bun.write(config, JSON.stringify({ ...plan, assets: true }));
  await browserCase("restoring the stylesheet clears the asset findings", [], 0, "stdout", clean);
  await Bun.write(config, JSON.stringify({ ...plan, assets: "strict" }));
  await browserCase("restoring the stylesheet clears strict asset findings too", [], 0, "stdout", clean);
  await rm(stylesheet);

  for (const assets of ["true", null, {}]) {
    await Bun.write(config, JSON.stringify({ ...plan, assets }));
    await browserCase(`invalid assets value ${JSON.stringify(assets)} refuses instead of skipping an empty shard`,
      ["--shard=2/2"], 2, "stderr", "invalid browser plan");
  }
  await checkStrictAssets(config, join(site, "assets.html"));
  await rm(config);
}

async function checkStrictAssets(config: string, pageFile: string): Promise<void> {
  let stylesheetsServed = 0;
  const secondOrigin = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (new URL(request.url).pathname !== "/second-origin.css") return new Response(null, { status: 404 });
      stylesheetsServed += 1;
      return new Response("main { color: navy; }", { headers: { "content-type": "text/css" } });
    },
  });
  try {
    const stylesheet = new URL("/second-origin.css", secondOrigin.url).href;
    const fixtures = [
      {
        name: "strict assets catches a console error emitted during navigation",
        body: '<script>console.error("comparison console error");</script>',
        finding: 'rule "asset-console-error", element "document": comparison console error',
      },
      {
        name: "strict assets reports an uncaught exception as a finding rather than a refusal",
        body: '<script>throw new Error("comparison uncaught error");</script>',
        finding: 'rule "asset-page-error", element "document": Error: comparison uncaught error',
      },
      {
        name: "strict assets reports a thrown non-Error value without an empty name prefix",
        body: '<script>throw "comparison thrown value";</script>',
        finding: 'rule "asset-page-error", element "document": comparison thrown value',
      },
      {
        name: "strict assets rejects a successful stylesheet request to a different port on the same host",
        body: `<link rel="stylesheet" href="${stylesheet}">`,
        finding: `rule "asset-cross-origin-request", element "${stylesheet}": request to another origin`,
      },
    ];
    await Bun.write(config, JSON.stringify({ ...plan, assets: "strict" }));
    await Bun.write(pageFile, fixturePage('<script>console.warn("comparison warning");</script>'));
    await browserCase("strict assets accepts a same-origin stylesheet and a console warning", [], 0, "stdout", clean);

    for (const { name, body, finding } of fixtures) {
      await Bun.write(pageFile, fixturePage(body));
      await Bun.write(config, JSON.stringify({ ...plan, assets: "strict" }));
      const report = `mantis-browser: route "/", ${finding}\n`;
      const { stdout } = await browserCase(name, [], 1, "stdout", finding);
      equal(stdout, report);
      for (const assets of [undefined, true]) {
        await Bun.write(config, JSON.stringify({ ...plan, assets }));
        await browserCase(`assets ${assets ?? "omitted"} does not enable the strict finding: ${finding}`, [], 0, "stdout", clean);
      }
    }
    ok(stylesheetsServed > 0, "the second origin must serve the stylesheet");
  } finally {
    await secondOrigin.stop(true);
  }
}
