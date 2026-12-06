---
kind: reference
---
# Browser pilot acceptance criteria

The Browser pilot checks built sites with the installed Browser tarball.

## Scaffold

- The Browser tarball installs in a clean consumer outside the workspace.
- Browser is the only direct dependency in the pack consumer.
- Browser's dependency tree includes Playwright and axe-core, with no other Mantis package or Checks.
- The bin, root import, and `/hooks` import resolve inside the installed copy.
- The [Checks browser record](checks-browser-contract.md) can be reproduced from the published Checks tarball.
- The workspace passes its CI checks with no change to Checks or its consumers.

## Adapter comparison

`bun run check:browser-adapters` installs the published Checks tarball and the locally packed Browser tarball in separate scratch consumers.
The commands read the same Git history, site files, and hook script.
Both commands run under the same Bun executable.
For each fixture, the comparison prints JSON containing both exit codes, standard output, standard error, and elapsed milliseconds.
The `differences` fields identify unequal exit codes and output streams, plus the Mantis-minus-Checks elapsed time.
Differences do not fail the comparison.
Setup or command-launch failures still fail the run.
The comparison is not part of `bun run build`.

The fixtures cover docs-only changes, missing plans, empty shards with and without missing pages, and a hook with no callable checks export.

Checks needs a pull request event for the docs-only skip.
`mantis-browser check` takes the base ref through `--base` and compares the merge base with `HEAD`.
The skip applies when the diff is nonempty and every changed file is Markdown at the root or under `docs/`.
The `.md` extension is case-insensitive, but the `docs/` directory name is case-sensitive.
If Git cannot read the diff or reports more than one merge base, Browser reads the plan instead of skipping.

## Browser command

`mantis-browser install` downloads the Chromium headless shell through Playwright.
Installing the tarball with npm does not download a browser.
The host must have the system libraries Chromium needs.

`mantis-browser check` runs from the consumer's repository root.
It reads `mantis.browser.json` unless the Git scope allows a skip.
Each entry in `routes` pairs a distinct URL `path` with its built HTML `file`, relative to `site`.
The command serves the declared file at that path without inferring a file from the URL or contacting a deployment.
It serves assets from `site` on the same loopback server and does not build the site.
This example pairs `/` with `dist/landing.html`:

```json
{ "site": "dist", "routes": [{ "path": "/", "file": "landing.html" }] }
```

The command checks all routes unless `--shard` selects a subset.
Shards take turns receiving routes in plan order.
For example, with two shards, `--shard=2/2` checks the second, fourth, and sixth routes.
An empty shard checks that the declared files exist, but does not start Chromium or load hooks.

### Viewport

Browser opens every selected route at 1280 by 720 CSS pixels by default.
Set the optional `viewport` field to use a different size for all selected routes:

```json
{ "viewport": { "width": 1440, "height": 900 } }
```

Both dimensions must be positive safe integers.
Browser accepts one size per plan and rejects invalid viewport settings with the same error as other invalid plan fields.

### Keyboard

After axe-core and any repository hook, the keyboard check presses Tab on the same page.
The check stops when focus wraps, stays on one element for ten consecutive presses, or reaches the Tab budget.
The check sets the Tab budget from the number of candidate controls, with room for native controls with internal Tab stops.
Tab presses inside frames and open shadow roots use a separate budget of 1,000 presses.
If the budget runs out, the check does not report unvisited controls as unreachable.
It checks the main document, not the contents of frames or shadow roots.
A frame element or a shadow host counts as reached when Tab focus enters its content.
After finishing finite animations, the check compares computed styles with and without focus.
On the focused element, it compares the outline, box shadow, border, background color, text color, and text decoration line.
On rendered `::before` and `::after` pseudo-elements, it compares the outline, box shadow, and border.
It does not check focus cues on a different element or confirm what is visible in a screenshot.

| Rule | Finding |
| --- | --- |
| `keyboard-unreachable` | Tab did not reach a visible, enabled link, button, form control, `details` summary, or element with a nonnegative `tabindex` during the scan. One Tab stop counts for a native radio group or a composite widget with inactive `tabindex="-1"` items. |
| `keyboard-no-focus-indicator` | None of the styles checked shows a change that marks focus. |
| `keyboard-trap` | Ten consecutive Tab presses left focus on the same element. |

