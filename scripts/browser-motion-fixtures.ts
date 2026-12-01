export const motionFixtures = [
  {
    path: "/motion-clean",
    name: "reduce media query stops the spinner",
    body: `<style>#motion-still { width: 40px; height: 40px; background: navy; animation: motion-spin 1s linear infinite; } @keyframes motion-spin { to { transform: rotate(360deg); } } @media (prefers-reduced-motion: reduce) { #motion-still { animation: none; } }</style><div id="motion-still" aria-hidden="true"></div><button>Start</button>`,
    expected: { exit: 0 },
  },
  {
    path: "/motion-spinner",
    name: "infinite spinner transform keeps moving under reduce",
    body: `<style>#motion-spinner { width: 40px; height: 40px; background: navy; animation: motion-spin 1s linear infinite; } @keyframes motion-spin { to { transform: rotate(360deg); } }</style><div id="motion-spinner" aria-hidden="true"></div><button>Start</button>`,
    expected: { exit: 1, rule: "motion", element: "#motion-spinner" },
  },
  {
    path: "/motion-focus",
    name: "focus transform transition keeps moving under reduce",
    body: `<style>#motion-panel { width: 40px; height: 40px; background: navy; transition: transform 5000ms linear; } #motion-wrap:focus-within #motion-panel { transform: translateX(40px); }</style><div id="motion-wrap"><button>One</button><button>Two</button><button>Three</button><button>Four</button><button>Five</button><button>Six</button><div id="motion-panel" aria-hidden="true"></div></div>`,
    expected: { exit: 1, rule: "motion", element: "#motion-panel" },
  },
  {
    path: "/motion-slide",
    name: "looping slide transform keeps moving under reduce",
    body: `<style>#motion-slide { width: 40px; height: 40px; background: navy; animation: motion-glide 2s ease-in-out infinite; } @keyframes motion-glide { 0% { transform: translateX(0); } 50% { transform: translateX(40px); } 100% { transform: translateX(0); } }</style><div id="motion-slide" aria-hidden="true"></div><button>Start</button>`,
    expected: { exit: 1, rule: "motion", element: "#motion-slide" },
  },
  {
    path: "/motion-fade",
    name: "opacity-only fade passes",
    body: `<style>#motion-fade { width: 40px; height: 40px; background: navy; animation: motion-fade 1s ease-in-out infinite alternate; } @keyframes motion-fade { from { opacity: 0.2; } to { opacity: 1; } }</style><div id="motion-fade" aria-hidden="true"></div><button>Start</button>`,
    expected: { exit: 0 },
  },
] as const;
