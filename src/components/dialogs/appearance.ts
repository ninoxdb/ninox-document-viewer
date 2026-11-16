import type { StampAppearance } from "../../lib/model/types";

/**
 * Aspect ratio of a stamp or signature appearance. Images are decoded to read their size.
 *
 * @param appearance - The appearance.
 * @returns Width divided by height.
 */
export async function appearanceAspect(appearance: StampAppearance): Promise<number> {
  if (appearance.kind === "ink") return appearance.aspectRatio;
  if (appearance.kind === "text") return 3;
  const img = new Image();
  img.src = appearance.dataUrl;
  await img.decode();
  return img.naturalWidth / (img.naturalHeight || 1);
}
