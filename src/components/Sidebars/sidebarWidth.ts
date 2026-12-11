import { useViewerStateShallow } from "../context";

export type Side = "left" | "right";

const BOUNDS: Record<Side, [number, number]> = { left: [160, 480], right: [240, 560] };
export const SETTING = { left: "leftSidebarWidth", right: "rightSidebarWidth" } as const;
export const CSS_VAR = { left: "--ndv-left-w", right: "--ndv-right-w" } as const;

/**
 * Panel width of a sidebar (left without its rail) and its limits (U2):
 * `max = min(upper, floor(root / 2) − width of the other open sidebar)`, never below the lower bound.
 */
export function useSidebarWidth(side: Side): { width: number; min: number; max: number } {
  return useViewerStateShallow((s) => {
    const [min, upper] = BOUNDS[side];
    const { leftSidebar, rightSidebar } = s.settings;
    const other =
      side === "left"
        ? rightSidebar.open
          ? s.settings.rightSidebarWidth
          : 0
        : leftSidebar.open
          ? s.settings.leftSidebarWidth
          : 0;
    const max = Math.max(min, Math.min(upper, Math.floor(s.rootWidth / 2) - other));
    return { width: Math.min(s.settings[SETTING[side]], max), min, max };
  });
}

/** Style that sizes a sidebar to its width. */
export function sidebarWidthStyle(side: Side, width: number): React.CSSProperties {
  return { [CSS_VAR[side]]: `${width}px` } as React.CSSProperties;
}
