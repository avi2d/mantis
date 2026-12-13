import type { Page } from "playwright-core";
import { loadDescribe } from "./describe";

const SHIFT_SETTLE_MS = 500;

export type ShiftRead = {
  readonly score: number;
  readonly movers: readonly ShiftMover[];
};

type ShiftMover = {
  readonly element: string;
  readonly share: number;
};

export function isShiftPlan(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

type StoredShift = {
  readonly value: number;
  readonly hadRecentInput: boolean;
  readonly nodes: readonly (Node | null)[];
};

declare global {
  interface Window {
    mantisShiftEntries?: StoredShift[];
  }
}

function installShiftObserver() {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  const shiftNodes = (value: unknown): readonly (Node | null)[] | undefined => {
    if (!Array.isArray(value)) return undefined;
    const nodes: (Node | null)[] = [];
    for (const source of value) {
      if (!isRecord(source) || !("node" in source)) return undefined;
      const { node } = source;
      if (node !== null && !(node instanceof Node)) return undefined;
      nodes.push(node);
    }
    return nodes;
  };
  const stored: StoredShift[] = [];
  new PerformanceObserver((list) => {
    for (const candidate of list.getEntries()) {
      if (!isRecord(candidate)) continue;
      const { value, hadRecentInput, sources } = candidate;
      const nodes = shiftNodes(sources);
      if (typeof value !== "number" || typeof hadRecentInput !== "boolean" || nodes === undefined) continue;
      stored.push({ value, hadRecentInput, nodes });
    }
  }).observe({ type: "layout-shift" });
  window.mantisShiftEntries = stored;
}

function readShiftEntries(describe: (target: Element) => string): ShiftRead {
  const stored = window.mantisShiftEntries ?? [];
  let score = 0;
  const shares = new Map<string, number>();
  for (const { value, hadRecentInput, nodes } of stored) {
    if (hadRecentInput) continue;
    score += value;
    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      const element = describe(node);
      shares.set(element, (shares.get(element) ?? 0) + value);
    }
  }
  const movers = [...shares].sort((left, right) => right[1] - left[1]).slice(0, 3)
    .map(([element, share]) => ({ element, share }));
  return { score, movers };
}

export async function watchShift(page: Page): Promise<{ readonly finish: () => Promise<ShiftRead> }> {
  await page.addInitScript("(" + installShiftObserver.toString() + ")()");
  return {
    finish: async () => {
      await page.waitForTimeout(SHIFT_SETTLE_MS);
      const describe = await loadDescribe(page);
      try {
        return await page.evaluate(readShiftEntries, describe);
      } finally {
        await describe.dispose();
      }
    },
  };
}
