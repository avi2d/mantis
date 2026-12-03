const registry = {
  comments: () => import("./comments").then(({ checkComments }) => checkComments),
  docs: () => import("./docs").then(({ checkDocs }) => checkDocs),
};

export type GateName = keyof typeof registry;
export const gateNames = Object.keys(registry);

export function isGateName(name: string): name is GateName {
  return Object.hasOwn(registry, name);
}

export const loadGate = (name: GateName): ReturnType<(typeof registry)[GateName]> => registry[name]();
