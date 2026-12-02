export const weightScript = "/*" + "0123456789".repeat(12000) + "*/\n";

export const weightPhotoBytes = 60000;

export const weightFixtures = [
  {
    path: "/weight-light",
    name: "page under the total budget passes",
    body: "<button>Start</button>",
    budget: { total: 300000 },
    expected: { exit: 0 },
  },
  {
    path: "/weight-heavy",
    name: "page over the total budget names the route and the largest script",
    body: '<script src="/weight-big.js"></script><button>Start</button>',
    budget: { total: 50000 },
    expected: { exit: 1, rule: "weight", element: "/weight-big.js" },
  },
  {
    path: "/weight-image",
    name: "page over the image budget names the photo and not the larger script",
    body: '<script src="/weight-big.js"></script><img src="/weight-photo.png" alt="Fixture photo"><button>Start</button>',
    budget: { total: 1000000, image: 50000 },
    expected: { exit: 1, rule: "weight", element: "/weight-photo.png" },
  },
] as const;

export const weightEntrance = {
  path: "/weight-entrance",
  body: `<style>#weight-entrance { width: 40px; height: 40px; background: navy; animation: weight-enter 300ms ease-out; } @keyframes weight-enter { from { transform: translateY(40px); } }</style><div id="weight-entrance" aria-hidden="true"></div><button>Start</button>`,
  element: "#weight-entrance",
} as const;
