import "@fontsource/caveat/latin-400.css";
import "@fontsource/dancing-script/latin-400.css";
import "@fontsource/great-vibes/latin-400.css";
import "@fontsource/homemade-apple/latin-400.css";
import "@fontsource/sacramento/latin-400.css";
import { Download, Eraser, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createStamp } from "../../lib/annotations/create";
import { addAnnotations } from "../../lib/model/mutations";
import { createId } from "../../lib/model/id";
import type { Point, StampAnnotation, StampAppearance } from "../../lib/model/types";
import {
  LibraryFormatError,
  mergeLibrary,
  parseLibrary,
  serializeLibrary,
  type LibraryItem,
  type LibraryKind,
  type LibraryList,
} from "../../lib/storage/library";
import { buildSigningLine, layoutSigningLine } from "../../lib/annotations/signingLine";
import { normalizeStrokes } from "../../lib/annotations/strokes";
import { selectDoc } from "../../state/store";
import { appearanceAspect } from "./appearance";
import { AnnotationShape } from "../annotations/AnnotationShape";
import { measureText } from "../annotations/fonts";
import { useViewer, useViewerState } from "../context";
import { Dialog, Field, IconButton, Segmented } from "../ui/ui";

/** Small rendering of a stamp or signature appearance. */
export function AppearancePreview({
  appearance,
  width,
  height,
}: {
  appearance: StampAppearance;
  width: number;
  height: number;
}) {
  const fake: StampAnnotation = {
    id: "preview",
    pageId: "preview",
    type: "stamp",
    rect: [0, 0, width, height],
    color: "#000000",
    opacity: 1,
    author: "",
    subject: "",
    contents: "",
    createdAt: "",
    modifiedAt: "",
    status: "none",
    replies: [],
    locked: false,
    appearance,
    isSignature: false,
    rotation: 0,
  };
  return (
    <svg className="ndv-preview" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <g transform={`matrix(1 0 0 -1 0 ${height})`}>
        <AnnotationShape annotation={fake} />
      </g>
    </svg>
  );
}

interface Choice {
  label: string;
  options: Array<{ label: string; disabled?: boolean; onSelect: () => void }>;
}

/**
 * Library import/export buttons shared by the signature and stamp dialogs. With workspace stamps
 * (addendum L9/L10) a stamp manager picks the set to export and the list to import into; files
 * never carry the scope.
 */
