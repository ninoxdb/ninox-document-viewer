/**
 * issue #94 AC6/AC7: `commitDelete(store, change, message)` commits a delete and toasts `message`
 * (kind "info", with `undoOf` = the new document) only when the document actually changed, after
 * a structural confirm has been answered.
 */
import { describe, expect, it } from "vitest";
import { makeModel, makePage, makeSquare } from "../../tests/fixtures/factories";
import { createHistory } from "../lib/history";
import { deletePages } from "../lib/model/mutations";
import type { DocumentModel } from "../lib/model/types";
import { commitDelete, createViewerStore, selectDoc } from "./store";
import type { StructuralInputs } from "./structural";

function twoPages(): DocumentModel {
  return makeModel({
    pages: [makePage({ id: "p1" }), makePage({ id: "p2" })],
    annotations: [makeSquare({ id: "a1", pageId: "p2" })],
  });
}

function storeWithDoc(doc: DocumentModel) {
  const store = createViewerStore();
  store.setState({ history: createHistory(doc), savedDoc: doc });
  return store;
}

/** Structural save on, so deleting a page that holds an annotation needs a confirm. */
function structuralStore(doc: DocumentModel, foreignIds: ReadonlySet<string> = new Set()) {
  const store = storeWithDoc(doc);
  const inputs: StructuralInputs = {
    opened: doc,
    notPdf: false,
    encrypted: false,
    tooLarge: false,
    signed: false,
    signedConfirmed: false,
    foreignIds,
    unknownSources: new Set(),
    unreadableSources: new Set(),
  };
  store.setState({ structuralSave: "on", structuralInputs: inputs, hostXfdfClean: true });
  return store;
}

describe("commitDelete", () => {
  it("commits the change and toasts the message with undoOf = the new document", async () => {
    const store = storeWithDoc(twoPages());

    await commitDelete(store, (d) => deletePages(d, ["p1"]), "Page 1 deleted");

    const { toasts } = store.getState();
    expect(selectDoc(store.getState())!.pages).toHaveLength(1);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ message: "Page 1 deleted", kind: "info" });
    expect(toasts[0].undoOf).toBe(selectDoc(store.getState()));
  });

  it("shows no toast in read-only mode (AC6)", async () => {
    const store = storeWithDoc(twoPages());
    store.setState({ readOnly: true });

    await commitDelete(store, (d) => deletePages(d, ["p1"]), "Page 1 deleted");

    expect(store.getState().toasts).toEqual([]);
    expect(selectDoc(store.getState())!.pages).toHaveLength(2);
  });

  it("shows no toast when the change leaves the document unchanged (AC6)", async () => {
    const store = storeWithDoc(twoPages());

    await commitDelete(store, (d) => d, "Page 1 deleted");

    expect(store.getState().toasts).toEqual([]);
  });

  it("shows no toast when the structural confirm is cancelled (AC6)", async () => {
    const store = structuralStore(twoPages());

    const done = commitDelete(store, (d) => deletePages(d, ["p2"]), "Page 2 deleted");
    await Promise.resolve();
    expect(store.getState().structuralHold?.confirm.kind).toBe("deletePages");
    store.getState().answerStructural(false);
    await done;

    expect(store.getState().toasts).toEqual([]);
    expect(selectDoc(store.getState())!.pages).toHaveLength(2);
  });

  it("toasts only after the structural confirm is accepted (AC7)", async () => {
    const store = structuralStore(twoPages());

    const done = commitDelete(store, (d) => deletePages(d, ["p2"]), "Page 2 deleted");
    await Promise.resolve();
    expect(store.getState().structuralHold).not.toBeNull();
    expect(store.getState().toasts).toEqual([]);

    store.getState().answerStructural(true);
    await done;

    expect(selectDoc(store.getState())!.pages).toHaveLength(1);
    expect(store.getState().toasts.map((t) => t.message)).toEqual(["Page 2 deleted"]);
  });

  it("toasts after the foreign-annotation and delete confirms are accepted", async () => {
    const store = structuralStore(twoPages(), new Set(["a1"]));

    const done = commitDelete(store, (d) => deletePages(d, ["p1"]), "Page 1 deleted");
    await Promise.resolve();
    expect(store.getState().structuralHold?.confirm.kind).toBe("foreign");
    while (store.getState().structuralHold) store.getState().answerStructural(true);
    await done;

    const { history, toasts } = store.getState();
    expect(history!.present.pages).toHaveLength(1);
    expect(toasts.map((t) => t.message)).toEqual(["Page 1 deleted"]);
    expect(toasts[0].undoOf).toBe(history!.present);
  });

  it("toasts with the batch result when a change is queued behind the confirm", async () => {
    const store = structuralStore(twoPages());

    const done = commitDelete(store, (d) => deletePages(d, ["p2"]), "Page 2 deleted");
    await Promise.resolve();
    store.getState().commit((d) => ({ ...d }));
    store.getState().answerStructural(true);
    await done;

    const { history, toasts } = store.getState();
    expect(history!.past).toHaveLength(1);
    expect(toasts.map((t) => t.message)).toEqual(["Page 2 deleted"]);
    expect(toasts[0].undoOf).toBe(history!.present);
  });

  it("binds each toast to its own delete when two run back to back", async () => {
    const store = storeWithDoc(
      makeModel({
        pages: [makePage({ id: "p1" }), makePage({ id: "p2" }), makePage({ id: "p3" })],
      }),
    );

    const first = commitDelete(store, (d) => deletePages(d, ["p1"]), "Page 1 deleted");
    const second = commitDelete(store, (d) => deletePages(d, ["p2"]), "Page 2 deleted");
    await Promise.all([first, second]);

    const { history, toasts } = store.getState();
    expect(toasts.map((t) => t.message)).toEqual(["Page 1 deleted", "Page 2 deleted"]);
    expect(toasts[0].undoOf).toBe(history!.past.at(-1));
    expect(toasts[1].undoOf).toBe(history!.present);
  });

  it("shows no toast when another document replaces the held one", async () => {
    const store = structuralStore(twoPages());

    const done = commitDelete(store, (d) => deletePages(d, ["p2"]), "Page 2 deleted");
    await Promise.resolve();
    store.setState({ history: createHistory(twoPages()) });
    store.getState().answerStructural(false);
    await done;

    expect(store.getState().toasts).toEqual([]);
  });
});