Composite widgets are elements with role `tablist`, `toolbar`, `menu`, `menubar`, `listbox`, `radiogroup`, `grid`, `tree`, or `treegrid`.
An inactive item is exempt only if Tab reaches another item in that same widget.

If `keyboard` is absent, the check runs on every selected route.
Set `"keyboard": false` to turn off only the keyboard check.
To suppress findings on elements that match one or more CSS selectors when the scan begins, set `keyboard.exclude`:

```json
{ "keyboard": { "exclude": ["#editor", ".widget button"] } }
```

Excluded elements stay in the Tab order.
If an excluded element keeps focus, the scan stops without checking later controls.
Browser rejects invalid keyboard settings with the same error as other invalid plan fields.
Chromium checks CSS selector syntax when it opens a selected route.

### Contrast

The contrast check decides text that axe-core leaves undecided.
Axe-core reports plain text on a flat background as a violation.
It leaves text over a background image, a gradient, a rendered pseudo-element, or a covering element as incomplete.
The check screenshots the element box on the same page and samples the rendered background pixels behind the glyphs.
It compares the median background color with the computed text color through the WCAG 2 contrast ratio.
Normal text fails below 4.5 to 1.
Large text fails below 3 to 1.
Large means 24 pixels or larger, or bold text at 18.66 pixels or larger.
A case the check cannot decide is reported as undecided.
Undecided exits 1 like any other finding.
The check also measures text in the focused state of each element the keyboard check reaches.
The focused measurement uses the same Tab walk instead of a second one, and it runs only when the keyboard check runs.

| Rule | Finding |
| --- | --- |
| `contrast` | Rendered text contrast sits below its threshold, and the report names the ratio and the threshold, as in `contrast 3.54:1 below 4.50:1`. |
| `contrast-undecided` | The check could not decide the text from the rendered page. |

If `contrast` is absent, the check runs on every selected route.
Set `"contrast": false` to turn off only the contrast check.
To suppress findings on elements that match one or more CSS selectors, set `contrast.exclude`:

```json
{ "contrast": { "exclude": ["#hero", ".badge"] } }
```

Excluded elements are skipped in both the resting and the focused measurement.
Browser rejects invalid contrast settings with the same error as other invalid plan fields.
Chromium checks CSS selector syntax when it opens a selected route.

### Motion

The motion check runs on the same page after load and during the keyboard walk.
Chromium opens each route with the reduced motion preference set to reduce.
After load, the check reads running animations and transitions through `document.getAnimations()`.
After each Tab press, it reads the focused element's animations before focus-indicator measurement can finish finite animations.
The walk supplies the focus changes and the check performs no second Tab pass.
With `"keyboard": false`, focus motion is not checked.
A finding is an animation or transition that still moves content under reduce.
Motion covers transform, translate, rotate, scale, offset, and box position and size.
Box position and size covers left, right, top, bottom, inset, width, height, and min and max width and height.
The check reports motion when active duration exceeds 50 milliseconds or when repetition never ends.
Opacity and colour changes never fail.
Each finding names the route, the element, the animated property, and the duration.
The duration reads as milliseconds or as infinite.
The check cannot see autoplaying video with no reduce handling.
The check cannot see scroll driven animation.
The check cannot see script animation that never appears in getAnimations.
If motion is absent, the check runs on every selected route.
Set motion to false to turn off only the motion check.
To suppress findings on elements that match one or more CSS selectors, set motion exclude.
```json
{ "motion": { "exclude": ["#spinner", ".slide"] } }
```
Excluded elements are skipped in the load read and each focus read.
Browser rejects invalid motion settings with the same error as other invalid plan fields.
Chromium checks CSS selector syntax when it opens a selected route.

### Assets

Set `"assets": true` to check failed requests and HTTP errors during each route's initial load.
Set `"assets": "strict"` to also check console errors, uncaught exceptions, and requests to another origin.

```json
{ "assets": "strict" }
```

