import type { Page, Response } from "playwright-core";

const WEIGHT_SETTLE_MS = 500;

const WEIGHT_BUDGET_KEYS = ["total", "document", "script", "style", "font", "image", "other"] as const;

type WeightScope = typeof WEIGHT_BUDGET_KEYS[number];

type WeightBucket = Exclude<WeightScope, "total">;

export type WeightBudget = { readonly [Scope in WeightScope]?: number };

type WeightTransfer = {
  readonly name: string;
  readonly bucket: WeightBucket;
  readonly bytes: number;
};

export type WeightRead = {
  readonly transfers: readonly WeightTransfer[];
  readonly unmeasured: readonly string[];
};

export type WeightExcess = {
  readonly scope: WeightScope;
  readonly budget: number;
  readonly measured: number;
  readonly largest: readonly WeightTransfer[];
};

export function isWeightPlan(value: unknown): value is WeightBudget {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, budget]) =>
    (WEIGHT_BUDGET_KEYS as readonly string[]).includes(key)
    && typeof budget === "number"
    && Number.isSafeInteger(budget)
    && budget > 0);
}

function bucketOf(resourceType: string): WeightBucket {
  if (resourceType === "document") return "document";
  if (resourceType === "script") return "script";
  if (resourceType === "stylesheet") return "style";
  if (resourceType === "font") return "font";
  if (resourceType === "image") return "image";
  return "other";
}

function nameOf(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:") return url.pathname;
    return url.protocol.replace(/:$/, "");
  } catch {
    return raw;
  }
}

type BodyRead = { readonly response: Response; bytes: number | "pending" | "unreadable" };

export function watchWeight(page: Page): { readonly finish: () => Promise<WeightRead> } {
  const reads: BodyRead[] = [];
  const record = (response: Response) => {
    const read: BodyRead = { response, bytes: "pending" };
    reads.push(read);
    response.body().then((body) => {
      read.bytes = body.length;
    }, () => {
      read.bytes = "unreadable";
    });
  };
  page.on("response", record);
  return {
    finish: async () => {
      await page.waitForTimeout(WEIGHT_SETTLE_MS);
      page.off("response", record);
      const transfers: WeightTransfer[] = [];
      const unmeasured: string[] = [];
      for (const { response, bytes } of reads) {
        const request = response.request();
        if (request.redirectedTo() !== null) continue;
        const name = nameOf(request.url());
        if (typeof bytes === "number") transfers.push({ name, bucket: bucketOf(request.resourceType()), bytes });
        else unmeasured.push(name);
      }
      return { transfers, unmeasured };
    },
  };
}

export function findWeightExcess(transfers: readonly WeightTransfer[], budget: WeightBudget): readonly WeightExcess[] {
  return WEIGHT_BUDGET_KEYS.flatMap((scope) => {
    const limit = budget[scope];
    if (limit === undefined) return [];
    const inScope = scope === "total" ? transfers : transfers.filter(({ bucket }) => bucket === scope);
    const measured = inScope.reduce((sum, { bytes }) => sum + bytes, 0);
    if (measured <= limit) return [];
    const largest = [...inScope].sort((left, right) => right.bytes - left.bytes).slice(0, 3);
    return [{ scope, budget: limit, measured, largest }];
  });
}
