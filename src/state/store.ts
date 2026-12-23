import { createStore, type StoreApi } from "zustand/vanilla";
import { pushHistory, redoHistory, undoHistory, type History } from "../lib/history";
import type { ViewerIdentity } from "../lib/annotations/ownership";
import { nameBlankAuthors } from "../lib/model/mutations";
import type { StampAppearance, DocumentModel } from "../lib/model/types";
import type { VersionEntry } from "../components/NinoxDocumentViewer/NinoxDocumentViewer";
import type { ViewerController } from "./controller.browser";
import type { SourceLayers } from "../lib/pdf/layers";
import type { SearchMatch, SearchOptions } from "../lib/search";
import {
  DEFAULT_SETTINGS,
  type LeftTab,
  type RightTab,
  type ViewerSettings,
} from "../lib/storage/settings";
import type { LibraryItem } from "../lib/storage/library";
import type { StyledTool, Tool, ToolStyle } from "../lib/tools";
import {
  changesStructure,
  markFlattened,
  structuralBlock,
  structuralConfirm,
  type StructuralConfirm,
  type StructuralInputs,
  type StructuralSaveMode,
} from "./structural";

/** A document change as `commit` takes it. */
type Change = (doc: DocumentModel) => DocumentModel;

/** A structural change waiting for a confirm (D-6 c–e); commits meanwhile join `queue`. */
export interface StructuralHold {
  confirm: StructuralConfirm;
  /** Changes applied as one batch when every confirm is accepted, all discarded on Cancel. */
  queue: Change[];
  answered: ReadonlySet<StructuralConfirm["kind"]>;
}

/** What is selected on the pages. */
export type Selection = { kind: "annotation" | "widget"; ids: string[] };

/** Dialogs; only one is open at a time. */
export type DialogKind =
  | "export"
  | "print"
  | "settings"
  | "signature"
  | "stamp"
  | "shortcuts"
  | "protect"
  | "createVersion"
  | "restoreVersion"
  | "deleteVersion"
  | "lockVersion"
  | "documentInfo"
  | "flatten"
  | "uploadVersion"
  | "clearComments"
  | "closeAsk"
  | "openAsk"
  | "discard"
  | "radioOptions";

/** An entry of the document outline (table of contents). */
export interface OutlineNode {
  title: string;
  /** Zero-based page index in the original source, or null for external links. */
  pageIndex: number | null;
  url: string | null;
  bold: boolean;
  italic: boolean;
  children: OutlineNode[];
}

/** A file embedded in the source PDF. */
export interface EmbeddedFile {
  name: string;
  description: string;
  size: number;
  /** Key to fetch the bytes from the runtime. */
  key: string;
}

/** A digital signature field found in the source PDF. */
export interface SignatureFieldInfo {
  fieldName: string;
  pageIndex: number;
  signed: boolean;
  signerName: string;
  date: string | null;
  reason: string;
  location: string;
}

/** Stamp or signature waiting to be placed with the next click. */
export interface PendingPlacement {
  appearance: StampAppearance;
  isSignature: boolean;
  width: number;
  height: number;
  /** Signing line the placed signature carries (sign-record SL3). */
  signingLine?: string;
}

/** Search panel state. */
export interface SearchState {
  open: boolean;
  term: string;
  options: SearchOptions;
  matches: SearchMatch[];
  active: number;
  running: boolean;
}

/** Short message shown at the bottom of the viewer. */
export interface Toast {
  id: number;
  message: string;
  kind: "info" | "error" | "success";
  /** The document a delete produced: the toast offers Undo while this is still the present state. */
  undoOf?: DocumentModel;
}

/** Kind of document shown: PDF tools, image, read-only Office document, or text editor. */
export type ViewerMode = "pdf" | "image" | "docx" | "pptx" | "xlsx" | "dxf" | "text";

/** Exclusions of the panel lists (L2-9, L2-13): what is listed here is hidden; new values show. */
export interface ListFilters {
  /** Search text of the Forms panel's field list (L2-8). */
  fieldQuery: string;
  fieldTypes: string[];
  /** Message keys of annotation type labels. */
  commentTypes: string[];
  /** Authors; `""` is the bucket of annotations without author. */
  commentAuthors: string[];
}

/** List filters of a newly opened document. */
export const NO_LIST_FILTERS: ListFilters = {
  fieldQuery: "",
  fieldTypes: [],
  commentTypes: [],
  commentAuthors: [],
};

