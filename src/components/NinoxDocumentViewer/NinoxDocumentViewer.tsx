import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { createHistory } from "../../lib/history";
import { PRODUCER } from "../../lib/export/metadata";
import { createTranslator, resolveLocale } from "../../lib/i18n";
import type { DocumentModel, PdfExportOptions } from "../../lib/model/types";
import {
  addAnnotations,
  deleteAnnotations,
  deleteWidgets,
  updateAnnotation,
} from "../../lib/model/mutations";
import { moveWidgets, selectionUnits } from "../../lib/model/formDesign";
import { copyAnnotations, pasteAnnotations } from "../../lib/annotations/clipboard";
import { translateAnnotation } from "../../lib/annotations/ops";
import { canEdit } from "../../lib/annotations/ownership";
import { setPdfjsAssetsUrl } from "../../lib/pdf/pdfjs.browser";
import { browserPlatform } from "../../lib/platform/browserPlatform.browser";
import type { PlatformAdapter } from "../../lib/platform/types";
import {
  createIndexedDbStore,
  createMemoryStore,
  type KeyValueStore,
} from "../../lib/storage/kvStore";
import {
  parseSettings,
  resolveTheme,
  SETTINGS_KEY,
  type Design,
  type ThemePreference,
} from "../../lib/storage/settings";
import { ViewerController, readFile, type InputFile } from "../../state/controller.browser";
import { ViewerRuntime } from "../../state/runtime.browser";
import {
  commitDelete,
  createViewerStore,
  selectDirty,
  selectDoc,
  type ViewerState,
  type ViewerStore,
} from "../../state/store";
import { changesStructure } from "../../state/structural";
import { refreshVersions } from "../../state/versions";
import { hostSave, isAppShortcut, printDocument, saveDocument } from "../Chrome/documentActions";
import { EmptyState, Toasts, type SampleDocument } from "../Chrome/EmptyState";
import { CloseButton, MainMenu } from "../Chrome/MainMenu";
import { Ribbon } from "../Chrome/Ribbon";
import { SearchBar } from "../Chrome/SearchBar";
import { StatusBar } from "../Chrome/StatusBar";
import { TopBar } from "../Chrome/TopBar";
import { PaneLabel, VersionBar } from "../Chrome/VersionBar";
import { useViewer, ViewerContext, type ViewerContextValue } from "../context";
import { ExportDialog } from "../dialogs/ExportDialog";
import { PrintDialog } from "../dialogs/PrintDialog";
import { SignatureDialog } from "../dialogs/SignatureDialog";
import {
  ClearCommentsDialog,
  CloseAskDialog,
  OpenAskDialog,
  DiscardDialog,
  PasswordDialog,
  RadioOptionsDialog,
  SettingsDialog,
  ShortcutsDialog,
  StructuralConfirmDialog,
} from "../dialogs/SimpleDialogs";
import { ProtectDialog } from "../dialogs/ProtectDialog";
import { StampDialog } from "../dialogs/StampDialog";
import {
  CreateVersionDialog,
  DocumentInfoDialog,
  FlattenDialog,
  RestoreVersionDialog,
  StampsNotPermanentDialog,
  type StampsPrompt,
  UploadVersionDialog,
} from "../dialogs/VersionDialogs";
import { DocumentView } from "../DocumentView/DocumentView";
import { DocxView } from "../DocxView/DocxView";
import { DxfView } from "../DxfView/DxfView";
import { PptxView } from "../PptxView/PptxView";
import { LeftSidebar } from "../Sidebars/LeftSidebar";
import { RightSidebar } from "../Sidebars/RightSidebar";
import { TextMerge } from "../TextView/TextMerge";
import { TextView } from "../TextView/TextView";
import { decodeText } from "../../lib/text/decode";
import { XlsxView } from "../XlsxView/XlsxView";
import { TooltipLayer } from "../ui/TooltipLayer";
import "../styles/viewer.css";

/** One row of the version list (spec V5); `current` marks the stored current state. */
export interface VersionEntry {
  /** Version number. */
  n: number;
  /** True for the stored current state (main file). */
  current: boolean;
  /** Display name resolved by the host; the viewer shows "Unknown" when empty. */
  byName: string;
  /** Creation time in ms since the epoch. */
  at: number | null;
  /** Comment given with "Create version…" (at most 500 characters). */
  comment?: string;
  /** Created with "Create version…" rather than automatically on save. */
  manual?: boolean;
  /** Number of the version this state was restored from. */
  restoredFrom?: number;
  /** A lock file exists (LT1): the version cannot be deleted in the UI. */
  locked?: boolean;
  /** Display name of who locked it, when the lock file says so. */
  lockedBy?: string;
  /** When it was locked (ms since the epoch), when the lock file says so. */
  lockedAt?: number;
  /** First-page thumbnail (`data:image/jpeg;base64,…`) of an archived version (LC8); ignored on the current state. */
  thumb?: string;
  /** SHA-256 (lowercase hex) of the stored file; the list shows its first 12 characters. */
  sha256?: string;
}

/** Content of an archived version for Open and Compare. */
export interface VersionContent {
  /** File name shown and used for the file type. */
  name: string;
  /** Archived main file (for images the current file: their archives keep only annotations). */
  bytes: Uint8Array;
  /** Archived annotations, or null when the version had none. */
  xfdf: string | null;
}

/** Host side of document versioning (spec V4, V5, V7, V8). */
export interface VersioningHost {
  /** Create and restore are offered only when true. */
  canWrite: boolean;
  /**
   * The database's automatic versioning option (LC11). When false, "Flatten annotations…" asks whether to keep
   * the current state as a version. Absent: treated as on.
   */
  autoVersioning?: boolean;
  /** Versions, current first, then newest first. */
  list(): Promise<VersionEntry[]>;
  /** Archived version for Open and Compare. */
  load(n: number): Promise<VersionContent>;
  /** Saves pending edits (through the handle), then labels the current state. */
  create(comment: string): Promise<{ n: number }>;
  /** Saves pending edits, archives, restores version n and reloads. */
  restore(n: number): Promise<void>;
  /** Delete is offered on archived versions only when true. */
  canDelete: boolean;
  /** Deletes archived version n; does not save pending edits or touch the current state. */
  remove(n: number): Promise<void>;
  /**
   * "Upload new version…" is offered to writers only when present (EF18): saves pending edits,
   * keeps the current state as version n and replaces the document with `file` (same file type),
   * then reloads.
   */
  upload?: (file: File, comment: string) => Promise<{ n: number }>;
  /**
   * Locks version n (the current state or an archived version; LT1, LT2). "Lock" is offered to writers
   * only when present; there is no unlock. `save` (LC10a): saves pending edits first and locks the state
   * that save stored.
   */
  lock?: (n: number, options?: { save?: boolean }) => Promise<void>;
}

/** Fields of the document information popover (spec V16). */
export interface DocumentInfo {
  /** File name. */
  name: string;
  /** File type for display, e.g. "PDF". */
  type: string;
  /** Size in bytes. */
  size: number;
  /** Number of the current version. */
  version?: number;
  /** Who created the document and when (ms since the epoch); "Unknown" when both are absent. */
  createdBy?: string;
  createdAt?: number;
  /** Last change of the file or its annotations. */
  modifiedBy?: string;
  modifiedAt?: number;
  /** Who created the current version and when; defaults to the last change. */
  versionBy?: string;
  versionAt?: number;
  /** SHA-256 (lowercase hex) of the stored file, shown in short form with a copy button. */
  sha256?: string;
}

