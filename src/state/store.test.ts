import { describe, expect, it } from "vitest";
import { makeModel, makeSquare } from "../../tests/fixtures/factories";
import { createHistory } from "../lib/history";
import { addAnnotations } from "../lib/model/mutations";
import type { DocumentModel } from "../lib/model/types";
import { DEFAULT_SETTINGS } from "../lib/storage/settings";
import {
  createViewerStore,
  MAX_ZOOM,
  MIN_ZOOM,
  isOfficeMode,
  isReadOnlyMode,
  selectDirty,
  selectDoc,
  type PendingPlacement,
} from "./store";

/** Store with `doc` opened, as the controller does after loading a file. */
function storeWithDoc(doc: DocumentModel = makeModel()) {
  const store = createViewerStore();
  store.setState({ history: createHistory(doc), savedDoc: doc });
  return store;
}

const pending: PendingPlacement = {
  appearance: { kind: "text", label: "APPROVED", color: "#00AA00" },
  isSignature: false,
  width: 120,
  height: 40,
};

describe("createViewerStore", () => {
  it("starts empty with the default settings", () => {
    const store = createViewerStore();

    const state = store.getState();

    expect(state).toMatchObject({
      settings: DEFAULT_SETTINGS,
      status: "empty",
      history: null,
      tool: "select",
      zoom: DEFAULT_SETTINGS.zoom,
      toasts: [],
    });
  });

  it("takes its initial zoom from the given settings", () => {
    const settings = { ...DEFAULT_SETTINGS, zoom: 2.5 };

    const store = createViewerStore(settings);

    expect(store.getState()).toMatchObject({ settings, zoom: 2.5 });
  });
});

describe("commit", () => {
  it("applies the change and records an undo step", () => {
    const doc = makeModel();
    const store = storeWithDoc(doc);
    const square = makeSquare();

    store.getState().commit((d) => addAnnotations(d, [square]));

    const { history } = store.getState();
    expect(history?.present.annotations).toEqual([square]);
    expect(history?.past).toEqual([doc]);
  });

  it("records nothing when the change returns the same document", () => {
    const store = storeWithDoc();
    const before = store.getState().history;

    store.getState().commit((d) => d);

    expect(store.getState().history).toBe(before);
  });

  it("does nothing without an open document", () => {
    const store = createViewerStore();
    let called = false;

    store.getState().commit((d) => {
      called = true;
      return d;
    });

    expect({ called, history: store.getState().history }).toEqual({ called: false, history: null });
  });
});

describe("preview", () => {
  it("replaces the present document without an undo step", () => {
    const store = storeWithDoc();
    const dragged = makeModel({ name: "dragged.pdf" });

    store.getState().preview(dragged);

    expect(store.getState().history).toMatchObject({ present: dragged, past: [] });
  });

  it("does nothing without an open document", () => {
    const store = createViewerStore();

    store.getState().preview(makeModel());

    expect(store.getState().history).toBeNull();
  });
});

describe("commitPreview", () => {
  it("records one undo step from the original to the previewed document", () => {
    const original = makeModel();
    const store = storeWithDoc(original);
    const dragged = makeModel({ name: "dragged.pdf" });
    store.getState().preview(makeModel({ name: "intermediate.pdf" }));
    store.getState().preview(dragged);

    store.getState().commitPreview(original);

    expect(store.getState().history).toEqual({ past: [original], present: dragged, future: [] });
  });

  it("records nothing when the document did not change", () => {
    const original = makeModel();
    const store = storeWithDoc(original);
    const before = store.getState().history;

    store.getState().commitPreview(original);

    expect(store.getState().history).toBe(before);
  });

  it("does nothing without an open document", () => {
    const store = createViewerStore();

    store.getState().commitPreview(makeModel());

    expect(store.getState().history).toBeNull();
  });
});

