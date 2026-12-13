export const shiftFixtures = [
  {
    path: "/shift-stable",
    name: "page without late layout passes",
    body: "<button>Start</button>",
    shift: 0.1,
    expected: { exit: 0 },
  },
  {
    path: "/shift-late",
    name: "late banner pushing text down names the route and the moved paragraph",
    body: "<button>Start</button><p id=\"shift-paragraph\">Late content pushes this text down.</p>" +
      "<script>setTimeout(function () { var banner = document.createElement(\"div\");" +
      " banner.id = \"shift-banner\"; banner.setAttribute(\"aria-hidden\", \"true\"); banner.style.height = \"900px\";" +
      " document.getElementById(\"shift-paragraph\").before(banner); }, 150);</script>",
    shift: 0.005,
    expected: { exit: 1, rule: "shift", element: "#shift-paragraph" },
  },
] as const;