/** Props of {@link NinoxDocumentViewer}. */
export interface NinoxDocumentViewerProps {
  /**
   * Document to open on mount or when it changes. While set, the host owns the document: the user
   * cannot open another file (no Open action, Ctrl+O and plain drops are ignored).
   */
  file?: { bytes: Uint8Array | ArrayBuffer; name: string } | null;
  /** XFDF annotations imported right after `file` is opened (e.g. stored by the host next to the PDF). */
  xfdf?: string;
  /** Forces a design; otherwise the stored user setting applies. */
  design?: Design;
  /** Forces a theme; otherwise the stored user setting applies. */
  theme?: ThemePreference;
  /**
   * Default UI language (any BCP 47 tag, e.g. `de` or `es-MX`) used until the user picks one in
   * the settings; it takes precedence over the browser languages.
   */
  locale?: string;
  /**
   * The host sets the language (`locale`): the settings hide the language field, a stored language
   * is ignored but kept, and browser languages are not tried. See {@link hostLocaleFor}.
   */
  languageFixed?: boolean;
  /**
   * Author name for new comments. While set it replaces the stored setting, which is then
   * read-only. Every user who may write the document can change and delete any annotation that is
   * not locked; "Clear all comments" clears only the user's own (compared by name only when an
   * annotation or the viewer has no `authorId`).
   */
  author?: string;
  /**
   * Host user id of the author (e.g. the host's user id). Stored on new annotations and replies
   * (XFDF and the PDF key `/NdvAuthorId`) and used to decide which annotations the user wrote.
   */
  authorId?: string;
  /**
   * Users who can be mentioned in comments: typing `@` opens a picker, mentions of these names
   * are highlighted, and the comments filter "Mentions me" lists comments mentioning `author`.
   */
  users?: { id: string; name: string }[];
  /**
   * Called when the user switches full screen on or off (also when the browser leaves it, e.g.
   * with Esc). Passing it shows the full-screen toggle even where the browser has no Fullscreen
   * API; the host then makes the viewer fill the window.
   */
  onFullscreenChange?: (fullscreen: boolean) => void;
  /**
   * The document can be viewed, searched, printed and exported, but not changed: no annotation,
   * form, page or text edits. Stored and embedded annotations are still shown.
   */
  readOnly?: boolean;
  /**
   * Shows a close button; Escape calls it when nothing in the viewer uses the key. Called without
   * arguments; with `saveOnClose` the host saves on it.
   */
  onClose?: () => void;
  /**
   * The host saves when it gets `onClose` (CL1). Shows the setting "When closing with unsaved
   * changes"; with `onDiscard` the viewer asks Save / Don't save / Cancel on close with unsaved
   * changes (setting "Ask always") and offers "Close without saving…".
   */
  saveOnClose?: boolean;
  /** Close without saving (CL4): the user chose Don't save or Discard. Called without arguments. */
  onDiscard?: () => void;
  /** Adds a "Download original" action to the main menu or title bar. */
  onDownloadOriginal?: () => void;
  /** Offers save, export and download actions (default `true`). */
  allowSave?: boolean;
  /**
   * Offers printing and PNG/JPEG export (default `true`). A UI control, not a security boundary:
   * the browser menu, screenshots and PDF export (`allowSave`) are not affected.
   */
  allowPrint?: boolean;
  /**
   * The host saves page, attachment and form changes by replacing the whole PDF (spec-hardening
   * D-6; default `false`). The viewer then confirms changes that invalidate signatures, flatten
   * foreign annotations or delete annotations, and disables those tools where the PDF cannot be
   * rewritten. Without it, a host `file` keeps them disabled.
   */
  structuralSave?: boolean;
  /** Where settings, signatures and stamps are kept. Defaults to IndexedDB. */
  storage?: KeyValueStore | "memory";
  /**
   * Stamps shared by the workspace (storage key `library:workspace-stamps`), shown next to the
   * user's own stamps; `canManage` lets the user create, delete, export and import them. Absent: no
   * workspace stamps.
   */
  workspaceStamps?: { canManage: boolean };
  /** The host stores signatures and stamps in its workspace; only changes the storage hint in the settings. */
  libraryOnServer?: boolean;
  /**
   * Title-bar colours (CSS colour strings), e.g. from the host's workspace; they replace the design's
   * brand colours (`--ndv-brand`, `--ndv-brand-2`, `--ndv-on-brand`) in both themes.
   */
  titleBarColor?: { background: string; foreground: string };
  /** Product name shown above the file name in the title bar; defaults to the translated "NinoxDocumentViewer". */
  appName?: string;
  /** Host platform services; defaults to the browser. */
  platform?: PlatformAdapter;
  /** Base URL of the pdf.js assets (`cmaps/`, `standard_fonts/`, `wasm/`, `iccs/`). */
  pdfjsAssetsUrl?: string;
  /**
   * Shows the title bar with logo, file name and document actions (default `true`). Set to
   * `false` when the host has its own title bar; open, save, print and settings then move to a
   * main menu at the top left, and the panel and search toggles to the ribbon.
   */
  titleBar?: boolean;
  /**
   * Shows the ribbon (top bar with main menu, tools and panel toggles; default `true`). `false`
   * hides it, e.g. for form filling in an embedded viewer: tools cannot be chosen, pages, status
   * bar, search shortcut and form fields keep working.
   */
  ribbon?: boolean;
  /** Documents offered on the start screen. */
  samples?: SampleDocument[];
  /**
   * Upload mode, honored only without `file`: a file the user picks, drops or opens with Ctrl/Cmd+O
   * (only while the focus is in the viewer) goes to the host instead of being opened. Only kinds the
   * viewer can display reach it (no `.dwg`, `.xfdf` or unknown files); a drop of several files hands
   * over the first. `type` is the browser's `File.type`, possibly `""`. The viewer shows its loading
   * state until the returned promise settles, ignores further picks meanwhile, then shows the start
   * page again without an error of its own: the host reports failures. The start page has no samples.
   */
  onPickFile?: (file: { name: string; bytes: Uint8Array; type: string }) => void | Promise<void>;
  /** Called after every document change (debounced by React batching). */
  onDocumentChange?: (doc: DocumentModel) => void;
  /** Document versioning (create, list, open, compare, restore); absent hides it. */
  versioning?: VersioningHost;
  /**
   * Stores the document with all annotations drawn into the pages (PDF, or the image in its own
   * format). Offers "Flatten annotations…" in the main menu for PDFs and images when present and not
   * read-only; the host reloads the document after it resolves. `keepVersion` (LC11): the user's
   * answer to "Keep the current state as a version" (true when not asked).
   */
  onFlatten?: (bytes: Uint8Array, options: { keepVersion: boolean }) => Promise<void>;
  /**
   * Stores edited text (LT13): offers "Save" (Ctrl/Cmd+S) for text files, also without `allowSave`,
   * with the text encoded like the opened file. Non-UTF-8 text files then open read-only.
   */
  onSaveText?: (bytes: Uint8Array) => Promise<void>;
  /**
   * Saves pending changes to the host without closing (SO1). For writable PDFs and images the viewer
   * shows a Save icon and a "Save" menu item (disabled while nothing is unsaved), and Ctrl/Cmd+S
   * saves instead of opening Export (then on Ctrl/Cmd+Shift+S).
   */
  onSave?: () => Promise<void>;
  /** Adds an icon button directly before Full screen (SO3); `label` is its name and tooltip. */
  openAction?: { label: string; onSelect: () => void };
  /**
   * Source of the document information popover. Absent, PDFs show name, type, size and protection
   * from the viewer; other documents hide the info button.
   */
  documentInfo?: () => Promise<DocumentInfo>;
  /**
   * Offers a signing line (`Signed with NinoxDocumentViewer | <userName> [<userId>] | <UTC time>`) at the bottom
   * of new signatures: "optional" adds an unchecked checkbox to the signature dialog, "always" a
   * checked, disabled one. Absent, signatures get no line.
   */
  signingLine?: {
    mode: "optional" | "always";
    userName: string;
    userId: string;
    /** Product name after "Signed with" (default `NinoxDocumentViewer`). */
    label?: string;
  };
  /**
   * Stores a protected copy of the PDF (signatures and stamps drawn in, encrypted with a permissions
   * password and no open password). Shows "Protect document…" in the main menu when present; the
   * host reloads the document after it resolves.
   */
  onProtect?: (bytes: Uint8Array) => Promise<void>;
  className?: string;
}