/** Complete UI state of one viewer instance. */
export interface ViewerState {
  settings: ViewerSettings;
  systemDark: boolean;
  status: "empty" | "loading" | "ready" | "error";
  loadingMessage: string;
  error: string | null;
  mode: ViewerMode | null;
  fileName: string;
  history: History<DocumentModel> | null;
  /** Document as last saved or opened; used to tell whether there are unsaved changes. */
  savedDoc: DocumentModel | null;
  /** The open text file differs from what was opened or last saved. */
  textDirty: boolean;
  /** Current text of the open text file (`\n` line endings). */
  text: string;
  /** Text as opened or last saved; `textDirty` compares against it. */
  savedText: string;
  /** New for every opened text file, so the text view starts fresh even for the same file. */
  textFileId: string | null;
  tool: Tool;
  /** Keep the tool after creating an annotation instead of returning to select. */
  toolLocked: boolean;
  pending: PendingPlacement | null;
  /** Signature form field the signature dialog fills, if opened from one. */
  signFieldId: string | null;
  /** Page and top-left corner (PDF units) of the radio group the options dialog creates (FD5). */
  radioAt: { pageId: string; x: number; y: number } | null;
  selection: Selection | null;
  selectedPageIds: string[];
  editingId: string | null;
  currentPage: number;
  zoom: number;
  search: SearchState;
  formDesign: boolean;
  outline: OutlineNode[];
  /** Layers (optional content groups) of each PDF source that has any. */
  layers: SourceLayers[];
  embeddedFiles: EmbeddedFile[];
  signatureFields: SignatureFieldInfo[];
  library: { signatures: LibraryItem[]; stamps: LibraryItem[]; "workspace-stamps": LibraryItem[] };
  /** The host's `workspaceStamps` prop; null = no workspace stamps. */
  workspaceStamps: { canManage: boolean } | null;
  dialog: DialogKind | null;
  password: { fileName: string; incorrect: boolean } | null;
  toasts: Toast[];
  isMobile: boolean;
  /** Host prop `readOnly`: document changes are refused (see `commit`). */
  readOnly: boolean;
  /** Host prop `allowPrint`: false denies printing and image export in every mode. */
  allowPrint: boolean;
  /** Host props `author` and `authorId`: the user whose annotations may be changed. */
  identity: ViewerIdentity;
  /** Host prop `structuralSave` (D-6): whether page, attachment and form changes are gated. */
  structuralSave: StructuralSaveMode;
  /** Gate inputs of the open document, computed at open. */
  structuralInputs: StructuralInputs | null;
  /** Whether the host `xfdf` imported cleanly; `null` while the host file is still opening. */
  hostXfdfClean: boolean | null;
  structuralHold: StructuralHold | null;
  /** Host `versioning` list (spec V5): null until loaded, "error" when the host failed. */
  versions: VersionEntry[] | "error" | null;
  /** Archived version shown instead of the document (V8), side by side when `compare`. */
  versionView: { n: number; compare: boolean } | null;
  /** Version the restore, delete or lock confirm asks about (V7, spec-version-delete VD2, LT2). */
  restoreTarget: number | null;
  /** File chosen for "Upload new version…", asked about by the upload dialog (EF18). */
  uploadFile: File | null;
  /** File the user chose to open while there are unsaved changes; the open confirm asks first. */
  pendingOpen: File | null;
  /** Comment text typed but not yet in the document; `commit` stores it. Counts as unsaved. */
  commentDraft: { id: string; commit: () => void } | null;
  /** "Sync scrolling" in compare (spec-sync-scroll SS1); off whenever compare ends, not persisted. */
  compareSync: boolean;
  /** Controller of the version pane once it shows pages; Sync scrolling is offered then (SS1). */
  comparePeer: ViewerController | null;
  /** "Show differences" in a text compare (LT19); off whenever compare ends, not persisted. */
  compareDiff: boolean;
  /** Number of changed blocks the shown differences have (DV2); null while they are not shown. */
  diffChanges: number | null;
  /** Decoded text of the compared version (LT19); null until loaded or for other file types. */
  versionText: string | null;
  /** The viewer root is at least 1024 px wide: compare is offered (D4). */
  wide: boolean;
  /** Width of the viewer root in px (Infinity until measured); limits the sidebar widths (U2). */
  rootWidth: number;
  /** Field search and the field and comment filters; kept per open document, not persisted (L2-11, L2-15). */
  listFilters: ListFilters;
  /** What compare changed on the current document, given back on exit (U4a); not persisted. */
  compareReturn: {
    leftOpen: boolean;
    rightOpen: boolean;
    zoomMode: ViewerSettings["zoomMode"];
    zoom: number;
    tool: Tool;
    ribbonTab: ViewerSettings["ribbonTab"];
  } | null;
}

