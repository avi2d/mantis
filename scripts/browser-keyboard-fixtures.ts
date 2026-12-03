export const keyboardStyles = `
  #shadow:focus-visible { outline: none; box-shadow: 0 0 0 3px navy; }
  #border { border: 3px solid transparent; }
  #border:focus-visible { outline: none; border-color: navy; }
  #no-ring:focus { outline: none; box-shadow: 0 0 0 3px transparent; }
  .animated { outline: none; border: 3px solid transparent; transition: all 150ms; }
  #animated-shadow:focus-visible { box-shadow: 0 0 0 3px navy; }
  #animated-border:focus-visible { border-color: navy; }
  #animated-outline:focus-visible { outline: 3px solid navy; }
  #background:focus-visible { outline: none; background-color: gold; }
  #pseudo-ring { position: relative; }
  #pseudo-ring:focus-visible { outline: none; }
  #pseudo-ring:focus-visible::after { content: ""; position: absolute; inset: -4px; outline: 3px solid navy; }
  .animated-pseudo { position: relative; outline: none; }
  .animated-pseudo::before, .animated-pseudo::after { position: absolute; inset: -4px; }
  .fade-before::before, .fade-after::after { content: ""; box-shadow: 0 0 0 3px navy; opacity: 0; transition: opacity 150ms; }
  .fade-before:focus-visible::before, .fade-after:focus-visible::after { opacity: 1; }
  .outline-before::before, .outline-after::after { content: ""; outline: 3px solid transparent; transition: outline-color 150ms; }
  .outline-before:focus-visible::before, .outline-after:focus-visible::after { outline-color: navy; }
  #no-ring:focus::after { content: ""; outline: 3px solid navy; display: none; }
`;