describe("undo", () => {
  it("restores the previous document and clears selection and editing", () => {
    const doc = makeModel();
    const store = storeWithDoc(doc);
    store.getState().commit((d) => addAnnotations(d, [makeSquare()]));
    store.setState({ selection: { kind: "annotation", ids: ["a"] }, editingId: "a" });

    store.getState().undo();

    expect(store.getState()).toMatchObject({ selection: null, editingId: null });
    expect(store.getState().history?.present).toBe(doc);
  });

  it("does nothing without an open document", () => {
    const store = createViewerStore();
    store.setState({ editingId: "a" });

    store.getState().undo();

    expect(store.getState()).toMatchObject({ history: null, editingId: "a" });
  });
});

describe("redo", () => {
  it("reapplies the undone document and clears selection and editing", () => {
    const store = storeWithDoc();
    store.getState().commit((d) => addAnnotations(d, [makeSquare()]));
    const changed = store.getState().history?.present;
    store.getState().undo();
    store.setState({ selection: { kind: "widget", ids: ["w"] }, editingId: "w" });

    store.getState().redo();

    expect(store.getState()).toMatchObject({ selection: null, editingId: null });
    expect(store.getState().history?.present).toBe(changed);
  });

  it("does nothing without an open document", () => {
    const store = createViewerStore();
    store.setState({ editingId: "a" });

    store.getState().redo();

    expect(store.getState()).toMatchObject({ history: null, editingId: "a" });
  });
});

describe("setTool", () => {
  it("switches the tool and clears selection, editing and pending placement", () => {
    const store = createViewerStore();
    store.setState({ pending, selection: { kind: "annotation", ids: ["a"] }, editingId: "a" });

    store.getState().setTool("pen");

    expect(store.getState()).toMatchObject({
      tool: "pen",
      pending: null,
      selection: null,
      editingId: null,
    });
  });

  it.each(["stamp", "signature", "image"] as const)(
    "keeps the pending placement for the %s tool",
    (tool) => {
      const store = createViewerStore();
      store.setState({ pending });

      store.getState().setTool(tool);

      expect(store.getState().pending).toBe(pending);
    },
  );

  it("turns on form design for field tools", () => {
    const store = createViewerStore();

    store.getState().setTool("field-text");

    expect(store.getState().formDesign).toBe(true);
  });

  it("keeps form design as it is for other tools", () => {
    const store = createViewerStore();
    store.setState({ formDesign: true });

    store.getState().setTool("select");

    expect(store.getState().formDesign).toBe(true);
  });
});

describe("setToolStyle", () => {
  it("merges the style into the tool's stored style", () => {
    const store = createViewerStore();

    store.getState().setToolStyle("pen", { color: "#123456" });

    expect(store.getState().settings.toolStyles.pen).toEqual({
      ...DEFAULT_SETTINGS.toolStyles.pen,
      color: "#123456",
    });
  });

  it("leaves the styles of other tools unchanged", () => {
    const store = createViewerStore();

    store.getState().setToolStyle("pen", { strokeWidth: 9 });

    expect(store.getState().settings.toolStyles.line).toBe(DEFAULT_SETTINGS.toolStyles.line);
  });
});

describe("updateSettings", () => {
  it("merges the patch into the settings", () => {
    const store = createViewerStore();

    store.getState().updateSettings({ theme: "dark", author: "Synthetic Author" });

    expect(store.getState().settings).toEqual({
      ...DEFAULT_SETTINGS,
      theme: "dark",
      author: "Synthetic Author",
    });
  });
});

describe("setLeftSidebar", () => {
  it("merges the patch into the left sidebar settings", () => {
    const store = createViewerStore();

    store.getState().setLeftSidebar({ expanded: true });

    expect(store.getState().settings.leftSidebar).toEqual({
      ...DEFAULT_SETTINGS.leftSidebar,
      expanded: true,
    });
  });
});

describe("setRightSidebar", () => {
  it("merges the patch into the right sidebar settings", () => {
    const store = createViewerStore();

    store.getState().setRightSidebar({ open: true });

    expect(store.getState().settings.rightSidebar).toEqual({
      ...DEFAULT_SETTINGS.rightSidebar,
      open: true,
    });
  });
});