/** Why a save left stamps and signatures editable (LC10 b). */
export type StampsReason =
  | "protected"
  | "signed"
  | "tooLarge"
  | "notRewritable"
  | "sharedXfdf"
  | "imageTooLarge"
  | "exportFailed";

/** Imperative API for hosts, available through a React ref. */
export interface NinoxDocumentViewerHandle {
  /** Opens a PDF, image, DOCX, PPTX, XLSX, text or XFDF file. */
  open(file: InputFile): Promise<void>;
  /** Imports XFDF annotations into the open document. */
  importXfdf(xfdf: string): void;
  /** Current annotations and field values as XFDF in the format the host stores. */
  exportXfdf(): string;
  /** Builds a PDF of the current document. */
  exportPdf(options?: Partial<PdfExportOptions>): Promise<Uint8Array>;
  /**
   * Whether the document differs from the one the `file` prop opened (with its `xfdf` imported).
   * Showing or hiding layers does not count. Exporting a PDF does not reset it.
   */
  isChangedSinceOpen(): boolean;
  /**
   * Whether {@link exportAnnotatedPdf} can replace the opened file: a PDF not opened with a
   * password, without signed signature fields, with its pages unchanged (count, order, rotation)
   * and with stable annotation ids.
   */
  canEmbedAnnotations(): Promise<boolean>;
  /** Whether the opened PDF was written by this viewer (Info `Producer` is `NinoxDocumentViewer`). */
  isViewerOutput(): boolean;
  /**
   * Whether the `xfdf` prop was empty, or was imported without error and without warnings.
   * False until the `file` prop finished opening.
   */
  hostXfdfImported(): boolean;
  /**
   * The opened PDF with all current annotations embedded (stable `/NM` ids), its Info title and
   * author and the layer state it was opened with. Rejects when the export reports any warning.
   * `burnStamps` (LC9): stamps and signatures are drawn into the pages instead, their ids listed
   * in `/NdvBurned`.
   */
  exportAnnotatedPdf(options?: { burnStamps?: boolean }): Promise<Uint8Array>;
  /**
   * LC9: the opened document with its stamps and signatures drawn in: a PDF as with
   * `exportAnnotatedPdf({ burnStamps: true })`, an image as its raster in its own format and pixel size.
   */
  exportBurnedIn(): Promise<Uint8Array>;
  /** {@link exportXfdf} without stamps and signatures (they were burned into an image, LC9). */
  exportXfdfWithoutStamps(): string;
  /**
   * LC8: page 1 of the state as last opened or saved, as a `data:image/jpeg;base64,…` string of at
   * most 6 000 characters (longest side 96 px), for the version list. Undefined for text and other
   * files, for a PDF opened with a password, or when it cannot be made.
   */
  versionThumbnail(): Promise<string | undefined>;
  /**
   * LC10 (b): after a save that left stamps and signatures editable, tells the user why (`reason`:
   * protected, signed, tooLarge, notRewritable, sharedXfdf, imageTooLarge, exportFailed) and offers
   * "Lock this version" when `canLock`. Resolves without a dialog when the user's setting
   * `protectedSave` is not "ask".
   */
  confirmStampsNotPermanent(reason: StampsReason, canLock: boolean): Promise<"lock" | "close">;
  /** Whether {@link exportXfdf} contains an annotation, a field value or a `<delete>` record. */
  hasXfdfContent(): boolean;
  /**
   * Whether pages, attachments or form fields differ from the opened document (D-6); undoing back
   * to the opened state clears it. The host then saves with {@link exportAnnotatedPdf}.
   */
  hasStructuralChanges(): boolean;
  /** Current document model, or null. */
  getDocument(): DocumentModel | null;
  /** The edited text encoded like the opened text file (LT13); no bytes for other files. */
  exportText(): Uint8Array;
  /**
   * Resets the baseline after a mid-session host save: {@link isChangedSinceOpen} is false and
   * {@link hostXfdfImported} refers to the newly saved state. Called while `onSave` or
   * `onSaveText` runs, the baseline is the state that save started from: later edits stay unsaved.
   */
  markSaved(): void;
  /** Direct access to the state store, for advanced integrations. */
  store: ViewerStore;
}

const MOBILE_QUERY = "(max-width: 768px)";

/** Set by the compare view around the version pane (U4d): the viewer then shows no chrome. */
const InComparePane = createContext(false);
/** Set by the version pane: the inner viewer hands its controller to the outer store (SS2). */
const ComparePeer = createContext<((controller: ViewerController | null) => void) | null>(null);

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/**
 * Document viewer and editor for PDF, images, DOCX, PPTX, XLSX and text files. Runs entirely in the
 * browser; no server needed.
 *
 * @example
 * <NinoxDocumentViewer file={{ bytes, name: "invoice.pdf" }} xfdf={storedXfdf} />
 */