The check is off if `assets` is absent or false.
Browser rejects any value other than true, false, or `"strict"` as an invalid plan.
Browser starts listening before navigation and stops 500 milliseconds after load.
Failed requests and HTTP errors that arrive after this settle point are not reported, so a late failing request can pass the asset check.
[`watchAssets`](../packages/browser/src/assets.ts) adds the listeners and returns the function that waits out the settle and removes them.
[`checkPage`](../packages/browser/src/check.ts) calls `watchAssets` before navigation and the returned function after it.
The check does not include events from hooks or the keyboard walk.
In strict mode, Browser compares each request's scheme, host, and port with the site origin.
A request to another origin fails even if it succeeds.
URLs without an origin, such as `data:` URLs, do not count as requests to another origin.

| Rule | Finding |
| --- | --- |
| `asset-request-failed` | A request failed to load. The finding names the URL and the browser error. |
| `asset-http-error` | A response returned HTTP 400 or higher. The finding names the URL and status. |
| `asset-console-error` | In strict mode, the page logged a console error. The finding includes the console message. |
| `asset-page-error` | In strict mode, an uncaught exception occurred. The finding includes the error message, with its name when it has one. |
| `asset-cross-origin-request` | In strict mode, the page made a request to another origin. The finding names the URL. |

One resource can produce more than one finding.
A missing stylesheet can report an HTTP error and a failed request.
In strict mode it also reports the console error the browser logs for the failed load.

### Weight

The weight check measures the bytes the browser receives while each route loads.
It listens to the page's own network responses from navigation until load plus a 500 millisecond settle.
It groups bytes into document, script, style, font, image, and other.
Script covers classic and module scripts the page requests.
Other covers everything else the page requests, such as media, fetch, and the icon.
Set `weight.total` to fail a route whose bytes cross that budget.
Set a budget for one type such as `weight.image` to fail a route whose bytes of that type cross that budget.
All budgets are bytes.
```json
{ "weight": { "total": 300000, "image": 50000 } }
```
If `weight` is absent, the check does not run and adds no time.
A `weight` object needs at least one budget.
The weight check reads bytes before axe-core and the other checks, after the load motion read.
A weight finding names the route, the scope, the measured bytes, the budget, and the three largest resources in that scope.
A response whose body is still arriving or cannot be read at the end of the settle reports rule `weight-unmeasured` and names the resource.
The check sees first visit bytes only.
It cannot see cached repeat visits.
It cannot separate compression choices from body bytes.
It cannot see third party requests the served fixture never makes.
Browser rejects invalid weight settings with the same error as other invalid plan fields.

### Shift

The shift check records the layout shift entries the browser reports for each route.
It records from navigation until load plus a 500 millisecond settle.
It ignores shifts right after user input.
Set `shift` to the maximum score a route may reach.
```json
{ "shift": 0.05 }
```
If `shift` is absent, the check does not run and adds no time.
The shift check reads scores before axe-core and the other checks, after the load motion read.
When both weight and shift are enabled, their settle windows run together.
A shift finding names the route, the threshold, the measured score, and the elements that moved most.
The check cannot see shifts after the settle.
The check cannot see shifts caused by interaction, because it reads before the keyboard walk presses Tab.
The check cannot see shifts that happen only outside the selected viewport size.
Browser rejects invalid shift settings with the same error as other invalid plan fields.

### Pixel

