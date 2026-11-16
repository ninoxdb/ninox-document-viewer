import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { TextMerge as MergeHandle } from "../../lib/text/merge.browser";
import { PaneLabel } from "../Chrome/VersionBar";
import { useVersionLabel } from "../Chrome/useVersionLabel";
import { useViewer, useViewerState } from "../context";

/**
 * "Show differences" (DV1): version `n` left and the current text right in one merge view, in place
 * of both compare panes. CodeMirror's merge code is downloaded on first use.
 */
export function TextMerge({ n }: { n: number }) {
  const { runtime, store } = useViewer();
  const version = useViewerState((s) => s.versionText);
  const current = useViewerState((s) => s.text);
  const lineNumbers = useViewerState((s) => s.settings.textLineNumbers);
  const zoom = useViewerState((s) => s.zoom);
  const versionLabel = useVersionLabel(n);
  const currentLabel = useVersionLabel(undefined);
  const language = runtime.textFile?.language ?? "plaintext";
  const hostRef = useRef<HTMLDivElement>(null);
  const [merge, setMerge] = useState<MergeHandle | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || version === null) return;
    let cancelled = false;
    let created: MergeHandle | null = null;
    void import("../../lib/text/merge.browser")
      .then(({ createTextMerge }) =>
        createTextMerge(host, { version, current, language, lineNumbers }),
      )
      .then(
        (instance) => {
          if (cancelled) return instance.destroy();
          setMerge((created = instance));
          store.setState({ diffChanges: instance.changes });
        },
        (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
      );
    return () => {
      cancelled = true;
      created?.destroy();
      setMerge(null);
      store.setState({ diffChanges: null });
    };
  }, [version, current, language, lineNumbers, store]);

  // The version list can arrive after the merge view; its labels follow without a rebuild.
  useEffect(
    () => merge?.setLabels(versionLabel, currentLabel),
    [merge, versionLabel, currentLabel],
  );

  return (
    <div className="nxdv-text-merge">
      <div className="nxdv-text-merge-labels">
        <PaneLabel n={n} />
        <PaneLabel />
      </div>
      {error && (
        <p className="nxdv-error" role="alert">
          {error}
        </p>
      )}
      <div
        ref={hostRef}
        className="nxdv-text-merge-host"
        style={{ "--nxdv-text-size": `${13 * zoom}px` } as CSSProperties}
      />
    </div>
  );
}
