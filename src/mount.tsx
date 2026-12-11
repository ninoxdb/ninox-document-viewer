import { createRef } from "react";
import { createRoot } from "react-dom/client";
import {
  NinoxDocumentViewer,
  type NinoxDocumentViewerHandle,
  type NinoxDocumentViewerProps,
} from "./components/NinoxDocumentViewer/NinoxDocumentViewer";

/** A viewer mounted with {@link mountViewer}. */
export interface MountedViewer {
  /** Imperative API; resolves once the viewer has rendered. */
  ready: Promise<NinoxDocumentViewerHandle>;
  /** Re-renders with new props. */
  update(props: NinoxDocumentViewerProps): void;
  /** Unmounts and releases all resources. */
  destroy(): void;
}

/**
 * Mounts the viewer into a DOM element, for hosts that don't use React
 * (e.g. Angular or plain TypeScript).
 *
 * @param element - Container; the viewer fills it, so give it a height.
 * @param props - Initial props.
 * @returns Handle to update or destroy the viewer.
 * @example
 * const viewer = mountViewer(document.getElementById("viewer")!, { file: { bytes, name: "a.pdf" } });
 * const api = await viewer.ready;
 * const xfdf = api.exportXfdf();
 */
export function mountViewer(
  element: HTMLElement,
  props: NinoxDocumentViewerProps = {},
): MountedViewer {
  const root = createRoot(element);
  const ref = createRef<NinoxDocumentViewerHandle>();
  let resolveReady: (handle: NinoxDocumentViewerHandle) => void = () => undefined;
  const ready = new Promise<NinoxDocumentViewerHandle>((resolve) => (resolveReady = resolve));
  const render = (next: NinoxDocumentViewerProps) => {
    root.render(<NinoxDocumentViewer {...next} ref={ref} />);
    queueMicrotask(function check() {
      if (ref.current) resolveReady(ref.current);
      else setTimeout(check, 16);
    });
  };
  render(props);
  return { ready, update: render, destroy: () => root.unmount() };
}
