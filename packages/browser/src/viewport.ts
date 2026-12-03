export type Viewport = {
  readonly width: number;
  readonly height: number;
};

export const DEFAULT_VIEWPORT = { width: 1280, height: 720 } satisfies Viewport;

function isDimension(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isViewport(value: unknown): value is Viewport {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 2
    && "width" in value && isDimension(value.width)
    && "height" in value && isDimension(value.height);
}
