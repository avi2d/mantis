const registry = {
  comments: () => import("./comments").then(({ checkComments }) => checkComments),
  "adr-index": () => import("./adr-index").then(({ checkAdrIndex }) => checkAdrIndex),
  advisories: () => import("./advisories").then(({ checkAdvisories }) => checkAdvisories),
  copy: () => import("./copy").then(({ checkCopy }) => checkCopy),
  "css-size": () => import("./css-size").then(({ checkCssSize }) => checkCssSize),
  docs: () => import("./docs").then(({ checkDocs }) => checkDocs),
  repetition: () => import("./repetition").then(({ checkRepetition }) => checkRepetition),
  secrets: () => import("./secrets").then(({ checkSecrets }) => checkSecrets),
  suppressions: () => import("./suppressions").then(({ checkSuppressions }) => checkSuppressions),
};

export type GateName = keyof typeof registry;
export const gateNames = Object.keys(registry).sort();

export const lintProfiles = { standards: ["comments", "docs"] } as const satisfies Record<string, readonly GateName[]>;
type Profile = keyof typeof lintProfiles;

function isProfile(name: string): name is Profile {
  return Object.hasOwn(lintProfiles, name);
}

export const profileNames: readonly Profile[] = Object.keys(lintProfiles).filter(isProfile);

export function isGateName(name: string): name is GateName {
  return Object.hasOwn(registry, name);
}

export const loadGate = (name: GateName): ReturnType<(typeof registry)[GateName]> => registry[name]();
