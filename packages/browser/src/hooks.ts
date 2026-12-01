import type { Page } from "playwright-core";

export type HookFinding = {
  readonly rule: string;
  readonly element: string;
  readonly message?: string;
};

export type Checks = (page: Page) => readonly HookFinding[] | Promise<readonly HookFinding[]>;
