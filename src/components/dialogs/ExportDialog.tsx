import { Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { MessageKey } from "../../lib/i18n";
import type { AnnotationOutput, PdfPermissions, PdfVersion } from "../../lib/model/types";
import type { PageSelection } from "../../lib/pageRange";
import { PageRangeError, resolvePages } from "../../lib/pageRange";
import { selectDoc, type ViewerState } from "../../state/store";
import { useViewer, useViewerState } from "../context";
import { Dialog, Field, Segmented } from "../ui/ui";

const VERSIONS: PdfVersion[] = [
  "1.4",
  "1.5",
  "1.6",
  "1.7",
  "2.0",
  "PDF/A-1b",
  "PDF/A-2b",
  "PDF/A-3b",
];

type Format = "pdf" | "png" | "jpeg";
type PageChoice = PageSelection;

const ANNOTATION_HINTS = {
  include: "includeAnnotationsHint",
  flatten: "flattenAnnotationsHint",
  exclude: "excludeAnnotationsHint",
  burnStamps: "includeAnnotationsHint",
} as const satisfies Record<AnnotationOutput, MessageKey>;

/** Save as / export: PDF (incl. PDF/A), PNG or JPEG, with page range, annotations and protection. */
export function ExportDialog() {
  const open = useViewerState((s) => s.dialog === "export");
  const hasDoc = useViewerState((s) => selectDoc(s) !== null);
  return open && hasDoc ? <ExportForm /> : null;
}

function ExportForm() {
  const { store, controller, runtime, t } = useViewer();
  const open = true;
  const doc = useViewerState(selectDoc)!;
  const mode = useViewerState((s) => s.mode);
  const current = useViewerState((s) => s.currentPage);
  const fileName = useViewerState((s) => s.fileName);
  const author = useViewerState((s) => s.settings.author);
  // Images default to their own format at original size; documents (or printing denied) to PDF.
  const firstSource = doc.pages[0]?.source;
  const imageMime =
    mode === "image" && firstSource?.kind === "image"
      ? runtime.sources.get(firstSource.sourceKey)?.mimeType
      : undefined;
  const [format, setFormat] = useState<Format>(
    controller.printDenied() || !imageMime ? "pdf" : imageMime === "image/jpeg" ? "jpeg" : "png",
  );
  const [name, setName] = useState("");
  const [version, setVersion] = useState<PdfVersion>("1.7");
  const [pages, setPages] = useState<PageChoice>("all");
  const [range, setRange] = useState("");
  const [annotations, setAnnotations] = useState<AnnotationOutput>("include");
  const [flattenForms, setFlattenForms] = useState(false);
  const [protect, setProtect] = useState(false);
  const [userPassword, setUserPassword] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [permissions, setPermissions] = useState<PdfPermissions>({
    printing: "highResolution",
    copying: true,
    modifying: false,
    annotating: true,
    fillingForms: true,
    contentAccessibility: true,
    documentAssembly: false,
  });
  const [dpi, setDpi] = useState(mode === "image" ? 72 : 150);
  const [quality, setQuality] = useState(0.9);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const annotationHintId = useId();
  const flattenFormsHintId = useId();

  // Set when the open confirm asked for this export: the file opens once the export is done.
  const [pendingOpen] = useState(() => store.getState().pendingOpen);
  // The state the last successful export wrote.
  const exported = useRef<ViewerState | null>(null);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const close = () => {
    // Cancelled while it ran: another dialog, or another export, can be open by now.
    if (!mounted.current) return;
    if (!pendingOpen || !exported.current) return store.getState().openDialog(null);
    // The export answered the confirm, also as an image, which leaves the document unsaved.
    store.setState({ dialog: null });
    void controller.openPending(pendingOpen, exported.current);
  };
  const pdfa = version.startsWith("PDF/A");
  // PR4: an encrypted PDF is exported with its own protection, which PDF/A and PDF 1.4 cannot carry.
  const encrypted = mode === "pdf" && !!controller.firstSource()?.encrypted;
  const printBlocked = controller.printDenied() ? t("printDenied") : undefined;
  // PDF/A forbids encryption; PDF 1.4 has no object streams, so the library leaves strings unencrypted.
  const noProtection = encrypted
    ? "protectionKept"
    : pdfa
      ? "pdfaNoProtection"
      : version === "1.4"
        ? "pdf14NoProtection"
        : null;
  const effectiveName = name || fileName;
  // Images cannot carry editable annotations, so "include" shows as "flatten" there.
  const annotationChoice =
    format === "pdf" ? annotations : annotations === "exclude" ? "exclude" : "flatten";

  const run = async () => {
    setError(null);
    setWarnings([]);
    let pageIndices: number[];
    try {
      pageIndices = resolvePages(pages, range, current, doc.pages.length);
    } catch (e) {
      setError(e instanceof PageRangeError ? e.message : String(e));
      return;
    }
    if (protect && format === "pdf" && noProtection) {
      setError(t(noProtection));
      return;
    }
    const options = {
      version,
      pageIndices,
      annotations,
      flattenForms,
      protection:
        protect && format === "pdf" && (userPassword || ownerPassword)
          ? { userPassword, ownerPassword: ownerPassword || userPassword, permissions }
          : null,
      title: effectiveName.replace(/\.[^.]+$/, ""),
      author,
    };
    setBusy(true);
    const written = store.getState();
    try {
      const notes =
        format === "pdf"
          ? await controller.exportDocument({ format, fileName: effectiveName, options })
          : await controller.exportDocument({
              format,
              fileName: effectiveName,
              options,
              dpi: mode === "image" && dpi === 72 ? 72 : dpi,
              quality,
            });
      exported.current = written;
      if (notes.length > 0) setWarnings(notes);
      else {
        store.getState().toast(t("exported", { name: effectiveName }), "success");
        close();
      }
    } catch (e) {
      setError(controller.describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const permission = (key: keyof Omit<PdfPermissions, "printing">, label: string) => (
    <label>
      <input
        type="checkbox"
        checked={permissions[key]}
        onChange={(e) => setPermissions({ ...permissions, [key]: e.target.checked })}
      />{" "}
      {label}
    </label>
  );

  return (
    <Dialog
      title={t("exportTitle")}
      open={open}
      onClose={close}
      wide
      footer={
        <>
          <button type="button" className="ndv-button" onClick={close}>
            {warnings.length > 0 ? t("close") : t("cancel")}
          </button>
          <button
            type="button"
            className="ndv-button ndv-button-primary"
            disabled={busy}
            onClick={() => void run()}
          >
            {busy ? <Loader2 size={16} className="ndv-spin" /> : null}{" "}
            {busy ? t("exporting") : t("export")}
          </button>
        </>
      }
    >
      <div className="ndv-form-grid">
        <Field label={t("fileName")}>
          <input value={effectiveName} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Segmented
          label={t("format")}
          value={format}
          options={[
            { value: "pdf", label: "PDF" },
            { value: "png", label: "PNG", disabledReason: printBlocked },
            { value: "jpeg", label: "JPEG", disabledReason: printBlocked },
          ]}
          onChange={setFormat}
        />
        {format === "pdf" && (
          <Field label={t("pdfVersion")} hint={pdfa ? t("pdfaHint") : t("pdfVersionHint")}>
            <select value={version} onChange={(e) => setVersion(e.target.value as PdfVersion)}>
              {VERSIONS.map((v) => (
                <option
                  key={v}
                  value={v}
                  disabled={encrypted && (v.startsWith("PDF/A") || v === "1.4")}
                >
                  {v.startsWith("PDF/A") ? v : `PDF ${v}`}
                </option>
              ))}
            </select>
          </Field>
        )}
        {format !== "pdf" && (
          <div className="ndv-field-row">
            <Field label={t("resolution")}>
              <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
                {mode === "image" && <option value={72}>100 % (original)</option>}
                <option value={96}>96 dpi</option>
                <option value={150}>150 dpi</option>
                <option value={200}>200 dpi</option>
                <option value={300}>300 dpi</option>
              </select>
            </Field>
            {format === "jpeg" && (
              <Field label={t("quality")}>
                <input
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.05}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                />
              </Field>
            )}
          </div>
        )}
        <fieldset className="ndv-fieldset">
          <legend>{t("pageRange")}</legend>
          <Segmented
            label={t("pageRange")}
            value={pages}
            options={[
              { value: "all", label: t("allPages") },
              { value: "current", label: t("currentPage") },
              { value: "range", label: t("customRange") },
            ]}
            onChange={setPages}
          />
          {pages === "range" && (
            <input
              aria-label={t("customRange")}
              placeholder={t("rangePlaceholder")}
              value={range}
              onChange={(e) => setRange(e.target.value)}
            />
          )}
        </fieldset>
        <fieldset className="ndv-fieldset">
          <legend>{t("annotationsOutput")}</legend>
          <Segmented
            label={t("annotationsOutput")}
            value={annotationChoice}
            describedBy={annotationHintId}
            options={[
              ...(format === "pdf"
                ? [{ value: "include" as const, label: t("includeAnnotations") }]
                : []),
              { value: "flatten", label: t("flattenAnnotations") },
              { value: "exclude", label: t("excludeAnnotations") },
            ]}
            onChange={setAnnotations}
          />
          <p id={annotationHintId} className="ndv-field-hint" aria-live="polite">
            {t(ANNOTATION_HINTS[annotationChoice])}
          </p>
          {format === "pdf" && doc.fields.length > 0 && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={flattenForms}
                  aria-describedby={flattenFormsHintId}
                  onChange={(e) => setFlattenForms(e.target.checked)}
                />{" "}
                {t("flattenForms")}
              </label>
              <p id={flattenFormsHintId} className="ndv-field-hint">
                {t("flattenFormsHint")}
              </p>
            </>
          )}
        </fieldset>
        {format === "pdf" && (
          <fieldset className="ndv-fieldset" disabled={!!noProtection}>
            <legend>
              <label>
                <input
                  type="checkbox"
                  checked={protect && !noProtection}
                  disabled={!!noProtection}
                  onChange={(e) => setProtect(e.target.checked)}
                />{" "}
                {t("protect")}
              </label>
            </legend>
            {noProtection && <p className="ndv-field-hint">{t(noProtection)}</p>}
            {protect && !noProtection && (
              <>
                <div className="ndv-field-row">
                  <Field label={t("userPassword")}>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={userPassword}
                      onChange={(e) => setUserPassword(e.target.value)}
                    />
                  </Field>
                  <Field label={t("ownerPassword")}>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                    />
                  </Field>
                </div>
                <div className="ndv-checks">
                  <label>
                    <input
                      type="checkbox"
                      checked={permissions.printing !== "none"}
                      onChange={(e) =>
                        setPermissions({
                          ...permissions,
                          printing: e.target.checked ? "highResolution" : "none",
                        })
                      }
                    />{" "}
                    {t("allowPrinting")}
                  </label>
                  {permission("copying", t("allowCopying"))}
                  {permission("modifying", t("allowModifying"))}
                  {permission("annotating", t("allowAnnotating"))}
                  {permission("fillingForms", t("allowForms"))}
                </div>
              </>
            )}
          </fieldset>
        )}
      </div>
      {error && (
        <p className="ndv-error" role="alert">
          {error}
        </p>
      )}
      {warnings.length > 0 && (
        <div className="ndv-warnings" role="status">
          <p>{t("exportWarnings")}</p>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
