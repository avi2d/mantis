import type { ConsoleMessage, Page, Request, Response } from "playwright-core";

export type AssetPlan = boolean | "strict";

type AssetFinding = {
  readonly rule: "asset-request-failed" | "asset-http-error" | "asset-console-error"
    | "asset-page-error" | "asset-cross-origin-request";
  readonly element: string;
  readonly message: string;
};

const HTTP_ERROR_STATUS = 400;
const ASSET_SETTLE_MS = 500;

export function isAssetPlan(value: unknown): value is AssetPlan {
  return typeof value === "boolean" || value === "strict";
}

export function watchAssets(
  page: Page, policy: Exclude<AssetPlan, false>, siteOrigin: string,
): () => Promise<readonly AssetFinding[]> {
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

  const recordCrossOriginRequest = (request: Request) => {
    const url = request.url();
    const { origin } = new URL(url);
    if (origin !== "null" && origin !== siteOrigin) {
      findings.push({ rule: "asset-cross-origin-request", element: url, message: "request to another origin" });
    }
  };
  const recordConsoleError = (message: ConsoleMessage) => {
    if (message.type() === "error") {
      findings.push({ rule: "asset-console-error", element: "document", message: message.text() });
    }
  };
  const recordPageError = (error: Error) => {
    findings.push({ rule: "asset-page-error", element: "document", message: error.name ? `${error.name}: ${error.message}` : error.message });
  };

  page.on("requestfailed", recordFailedRequest);
  page.on("response", recordResponse);
  if (policy === "strict") {
    page.on("request", recordCrossOriginRequest);
    page.on("console", recordConsoleError);
    page.on("pageerror", recordPageError);
  }

  return async () => {
    try {
      await page.waitForTimeout(ASSET_SETTLE_MS);
      return findings;
    } finally {
      page.off("requestfailed", recordFailedRequest);
      page.off("response", recordResponse);
      if (policy === "strict") {
        page.off("request", recordCrossOriginRequest);
        page.off("console", recordConsoleError);
        page.off("pageerror", recordPageError);
      }
    }
  };
}
