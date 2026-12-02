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
    name: "middle focus transition is not missed after it finishes",
    body: `<style>#motion-panel { margin-right: 50px; transition: transform 200ms linear; } #motion-panel:focus { transform: translateX(40px); }</style><button>Before</button><button id="motion-panel">Move</button>${Array.from({ length: 30 }, (_, index) => `<button>After ${index + 1}</button>`).join("")}`,
    expected: { exit: 1, rule: "motion", element: "#motion-panel" },
  },
  {
    path: "/motion-slide",
    name: "looping slide transform keeps moving under reduce",
    body: `<style>#motion-slide { width: 40px; height: 40px; background: navy; animation: motion-glide 2s ease-in-out infinite; } @keyframes motion-glide { 0% { transform: translateX(0); } 50% { transform: translateX(40px); } 100% { transform: translateX(0); } }</style><div id="motion-slide" aria-hidden="true"></div><button>Start</button>`,
    expected: { exit: 1, rule: "motion", element: "#motion-slide" },
  },
  ...[1, Infinity].map((iterations) => ({
    path: iterations === 1 ? "/motion-scroll" : "/motion-scroll-infinite",
    name: `scroll progress is not reported as milliseconds with ${iterations} iterations`,
    body: `<style>#scrollport { height: 100px; overflow: auto; } #motion-scroll { height: 400px; background: navy; animation: motion-reveal linear both; animation-iteration-count: ${iterations === Infinity ? "infinite" : iterations}; animation-timeline: scroll(); } @keyframes motion-reveal { from { transform: translateY(40px); } }</style><div id="scrollport" tabindex="0" role="region" aria-label="Scroll"><div id="motion-scroll" aria-hidden="true"></div></div><button>Start</button><script>document.getElementById("scrollport").scrollTop = 100;</script>`,
    expected: { exit: 0 },
  } as const)),
  {
    path: "/motion-fade",
    name: "opacity-only fade passes",
    body: `<style>#motion-fade { width: 40px; height: 40px; background: navy; animation: motion-fade 1s ease-in-out infinite alternate; } @keyframes motion-fade { from { opacity: 0.2; } to { opacity: 1; } }</style><div id="motion-fade" aria-hidden="true"></div><button>Start</button>`,
    expected: { exit: 0 },
  },
] as const;
