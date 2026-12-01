export const contrastWhiteImage = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";

export const contrastStyles = "#contrast-focus-low:focus { color: #888; background: #fff; }\\n";

export const contrastFixtures = [
  {
    path: "/contrast-clean",
    name: "clean page passes with normal and large text",
    body: '<p>Readable text.</p><p style="font-size: 24px; color: #949494; background-color: #fff; background-image: url(' + contrastWhiteImage + ')">Large readable text.</p><button>Start</button>',
    expected: { exit: 0 },
  },
  {
    path: "/contrast-image",
    name: "low-contrast text over a background image fails",
    body: '<p id="contrast-image-low" style="color: #888; background-color: #fff; background-image: url(' + contrastWhiteImage + ')">Low over image</p>',
    expected: { exit: 1, rule: "contrast", element: ["#contrast-image-low"], message: "contrast 3.54:1 below 4.50:1" },
  },
  {
    path: "/contrast-gradient",
    name: "low-contrast text over a background gradient fails",
    body: '<p id="contrast-gradient-low" style="color: #888; background: linear-gradient(to right, #ffffff, #f2f2f2)">Low over gradient</p>',
    expected: { exit: 1, rule: "contrast", element: ["#contrast-gradient-low"], message: "below 4.50:1" },
  },
  {
    path: "/contrast-undecided",
    name: "text the check cannot decode is reported as undecided",
    body: '<p id="contrast-undecided-low" style="color: oklch(50% 0.1 250); background-color: #fff; background-image: url(' + contrastWhiteImage + ')">Undecidable over image</p>',
    expected: { exit: 1, rule: "contrast-undecided", element: ["#contrast-undecided-low"], message: "contrast could not be decided from the rendered page" },
  },
  {
    path: "/contrast-focus",
    name: "low-contrast text in the focused state fails",
    body: '<button id="contrast-focus-low">Focus me</button>',
    expected: { exit: 1, rule: "contrast", element: ["#contrast-focus-low"] },
  },
  {
    path: "/contrast-rich",
    name: "high-contrast text over image and gradient passes",
    body: '<p style="color: #111; background-color: #fff; background-image: url(' + contrastWhiteImage + ')">Dark over image</p>'
      + '<p style="color: #111; background: linear-gradient(to right, #ffffff, #f2f2f2)">Dark over gradient</p>',
    expected: { exit: 0 },
  },
] as const;
