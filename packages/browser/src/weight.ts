import type { Page, Response } from "playwright-core";

const WEIGHT_SETTLE_MS = 500;

const WEIGHT_BUDGET_KEYS = ["total", "document", "script", "style", "font", "image", "other"] as const;

type WeightBucket = "document" | "script" | "style" | "font" | "image" | "other";

type WeightScope = "total" | WeightBucket;

export type WeightBudget = {
  readonly total?: number;
  readonly document?: number;
  readonly script?: number;
  readonly style?: number;
  readonly font?: number;
  readonly image?: number;
  readonly other?: number;
};

export type WeightTransfer = {
  readonly name: string;
  readonly bucket: WeightBucket;
  readonly bytes: number;
};

export type WeightExcess = {
  readonly scope: WeightScope;
  readonly budget: number;
  readonly measured: number;
  readonly largest: readonly WeightTransfer[];
};

export function isWeightPlan(value: unknown): value is WeightBudget {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, budget]) =>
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

async function transferOf(response: Response): Promise<WeightTransfer> {
  const request = response.request();
  const transfer = { name: nameOf(request.url()), bucket: bucketOf(request.resourceType()), bytes: 0 };
  try {
    return { ...transfer, bytes: (await response.body()).length };
  } catch {
    return transfer;
  }
}

export function watchWeight(page: Page): { readonly finish: () => Promise<readonly WeightTransfer[]> } {
  const seen: Response[] = [];
  const record = (response: Response) => {
    seen.push(response);
  };
  page.on("response", record);
  return {
    finish: async () => {
      await page.waitForTimeout(WEIGHT_SETTLE_MS);
      page.off("response", record);
      return await Promise.all(seen.map(transferOf));
    },
  };
}

export function findWeightExcess(transfers: readonly WeightTransfer[], budget: WeightBudget): readonly WeightExcess[] {
  const totals = new Map<WeightScope, number>();
  for (const transfer of transfers) {
    totals.set("total", (totals.get("total") ?? 0) + transfer.bytes);
    totals.set(transfer.bucket, (totals.get(transfer.bucket) ?? 0) + transfer.bytes);
  }
  const largest = [...transfers].sort((left, right) => right.bytes - left.bytes).slice(0, 3);
  const scopes: readonly WeightScope[] = ["total", "document", "script", "style", "font", "image", "other"];
  return scopes.flatMap((scope) => {
    const limit = budget[scope];
    const measured = totals.get(scope) ?? 0;
    return limit !== undefined && measured > limit ? [{ scope, budget: limit, measured, largest }] : [];
  });
}
