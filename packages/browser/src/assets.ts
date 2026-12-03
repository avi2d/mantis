import type { ConsoleMessage, Page, Request, Response } from "playwright-core";

type AssetFinding = {
  readonly rule: "asset-cross-origin" | "asset-request-failed" | "asset-http-error" | "asset-console-error" | "asset-page-error";
  readonly element: string;
  readonly message?: string;
};

const HTTP_ERROR_STATUS = 400;

export function watchAssets(page: Page, pageOrigin: string): () => Promise<readonly AssetFinding[]> {
  const findings: AssetFinding[] = [];
  const recordRequest = (request: Request) => {
    const url = request.url();
    const { origin } = new URL(url);
    if (origin !== "null" && origin !== pageOrigin) {
      findings.push({ rule: "asset-cross-origin", element: url });
    }
  };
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
  const recordConsoleError = (message: ConsoleMessage) => {
    if (message.type() === "error") {
      findings.push({ rule: "asset-console-error", element: message.location().url || "document", message: message.text() });
    }
  };
  const recordPageError = (error: Error) => {
    findings.push({ rule: "asset-page-error", element: "document", message: `${error.name}: ${error.message}` });
  };

  page.on("request", recordRequest);
  page.on("requestfailed", recordFailedRequest);
  page.on("response", recordResponse);
  page.on("console", recordConsoleError);
  page.on("pageerror", recordPageError);

  return async () => {
    await page.waitForLoadState("networkidle");
    page.off("request", recordRequest);
    page.off("requestfailed", recordFailedRequest);
    page.off("response", recordResponse);
    page.off("console", recordConsoleError);
    page.off("pageerror", recordPageError);
    return findings;
  };
}