export const NinoxDocumentViewer = forwardRef<NinoxDocumentViewerHandle, NinoxDocumentViewerProps>(
  function NinoxDocumentViewer(props, ref) {
    const {
      file,
      xfdf,
      design,
      theme,
      locale,
      languageFixed = false,
      author,
      authorId,
      users,
      onFullscreenChange,
      readOnly = false,
      onClose,
      saveOnClose = false,
      onDiscard,
      onDownloadOriginal,
      allowSave = true,
      allowPrint = true,
      structuralSave = false,
      storage,
      platform,
      pdfjsAssetsUrl,
      titleBar = true,
      ribbon = true,
      samples = [],
      onPickFile,
      onDocumentChange,
      versioning,
      onFlatten,
      onSaveText: hostSaveText,
      onSave: hostOnSave,
      openAction,
      documentInfo,
      signingLine,
      onProtect,
      className,
      workspaceStamps,
      libraryOnServer = false,
      titleBarColor,
      appName,
    } = props;
    const rootRef = useRef<HTMLDivElement>(null);
    const [storageReady, setStorageReady] = useState(false);
    const [kv, setKv] = useState<KeyValueStore | null>(null);

    if (pdfjsAssetsUrl) setPdfjsAssetsUrl(pdfjsAssetsUrl);

    const instance = useMemo(() => {
      const store = createViewerStore();
      // A host file opens right after storage is ready: no start screen in between.
      if (file) store.setState({ status: "loading" });
      const runtime = new ViewerRuntime();
      return { store, runtime };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- only the file at mount matters
    }, []);
    const { store, runtime } = instance;
    const settings = useStore(store, (s) => s.settings);
    const systemDark = useStore(store, (s) => s.systemDark);
    // A fixed host language ignores the stored one (kept for the standalone viewer) and the browser's.
    const effectiveLocale = resolveLocale(
      languageFixed ? "auto" : settings.locale,
      locale,
      languageFixed || typeof navigator === "undefined" ? [] : navigator.languages,
    );
    const t = useMemo(() => createTranslator(effectiveLocale), [effectiveLocale]);

    const controller = useMemo(
      () => new ViewerController(store, runtime, platform ?? browserPlatform, null, t),
      // The controller lives as long as the viewer; storage and language are injected later.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [store, runtime],
    );
    useEffect(() => controller.setTranslator(t), [controller, t]);
    // The running host save and what it started from: `markSaved()` must not cover later edits.
    const runningSave = useRef<{
      state: ViewerState;
      generation: number;
      ended: Promise<void>;
    } | null>(null);
    const runSave = useCallback(
      async (save: () => Promise<void>) => {
        const generation = controller.documentGeneration;
        // One at a time, so `markSaved()` always belongs to the running save.
        while (runningSave.current) await runningSave.current.ended;
        const state = store.getState();
        if (generation !== controller.documentGeneration || !selectDirty(state)) return;
        let end: () => void = () => undefined;
        const ended = new Promise<void>((resolve) => (end = resolve));
        runningSave.current = { state, generation, ended };
        try {
          await save();
          // A text host need not call `markSaved()`: the text is saved once it resolves (LT13).
          if (state.mode === "text" && generation === controller.documentGeneration)
            state.markSaved(state);
        } finally {
          runningSave.current = null;
          end();
        }
        // The host versions on save: reload the list so an open Versions tab shows the new version.
        if (versioning) void refreshVersions(store, versioning);
      },
      [versioning, store, controller],
    );
    const onSave = useMemo(() => hostOnSave && (() => runSave(hostOnSave)), [hostOnSave, runSave]);
    const onSaveText = useMemo(
      () => hostSaveText && (() => runSave(() => hostSaveText(controller.exportText()))),
      [hostSaveText, runSave, controller],
    );
    // A host file owns the viewer, so upload mode applies only without one.
    const hostPicks = !file && !!onPickFile;
    useEffect(
      () => controller.setPickHandler(file ? undefined : onPickFile),
      [controller, file, onPickFile],
    );

    // Declared before the storage effect: loadLibrary reads it.
    const hasWorkspaceStamps = workspaceStamps !== undefined;
    const canManageWorkspaceStamps = workspaceStamps?.canManage === true;
    useEffect(
      () =>
        store.setState({
          workspaceStamps: hasWorkspaceStamps ? { canManage: canManageWorkspaceStamps } : null,
        }),
      [store, hasWorkspaceStamps, canManageWorkspaceStamps],
    );

    // Storage: restore settings and library, then persist changes.
    useEffect(() => {
      let cancelled = false;
      const initial = store.getState().settings;
      void (async () => {
        let store_: KeyValueStore;
        if (storage === "memory") store_ = createMemoryStore();
        else if (storage) store_ = storage;
        else {
          try {
            store_ = await createIndexedDbStore();
          } catch (error) {
            console.warn(
              "NinoxDocumentViewer: IndexedDB unavailable, settings are not kept",
              error,
            );
            store_ = createMemoryStore();
          }
        }
        if (cancelled) return;
        const stored = parseSettings(await store_.get(SETTINGS_KEY).catch(() => undefined));
        // Keep what the user changed while storage was opening instead of overwriting it.
        const current = store.getState().settings;
        const changed = Object.keys(current).filter(
          (key) => current[key as keyof typeof current] !== initial[key as keyof typeof initial],
        );
        const restored = {
          ...stored,
          ...Object.fromEntries(changed.map((key) => [key, current[key as keyof typeof current]])),
        };
        // Sidebars would cover the page on phones, so they always start closed there.
        const mobile = store.getState().isMobile;
        store.setState({
          settings: mobile
            ? {
                ...restored,
                leftSidebar: { ...restored.leftSidebar, open: false },
                rightSidebar: { ...restored.rightSidebar, open: false },
              }
            : restored,
          zoom: restored.zoom,
          toolLocked: restored.toolLocked,
        });
        controller.attachStorage(store_);
        if (changed.length > 0) controller.persistSettings(store.getState().settings);
        // The host file opens as soon as storage is attached; the library loads in the background.
        setKv(store_);
        setStorageReady(true);
        controller.loadLibrary().catch((error) => {
          console.warn("NinoxDocumentViewer: library not loaded", error);
        });
      })();
      return () => {
        cancelled = true;
      };
    }, [storage, store, controller]);

    useEffect(() => {
      if (!kv) return;
      const unsubscribe = store.subscribe((state, previous) => {
        // The tool is remembered too; read-only viewers keep the one of the last editing session.
        if (
          !state.readOnly &&
          (state.tool !== previous.tool || state.toolLocked !== previous.toolLocked)
        )
          state.updateSettings({ tool: state.tool, toolLocked: state.toolLocked });
        else if (state.settings !== previous.settings) {
          controller.persistSettings(state.settings);
          // A remembered save decision (LC10b, CL2) is followed by the host's close at once: write it now.
          if (
            state.settings.protectedSave !== previous.settings.protectedSave ||
            state.settings.closeAction !== previous.settings.closeAction
          )
            controller.flushSettings();
        }
      });
      // The save is debounced; write immediately when the tab is hidden or closed.
      const flush = () => controller.flushSettings();
      const onVisibility = () => document.visibilityState === "hidden" && flush();
      window.addEventListener("pagehide", flush);
      document.addEventListener("visibilitychange", onVisibility);
      return () => {
        unsubscribe();
        window.removeEventListener("pagehide", flush);
        document.removeEventListener("visibilitychange", onVisibility);
        flush();
      };
    }, [kv, store, controller]);

    useEffect(() => {
      if (author && storageReady) store.getState().updateSettings({ author });
    }, [author, store, storageReady]);

    useEffect(() => store.setState({ readOnly }), [store, readOnly]);
    useEffect(() => store.setState({ allowPrint }), [store, allowPrint]);
    useEffect(
      () => store.setState({ structuralSave: structuralSave ? "on" : file ? "off" : "none" }),
      [store, structuralSave, file],
    );
    useEffect(() => store.setState({ identity: { author, authorId } }), [store, author, authorId]);

    // Full screen: the host fills the window (callback), the browser goes full screen if it can.
    const [fullscreen, setFullscreen] = useState(false);
    const fullscreenOn = useRef(false);
    const switchFullscreen = useCallback(
      (on: boolean) => {
        const root = rootRef.current;
        if (fullscreenOn.current === on) return;
        fullscreenOn.current = on;
        setFullscreen(on);
        onFullscreenChange?.(on);
        // A refused request is fine: the host still fills its window.
        if (on && document.fullscreenEnabled) root?.requestFullscreen().catch(() => undefined);
        if (!on && root && document.fullscreenElement === root)
          document.exitFullscreen().catch(() => undefined);
      },
      [onFullscreenChange],
    );
    useEffect(() => {
      // Leaving browser full screen by Esc or browser UI switches the viewer's full screen off.
      const onChange = () => {
        if (fullscreenOn.current && document.fullscreenElement !== rootRef.current)
          switchFullscreen(false);
      };
      document.addEventListener("fullscreenchange", onChange);
      return () => document.removeEventListener("fullscreenchange", onChange);
    }, [switchFullscreen]);
    const canFullscreen =
      !!onFullscreenChange || (typeof document !== "undefined" && !!document.fullscreenEnabled);

    // System theme and screen size.
    useEffect(() => {
      const dark = window.matchMedia("(prefers-color-scheme: dark)");
      const mobile = window.matchMedia(MOBILE_QUERY);
      const sync = () => {
        const wasMobile = store.getState().isMobile;
        store.setState({ systemDark: dark.matches, isMobile: mobile.matches });
        // Sidebars would cover the page on phones; start with them closed.
        if (mobile.matches && !wasMobile) {
          const s = store.getState();
          s.setLeftSidebar({ open: false });
          s.setRightSidebar({ open: false });
        }
      };
      sync();
      dark.addEventListener("change", sync);
      mobile.addEventListener("change", sync);
      return () => {
        dark.removeEventListener("change", sync);
        mobile.removeEventListener("change", sync);
      };
    }, [store]);

    // Open the file passed as prop, then its XFDF.
    const openedDoc = useRef<DocumentModel | null>(null);
    const hostXfdfOk = useRef(true);
    const [stampsPrompt, setStampsPrompt] = useState<StampsPrompt | null>(null);
    useEffect(() => {
      if (!file || !storageReady) return;
      hostXfdfOk.current = !xfdf;
      store.setState({ hostXfdfClean: null });
      const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
      const before = selectDoc(store.getState());
      let unsubscribe: (() => void) | undefined;
      const finish = () => {
        // The host's stored annotations are shown also in read-only mode.
        if (xfdf) hostXfdfOk.current = controller.importXfdf(xfdf, true);
        // The stored annotations are the starting point, not an undoable edit.
        const opened = selectDoc(store.getState());
        if (opened) store.setState({ history: createHistory(opened) });
        store.getState().markSaved();
        openedDoc.current = selectDoc(store.getState());
        store.setState({ hostXfdfClean: hostXfdfOk.current });
      };
      void controller.open({ bytes, name: file.name }).then(() => {
        if (!store.getState().password) return finish();
        // An encrypted PDF opens after the password dialog; its stored annotations follow then.
        unsubscribe = store.subscribe((state) => {
          if (selectDoc(state) === before) return;
          unsubscribe?.();
          finish();
        });
      });
      return () => unsubscribe?.();
    }, [file, xfdf, controller, store, storageReady]);

    useEffect(() => {
      if (!onDocumentChange) return;
      return store.subscribe((state, previous) => {
        const doc = selectDoc(state);
        if (doc && doc !== selectDoc(previous)) onDocumentChange(doc);
      });
    }, [store, onDocumentChange]);

    useEffect(
      () => () => {
        // The document is gone: a save still waiting would write an empty file.
        controller.documentGeneration++;
        // Nor may a file chosen before, or in a file picker still open, reach the host.
        controller.claimOpen();
        controller.setPickHandler(undefined);
        runtime.reset();
      },
      [controller, runtime],
    );

    // Compare needs a root of at least 1024 px (D4); narrower, compare falls back to Open (V8).
    useEffect(() => {
      const root = rootRef.current;
      if (!root || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(([entry]) => {
        const rootWidth = entry.contentRect.width;
        const wide = rootWidth >= 1024;
        const view = store.getState().versionView;
        store.setState({
          rootWidth,
          wide,
          versionView: !wide && view?.compare ? { ...view, compare: false } : view,
        });
      });
      observer.observe(root);
      return () => observer.disconnect();
    }, [store]);

    // Compare (U4a): the current document gives up sidebars, zoom and tool and is read-only; Back to
    // current or Exit compare gives them back. Not persisted: a reload during compare keeps them.
    useEffect(
      () =>
        store.subscribe((s, previous) => {
          const { settings, versionView: view, compareReturn } = s;
          // Sync scrolling ends with compare (SS4): Exit compare, Back to current, < 1024 px fallback.
          if ((s.compareSync || s.compareDiff) && !view?.compare)
            store.setState({ compareSync: false, compareDiff: false });
          if (view?.compare && !previous.versionView?.compare && !compareReturn) {
            store.setState({
              compareReturn: {
                leftOpen: settings.leftSidebar.open,
                rightOpen: settings.rightSidebar.open,
                zoomMode: settings.zoomMode,
                zoom: settings.zoom,
                tool: s.tool,
                ribbonTab: settings.ribbonTab,
              },
              readOnly: true,
              tool: "select",
              settings: {
                ...settings,
                leftSidebar: { ...settings.leftSidebar, open: false },
                rightSidebar: { ...settings.rightSidebar, open: false },
                zoomMode: "fit-width",
              },
            });
          } else if (!view && compareReturn) {
            const back = compareReturn;
            store.setState({
              compareReturn: null,
              readOnly,
              tool: back.tool,
              zoom: back.zoom,
              settings: {
                ...settings,
                leftSidebar: { ...settings.leftSidebar, open: back.leftOpen },
                rightSidebar: { ...settings.rightSidebar, open: back.rightOpen },
                zoomMode: back.zoomMode,
                zoom: back.zoom,
                ribbonTab: back.ribbonTab,
              },
            });
          }
        }),
      [store, readOnly],
    );

    const isChangedSinceOpen = useCallback(() => {
      if (store.getState().textDirty) return true;
      const doc = selectDoc(store.getState());
      const opened = openedDoc.current;
      if (doc === opened || !doc || !opened) return doc !== opened;
      // Layer visibility is a view setting; toggling it alone is not a change.
      const keys = new Set([...Object.keys(doc), ...Object.keys(opened)]);
      keys.delete("layerVisibility");
      return [...keys].some(
        (k) => doc[k as keyof DocumentModel] !== opened[k as keyof DocumentModel],
      );
    }, [store]);
    const hasStructuralChanges = useCallback(() => {
      const { structuralInputs } = store.getState();
      const doc = selectDoc(store.getState());
      return !!structuralInputs && !!doc && changesStructure(structuralInputs.opened, doc);
    }, [store]);

    // CL2/CL3: a writable session (readOnly prop, not the store flag that Open/Compare set) whose
    // unsaved changes the host would save on close.
    const canDiscard = useCallback(
      () =>
        !readOnly &&
        hostXfdfOk.current &&
        (isChangedSinceOpen() || (structuralSave && hasStructuralChanges())),
      [readOnly, structuralSave, isChangedSinceOpen, hasStructuralChanges],
    );
    // Host overlays (e.g. a save prompt on close) are only visible outside browser full screen.
    const leaveFullscreen = useCallback(() => {
      if (rootRef.current && document.fullscreenElement === rootRef.current)
        document.exitFullscreen().catch(() => undefined);
    }, []);
    const closeAndSave = useMemo(
      () =>
        onClose &&
        (() => {
          leaveFullscreen();
          onClose();
        }),
      [onClose, leaveFullscreen],
    );
    const discard = useMemo(
      () =>
        saveOnClose && onDiscard
          ? () => {
              leaveFullscreen();
              onDiscard();
            }
          : undefined,
      [saveOnClose, onDiscard, leaveFullscreen],
    );
    // Every viewer close trigger asks first when the setting says so (CL2).
    const close = useMemo(
      () =>
        onClose &&
        (() => {
          if (discard && store.getState().settings.closeAction === "ask" && canDiscard())
            store.getState().openDialog("closeAsk");
          else closeAndSave?.();
        }),
      [onClose, closeAndSave, discard, canDiscard, store],
    );

    useImperativeHandle(
      ref,
      () => ({
        open: (f) => controller.open(f),
        importXfdf: (x) => controller.importXfdf(x),
        exportXfdf: () => controller.exportXfdf(),
        exportPdf: async (options) => {
          const doc = selectDoc(store.getState());
          const { bytes } = await controller.buildPdf({
            version: "1.7",
            pageIndices: doc ? doc.pages.map((_, i) => i) : [],
            annotations: "include",
            flattenForms: false,
            protection: null,
            title: store.getState().fileName,
            author: store.getState().settings.author,
            ...options,
          });
          return bytes;
        },
        isChangedSinceOpen,
        canEmbedAnnotations: () => controller.canEmbedAnnotations(),
        isViewerOutput: () => controller.firstSource()?.producer === PRODUCER,
        hostXfdfImported: () => hostXfdfOk.current,
        exportAnnotatedPdf: (options) =>
          controller.hostExport(options?.burnStamps ? "burnStamps" : "include"),
        exportBurnedIn: () => controller.hostExport("burnStamps"),
        exportXfdfWithoutStamps: () => controller.exportXfdf(true),
        versionThumbnail: () => controller.versionThumbnail(openedDoc.current),
        confirmStampsNotPermanent: (reason, canLock) => {
          const remembered = store.getState().settings.protectedSave;
          if (remembered !== "ask")
            return Promise.resolve(remembered === "lock" && canLock ? "lock" : "close");
          return new Promise((resolve) => setStampsPrompt({ reason, canLock, resolve }));
        },
        hasXfdfContent: () => {
          const xml = controller.exportXfdf();
          if (!xml) return false;
          const parsed = new DOMParser().parseFromString(xml, "application/xml");
          return parsed.querySelector("annots > *, field > value, delete") !== null;
        },
        hasStructuralChanges,
        getDocument: () => selectDoc(store.getState()),
        exportText: () => controller.exportText(),
        markSaved: () => {
          const now = store.getState();
          const save = runningSave.current;
          if (save && save.generation !== controller.documentGeneration) {
            // The host saved the document before this one, so this one's edits and XFDF stay as they
            // are. Without edits it is the baseline: a host can reopen the file while it saves.
            if (!selectDirty(now)) openedDoc.current = selectDoc(now);
            return;
          }
          const saved = save?.state ?? now;
          now.markSaved(saved);
          openedDoc.current = selectDoc(saved);
          // Structural changes are now stored too: later saves compare against this state (V4).
          const { structuralInputs } = store.getState();
          if (structuralInputs && openedDoc.current) {
            store.setState({
              structuralInputs: { ...structuralInputs, opened: openedDoc.current },
            });
          }
          // The host just stored what the viewer exported, so the stored state is clean.
          hostXfdfOk.current = true;
          store.setState({ hostXfdfClean: true });
        },
        store,
      }),
      [controller, store, isChangedSinceOpen, hasStructuralChanges],
    );

    const hostFile = !!file;
    // Standalone, a reload or tab close would lose unsaved changes; a host keeps its own file.
    const unloadGuard = useStore(store, (s) => !hostFile && selectDirty(s));
    useEffect(() => {
      if (!unloadGuard) return;
      const warn = (e: BeforeUnloadEvent) => e.preventDefault();
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }, [unloadGuard]);
    useKeyboardShortcuts(rootRef, store, controller, runtime, {
      t,
      hostFile,
      hostPicks,
      allowSave,
      onClose: close,
      switchFullscreen,
      onSave,
      onSaveText,
    });

    const [dropping, setDropping] = useState<"open" | "insert" | null>(null);
    const mode = useStore(store, (s) => s.mode);
    const status = useStore(store, (s) => s.status);
    // PR2: a PDF that does not allow printing prints only this notice (@media print).
    const printDenied = useStore(store, () => controller.printDenied());
    const textFileId = useStore(store, (s) => s.textFileId);
    const leftOpen = useStore(store, (s) => s.settings.leftSidebar.open);
    const rightOpen = useStore(store, (s) => s.settings.rightSidebar.open);
    const isMobile = useStore(store, (s) => s.isMobile);
    const pageCount = useStore(store, (s) => selectDoc(s)?.pages.length ?? 0);
    // Version pane: offered for Sync scrolling once it shows pages (SS2).
    const registerPeer = useContext(ComparePeer);
    const hasPages = pageCount > 0;
    useEffect(() => {
      if (!registerPeer || !hasPages) return;
      registerPeer(controller);
      return () => registerPeer(null);
    }, [registerPeer, controller, hasPages]);
    const versionView = useStore(store, (s) => s.versionView);
    // "Show differences" (DV1) replaces both compare panes; they stay mounted to keep unsaved text,
    // undo history and folds.
    const diffShown = useStore(store, (s) => s.compareDiff && !!s.versionView?.compare);
    // An opened version alone, or the text differences, hide the current document (V8).
    const currentHidden = (!!versionView && !versionView.compare) || diffShown;
    // Compare panes show only the document and its status bar (U4d).
    const comparing = useContext(InComparePane) || !!versionView?.compare;
    const hasDoc = (mode === "pdf" || mode === "image") && status !== "error";
    // Office, DXF and text documents show the right panel only for its Versions tab (EF17).
    const showRight =
      hasDoc || (!!versioning && mode !== null && mode !== "pdf" && mode !== "image");

    const context: ViewerContextValue = useMemo(
      () => ({
        store,
        runtime,
        controller,
        t,
        locale: effectiveLocale,
        titleBar,
        appName,
        readOnly,
        allowSave,
        hostFile,
        hostPicks,
        authorLocked: !!author,
        designForced: design !== undefined,
        themeForced: theme !== undefined,
        libraryOnServer,
        users: users ?? [],
        fullscreen,
        toggleFullscreen: canFullscreen ? () => switchFullscreen(!fullscreen) : undefined,
        onClose: close,
        closeAndSave,
        onDiscard: discard,
        canDiscard,
        saveOnClose,
        languageFixed,
        onDownloadOriginal,
        versioning,
        onFlatten,
        onSaveText,
        onSave,
        openAction,
        documentInfo,
        signingLine,
        onProtect,
      }),
      [
        store,
        runtime,
        controller,
        t,
        effectiveLocale,
        titleBar,
        appName,
        readOnly,
        allowSave,
        hostFile,
        hostPicks,
        author,
        design,
        theme,
        libraryOnServer,
        users,
        fullscreen,
        canFullscreen,
        switchFullscreen,
        close,
        closeAndSave,
        discard,
        canDiscard,
        saveOnClose,
        languageFixed,
        onDownloadOriginal,
        versioning,
        onFlatten,
        onSaveText,
        onSave,
        openAction,
        documentInfo,
        signingLine,
        onProtect,
      ],
    );

    // Holding Shift (or dropping on the page panel) inserts instead of replacing.
    const dropKind = (e: React.DragEvent): "open" | "insert" | null =>
      hasDoc && e.shiftKey ? (readOnly ? null : "insert") : hostFile ? null : "open";

    const onDrop = async (e: React.DragEvent) => {
      // From the event, not from `dropping`: a drop right after the dragover may precede its render.
      const kind = dropKind(e);
      setDropping(null);
      // A nested drop target (the page panel inserts pages) already handled this drop.
      if (e.defaultPrevented || !e.dataTransfer.files.length) return;
      e.preventDefault();
      if (!kind) return;
      const files = Array.from(e.dataTransfer.files);
      const doc = selectDoc(store.getState());
      if (kind === "insert" && doc) {
        const read = await Promise.all(files.map(readFile));
        await controller.insertFiles(read, (selectDoc(store.getState()) ?? doc).pages.length);
      } else await controller.openLocal(files[0]);
    };

    return (
      <ViewerContext.Provider value={context}>
        <div
          ref={rootRef}
          className={`ndv${className ? ` ${className}` : ""}`}
          data-design={design ?? settings.design}
          data-theme={resolveTheme(theme ?? settings.theme, systemDark)}
          style={
            titleBarColor &&
            ({
              "--ndv-brand": titleBarColor.background,
              "--ndv-brand-2": titleBarColor.background,
              "--ndv-on-brand": titleBarColor.foreground,
            } as React.CSSProperties)
          }
          data-mobile={isMobile || undefined}
          data-fullscreen={fullscreen || undefined}
          data-print-denied={printDenied || undefined}
          lang={effectiveLocale}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            // Also taken when ignored, so the browser does not open the file instead of the host.
            e.preventDefault();
            setDropping(dropKind(e));
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDropping(null);
          }}
          onDrop={(e) => void onDrop(e)}
          onClick={(e) => {
            // External links go to the host where it opens them (the apps' web views ignore new tabs).
            const link = (e.target as Element).closest<HTMLAnchorElement>('a[target="_blank"]');
            const { platform } = controller;
            if (!platform.openUrl || !link?.href || e.defaultPrevented) return;
            // Untrusted documents: only web and mail links reach the native opener (intent:, tel:, custom schemes do not).
            if (!/^(https?|mailto):/i.test(link.href)) return;
            e.preventDefault();
            platform.openUrl(link.href);
          }}
        >
          {printDenied && <p className="ndv-print-denied">{t("printDenied")}</p>}
          <VersionBar />
          <div className="ndv-split" data-compare={versionView?.compare || undefined}>
            {diffShown && versionView && <TextMerge n={versionView.n} />}
            {versionView && (
              <VersionViewer
                key={versionView.n}
                n={versionView.n}
                compare={versionView.compare}
                hidden={diffShown}
                viewerProps={{ design, theme, platform, pdfjsAssetsUrl, users }}
              />
            )}
            {/* Stays mounted while a version is shown, so unsaved changes are kept (V8). */}
            <div className="ndv-current" hidden={currentHidden}>
              {/* The differences show both labels; one copy each keeps them unambiguous. */}
              {versionView?.compare && !diffShown && <PaneLabel />}
              {titleBar && !comparing && <TopBar />}
              {ribbon && hasDoc && !comparing && <Ribbon />}
              <div className="ndv-main">
                {hasDoc && !comparing && <LeftSidebar />}
                {isMobile && (hasDoc ? leftOpen || rightOpen : showRight && rightOpen) && (
                  <div
                    className="ndv-backdrop"
                    onClick={() => {
                      store.getState().setLeftSidebar({ open: false });
                      store.getState().setRightSidebar({ open: false });
                    }}
                  />
                )}
                <main className="ndv-center">
                  {hasDoc && <SearchBar />}
                  {hasDoc ? (
                    <DocumentView />
                  ) : mode === "docx" && status === "ready" ? (
                    <DocxView />
                  ) : mode === "pptx" && status === "ready" ? (
                    <PptxView />
                  ) : mode === "xlsx" && status === "ready" ? (
                    <XlsxView />
                  ) : mode === "dxf" && status === "ready" ? (
                    <DxfView />
                  ) : mode === "text" && status === "ready" ? (
                    <TextView key={textFileId} />
                  ) : (
                    <>
                      {!titleBar && (
                        <div className="ndv-floating-menu">
                          <MainMenu />
                          <CloseButton />
                        </div>
                      )}
                      <EmptyState samples={hostPicks ? [] : samples} />
                    </>
                  )}
                  {hasDoc && pageCount > 0 && <StatusBar pageCount={pageCount} />}
                  {/* Centred on the document area, not the whole viewer with its sidebars. */}
                  {!currentHidden && <Toasts />}
                </main>
                {showRight && !comparing && <RightSidebar />}
              </div>
            </div>
          </div>
          {dropping && (
            <div className="ndv-drop-overlay" aria-hidden="true">
              {dropping === "insert" ? t("dropInsert") : t("dropOverlay")}
            </div>
          )}
          <ExportDialog />
          <PrintDialog />
          <SettingsDialog />
          <PasswordDialog />
          <StructuralConfirmDialog />
          <ClearCommentsDialog />
          <CloseAskDialog />
          <OpenAskDialog />
          <DiscardDialog />
          <RadioOptionsDialog />
          <SignatureDialog />
          <StampDialog />
          <ShortcutsDialog />
          <CreateVersionDialog />
          <RestoreVersionDialog />
          <UploadVersionDialog />
          <FlattenDialog />
          <ProtectDialog />
          {stampsPrompt && (
            <StampsNotPermanentDialog prompt={stampsPrompt} onDone={() => setStampsPrompt(null)} />
          )}
          <DocumentInfoDialog />
          {currentHidden && <Toasts />}
          <TooltipLayer rootRef={rootRef} />
        </div>
      </ViewerContext.Provider>
    );
  },
);

