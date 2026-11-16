import { useRef } from "react";
import { useViewer } from "../context";
import { CSS_VAR, SETTING, useSidebarWidth, type Side } from "./sidebarWidth";

const KEY_STEP = 16;

/**
 * Drag handle on the inner edge of a sidebar (U2), also usable by keyboard. A pointer drag resizes
 * the sidebar directly and stores the width once on release, so thumbnails re-render only then.
 */
export function ResizeHandle({ side }: { side: Side }) {
  const { store, controller, t } = useViewer();
  const { width, min, max } = useSidebarWidth(side);
  const drag = useRef<{ x: number; width: number; now: number } | null>(null);
  // Towards the document widens: right for the left sidebar, left for the right one.
  const dir = side === "left" ? 1 : -1;
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)));
  const commit = (value: number) =>
    store.getState().updateSettings({ [SETTING[side]]: clamp(value) });
  const endDrag = () => {
    if (!drag.current) return;
    commit(drag.current.now);
    drag.current = null;
    // Written at once, not debounced: a reload right after the drag would otherwise lose it.
    controller.flushSettings();
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      className="nxdv-resize"
      data-side={side}
      aria-orientation="vertical"
      aria-label={t("resizePanel")}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={`${width} px`}
      onKeyDown={(e) => {
        const next =
          e.key === "ArrowRight"
            ? width + dir * KEY_STEP
            : e.key === "ArrowLeft"
              ? width - dir * KEY_STEP
              : e.key === "Home"
                ? min
                : e.key === "End"
                  ? max
                  : null;
        if (next === null) return;
        // Arrow keys would otherwise move a selected annotation.
        e.preventDefault();
        e.stopPropagation();
        commit(next);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, width, now: width };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        drag.current.now = clamp(drag.current.width + dir * (e.clientX - drag.current.x));
        e.currentTarget.parentElement?.style.setProperty(CSS_VAR[side], `${drag.current.now}px`);
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    />
  );
}