describe("openLeftTab", () => {
  it("opens the left sidebar on the given tab", () => {
    const store = createViewerStore({
      ...DEFAULT_SETTINGS,
      leftSidebar: { open: false, tab: "pages", expanded: false },
    });

    store.getState().openLeftTab("bookmarks");

    expect(store.getState().settings.leftSidebar).toEqual({
      open: true,
      tab: "bookmarks",
      expanded: false,
    });
  });
});

describe("openRightTab", () => {
  it("opens the right sidebar on the given tab", () => {
    const store = createViewerStore();

    store.getState().openRightTab("comments");

    expect(store.getState().settings.rightSidebar).toEqual({ open: true, tab: "comments" });
  });
});

describe("select", () => {
  it("sets the selection and stops editing", () => {
    const store = createViewerStore();
    store.setState({ editingId: "a" });

    store.getState().select({ kind: "annotation", ids: ["b"] });

    expect(store.getState()).toMatchObject({
      selection: { kind: "annotation", ids: ["b"] },
      editingId: null,
    });
  });

  it("clears the selection with null", () => {
    const store = createViewerStore();
    store.setState({ selection: { kind: "widget", ids: ["w"] } });

    store.getState().select(null);

    expect(store.getState().selection).toBeNull();
  });
});

describe("setZoom", () => {
  it("sets the zoom and switches to custom zoom mode by default", () => {
    const store = createViewerStore();

    store.getState().setZoom(1.5);

    expect(store.getState()).toMatchObject({
      zoom: 1.5,
      settings: { zoom: 1.5, zoomMode: "custom" },
    });
  });

  it("stores the given zoom mode", () => {
    const store = createViewerStore();

    store.getState().setZoom(0.8, "fit-page");

    expect(store.getState().settings.zoomMode).toBe("fit-page");
  });

  it("clamps zoom below the minimum", () => {
    const store = createViewerStore();

    store.getState().setZoom(0);

    expect(store.getState().zoom).toBe(MIN_ZOOM);
  });

  it("clamps zoom above the maximum", () => {
    const store = createViewerStore();

    store.getState().setZoom(100);

    expect(store.getState()).toMatchObject({ zoom: MAX_ZOOM, settings: { zoom: MAX_ZOOM } });
  });

  it("accepts the exact limits", () => {
    const store = createViewerStore();

    store.getState().setZoom(MAX_ZOOM);

    expect(store.getState().zoom).toBe(MAX_ZOOM);
  });
});

describe("setSearch", () => {
  it("merges the patch into the search state", () => {
    const store = createViewerStore();

    store.getState().setSearch({ open: true, term: "invoice" });

    expect(store.getState().search).toEqual({
      open: true,
      term: "invoice",
      options: { caseSensitive: false, wholeWord: false },
      matches: [],
      active: 0,
      running: false,
    });
  });
});

describe("openDialog", () => {
  it("opens the given dialog", () => {
    const store = createViewerStore();

    store.getState().openDialog("export");

    expect(store.getState().dialog).toBe("export");
  });

  it("closes the dialog with null", () => {
    const store = createViewerStore();
    store.setState({ dialog: "print" });

    store.getState().openDialog(null);

    expect(store.getState().dialog).toBeNull();
  });
});

describe("toast", () => {
  it("adds an info toast by default", () => {
    const store = createViewerStore();

    store.getState().toast("Saved");

    expect(store.getState().toasts).toEqual([
      { id: expect.any(Number), message: "Saved", kind: "info" },
    ]);
  });

  it("uses the given kind", () => {
    const store = createViewerStore();

    store.getState().toast("Failed", "error");

    expect(store.getState().toasts[0].kind).toBe("error");
  });

  it("gives every toast a distinct id", () => {
    const store = createViewerStore();

    store.getState().toast("one");
    store.getState().toast("two");

    const [first, second] = store.getState().toasts;
    expect(first.id).not.toBe(second.id);
  });

  it("keeps only the three most recent toasts", () => {
    const store = createViewerStore();

    for (const message of ["1", "2", "3", "4"]) store.getState().toast(message);

    expect(store.getState().toasts.map((t) => t.message)).toEqual(["2", "3", "4"]);
  });
});

