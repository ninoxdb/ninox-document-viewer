/**
 * issue #94: deleting pages, annotations or form fields shows an info toast ("Page 2 deleted", ...)
 * with an Undo button that is offered only while the document is still the state the delete made.
 * - AC1 pages (Pages panel), AC2 annotations (Delete key, Comments panel), AC3 form fields (Delete
 *   key, Forms panel; a caption deleted with its box is not counted), AC4/AC5 the Undo button.
 * Toasts are queried by their text; the Undo button by its name "Undo".
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeSquare, makeWidget } from "../../../tests/fixtures/factories";
import { addAnnotations, addWidget, deleteAnnotations } from "../../lib/model/mutations";
import { flush, makePdf, press, renderViewer, type RenderedViewer } from "../../test/renderViewer";

const ME = { author: "Mia Me", authorId: "u-me" };

/** Structural save on: pages and form fields cannot change without it. */
async function open(pages = 3, props: Parameters<typeof renderViewer>[0] = {}) {
  const v = await renderViewer({
    file: { bytes: await makePdf(pages), name: "doc.pdf" },
    ...ME,
    ...({ structuralSave: true } as object),
    ...props,
  });
  await flush(150);
  return v;
}

const pageId = (v: RenderedViewer, i: number) => v.doc()!.pages[i].id;
/** The toast's Undo button (the ribbon has its own "Undo"). */
const undoButton = () => {
  const toast = document.querySelector<HTMLElement>(".ndv-toast");
  return toast ? within(toast).queryByRole("button", { name: "Undo" }) : null;
};
const toastEl = (text: string) =>
  [...document.querySelectorAll<HTMLElement>(".ndv-toast")].find((el) =>
    el.textContent?.startsWith(text),
  ) ?? null;

function seedSquares(v: RenderedViewer, ...list: string[]) {
  act(() =>
    v.store.getState().commit((d) =>
      addAnnotations(
        d,
        list.map((id, i) =>
          makeSquare({
            id,
            pageId: pageId(v, 0),
            rect: [100 + i * 120, 600, 200 + i * 120, 700],
            ...ME,
          }),
        ),
      ),
    ),
  );
}
const select = (v: RenderedViewer, kind: "annotation" | "widget", ...ids: string[]) =>
  act(() => v.store.getState().select({ kind, ids }));

