import type { Page } from "playwright-core";

export async function validateSelectors(page: Page, selectors: readonly string[]): Promise<boolean> {
  return page.evaluate((candidates) => {
    try {
      for (const selector of candidates) document.querySelectorAll(selector);
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "SyntaxError") return false;
      throw error;
    }
  }, selectors);
}