/** Actions that change the state. */
export interface ViewerActions {
  /**
   * Applies a document change and records it for undo. Ignored in read-only mode unless
   * `force` is set (annotations the host supplies, layer visibility). A structural change is
   * refused while structural changes are blocked, and may first need a confirm (D-6): then it and
   * every later change wait in {@link ViewerState.structuralHold}.
   */
  commit(change: (doc: DocumentModel) => DocumentModel, force?: boolean): void;
  /** Shows an intermediate document during a drag without recording undo steps. */
  preview(doc: DocumentModel): void;
  /** Ends a drag: records one undo step from `original` to the current document. */
  commitPreview(original: DocumentModel): void;
  /**
   * Names the given annotations and replies that have no author, in every undo and redo state and
   * without an undo step, so that undo never brings an unnamed one back (#120).
   */
  nameItems(ids: ReadonlySet<string>, author: string): void;
  undo(): void;
  redo(): void;
  setTool(tool: Tool): void;
  setToolStyle(tool: StyledTool, style: Partial<ToolStyle>): void;
  updateSettings(patch: Partial<ViewerSettings>): void;
  setLeftSidebar(patch: Partial<ViewerSettings["leftSidebar"]>): void;
  setRightSidebar(patch: Partial<ViewerSettings["rightSidebar"]>): void;
  openLeftTab(tab: LeftTab): void;
  openRightTab(tab: RightTab): void;
  select(selection: Selection | null): void;
  setZoom(zoom: number, mode?: ViewerSettings["zoomMode"]): void;
  setSearch(patch: Partial<SearchState>): void;
  /**
   * Shows a dialog, or none. Leaving the open confirm, or the export it led to, this way drops
   * its {@link pendingOpen}.
   */
  openDialog(dialog: DialogKind | null): void;
  toast(message: string, kind?: Toast["kind"], undoOf?: DocumentModel): void;
  dismissToast(id: number): void;
  /** Marks the document or text as saved; `saved` is the state the save wrote, by default the current one. */
  markSaved(saved?: Pick<ViewerState, "history" | "text">): void;
  /** Answers the pending structural confirm: accept continues (or applies the batch), Cancel discards it. */
  answerStructural(accept: boolean): void;
  /** Resolves once no structural confirm is pending. */
  structuralSettled(): Promise<void>;
}

/** Store of one viewer instance. */
export type ViewerStore = StoreApi<ViewerState & ViewerActions>;

/** Zoom limits shared by buttons, wheel and pinch gestures. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

let toastCounter = 0;

/**
 * Applies `queue` to the current document as one undo step, unless the result is a structural
 * change that is blocked (refused) or needs a confirm first (held, D-6).
 */
function applyChanges(
  set: ViewerStore["setState"],
  get: ViewerStore["getState"],
  settle: () => void,
  queue: Change[],
  answered: ReadonlySet<StructuralConfirm["kind"]>,
): void {
  const state = get();
  const { history, structuralSave: mode, structuralInputs: inputs, hostXfdfClean } = state;
  if (!history) return;
  const base = history.present;
  let next = queue.reduce((doc, change) => change(doc), base);
  if (answered.has("foreign") && inputs) next = markFlattened(next, inputs.foreignIds);
  if (mode !== "none" && next !== base && changesStructure(base, next)) {
    const confirm =
      !structuralBlock(mode, inputs, hostXfdfClean, base) && mode === "on" && inputs
        ? structuralConfirm(inputs, hostXfdfClean ?? false, state.identity, base, next, answered)
        : undefined;
    if (confirm === undefined) {
      set({ structuralHold: null });
      return settle();
    }
    if (confirm) return set({ structuralHold: { confirm, queue, answered } });
  }
  set({
    history: pushHistory(history, next),
    structuralHold: null,
    ...(answered.has("signed") && inputs
      ? { structuralInputs: { ...inputs, signedConfirmed: true } }
      : {}),
  });
  settle();
}

/**
 * Creates the state store for one viewer instance.
 *
 * @param settings - Settings restored from storage.
 * @returns The store.
 */