/**
 * Archived version `n` in a second, read-only viewer instance (V8). It keeps its settings in memory,
 * seeded from the user's, so it never overwrites them. In compare it starts in Fit width and pages
 * and zooms on its own (U4b).
 */
function VersionViewer({
  n,
  compare,
  hidden,
  viewerProps,
}: {
  n: number;
  compare: boolean;
  hidden: boolean;
  viewerProps: Pick<
    NinoxDocumentViewerProps,
    "design" | "theme" | "platform" | "pdfjsAssetsUrl" | "users"
  >;
}) {
  const { store, controller, versioning, t, locale } = useViewer();
  const [content, setContent] = useState<VersionContent | null>(null);
  const inner = useRef<NinoxDocumentViewerHandle>(null);
  const peer = useStore(store, (s) => s.comparePeer);
  const sync = useStore(store, (s) => s.compareSync);
  const registerPeer = useCallback(
    (comparePeer: ViewerController | null) => store.setState({ comparePeer }),
    [store],
  );

  // Sync scrolling (SS2, SS3): pair the panes and align the current (right) pane to the version once.
  useEffect(() => {
    if (!compare || !sync || !peer) return;
    controller.syncWith(peer);
    const position = peer.scrollPosition();
    if (position) controller.follow(position.page, position.fraction);
    return () => controller.syncWith(null);
  }, [compare, sync, peer, controller]);

  // One host call per opened version, also when effects run twice (React StrictMode).
  const loading = useRef<Promise<VersionContent> | null>(null);
  useEffect(() => {
    if (!versioning) return;
    let cancelled = false;
    loading.current ??= versioning.load(n);
    loading.current.then(
      (loaded) => {
        if (cancelled) return;
        setContent(loaded);
        // Left side of the text diff (LT19).
        if (store.getState().mode === "text")
          store.setState({ versionText: decodeText(loaded.bytes).text });
      },
      (error: unknown) => {
        if (cancelled) return;
        console.error(`NinoxDocumentViewer: version ${n} could not be loaded`, error);
        store.getState().toast(t("versionLoadFailed"), "error");
        store.setState({ versionView: null });
      },
    );
    return () => {
      cancelled = true;
      store.setState({ versionText: null });
    };
  }, [n, versioning, store, t]);

  const storage = useMemo(() => {
    const kv = createMemoryStore();
    const { settings } = store.getState();
    // Same zoom mode as the current document; sidebars closed so the version gets the space.
    void kv.set(SETTINGS_KEY, {
      ...settings,
      leftSidebar: { ...settings.leftSidebar, open: false },
      rightSidebar: { ...settings.rightSidebar, open: false },
    });
    return kv;
  }, [store]);
  const file = useMemo(() => content && { bytes: content.bytes, name: content.name }, [content]);

  // Compare started from the Open view: the version fits its pane too.
  useEffect(() => {
    if (compare) inner.current?.store.getState().updateSettings({ zoomMode: "fit-width" });
  }, [compare, file]);

  if (!file) return <div className="ndv-version-loading">{t("loading")}</div>;
  return (
    <div className="ndv-version-host" hidden={hidden}>
      {compare && !hidden && <PaneLabel n={n} />}
      <InComparePane.Provider value={compare}>
        <ComparePeer.Provider value={registerPeer}>
          <NinoxDocumentViewer
            ref={inner}
            {...viewerProps}
            file={file}
            xfdf={content?.xfdf ?? undefined}
            locale={locale}
            readOnly
            storage={storage}
            titleBar={false}
            className="ndv-version"
          />
        </ComparePeer.Provider>
      </InComparePane.Provider>
    </div>
  );
}

