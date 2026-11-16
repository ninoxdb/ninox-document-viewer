import type { StampAppearance } from "../../src/lib/model/types";
import type { LibraryItem } from "../../src/lib/storage/library";

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${++counter}`;

/** Smallest valid base64 payload for an image data URL. */
export const SAMPLE_IMAGE_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";

/** A text stamp appearance. */
export function makeTextAppearance(
  overrides: Partial<Extract<StampAppearance, { kind: "text" }>> = {},
): StampAppearance {
  return { kind: "text", label: "APPROVED", subLabel: "Synthetic", color: "#2563EB", ...overrides };
}

/** A hand-drawn ink appearance with one stroke. */
export function makeInkAppearance(
  overrides: Partial<Extract<StampAppearance, { kind: "ink" }>> = {},
): StampAppearance {
  return {
    kind: "ink",
    strokes: [
      [
        { x: 0.1, y: 0.5 },
        { x: 0.9, y: 0.5 },
      ],
    ],
    color: "#1F2937",
    strokeWidth: 2,
    aspectRatio: 3,
    ...overrides,
  };
}

/** An image appearance. */
export function makeImageAppearance(dataUrl = SAMPLE_IMAGE_DATA_URL): StampAppearance {
  return { kind: "image", dataUrl };
}

/** A saved signature or stamp with a fixed creation date. */
export function makeLibraryItem(overrides: Partial<LibraryItem> = {}): LibraryItem {
  return {
    id: nextId("item"),
    name: "Synthetic item",
    createdAt: "2026-01-02T09:00:00.000Z",
    appearance: makeTextAppearance(),
    ...overrides,
  };
}
