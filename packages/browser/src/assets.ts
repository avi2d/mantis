import type { Page, Request, Response } from "playwright-core";

type AssetFinding = {
  readonly rule: "asset-request-failed" | "asset-http-error";
  readonly element: string;
  readonly message: string;
};

const HTTP_ERROR_STATUS = 400;
const ASSET_SETTLE_MS = 500;

export function watchAssets(page: Page): () => Promise<readonly AssetFinding[]> {
  const findings: AssetFinding[] = [];
  const recordFailedRequest = (request: Request) => {
    findings.push({
      rule: "asset-request-failed", element: request.url(), message: request.failure()?.errorText ?? "no reason given",
    });
  };
  const recordResponse = (response: Response) => {
    if (response.status() >= HTTP_ERROR_STATUS) {
      findings.push({ rule: "asset-http-error", element: response.url(), message: `HTTP ${response.status()}` });
    }
  };

  page.on("requestfailed", recordFailedRequest);
  page.on("response", recordResponse);

  return async () => {
    await page.waitForTimeout(ASSET_SETTLE_MS);
    page.off("requestfailed", recordFailedRequest);
    page.off("response", recordResponse);
    return findings;
  };
}