The pixel check compares a full page screenshot of each route with a baseline image the repository stores.
It screenshots after load plus a 500 millisecond settle.
It screenshots before axe-core, hooks, and the keyboard walk, so hook changes and focus states never reach the image.
Set `pixel` to the baseline folder and the maximum share of differing pixels a route may show.
```json
{ "pixel": { "baselines": "pixel", "threshold": 0.01 } }
```
The folder is relative to the repository root.
The threshold is a share from 0 to below 1.
The comparison uses pixelmatch's default per-pixel color tolerance of 0.1 and excludes detected anti-aliasing.
A threshold of 0 permits no differing pixels after those exclusions.
A change in screenshot width or height fails regardless of the threshold and names both sizes.
If `pixel` is absent, the check does not run and adds no time.
Each finding names the selected viewport size.
Baselines are kept per platform under the folder, because font rendering differs by platform.
A run on Linux reads `pixel/linux`, and a run on macOS reads `pixel/darwin`.
Each baseline file uses the name `route-<sha256>@<width>x<height>.png`, for example `@1280x720.png` at the default size.
The hash covers the full URL pathname, including a trailing slash, so `/docs/` and `/docs/index` use different files.
If your baselines use the old file names, rerun the check with `--pixel-update` on each platform you keep.
Review the new images before removing the old ones.
A route without a baseline for the current platform fails and names the missing file.
A page with the same dimensions fails when the measured share exceeds the threshold.
The finding names the route, the viewport, the threshold, and the measured share.
It writes the actual screenshot and a difference image next to the baseline.
A page back within threshold passes and removes those two outputs.
Run `mantis-browser check --pixel-update` to write or replace the baselines for the current platform and remove those two outputs.
The normal check never writes baselines.
The pixel screenshot shares the weight and shift settle window when either check runs, and waits its own 500 milliseconds otherwise.
The check freezes CSS animations for the screenshot, so it cannot see animation the way a visitor does.
Use the motion check for animation.
The check captures the resting loaded page only.
It cannot see hover or focus states.
It cannot see script animation that paints after the settle, or canvas and video frames that change between runs.
The check cannot see layouts that break only outside the selected viewport size.
A repository updates its baselines by running the update flag on each platform it keeps and committing the result.
Browser rejects invalid pixel settings with the same error as other invalid plan fields.

### Hooks

The optional `hooks` field names a script relative to the repository root.
On each selected route, Chromium loads the page and runs axe-core.
Browser calls the script's named `checks` function before the keyboard check presses Tab.
The function receives a Playwright page and returns an array of findings, or an empty array if its checks pass.

```ts
import type { Checks } from "@avi2dg/mantis-browser/hooks";

export const checks: Checks = async (page) =>
  (await page.locator("main h1").count()) === 1
    ? []
    : [{ rule: "one-main-heading", element: "main h1" }];
```

#### Live scenarios

A repository can call its own scenarios from the named `checks` function.
Browser does not accept an array of scenarios as the export.
The caller owns the live server, test data, and assertions.
A separate browser context lets the caller choose a viewport without changing the page that Browser checks.

This plan checks the built site at `/` and loads `hooks.ts` from the repository root:

```json
{
  "site": "dist",
  "routes": [{ "path": "/", "file": "index.html" }],
  "hooks": "./hooks.ts"
}
```

In this example, `live-scenario.ts` opens the live URL and checks the heading:

```ts
import type { Checks } from "@avi2dg/mantis-browser/hooks";

export async function runLiveScenario(page: Parameters<Checks>[0], url: string) {
  await page.goto(url);
  if ((await page.locator("h1").textContent()) !== "Ready") {
    throw new Error("Expected the live heading to be Ready");
  }
}
```

The caller starts the live server and sets `LIVE_URL` before running the installed `mantis-browser check` command.
The `hooks.ts` file opens a page in a separate context and closes the context whether the scenario passes or throws:

```ts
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
```

The function returns no findings if the scenario passes.
If the scenario throws, Browser reports the message as a `hook` finding on `document` for the configured route and exits 1.

### Exit codes

| Result | Exit | Report |
| --- | --- | --- |
| Clean run | 0 | Standard output names the routes checked. |
| Docs-only skip or empty shard | 0 | Standard output says that no page was checked. |
| Axe violation, keyboard finding, contrast finding, motion finding, asset finding, weight finding, shift finding, pixel finding, or hook finding | 1 | Standard output names the route, rule, and element. A thrown hook reports rule `hook` and element `document`. A contrast finding also names the measured ratio and its threshold. A motion finding also names the animated property and its duration. A weight finding also names the budget, the measured bytes, and the largest resources. A shift finding also names the threshold, the measured score, and the elements that moved most. A pixel finding also names the viewport, the written images, and either the changed dimensions or the threshold and measured share. |
| Missing declared file | 1 | Standard output names the route and the declared file. |
| Missing pixel baseline | 1 | Standard output names the route and the baseline file, and reports rule `pixel-missing`. |
| Setup or config error | 2 | Standard error names the problem. Examples include missing Chromium, an invalid plan, and a hook without a named `checks` function. |

### Packed proof