describe("delete toast: pages (AC1)", { timeout: 30000 }, () => {
  async function openPages(pages: number) {
    const v = await open(pages);
    v.store.getState().openLeftTab("pages");
    await flush();
    return v;
  }
  const thumb = (n: number) => screen.getAllByRole("button", { name: `Page ${n}` })[0];

  it("names the deleted page's own number, not the current page", async () => {
    const v = await openPages(3);
    act(() => v.store.setState({ currentPage: 0 }));

    fireEvent.click(thumb(2));
    fireEvent.click(screen.getByRole("button", { name: "Delete page" }));
    await flush();

    expect(v.doc()!.pages).toHaveLength(2);
    expect(toastEl("Page 2 deleted")).not.toBeNull();
    expect(undoButton()).not.toBeNull();
    // Centred on the document area, not the whole viewer with the open Pages panel.
    expect(toastEl("Page 2 deleted")!.closest(".ndv-center")).not.toBeNull();
  });

  it("counts the pages when several are deleted", async () => {
    const v = await openPages(3);

    fireEvent.click(thumb(1));
    fireEvent.click(thumb(2), { shiftKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Delete 2 pages" }));
    await flush();

    expect(v.doc()!.pages).toHaveLength(1);
    expect(toastEl("2 pages deleted")).not.toBeNull();
  });
});

describe("delete toast: annotations (AC2)", { timeout: 30000 }, () => {
  it("Delete key with one selected annotation shows 'Annotation deleted'", async () => {
    const v = await open(1);
    seedSquares(v, "s1", "s2");
    select(v, "annotation", "s1");

    press("Delete");
    await flush();

    expect(v.doc()!.annotations.map((a) => a.id)).toEqual(["s2"]);
    expect(toastEl("Annotation deleted")).not.toBeNull();
    expect(undoButton()).not.toBeNull();
  });

  it("Delete key with 2 selected annotations shows '2 annotations deleted'", async () => {
    const v = await open(1);
    seedSquares(v, "s1", "s2", "s3");
    select(v, "annotation", "s1", "s2");

    press("Delete");
    await flush();

    expect(v.doc()!.annotations).toHaveLength(1);
    expect(toastEl("2 annotations deleted")).not.toBeNull();
  });

  it("the Comments panel trash button shows 'Annotation deleted'", async () => {
    const v = await open(1);
    act(() =>
      v.store
        .getState()
        .commit((d) =>
          addAnnotations(d, [
            makeSquare({ id: "c1", pageId: pageId(v, 0), ...ME, author: "Cara Comment" }),
          ]),
        ),
    );
    select(v, "annotation", "c1");
    v.store.getState().openRightTab("comments");
    await flush();
    const card = [...document.querySelectorAll<HTMLElement>("li")].find((li) =>
      li.textContent?.includes("Cara Comment"),
    )!;

    fireEvent.click(within(card).getByRole("button", { name: "Delete" }));
    await flush();

    expect(v.doc()!.annotations).toHaveLength(0);
    expect(toastEl("Annotation deleted")).not.toBeNull();
  });
});

describe("delete toast: form fields (AC3)", { timeout: 30000 }, () => {
  async function openFields() {
    const v = await open(1);
    const p = pageId(v, 0);
    act(() =>
      v.store.getState().commit((d) => {
        let next = addWidget(d, makeWidget({ id: "f1", pageId: p, rect: [50, 700, 150, 720] }));
        next = addWidget(
          next,
          makeWidget({ id: "box", pageId: p, type: "checkbox", rect: [50, 600, 70, 620] }),
        );
        next = addWidget(
          next,
          makeWidget({
            id: "cap",
            pageId: p,
            type: "label",
            captionOf: "box",
            rect: [80, 600, 160, 620],
          }),
        );
        return addWidget(next, makeWidget({ id: "f2", pageId: p, rect: [50, 500, 150, 520] }));
      }),
    );
    v.store.getState().openRightTab("form");
    await flush();
    return v;
  }

  it("Delete key on a box and its caption counts one field: 'Form field deleted'", async () => {
    const v = await openFields();
    select(v, "widget", "box", "cap");

    press("Delete");
    await flush();

    expect(v.doc()!.fields.map((w) => w.id)).toEqual(["f1", "f2"]);
    expect(toastEl("Form field deleted")).not.toBeNull();
    expect(toastEl("2 form fields deleted")).toBeNull();
  });

  it("Delete key on a caption alone deletes its box too (the Forms list selects a caption by itself)", async () => {
    const v = await openFields();
    select(v, "widget", "cap");

    press("Delete");
    await flush();

    expect(v.doc()!.fields.map((w) => w.id)).toEqual(["f1", "f2"]);
    expect(toastEl("Form field deleted")).not.toBeNull();
  });

  it("Delete key with 2 fields shows '2 form fields deleted'", async () => {
    const v = await openFields();
    select(v, "widget", "f1", "f2");

    press("Delete");
    await flush();

    expect(toastEl("2 form fields deleted")).not.toBeNull();
  });

  it("the Forms panel Delete button (single field) shows 'Form field deleted'", async () => {
    const v = await openFields();
    select(v, "widget", "f1");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await flush();

    expect(v.doc()!.fields.map((w) => w.id)).not.toContain("f1");
    expect(toastEl("Form field deleted")).not.toBeNull();
  });

  it("the Forms panel Delete button (selection) shows '2 form fields deleted'", async () => {
    const v = await openFields();
    select(v, "widget", "f1", "f2");

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await flush();

    expect(v.doc()!.fields.map((w) => w.id)).toEqual(["box", "cap"]);
    expect(toastEl("2 form fields deleted")).not.toBeNull();
  });
});

describe("delete toast: Undo button (AC4, AC5)", { timeout: 30000 }, () => {
  async function deleted(props: Parameters<typeof renderViewer>[0] = {}) {
    const v = await open(1, props);
    seedSquares(v, "s1", "s2");
    select(v, "annotation", "s1");
    press("Delete");
    await flush();
    return v;
  }

  it("clicking Undo restores the annotation and removes the toast", async () => {
    const v = await deleted();

    fireEvent.click(undoButton()!);
    await flush();

    expect(v.doc()!.annotations.map((a) => a.id)).toEqual(["s1", "s2"]);
    expect(toastEl("Annotation deleted")).toBeNull();
  });

  it("a later document change hides Undo", async () => {
    const v = await deleted();

    act(() => v.store.getState().commit((d) => deleteAnnotations(d, ["s2"])));
    await flush();

    expect(undoButton()).toBeNull();
    expect(toastEl("Annotation deleted")).not.toBeNull();
  });

  it("undo hides Undo, redo shows it again", async () => {
    const v = await deleted();

    act(() => v.store.getState().undo());
    await flush();
    expect(undoButton()).toBeNull();

    act(() => v.store.getState().redo());
    await flush();
    expect(undoButton()).not.toBeNull();
  });

  it("shows no Undo button while a version is shown", async () => {
    const v = await deleted();

    expect(undoButton()).not.toBeNull();
    act(() => v.store.setState({ versionView: { n: 3, compare: false } }));
    await flush();

    expect(toastEl("Annotation deleted")).not.toBeNull();
    expect(undoButton()).toBeNull();
  });

  it("read-only mode shows no Undo button", async () => {
    const v = await deleted();

    expect(undoButton()).not.toBeNull();
    act(() => v.store.setState({ readOnly: true }));
    await flush();

    expect(toastEl("Annotation deleted")).not.toBeNull();
    expect(undoButton()).toBeNull();
  });
});