export function createViewerStore(settings: ViewerSettings = DEFAULT_SETTINGS): ViewerStore {
  let settledWaiters: Array<() => void> = [];
  const settle = () => {
    const waiters = settledWaiters;
    settledWaiters = [];
    waiters.forEach((resolve) => resolve());
  };
  return createStore<ViewerState & ViewerActions>()((set, get) => ({
    settings,
    systemDark: false,
    status: "empty",
    loadingMessage: "",
    error: null,
    mode: null,
    fileName: "",
    history: null,
    savedDoc: null,
    textDirty: false,
    text: "",
    savedText: "",
    textFileId: null,
    tool: "select",
    toolLocked: false,
    pending: null,
    signFieldId: null,
    radioAt: null,
    selection: null,
    selectedPageIds: [],
    editingId: null,
    currentPage: 0,
    zoom: settings.zoom,
    search: {
      open: false,
      term: "",
      options: { caseSensitive: false, wholeWord: false },
      matches: [],
      active: 0,
      running: false,
    },
    formDesign: false,
    outline: [],
    layers: [],
    embeddedFiles: [],
    signatureFields: [],
    library: { signatures: [], stamps: [], "workspace-stamps": [] },
    workspaceStamps: null,
    dialog: null,
    password: null,
    toasts: [],
    isMobile: false,
    readOnly: false,
    allowPrint: true,
    identity: {},
    structuralSave: "none",
    structuralInputs: null,
    hostXfdfClean: true,
    structuralHold: null,
    versions: null,
    versionView: null,
    restoreTarget: null,
    uploadFile: null,
    pendingOpen: null,
    commentDraft: null,
    compareSync: false,
    comparePeer: null,
    compareDiff: false,
    diffChanges: null,
    versionText: null,
    wide: false,
    rootWidth: Infinity,
    compareReturn: null,
    listFilters: NO_LIST_FILTERS,

    commit(change, force = false) {
      const { history, readOnly, structuralHold } = get();
      if (!history || (readOnly && !force)) return;
      if (structuralHold) {
        set({ structuralHold: { ...structuralHold, queue: [...structuralHold.queue, change] } });
        return;
      }
      applyChanges(set, get, settle, [change], new Set());
    },
    preview(doc) {
      const { history, readOnly, structuralHold } = get();
      if (history && !readOnly && !structuralHold) set({ history: { ...history, present: doc } });
    },
    commitPreview(original) {
      const { history, readOnly, structuralHold } = get();
      if (!history || readOnly || structuralHold || history.present === original) return;
      const previewed = history.present;
      set({ history: { ...history, present: original } });
      // shortcut: a held drag replays its end state, dropping changes queued before it; fine while a drag cannot start during a confirm.
      applyChanges(set, get, settle, [() => previewed], new Set());
    },
    nameItems(ids, author) {
      const { history, toasts } = get();
      if (!history) return;
      // One result per snapshot: a delete toast finds the document it can undo by identity.
      const done = new Map<DocumentModel, DocumentModel>();
      const named = (doc: DocumentModel) => {
        const result = done.get(doc) ?? nameBlankAuthors(doc, ids, author);
        done.set(doc, result);
        return result;
      };
      set({
        toasts: toasts.map((toast) =>
          toast.undoOf ? { ...toast, undoOf: named(toast.undoOf) } : toast,
        ),
        history: {
          past: history.past.map(named),
          present: named(history.present),
          future: history.future.map(named),
        },
      });
    },
    undo() {
      const { history, readOnly, structuralHold } = get();
      if (history && !readOnly && !structuralHold)
        set({ history: undoHistory(history), selection: null, editingId: null });
    },
    redo() {
      const { history, readOnly, structuralHold } = get();
      if (history && !readOnly && !structuralHold)
        set({ history: redoHistory(history), selection: null, editingId: null });
    },
    setTool(tool) {
      set({
        tool,
        pending:
          tool === "stamp" || tool === "signature" || tool === "image" ? get().pending : null,
        selection: null,
        editingId: null,
        formDesign: tool.startsWith("field-") ? true : get().formDesign,
      });
    },
    setToolStyle(tool, style) {
      const { settings: current } = get();
      const toolStyles = {
        ...current.toolStyles,
        [tool]: { ...current.toolStyles[tool], ...style },
      };
      set({ settings: { ...current, toolStyles } });
    },
    updateSettings(patch) {
      set({ settings: { ...get().settings, ...patch } });
    },
    setLeftSidebar(patch) {
      const { settings: current } = get();
      set({ settings: { ...current, leftSidebar: { ...current.leftSidebar, ...patch } } });
    },
    setRightSidebar(patch) {
      const { settings: current } = get();
      set({ settings: { ...current, rightSidebar: { ...current.rightSidebar, ...patch } } });
    },
    openLeftTab(tab) {
      get().setLeftSidebar({ open: true, tab });
    },
    openRightTab(tab) {
      get().setRightSidebar({ open: true, tab });
    },
    select(selection) {
      set({ selection, editingId: null });
    },
    setZoom(zoom, mode = "custom") {
      const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
      set({ zoom: clamped, settings: { ...get().settings, zoom: clamped, zoomMode: mode } });
    },
    setSearch(patch) {
      set({ search: { ...get().search, ...patch } });
    },
    openDialog(dialog) {
      const from = get().dialog;
      const leaves = from !== dialog && (from === "openAsk" || from === "export");
      set(leaves ? { dialog, pendingOpen: null } : { dialog });
    },
    toast(message, kind = "info", undoOf) {
      const id = ++toastCounter;
      set({ toasts: [...get().toasts, { id, message, kind, undoOf }].slice(-3) });
    },
    dismissToast(id) {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    },
    markSaved(saved = get()) {
      set({
        savedDoc: saved.history?.present ?? null,
        savedText: saved.text,
        textDirty: get().text !== saved.text,
      });
    },
    answerStructural(accept) {
      const hold = get().structuralHold;
      if (!hold) return;
      const { kind } = hold.confirm;
      if (!accept || kind === "uncleanXfdf" || kind === "unreadable" || kind === "unknownIds") {
        set({ structuralHold: null });
        return settle();
      }
      applyChanges(set, get, settle, hold.queue, new Set([...hold.answered, kind]));
    },
    structuralSettled() {
      return get().structuralHold
        ? new Promise<void>((resolve) => settledWaiters.push(resolve))
        : Promise.resolve();
    },
  }));
}

