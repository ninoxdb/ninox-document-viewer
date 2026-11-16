/** The same content position in both panes of the split view, as scroll offsets in CSS pixels. */
export interface ScrollAnchor {
  source: number;
  preview: number;
}

/**
 * Turns measured block positions into anchors for {@link mapScrollPosition}: starts at the top of
 * both panes, ends at their maximum scroll offsets, and keeps only points that move forward in both
 * panes so interpolation is always monotonic.
 *
 * @param points - Where each Markdown block starts in the source and in the preview.
 * @param sourceMax - Maximum scroll offset of the source pane.
 * @param previewMax - Maximum scroll offset of the preview pane.
 * @returns Anchors sorted by position; only the start anchor when a pane cannot scroll.
 */
export function buildScrollAnchors(
  points: readonly ScrollAnchor[],
  sourceMax: number,
  previewMax: number,
): ScrollAnchor[] {
  const anchors: ScrollAnchor[] = [{ source: 0, preview: 0 }];
  if (sourceMax <= 0 || previewMax <= 0) return anchors;
  for (const point of [...points].sort((a, b) => a.source - b.source)) {
    const last = anchors[anchors.length - 1];
    const forward = point.source > last.source && point.preview > last.preview;
    if (forward && point.source < sourceMax && point.preview < previewMax) anchors.push(point);
  }
  anchors.push({ source: sourceMax, preview: previewMax });
  return anchors;
}

/**
 * Maps a scroll offset of one pane to the matching offset of the other by interpolating linearly
 * between the surrounding anchors.
 *
 * @param anchors - Anchors from {@link buildScrollAnchors}.
 * @param from - The pane that was scrolled.
 * @param position - Its scroll offset.
 * @returns The scroll offset for the other pane, clamped to the anchors' range.
 * @example
 * ```ts
 * const anchors = buildScrollAnchors([{ source: 100, preview: 300 }], 500, 900);
 * mapScrollPosition(anchors, "source", 100); // 300
 * ```
 */
export function mapScrollPosition(
  anchors: readonly ScrollAnchor[],
  from: keyof ScrollAnchor,
  position: number,
): number {
  const to: keyof ScrollAnchor = from === "source" ? "preview" : "source";
  if (anchors.length < 2) return 0;
  const last = anchors[anchors.length - 1];
  if (position <= 0) return 0;
  if (position >= last[from]) return last[to];
  const next = anchors.findIndex((a) => a[from] > position);
  const [a, b] = [anchors[next - 1], anchors[next]];
  return a[to] + ((position - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
}
