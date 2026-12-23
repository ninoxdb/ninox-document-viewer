import { AlertTriangle, FileText, FolderOpen, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { DocumentModel } from "../../lib/model/types";
import { languageLabel, textFormats } from "../../lib/text/languages";
import { useViewer, useViewerState } from "../context";

const TEXT_FORMATS = textFormats();
/** A start page in a box smaller than this gets the one-line layout (`data-compact`). */
const COMPACT_HEIGHT = 340;
const COMPACT_WIDTH = 440;
const extensionList = (extensions: string[]) => extensions.map((e) => `.${e}`).join(", ");

/** A sample document offered on the start screen. */
export interface SampleDocument {
  name: string;
  url: string;
}

/** Start screen: drop zone, file picker, samples; also shows loading and errors. */
export function EmptyState({ samples }: { samples: SampleDocument[] }) {
  const { controller, store, t, hostFile, hostPicks } = useViewer();
  const status = useViewerState((s) => s.status);
  const message = useViewerState((s) => s.loadingMessage);
  const error = useViewerState((s) => s.error);
  const formatsHeadingId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const loading = status === "loading";

  // A small host box (function field) or phone gets the one-line layout; old browsers have no observer.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      setCompact(el.clientHeight < COMPACT_HEIGHT || el.clientWidth < COMPACT_WIDTH),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);

  if (loading) {
    return (
      <div className="ndv-empty-state" aria-busy="true">
        <Loader2 size={32} className="ndv-spin" aria-hidden="true" />
        <p>{message || t("loading")}</p>
      </div>
    );
  }

  const openSample = async (sample: SampleDocument) => {
    const choice = controller.chooseFile();
    store.setState({ status: "loading", loadingMessage: t("loading") });
    try {
      const response = await fetch(sample.url);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      await controller.open({ bytes, name: sample.name }, undefined, choice);
    } catch (e) {
      if (controller.isOutdated(choice)) return;
      store.setState({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  };

  // Upload mode: the long list is collapsed so the Open button stays in view in a small box.
  const Formats = hostPicks ? "details" : "section";

  return (
    <div ref={rootRef} className="ndv-empty-state" data-compact={compact ? "" : undefined}>
      {status === "error" && (
        <div className="ndv-error-box" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>{t("errorTitle")}</strong>
            <p>{error}</p>
          </div>
        </div>
      )}
      <div className="ndv-dropzone">
        <FileText size={40} aria-hidden="true" />
        <h2>{t("dropTitle")}</h2>
        <p>{t("dropHint")}</p>
        {!hostFile && (
          <button
            type="button"
            className="ndv-button ndv-button-primary"
            onClick={() => void controller.pickAndOpen()}
          >
            <FolderOpen size={16} aria-hidden="true" /> {t("openFile")}
          </button>
        )}
      </div>
      {samples.length > 0 && !hostFile && (
        <div className="ndv-samples">
          <h3>{t("samples")}</h3>
          <ul>
            {samples.map((s) => (
              <li key={s.url}>
                <button type="button" className="ndv-sample" onClick={() => void openSample(s)}>
                  <FileText size={16} aria-hidden="true" /> {s.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Formats className="ndv-formats" aria-labelledby={hostPicks ? undefined : formatsHeadingId}>
        {hostPicks ? (
          <summary>{t("supportedFormats")}</summary>
        ) : (
          <h3 id={formatsHeadingId}>{t("supportedFormats")}</h3>
        )}
        <dl>
          <div>
            <dt>PDF</dt>
            <dd>.pdf</dd>
          </div>
          <div>
            <dt>{t("formatImages")}</dt>
            <dd>
              .png, .jpg, .jpeg, .gif, .bmp, .webp, .heic, .heif, .avif ({t("whereSupported")})
            </dd>
          </div>
          <div>
            <dt>Word</dt>
            <dd>.docx</dd>
          </div>
          <div>
            <dt>PowerPoint</dt>
            <dd>.pptx</dd>
          </div>
          <div>
            <dt>Excel</dt>
            <dd>.xlsx</dd>
          </div>
          <div>
            <dt>{t("formatCad")}</dt>
            <dd>.dxf</dd>
          </div>
        </dl>
        <h4>{t("formatText")}</h4>
        <dl className="ndv-formats-text">
          {TEXT_FORMATS.map((format) => (
            <div key={format.language}>
              <dt>{languageLabel(format.language) ?? t("plainText")}</dt>
              <dd>{extensionList(format.extensions)}</dd>
            </div>
          ))}
        </dl>
      </Formats>
    </div>
  );
}

/** Toast messages at the bottom of the viewer. */
export function Toasts() {
  const { store, t } = useViewer();
  const toasts = useViewerState((s) => s.toasts);
  return (
    <div className="ndv-toasts" aria-live="polite">
      {toasts.map((toast) => (
        <ToastItem
          key={toast.id}
          closeLabel={t("close")}
          id={toast.id}
          kind={toast.kind}
          message={toast.message}
          undoOf={toast.undoOf}
          onDone={() => store.getState().dismissToast(toast.id)}
        />
      ))}
    </div>
  );
}

function ToastItem({
  closeLabel,
  kind,
  message,
  undoOf,
  onDone,
}: {
  closeLabel: string;
  id: number;
  kind: string;
  message: string;
  undoOf?: DocumentModel;
  onDone: () => void;
}) {
  const { store, t } = useViewer();
  // Undo only while the document is still exactly what the delete made (issue #94 D3).
  // Not while a version is shown: the current document is hidden then (keys are off there too).
  const canUndo = useViewerState(
    (s) => !!undoOf && s.history?.present === undoOf && !s.readOnly && !s.versionView,
  );
  return (
    <div
      className="ndv-toast"
      data-kind={kind}
      data-undo={undoOf ? "" : undefined}
      role={kind === "error" ? "alert" : "status"}
      onAnimationEnd={(e) => e.animationName === "ndv-toast-out" && onDone()}
    >
      {message}
      {canUndo && (
        <button
          type="button"
          className="ndv-toast-undo"
          onClick={() => {
            if (store.getState().history?.present === undoOf) store.getState().undo();
            onDone();
          }}
        >
          {t("undo")}
        </button>
      )}
      <button type="button" aria-label={closeLabel} data-tooltip={closeLabel} onClick={onDone}>
        ×
      </button>
    </div>
  );
}
