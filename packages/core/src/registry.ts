const registry = {
  comments: () => import("./comments").then(({ checkComments }) => checkComments),
  "adr-index": () => import("./adr-index").then(({ checkAdrIndex }) => checkAdrIndex),
  copy: () => import("./copy").then(({ checkCopy }) => checkCopy),
  "css-size": () => import("./css-size").then(({ checkCssSize }) => checkCssSize),
  docs: () => import("./docs").then(({ checkDocs }) => checkDocs),
  suppressions: () => import("./suppressions").then(({ checkSuppressions }) => checkSuppressions),
};

export type GateName = keyof typeof registry;
export const gateNames = Object.keys(registry);

export function isGateName(name: string): name is GateName {
  return Object.hasOwn(registry, name);
}

export const loadGate = (name: GateName): ReturnType<(typeof registry)[GateName]> => registry[name]();