/**
 * Commits a delete and, once any structural confirm is answered, toasts `message` with Undo
 * (issue #94) if the document changed.
 *
 * @param store - The viewer store.
 * @param change - The delete to commit.
 * @param message - Toast text, e.g. "Page 2 deleted".
 */
export async function commitDelete(
  store: ViewerStore,
  change: Change,
  message: string,
): Promise<void> {
  const before = selectDoc(store.getState());
  store.getState().commit(change);
  await store.getState().structuralSettled();
  const history = store.getState().history;
  if (!before || !history) return;
  // The step recorded right after `before` is this delete's (with a confirmed batch, or foreign
  // annotations marked for flattening). None after it: refused or cancelled; `before` gone: another document.
  const steps = [...history.past, history.present];
  const at = steps.indexOf(before);
  if (at >= 0 && at + 1 < steps.length) store.getState().toast(message, "info", steps[at + 1]);
}

/**
 * Current document of a state snapshot.
 *
 * @param state - Viewer state.
 * @returns The document, or null when nothing is open.
 */
export function selectDoc(state: ViewerState): DocumentModel | null {
  return state.history?.present ?? null;
}

/**
 * Whether a mode shows a read-only Office document (rendered as HTML, exported as page images).
 *
 * @param mode - The viewer mode.
 * @returns True for DOCX, PPTX and XLSX.
 */
export function isOfficeMode(mode: ViewerMode | null): mode is "docx" | "pptx" | "xlsx" {
  return mode === "docx" || mode === "pptx" || mode === "xlsx";
}

/**
 * Whether a mode shows a read-only rendering whose view exports and prints it itself, through
 * `ViewerRuntime.officeActions`.
 *
 * @param mode - The viewer mode.
 * @returns True for DOCX, PPTX, XLSX and DXF.
 */
export function isReadOnlyMode(mode: ViewerMode | null): mode is "docx" | "pptx" | "xlsx" | "dxf" {
  return isOfficeMode(mode) || mode === "dxf";
}

/**
 * Whether the document or text file has changes since it was opened or last saved.
 *
 * @param state - Viewer state.
 * @returns True when there are unsaved changes.
 */
export function selectDirty(state: ViewerState): boolean {
  return (
    state.textDirty ||
    state.commentDraft !== null ||
    (state.history !== null && state.history.present !== state.savedDoc)
  );
}