function useKeyboardShortcuts(
  rootRef: React.RefObject<HTMLDivElement | null>,
  store: ViewerStore,
  controller: ViewerController,
  runtime: ViewerRuntime,
  {
    t,
    hostFile,
    hostPicks,
    allowSave,
    onClose,
    switchFullscreen,
    onSave,
    onSaveText,
  }: {
    t: ReturnType<typeof createTranslator>;
    hostFile: boolean;
    /** Upload mode (`onPickFile`): Ctrl/Cmd+O only with the focus in this viewer, not for all on the page. */
    hostPicks: boolean;
    allowSave: boolean;
    onSave?: () => Promise<void>;
    onSaveText?: () => Promise<void>;
    onClose?: () => void;
    switchFullscreen: (on: boolean) => void;
  },
) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const root = rootRef.current;
      const target = e.target as Node | null;
      // Only react when the viewer (or nothing in particular) has focus, so hosts keep their shortcuts;
      // keys in a nested version viewer (V8) belong to that viewer.
      const owner = target instanceof Element ? target.closest(".ndv") : null;
      if (!root || (target && target !== document.body && owner !== root)) return;
      // An opened version, or compare with the current document read-only (U4d): Esc returns to
      // the current document, nothing else applies.
      if (store.getState().versionView) {
        if (e.key === "Escape" && store.getState().dialog === null)
          store.setState({ versionView: null });
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      // Text fields keep their own editing keys; app-level commands still work from them.
      if (isEditable(e.target) && !isAppShortcut(e)) return;
      const s = store.getState();
      const doc = selectDoc(s);
      if (mod && e.key.toLowerCase() === "o") {
        e.preventDefault();
        if (!hostFile && (!hostPicks || owner === root)) void controller.pickAndOpen();
      } else if (mod && e.key.toLowerCase() === "s" && s.mode) {
        e.preventDefault();
        // While a host Save is shown, Ctrl+S never exports (SO2); Ctrl+Shift+S always does.
        const save = e.shiftKey ? undefined : hostSave(s, { runtime, onSave, onSaveText });
        if (save) {
          if (selectDirty(s)) save();
        } else if (allowSave) saveDocument({ store, runtime });
      } else if (mod && e.key.toLowerCase() === "p" && s.mode) {
        e.preventDefault();
        printDocument({ store, runtime, controller, t });
      } else if (mod && e.key.toLowerCase() === "f" && doc) {
        e.preventDefault();
        s.setSearch({ open: true });
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        s.redo();
      } else if (mod && (e.key === "+" || e.key === "=")) {
        e.preventDefault();
        controller.zoomIn();
      } else if (mod && e.key === "-") {
        e.preventDefault();
        controller.zoomOut();
      } else if (mod && e.key === "0") {
        e.preventDefault();
        controller.applyZoomMode("fit-width");
      } else if (mod && !e.altKey && doc && handleClipboardKey(e, s, runtime, doc, t)) {
        e.preventDefault();
      } else if (e.key === "Escape") {
        // Open dialogs close themselves on Escape (their cancel event).
        if (s.dialog !== null || s.password !== null) return;
        if (s.isMobile && (s.settings.leftSidebar.open || s.settings.rightSidebar.open)) {
          s.setLeftSidebar({ open: false });
          s.setRightSidebar({ open: false });
        } else if (s.pending) store.setState({ pending: null, tool: "select" });
        else if (runtime.polyDraft)
          return; // usePageInteraction cancels the unfinished polygon.
        else if (s.selection) s.select(null);
        else if (s.tool !== "select") s.setTool("select");
        else if (s.search.open) s.setSearch({ open: false });
        // Esc leaves full screen (browser or window-filling only, when the browser refused) before closing.
        else if (root.hasAttribute("data-fullscreen")) switchFullscreen(false);
        else onClose?.();
      } else if ((e.key === "Delete" || e.key === "Backspace") && s.selection && doc) {
        e.preventDefault();
        const ids = editableIds(s, doc);
        if (ids.length === 0) return;
        const widgets = s.selection.kind === "widget";
        const units = widgets ? selectionUnits(doc.fields, ids) : ids;
        const count = units.length;
        const message = widgets
          ? count === 1
            ? t("fieldDeleted")
            : t("fieldsDeleted", { count })
          : count === 1
            ? t("annotationDeleted")
            : t("annotationsDeleted", { count });
        void commitDelete(
          store,
          (d) => (widgets ? deleteWidgets(d, units) : deleteAnnotations(d, units)),
          message,
        );
        s.select(null);
      } else if (e.key.startsWith("Arrow") && s.selection?.kind === "widget" && doc) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
        const ids = selectionUnits(doc.fields, s.selection.ids);
        s.commit((d) => moveWidgets(d, ids, dx, dy));
      } else if (e.key.startsWith("Arrow") && s.selection?.kind === "annotation" && doc) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
        const now = new Date().toISOString();
        const ids = editableIds(s, doc);
        if (ids.length === 0) return;
        s.commit((d) =>
          ids.reduce(
            (acc, id) => updateAnnotation(acc, id, (a) => translateAnnotation(a, dx, dy), now),
            d,
          ),
        );
      } else if (!mod && doc && (e.key === "PageDown" || e.key === "PageUp")) {
        e.preventDefault();
        controller.goToPage(s.currentPage + (e.key === "PageDown" ? 1 : -1));
      } else if (!mod && !e.altKey && doc) {
        const key = e.key.toLowerCase();
        if (key === "v") s.setTool("select");
        else if (key === "h") s.setTool("pan");
        else if (key === "?") s.openDialog("shortcuts");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    rootRef,
    store,
    controller,
    runtime,
    t,
    hostFile,
    hostPicks,
    allowSave,
    onClose,
    switchFullscreen,
    onSave,
    onSaveText,
  ]);
}