`bun run check:browser-pack` installs the tarball with npm in a clean consumer outside the workspace.
The check verifies that npm leaves the browser cache absent and that only `mantis-browser install` fills it.
It runs the installed bin on a clean page and a page with an unnamed button.
The asset fixtures show that a missing stylesheet fails only with opt-in and passes after the file is restored.
At 1440 by 900, strict mode reports a console error, an uncaught exception, and a successful stylesheet request to a second origin in separate fixtures.
Each of those fixtures passes with `assets` set to true or left out.
Strict mode passes a page with a same-origin stylesheet and a console warning.
A hook checks that the stylesheet loads and that no Tab press has reached the page.
The hook also reports a heading finding.
The viewport fixture reads the default and declared sizes inside the page.
An unnamed button triggers an axe finding only at the declared size.
The fixture also checks that pixel file names and findings use that size.
A separate hook runs a live scenario in its own context against a caller-owned loopback server.
The installed command passes when the live heading matches and exits 1 with a hook finding when the scenario throws.
The keyboard fixtures cover native date and time segments, closed-shadow controls, and animated element and pseudo-element focus rings.
They also cover many reachable links and roving composite widgets.
A shadow host that delegates focus and an iframe with tabindex pass when Tab enters their content.
The failing fixtures hold an unreachable nested widget, an unreachable button, a button without a focus indicator, and a Tab trap.
They also check that Tab stops inside frames and open shadow roots do not hide later focus findings.
The check asserts the exit codes, output streams, and reported routes.
It logs the cold install and check times.
For each keyboard fixture, it also logs the command time difference with the keyboard check on and off.
The contrast fixtures cover a clean page, low contrast text over a background image, low contrast text over a gradient, low contrast text in the focused state, and text the check reports as undecided.
They also cover a passing page with high contrast text over an image and a gradient.
For each contrast fixture, the check logs the command time difference with the contrast check on and off.
The motion fixtures cover a clean page with a reduce media query.
They also cover an infinite spinner transform, a middle control's 200 millisecond focus transition, and a looping slide transform.
They also cover an opacity only fade and scroll driven animations that pass.
The failing fixtures name the route, the element, the animated property, and the duration.
For each motion fixture, the check logs the command time difference with the motion check on and off.
The weight fixtures cover a page under the total budget.
They also cover a page over the total budget through a large script.
They also cover a page over the image budget through a photo, where a larger script on the same page is not named.
They also cover a 300 millisecond entrance transform that the motion check still reports when a weight budget is set.
Each fixture also runs with no weight budget, which skips the check.
The failing fixtures name the route, the budget, the measured bytes, and the largest resources.
For each weight fixture, the check logs the command time difference with the weight check on and off.
The shift fixtures cover a stable page and a page whose late banner pushes text down.
The failing fixture names the route, the threshold, the measured score, and the elements that moved most.
Each fixture also runs with no shift budget, which skips the check.
For each shift fixture, the check logs the command time difference with the shift check on and off.
The pixel fixtures cover a page matching its baseline, a page with a changed block, and a route without a baseline.
They check that `/`, `/index`, `/docs/`, and `/docs/index` keep separate baselines, actual screenshots, and difference images.
They reject white padding that grows or shrinks either screenshot dimension, including when width and height change in opposite directions.
The update flag writes the baselines for the current platform and removes stale actual and difference images.
The normal check creates no baseline folder when baselines are missing and preserves existing baseline bytes when a page changes.
An update without a pixel field creates no baseline.
The failing fixture names the route, the viewport, the threshold, and the measured share, and writes the actual and difference images.
The missing baseline fixture names the baseline file.
Each fixture also runs with no pixel field, which skips the check.
For each pixel fixture, the check logs the command time difference with the pixel check on and off.
These assertions do not depend on Checks or the adapter comparison.

The Linux `static` job runs the pack check through `bun run build`.
The `browser-macos` job runs the same pack check on macOS on pushes to `main` and manual dispatches, not on pull requests.
The CI `checks` job accepts the macOS job's skip on pull requests and requires it to pass when it runs.

## Browser implementation

- Run the packed Browser package on real consumer inputs and verify the result against the consumer's stated requirements.
- When choosing between designs, compare setup steps and run time on the same inputs.

The Checks record is evidence, not a required interface or a parity gate.
Browser defines its own commands, config, reports, and CI entry points.
The pilot does not add Checks shims or aliases.