export function LibraryTransfer({ kind }: { kind: LibraryKind }) {
  const { store, controller, t, allowSave } = useViewer();
  const items = useViewerState((s) => s.library[kind]);
  const shared = useViewerState((s) => s.library["workspace-stamps"]);
  const workspace = useViewerState((s) => (kind === "stamps" ? s.workspaceStamps : null));
  const manage = workspace?.canManage === true;
  const [choice, setChoice] = useState<Choice | null>(null);
  const toastError = (e: unknown) =>
    store.getState().toast(e instanceof LibraryFormatError ? e.message : String(e), "error");

  const importInto = async (target: LibraryList, incoming: LibraryItem[]) => {
    const lists = store.getState().library;
    // No id in both the user's and the workspace list (L10).
    const otherIds = new Set(
      (workspace ? lists[target === "stamps" ? "workspace-stamps" : "stamps"] : []).map(
        (i) => i.id,
      ),
    );
    const renamed = incoming.map((i) => (otherIds.has(i.id) ? { ...i, id: createId() } : i));
    try {
      if (await controller.saveLibrary(target, mergeLibrary(lists[target], renamed)))
        store.getState().toast(t("libraryImported", { count: incoming.length }), "success");
    } catch (e) {
      toastError(e);
    }
  };

  const exportItems = (set: readonly LibraryItem[]) =>
    void import("../../lib/platform/browserPlatform.browser").then((m) =>
      m.browserPlatform.saveFile(
        serializeLibrary(kind, set),
        `ninoxdocumentviewer-${kind}.json`,
        "application/json",
      ),
    );

  // Without save actions (the apps) the browser's file download and picker are not available.
  if (!allowSave) return null;
  return (
    <div className="ndv-library-transfer">
      <IconButton
        label={t("importLibrary")}
        text={t("importLibrary")}
        icon={<Upload size={14} />}
        onClick={async () => {
          const [file] = await import("../../lib/platform/browserPlatform.browser").then((m) =>
            m.browserPlatform.pickFiles(".json,application/json", false),
          );
          if (!file) return;
          let incoming: LibraryItem[];
          try {
            incoming = parseLibrary(kind, await file.text());
          } catch (e) {
            toastError(e);
            return;
          }
          if (!manage) return void importInto(kind, incoming);
          setChoice({
            label: t("importTarget"),
            options: [
              { label: t("onlyMe"), onSelect: () => void importInto("stamps", incoming) },
              {
                label: t("workspace"),
                onSelect: () => void importInto("workspace-stamps", incoming),
              },
            ],
          });
        }}
      />
      <IconButton
        label={t("exportLibrary")}
        text={t("exportLibrary")}
        icon={<Download size={14} />}
        disabled={items.length === 0 && (!manage || shared.length === 0)}
        onClick={() =>
          manage
            ? setChoice({
                label: t("exportLibrary"),
                options: [
                  {
                    label: t("myStamps"),
                    disabled: items.length === 0,
                    onSelect: () => exportItems(items),
                  },
                  {
                    label: t("workspaceStamps"),
                    disabled: shared.length === 0,
                    onSelect: () => exportItems(shared),
                  },
                ],
              })
            : exportItems(items)
        }
      />
      {choice && (
        <div className="ndv-library-choice" role="group" aria-label={choice.label}>
          <span>{choice.label}</span>
          {[
            ...choice.options,
            { label: t("cancel"), disabled: false, onSelect: () => undefined },
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              className="ndv-btn ndv-btn-text"
              disabled={option.disabled}
              onClick={() => {
                setChoice(null);
                option.onSelect();
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Captures strokes on a canvas; returns them normalized to their bounding box. */
function DrawPad({
  color,
  width,
  onChange,
}: {
  color: string;
  width: number;
  onChange: (strokes: Point[][]) => void;
}) {
  const { t } = useViewer();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Point[][]>([]);
  const drawing = useRef(false);

  const redraw = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = color;
    ctx.lineWidth = width * 1.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of strokes.current) {
      ctx.beginPath();
      stroke.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      if (stroke.length === 1) ctx.lineTo(stroke[0].x + 0.1, stroke[0].y);
      ctx.stroke();
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    redraw();
  });

  const point = (e: React.PointerEvent): Point => {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  return (
    <div className="ndv-drawpad">
      <canvas
        ref={canvasRef}
        aria-label={t("drawHere")}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          strokes.current.push([point(e)]);
          redraw();
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
          const stroke = strokes.current[strokes.current.length - 1];
          for (const ev of events) {
            const box = canvasRef.current!.getBoundingClientRect();
            stroke.push({ x: ev.clientX - box.left, y: ev.clientY - box.top });
          }
          redraw();
        }}
        onPointerUp={() => {
          drawing.current = false;
          onChange(strokes.current.map((s) => [...s]));
        }}
      />
      <span className="ndv-drawpad-line">{t("drawHere")}</span>
      <IconButton
        className="ndv-drawpad-clear"
        label={t("clear")}
        icon={<Eraser size={16} />}
        onClick={() => {
          strokes.current = [];
          redraw();
          onChange([]);
        }}
      />
    </div>
  );
}

const SCRIPT_FONTS = [
  "'Snell Roundhand', 'Segoe Script', 'Brush Script MT', cursive",
  "'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive",
  "Georgia, 'Times New Roman', serif",
  // Bundled via @fontsource (OFL-1.1, Apache-2.0 for Homemade Apple), so they look the same on every OS.
  "'Dancing Script', cursive",
  "'Great Vibes', cursive",
  "'Sacramento', cursive",
  "'Caveat', cursive",
  "'Homemade Apple', cursive",
];

function typedSignature(text: string, font: string, color: string): string {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const size = 96;
  ctx.font = `${size}px ${font}`;
  const width = Math.ceil(ctx.measureText(text).width) + 40;
  canvas.width = width;
  canvas.height = Math.round(size * 1.6);
  ctx.font = `${size}px ${font}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 20, canvas.height / 2);
  return canvas.toDataURL("image/png");
}

/** Longest edge of an uploaded signature image and largest data URL (spec L4). */
const MAX_IMAGE_EDGE = 1200;
// The host may store a library item of at most 512 KiB serialized (spec L2); 1 KiB stays free for id, name and keys.
const MAX_DATA_URL_LENGTH = 512 * 1024 - 1024;

/**
 * Scales an uploaded image to at most {@link MAX_IMAGE_EDGE} px on its long edge and re-encodes it
 * (JPEG stays JPEG, everything else becomes PNG), so library items stay small enough to sync.
 * Resolves to null when the data URL is still longer than {@link MAX_DATA_URL_LENGTH}.
 */
async function downscaleImage(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = file.type === "image/jpeg" || /\.jpe?g$/i.test(file.name);
  const type = jpeg ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  if (!blob) return null;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      resolve(dataUrl.length > MAX_DATA_URL_LENGTH ? null : dataUrl);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Create, save, import/export and place handwritten signatures. */
export function SignatureDialog() {
  const open = useViewerState((s) => s.dialog === "signature");
  return open ? <SignatureEditor /> : null;
}

/** Height of a signing line at the bottom of a box `width` wide, as `AnnotationShape` lays it out. */
const lineHeight = (line: string | undefined, width: number) =>
  line === undefined
    ? 0
    : layoutSigningLine(line, width, (s, size) =>
        measureText(s, { family: "Helvetica", size, bold: false, italic: false }),
      ).height;

function SignatureEditor() {
  const { store, runtime, controller, t, signingLine } = useViewer();
  const saved = useViewerState((s) => s.library.signatures);
  const signFieldId = useViewerState((s) => s.signFieldId);
  const author = useViewerState((s) => s.settings.author);
  const [mode, setMode] = useState<"saved" | "draw" | "type" | "image">(() =>
    saved.length > 0 ? "saved" : "draw",
  );
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [typed, setTyped] = useState("");
  const [font, setFont] = useState(SCRIPT_FONTS[0]);
  const [color, setColor] = useState("#1F2A6B");
  const [image, setImage] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [save, setSave] = useState(true);
  const [name, setName] = useState("");
  // SL2: "optional" starts unchecked and is not remembered; "always" cannot be unchecked.
  const [addLine, setAddLine] = useState(signingLine?.mode === "always");

  const close = () => store.setState({ dialog: null, signFieldId: null });

  const place = async (appearance: StampAppearance) => {
    const aspect = await appearanceAspect(appearance);
    const s = store.getState();
    const doc = selectDoc(s);
    const field = signFieldId ? doc?.fields.find((w) => w.id === signFieldId) : undefined;
    const line =
      signingLine && addLine
        ? buildSigningLine(signingLine.userName, signingLine.userId, new Date(), signingLine.label)
        : undefined;
    close();
    if (field && doc) {
      const [x1, y1, x2, y2] = field.rect;
      const fw = x2 - x1;
      const fh = y2 - y1;
      // SL4: signature plus line fit the field; the signature shrinks and keeps its aspect ratio.
      const width = Math.min(fw, Math.max(fh - lineHeight(line, fw), 1) * aspect);
      const height = Math.min(fh, width / aspect + lineHeight(line, width));
      const stamp = createStamp(
        {
          pageId: field.pageId,
          author,
          authorId: s.identity.authorId,
          now: new Date().toISOString(),
        },
        appearance,
        { x: x1 + fw / 2, y: y1 + fh / 2 },
        width,
        height,
        true,
      );
      runtime.ownItemIds.add(stamp.id);
      s.commit((d) => addAnnotations(d, [line ? { ...stamp, signingLine: line } : stamp]));
      return;
    }
    const width = 160;
    store.setState({
      pending: {
        appearance,
        isSignature: true,
        width,
        height: width / aspect + lineHeight(line, width),
        ...(line && { signingLine: line }),
      },
      tool: "signature",
    });
  };

  const create = async () => {
    let appearance: StampAppearance | null = null;
    if (mode === "draw" && strokes.length > 0) {
      const normalized = normalizeStrokes(strokes, 4);
      appearance = {
        kind: "ink",
        strokes: normalized.strokes,
        color,
        strokeWidth: 1.6,
        aspectRatio: normalized.aspectRatio,
      };
    } else if (mode === "type" && typed.trim()) {
      // The canvas draws nothing for a web font that is not loaded yet.
      await document.fonts?.load(`96px ${font}`, typed);
      appearance = { kind: "image", dataUrl: typedSignature(typed.trim(), font, color) };
    } else if (mode === "image" && image) {
      appearance = { kind: "image", dataUrl: image };
    }
    if (!appearance) return;
    if (save) {
      const item: LibraryItem = {
        id: createId(),
        name: name || typed || author || t("toolSignature"),
        createdAt: new Date().toISOString(),
        appearance,
      };
      await controller.saveLibrary("signatures", [...saved, item]);
    }
    await place(appearance);
  };

  return (
    <Dialog
      title={t("createSignature")}
      open
      onClose={close}
      wide
      footer={
        mode !== "saved" ? (
          <>
            <label className="ndv-inline-check">
              <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />{" "}
              {t("saveSignature")}
            </label>
            <button type="button" className="ndv-button" onClick={close}>
              {t("cancel")}
            </button>
            <button
              type="button"
              className="ndv-button ndv-button-primary"
              onClick={() => void create()}
            >
              {t("useSignature")}
            </button>
          </>
        ) : undefined
      }
    >
      <Segmented
        label={t("createSignature")}
        value={mode}
        options={[
          { value: "saved", label: t("savedSignatures") },
          { value: "draw", label: t("draw") },
          { value: "type", label: t("type") },
          { value: "image", label: t("image") },
        ]}
        onChange={setMode}
      />
      {mode === "saved" && (
        <>
          {saved.length === 0 ? (
            <p className="ndv-empty">{t("noSavedSignatures")}</p>
          ) : (
            <ul className="ndv-library-grid">
              {saved.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="ndv-library-item"
                    onClick={() => void place(item.appearance)}
                    // Named by its visible name; unnamed signatures fall back to the action.
                    aria-label={item.name ? undefined : t("useSignature")}
                    data-tooltip={t("useSignature")}
                  >
                    <AppearancePreview
                      appearance={item.appearance}
                      width={
                        item.appearance.kind === "ink" ? 60 * item.appearance.aspectRatio : 180
                      }
                      height={60}
                    />
                    <span>{item.name}</span>
                  </button>
                  <IconButton
                    label={t("delete")}
                    icon={<Trash2 size={14} />}
                    onClick={() =>
                      void controller.saveLibrary(
                        "signatures",
                        saved.filter((s) => s.id !== item.id),
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          )}
          <LibraryTransfer kind="signatures" />
        </>
      )}
      {signingLine && (
        <div>
          <label className="ndv-inline-check">
            <input
              type="checkbox"
              checked={addLine}
              disabled={signingLine.mode === "always"}
              onChange={(e) => setAddLine(e.target.checked)}
            />{" "}
            {t("addSigningLine")}
          </label>
          {addLine && <p className="ndv-field-hint">{t("signingLineNote")}</p>}
        </div>
      )}
      {mode !== "saved" && (
        <div className="ndv-signature-editor">
          <div className="ndv-field-row">
            <Field label={t("signatureName")}>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={author} />
            </Field>
            <Field label={t("color")}>
              <span className="ndv-color">
                {["#1F2A6B", "#111827", "#1D4ED8", "#B91C1C"].map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="ndv-swatch"
                    style={{ background: c }}
                    aria-label={c}
                    data-tooltip={c}
                    aria-pressed={color === c}
                    onClick={() => setColor(c)}
                  />
                ))}
              </span>
            </Field>
          </div>
          {mode === "draw" && <DrawPad color={color} width={2} onChange={setStrokes} />}
          {mode === "type" && (
            <>
              <input
                className="ndv-typed-input"
                value={typed}
                placeholder={t("typeYourName")}
                aria-label={t("typeYourName")}
                onChange={(e) => setTyped(e.target.value)}
              />
              <div className="ndv-typed-options" role="radiogroup" aria-label={t("font")}>
                {SCRIPT_FONTS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={font === f}
                    style={{ fontFamily: f, color }}
                    onClick={() => setFont(f)}
                  >
                    {typed || t("typeYourName")}
                  </button>
                ))}
              </div>
            </>
          )}
          {mode === "image" && (
            <div className="ndv-image-pick">
              <input
                type="file"
                accept="image/png,image/jpeg"
                aria-label={t("upload")}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setImage(null);
                  setImageError(null);
                  downscaleImage(file).then(
                    (dataUrl) => (dataUrl ? setImage(dataUrl) : setImageError(t("imageTooLarge"))),
                    (error: unknown) => {
                      console.error(
                        "NinoxDocumentViewer: signature image could not be read",
                        error,
                      );
                      setImageError(t("errorTitle"));
                    },
                  );
                }}
              />
              {image && <img src={image} alt="" />}
              {imageError && (
                <p className="ndv-error" role="alert">
                  {imageError}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