export const keyboardFixtures = [
  {
    path: "/keyboard-clean",
    name: "native Tab order accepts shadow and border rings without requiring disabled, hidden, or arrow-key controls",
    body: `<a href="#shadow">Jump to shadow</a>
      <button id="shadow">Shadow</button><button id="border">Border</button>
      <label><input type="radio" name="choices" checked> First</label>
      <label><input type="radio" name="choices"> Second</label>
      <button disabled>Disabled</button><button hidden>Hidden</button>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-background",
    name: "background color can show focus without an outline",
    body: '<button id="background">Background</button>',
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-pseudo-ring",
    name: "a rendered focus ring on ::after is not reported missing",
    body: '<button id="pseudo-ring">After ring</button>',
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-pseudo-transitions",
    name: "fading and color-transitioned pseudo rings are not reported missing after focus or blur",
    body: `<button class="animated-pseudo fade-after" autofocus>After fade</button>
      <button class="animated-pseudo fade-before">Before fade</button>
      <button class="animated-pseudo outline-before">Before outline</button>
      <button class="animated-pseudo outline-after">After outline</button>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-open-shadow-budget",
    name: "open shadow stops do not hide a later missing focus indicator",
    body: Array.from({ length: 40 }, () => "<keyboard-widget></keyboard-widget>").join("")
      + `<button id="no-ring">No ring after shadow stops</button>
      <script>customElements.define("keyboard-widget", class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "open" }).innerHTML = "<button>Internal stop</button>";
        }
      });</script>`,
    expected: { exit: 1, rule: "keyboard-no-focus-indicator", element: "#no-ring" },
  },
  {
    path: "/keyboard-frame-budget",
    name: "iframe stops do not hide a later missing focus indicator",
    body: `<iframe title="Nested controls" srcdoc='<!doctype html><html lang="en"><title>Nested controls</title>
      <main aria-label="Nested controls"><h1>Nested controls</h1>${Array.from({ length: 40 }, (_, index) => `<button>Stop ${index}</button>`).join("")}</main></html>'></iframe>
      <button id="no-ring">No ring after iframe stops</button>`,
    expected: { exit: 1, rule: "keyboard-no-focus-indicator", element: "#no-ring" },
  },
  {
    path: "/keyboard-shadow-host",
    name: "a shadow host with tabindex counts as reached when Tab enters its content",
    body: `<keyboard-host id="shadow-host" tabindex="0"></keyboard-host>
      <script>customElements.define("keyboard-host", class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "open" }).innerHTML = "<button>Shadow stop</button>";
        }
      });</script>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-frame-content",
    name: "an iframe with tabindex counts as reached when Tab enters its document",
    body: `<iframe id="frame-host" tabindex="0" title="Nested frame" srcdoc='<!doctype html><html lang="en"><title>Nested frame</title><main aria-label="Nested frame"><h1>Nested frame</h1><button>Frame stop</button></main></html>'></iframe>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-shadow-unreached",
    name: "a shadow button Tab never reaches is reported with its host",
    body: `<keyboard-panel id="panel-host"></keyboard-panel>
      <script>customElements.define("keyboard-panel", class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "open" }).innerHTML = '<button id="panel-unreached" tabindex="-1">Unreached</button>';
        }
      });</script>`,
    expected: { exit: 1, rule: "keyboard-unreachable", element: "#panel-host >> #panel-unreached" },
  },
  {
    path: "/keyboard-native-segments",
    name: "native date and time segments do not trap focus or hide later controls",
    body: Array.from({ length: 4 }, () => ["date", "time", "datetime-local", "month", "week"]
      .map((type) => `<label>${type}<input type="${type}"></label>`).join(""))
      .join("") + "<button>After segmented inputs</button>",
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-closed-shadow",
    name: "closed shadow internal Tab stops do not trap the main document",
    body: `<button>Before</button><keyboard-widget></keyboard-widget><button>After</button>
      <script>customElements.define("keyboard-widget", class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "closed" }).innerHTML = "<button>First</button><button>Second</button>";
        }
      });</script>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-transitions",
    name: "animated outline shadow and border rings are not reported missing",
    body: `<button class="animated" id="animated-shadow" autofocus>Shadow</button>
      <button class="animated" id="animated-border">Border</button>
      <button class="animated" id="animated-outline">Outline</button>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-many-links",
    name: "a page with many reachable links is not reported unreachable",
    body: Array.from({ length: 260 }, (_, index) => `<a href="#" id="link-${index}">Link ${index}</a>`).join(" "),
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-roving-tabs",
    name: "inactive tabs are not required in the Tab order of a reachable tablist",
    body: `<div role="tablist" aria-label="Sections">
      <button role="tab" aria-selected="true">First</button>
      <button role="tab" aria-selected="false" tabindex="-1">Second</button>
    </div>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-roving-widgets",
    name: "inactive items across composite roles do not require separate Tab stops",
    body: `<div role="toolbar" aria-label="Tools"><button>First</button><button tabindex="-01">Second</button></div>
      <div role="menu" aria-label="Menu"><button role="menuitem">First</button><button role="menuitem" tabindex="-1">Second</button></div>
      <div role="menubar" aria-label="Menu bar"><button role="menuitem">First</button><button role="menuitem" tabindex="-1">Second</button></div>
      <div role="listbox" aria-label="Options"><button role="option" aria-selected="true">First</button><button role="option" aria-selected="false" tabindex="-1">Second</button></div>
      <div role="radiogroup" aria-label="Choices"><button role="radio" aria-checked="true">First</button><button role="radio" aria-checked="false" tabindex="-1">Second</button></div>
      <div role="grid" aria-label="Grid"><div role="row"><div role="gridcell"><button>First</button><button tabindex="-1">Second</button></div></div></div>
      <div role="tree" aria-label="Tree"><button role="treeitem">First</button><button role="treeitem" tabindex="-1">Second</button></div>
      <div role="treegrid" aria-label="Tree grid"><div role="row"><div role="gridcell"><button>First</button><button tabindex="-1">Second</button></div></div></div>`,
    expected: { exit: 0 },
  },
  {
    path: "/keyboard-nested-widget",
    name: "a reachable outer toolbar does not exempt an unreachable nested toolbar",
    body: `<div role="toolbar" aria-label="Outer"><button>Reachable</button>
      <div role="toolbar" aria-label="Inner"><button id="nested-unreachable" tabindex="-1">Unreachable</button></div>
    </div>`,
    expected: { exit: 1, rule: "keyboard-unreachable", element: "#nested-unreachable" },
  },
  {
    path: "/keyboard-unreachable",
    name: "native button with negative tabindex is not ignored",
    body: '<button id="unreachable" tabindex="-1">Unreachable</button>',
    expected: { exit: 1, rule: "keyboard-unreachable", element: "#unreachable" },
  },
  {
    path: "/keyboard-no-indicator",
    name: "transparent shadow and hidden ::after ring do not replace a removed outline",
    body: '<button id="no-ring">No ring</button>',
    expected: { exit: 1, rule: "keyboard-no-focus-indicator", element: "#no-ring" },
  },
  {
    path: "/keyboard-trap",
    name: "Tab remaining on the same button is not treated as a normal wrap",
    body: `<button id="trap" onkeydown="if (event.key === 'Tab') event.preventDefault()">Trap</button>`,
    expected: { exit: 1, rule: "keyboard-trap", element: "#trap" },
  },
] as const;

export const excludedTraps = [
  {
    path: "/keyboard-excluded-button",
    name: "an excluded stationary button does not report later controls unreachable",
    body: `<button id="excluded-trap" onkeydown="if (event.key === 'Tab') event.preventDefault()">Trap</button>`,
  },
  {
    path: "/keyboard-excluded-editor",
    name: "an excluded Tab-handling editor does not report later controls unreachable",
    body: `<label>Editor<textarea id="excluded-trap" onkeydown="if (event.key === 'Tab') event.preventDefault()"></textarea></label>`,
  },
  {
    path: "/keyboard-excluded-shadow",
    name: "an excluded closed-shadow host does not report later controls unreachable",
    body: `<keyboard-widget id="excluded-trap"></keyboard-widget>
      <script>customElements.define("keyboard-widget", class extends HTMLElement {
        constructor() {
          super();
          this.attachShadow({ mode: "closed" }).innerHTML = Array.from({ length: 12 },
            (_, index) => "<button>Stop " + index + "</button>").join("");
        }
      });</script>`,
  },
];