describe("dismissToast", () => {
  it("removes the toast with the given id", () => {
    const store = createViewerStore();
    store.getState().toast("one");
    store.getState().toast("two");
    const [first, second] = store.getState().toasts;

    store.getState().dismissToast(first.id);

    expect(store.getState().toasts).toEqual([second]);
  });

  it("changes nothing for an unknown id", () => {
    const store = createViewerStore();
    store.getState().toast("one");
    const before = store.getState().toasts;

    store.getState().dismissToast(-1);

    expect(store.getState().toasts).toEqual(before);
  });
});

describe("markSaved", () => {
  it("remembers the current document as saved", () => {
    const store = storeWithDoc();
    store.getState().commit((d) => addAnnotations(d, [makeSquare()]));

    store.getState().markSaved();

    expect(store.getState().savedDoc).toBe(store.getState().history?.present);
  });

  it("stores null without an open document", () => {
    const store = createViewerStore();
    store.setState({ savedDoc: makeModel() });

    store.getState().markSaved();

    expect(store.getState().savedDoc).toBeNull();
  });
});

describe("selectDoc", () => {
  it("returns the present document", () => {
    const doc = makeModel();
    const store = storeWithDoc(doc);

    const result = selectDoc(store.getState());

    expect(result).toBe(doc);
  });

  it("returns null without an open document", () => {
    const result = selectDoc(createViewerStore().getState());

    expect(result).toBeNull();
  });
});

describe("selectDirty", () => {
  it("is false right after opening", () => {
    const store = storeWithDoc();

    expect(selectDirty(store.getState())).toBe(false);
  });

  it("is true after a change", () => {
    const store = storeWithDoc();
    store.getState().commit((d) => addAnnotations(d, [makeSquare()]));

    expect(selectDirty(store.getState())).toBe(true);
  });

  it("is false again after undoing back to the saved document", () => {
    const store = storeWithDoc();
    store.getState().commit((d) => addAnnotations(d, [makeSquare()]));

    store.getState().undo();

    expect(selectDirty(store.getState())).toBe(false);
  });

  it("is false without an open document", () => {
    expect(selectDirty(createViewerStore().getState())).toBe(false);
  });

  it("is true when an open text file was edited", () => {
    const store = createViewerStore();
    store.setState({ mode: "text", textDirty: true });

    expect(selectDirty(store.getState())).toBe(true);
  });
});

describe("isOfficeMode", () => {
  it("is true for Word, PowerPoint and Excel documents", () => {
    expect(isOfficeMode("docx")).toBe(true);
    expect(isOfficeMode("pptx")).toBe(true);
    expect(isOfficeMode("xlsx")).toBe(true);
  });

  it("is false for other modes and when nothing is open", () => {
    expect(isOfficeMode("pdf")).toBe(false);
    expect(isOfficeMode("image")).toBe(false);
    expect(isOfficeMode("text")).toBe(false);
    expect(isOfficeMode("dxf")).toBe(false);
    expect(isOfficeMode(null)).toBe(false);
  });
});

describe("isReadOnlyMode", () => {
  it("is true for Office documents and DXF drawings", () => {
    expect(isReadOnlyMode("docx")).toBe(true);
    expect(isReadOnlyMode("pptx")).toBe(true);
    expect(isReadOnlyMode("xlsx")).toBe(true);
    expect(isReadOnlyMode("dxf")).toBe(true);
  });

  it("is false for editable modes and when nothing is open", () => {
    expect(isReadOnlyMode("pdf")).toBe(false);
    expect(isReadOnlyMode("image")).toBe(false);
    expect(isReadOnlyMode("text")).toBe(false);
    expect(isReadOnlyMode(null)).toBe(false);
  });
});
