import { useMemo } from "react";
import { useViewer, useViewerState } from "../context";
import { versionEntries } from "../../state/versions";
import { useVersionLabel } from "./useVersionLabel";

/** LT20: either side above this many lines is too large to compare line by line. */
const MAX_DIFF_LINES = 20_000;

/** Lines of `text`; a trailing line break ends the last line instead of starting a new one. */
function lineCount(text: string): number {
  return (text.match(/\r\n?|\n/g)?.length ?? 0) + (/[\r\n]$/.test(text) ? 0 : 1);
}

/** Header of a compare pane (U4c): version `n`, or the current version when `n` is absent. */
export function PaneLabel({ n }: { n?: number }) {
  return <div className="nxdv-pane-label">{useVersionLabel(n)}</div>;
}

/**
 * Bar above an opened archived version (spec V8): "Version k · date · user" with Back to current,
 * Restore (writers), Delete (spec-version-delete VD2; not for locked versions, LT3) and Compare (root
 * ≥ 1024 px). While comparing Exit compare, Sync scrolling (spec-sync-scroll SS1), Show differences
 * (text, LT19) with the change count (DV2), Restore and Delete; the labels move into the pane headers (U4c).
 */
export function VersionBar() {
  const { store, t, versioning } = useViewer();
  const view = useViewerState((s) => s.versionView);
  // Compare for pages (EF17) and text (LT18).
  const mode = useViewerState((s) => s.mode);
  const comparable = mode === "pdf" || mode === "image" || mode === "text";
  const locked = useViewerState(
    (s) => !!versionEntries(s.versions).find((v) => !v.current && v.n === view?.n)?.locked,
  );
  const diffOn = useViewerState((s) => s.compareDiff);
  const changes = useViewerState((s) => s.diffChanges);
  const versionText = useViewerState((s) => s.versionText);
  const text = useViewerState((s) => s.text);
  const tooLarge = useMemo(
    () =>
      versionText !== null &&
      (lineCount(versionText) > MAX_DIFF_LINES || lineCount(text) > MAX_DIFF_LINES),
    [versionText, text],
  );
  const label = useVersionLabel(view?.n ?? 0);
  const wide = useViewerState((s) => s.wide);
  const sync = useViewerState((s) => s.compareSync);
  const canSync = useViewerState((s) => !!s.comparePeer);
  if (!view || !versioning) return null;
  const show = (next: typeof view | null) => store.setState({ versionView: next });
  return (
    <div className="nxdv-version-bar">
      {!view.compare && <span className="nxdv-version-bar-label">{label}</span>}
      <button type="button" className="nxdv-button" onClick={() => show(null)}>
        {view.compare ? t("exitCompare") : t("backToCurrent")}
      </button>
      {view.compare && canSync && (
        <button
          type="button"
          className="nxdv-button"
          aria-pressed={sync}
          onClick={() => store.setState({ compareSync: !sync })}
        >
          {t("syncScrolling")}
        </button>
      )}
      {/* Hidden until the version text is loaded (C3). */}
      {view.compare && mode === "text" && versionText !== null && (
        <button
          type="button"
          className="nxdv-button"
          aria-pressed={diffOn}
          disabled={tooLarge}
          data-tooltip={tooLarge ? t("diffTooLarge") : undefined}
          onClick={() => store.setState({ compareDiff: !diffOn })}
        >
          {t("showDifferences")}
        </button>
      )}
      {view.compare && diffOn && changes !== null && (
        <span className="nxdv-version-bar-count" role="status">
          {t("diffChanges", { count: changes })}
        </span>
      )}
      {!view.compare && wide && comparable && (
        <button
          type="button"
          className="nxdv-button"
          onClick={() => show({ n: view.n, compare: true })}
        >
          {t("compare")}
        </button>
      )}
      {versioning.canWrite && (
        <button
          type="button"
          className="nxdv-button nxdv-button-primary"
          onClick={() => store.setState({ restoreTarget: view.n, dialog: "restoreVersion" })}
        >
          {t("restore")}
        </button>
      )}
      {versioning.canDelete && !locked && (
        <button
          type="button"
          className="nxdv-button"
          onClick={() => store.setState({ restoreTarget: view.n, dialog: "deleteVersion" })}
        >
          {t("delete")}
        </button>
      )}
    </div>
  );
}