/**
 * Ctrl/Cmd+A, C, X and V on annotations (AP1.3, AP1.6).
 *
 * @returns True when the key was handled; false leaves it to the browser (text selection, other keys).
 */
function handleClipboardKey(
  e: KeyboardEvent,
  s: ReturnType<ViewerStore["getState"]>,
  runtime: ViewerRuntime,
  doc: DocumentModel,
  t: ReturnType<typeof createTranslator>,
): boolean {
  const key = e.key.toLowerCase();
  const page = doc.pages[s.currentPage];
  if (key === "a" && s.tool === "select" && page && s.formDesign) {
    // FD6: in design mode Ctrl/Cmd+A selects the page's fields (captions through their box).
    const ids = doc.fields.filter((w) => w.pageId === page.id).map((w) => w.id);
    if (ids.length === 0) return false;
    s.select({ kind: "widget", ids: selectionUnits(doc.fields, ids) });
    return true;
  }
  if (key === "a" && s.tool === "select" && page && s.settings.showAnnotations) {
    const ids = doc.annotations.filter((a) => a.pageId === page.id).map((a) => a.id);
    // Nothing to select: leave Ctrl+A to the browser (select the document text).
    if (ids.length === 0) return false;
    s.select({ kind: "annotation", ids });
    return true;
  }
  if (key === "v" && !s.readOnly && page) {
    const now = new Date().toISOString();
    const { authorId } = s.identity;
    const pasted = pasteAnnotations(page, {
      author: s.settings.author,
      authorId,
      now,
    });
    if (pasted.length === 0) return false;
    for (const a of pasted) runtime.ownItemIds.add(a.id);
    s.commit((d) => addAnnotations(d, pasted));
    s.select({ kind: "annotation", ids: pasted.map((a) => a.id) });
    return true;
  }
  const textSelected = !(window.getSelection()?.isCollapsed ?? true);
  if ((key !== "c" && key !== "x") || s.readOnly || textSelected) return false;
  if (s.selection?.kind !== "annotation") return false;
  const selected = doc.annotations.filter((a) => s.selection?.ids.includes(a.id));
  const foreign = s.structuralInputs?.foreignIds;
  // A copied signature could be placed by anyone; a foreign one would be written differently.
  const signatures = selected.filter((a) => a.type === "stamp" && a.isSignature);
  const foreignOnes = selected.filter((a) => foreign?.has(a.id));
  const copyable = selected.filter((a) => !signatures.includes(a) && !foreignOnes.includes(a));
  if (signatures.length > 0) s.toast(t("copyNoSignatures"));
  if (foreignOnes.length > 0) s.toast(t("copyNoForeign"));
  if (copyable.length === 0) return true;
  copyAnnotations(copyable);
  if (key === "x") {
    const removed = copyable.filter((a) => canEdit(a, s.identity)).map((a) => a.id);
    if (removed.length > 0) s.commit((d) => deleteAnnotations(d, removed));
    s.select(null);
  }
  return true;
}

/** Selected widgets, or the selected annotations the user may change (see `canEdit`). */
function editableIds(state: ReturnType<ViewerStore["getState"]>, doc: DocumentModel): string[] {
  const ids = state.selection?.ids ?? [];
  if (state.selection?.kind === "widget") return ids;
  return doc.annotations
    .filter((a) => ids.includes(a.id) && canEdit(a, state.identity))
    .map((a) => a.id);
}
