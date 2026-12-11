/** AC3: with `readOnly`, stored annotations render and no edit path changes the document. */
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildFormPdf } from "../../../tests/fixtures/xfdf/syntheticPdf";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import {
  clickOnPage,
  fakePlatform,
  fileOf,
  flush,
  makePdf,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import { commentCards, commentText, expandAll, isReadOnly } from "../../test/comments";
import { createTranslator } from "../../lib/i18n";
import type { Tool } from "../../lib/tools";
import { toolLabel } from "../toolLabel";

const t = createTranslator("en-US");

const STORED_XFDF = xfdfDocument(
  '<square page="0" rect="100,100,200,200" color="#FF0000" name="stored-square" title="Stored" />' +
    '<text page="0" rect="300,300,320,320" color="#FFFF00" name="stored-note" title="Stored"><contents>Hello</contents></text>',
);

const EDIT_TOOLS: Tool[] = [
  "highlight",
  "underline",
  "strikeout",
  "squiggly",
  "note",
  "freetext",
  "stamp",
  "pen",
  "marker",
  "highlighter",
  "eraser",
  "line",
  "arrow",
  "square",
  "circle",
  "polygon",
  "polyline",
  "image",
  "signature",
  "field-text",
  "field-checkbox",
  "field-radio",
  "field-listbox",
  "field-combobox",
  "field-signature",
];

/** Clicks every enabled button with this name; hidden or disabled ones are the expected outcome. */
async function tryClick(name: string | RegExp): Promise<void> {
  for (const button of screen.queryAllByRole("button", { name })) {
    if (!(button as HTMLButtonElement).disabled) fireEvent.click(button);
  }
  await flush(50);
}

/** Visits each ribbon tab that exists and runs `check` on it. */
async function forEachTab(check: () => void | Promise<void>): Promise<void> {
  const tabs = screen.queryAllByRole("tab").filter((tab) => tab.closest(".ndv-ribbon"));
  if (tabs.length === 0) return check();
  for (const tab of tabs) {
    fireEvent.click(tab);
    await check();
  }
}

async function renderReadOnly(pdf?: Uint8Array, platform = fakePlatform()) {
  return renderViewer({
    file: { bytes: pdf ?? (await makePdf(2)), name: "doc.pdf" },
    xfdf: STORED_XFDF,
    readOnly: true,
    platform,
  });
}

function expectUnchanged(viewer: RenderedViewer, before: ReturnType<RenderedViewer["doc"]>) {
  expect(viewer.doc()).not.toBeNull();
  expect(viewer.doc()).toBe(before);
}

describe("NinoxDocumentViewer readOnly", { timeout: 30000 }, () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows the annotations from the xfdf prop", async () => {
    const viewer = await renderReadOnly();

    expect(
      viewer
        .doc()
        ?.annotations.map((a) => a.id)
        .sort(),
    ).toEqual(["stored-note", "stored-square"]);
    expect(document.querySelector('[data-annotation-id="stored-square"]')).not.toBeNull();
  });

  it.each(["Delete", "Backspace"])("ignores %s on a selected annotation", async (key) => {
    const viewer = await renderReadOnly();
    viewer.store.getState().select({ kind: "annotation", ids: ["stored-square"] });
    const before = viewer.doc();

    press(key);
    await flush();

    expectUnchanged(viewer, before);
  });

  it("ignores arrow-key nudges of a selected annotation", async () => {
    const viewer = await renderReadOnly();
    viewer.store.getState().select({ kind: "annotation", ids: ["stored-square"] });
    const before = viewer.doc();

    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) press(key);
    press("ArrowLeft", { shiftKey: true });
    await flush();

    expectUnchanged(viewer, before);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])("ignores undo (%o+Z)", async (mod) => {
    // The xfdf import is an undoable step, so an unguarded undo would remove the annotations.
    const viewer = await renderReadOnly();
    const before = viewer.doc();

    press("z", mod);
    await flush();

    expectUnchanged(viewer, before);
  });

  it.each([
    { key: "y", ctrlKey: true },
    { key: "y", metaKey: true },
    { key: "z", ctrlKey: true, shiftKey: true },
  ])("ignores redo (%o)", async ({ key, ...mod }) => {
    const viewer = await renderReadOnly();
    const history = viewer.store.getState().history!;
    const redone = { ...history.present, annotations: [] };
    viewer.store.setState({ history: { ...history, future: [redone] } });
    const before = viewer.doc();

    press(key, mod);
    await flush();

    expectUnchanged(viewer, before);
  });

  it("does not insert pages from a Shift-drop", async () => {
    const viewer = await renderReadOnly();
    const before = viewer.doc();
    const root = viewer.container.querySelector(".ndv")!;
    const dataTransfer = {
      types: ["Files"],
      files: [fileOf(await makePdf(1), "extra.pdf", "application/pdf")],
    };

    fireEvent.dragOver(root, { dataTransfer, shiftKey: true });
    fireEvent.drop(root, { dataTransfer, shiftKey: true });
    await flush(200);

    expectUnchanged(viewer, before);
    expect(viewer.doc()?.pages).toHaveLength(2);
  });

  it("offers no enabled annotation, drawing, insert or form tool in any ribbon tab", async () => {
    await renderReadOnly();

    await forEachTab(() => {
      for (const tool of EDIT_TOOLS) {
        for (const button of screen.queryAllByRole("button", { name: t(toolLabel(tool)) }))
          expect(button, `${tool} tool`).toBeDisabled();
      }
    });
  });

  it("does not import annotations from an XFDF file", async () => {
    const platform = fakePlatform({
      pickFiles: vi.fn(async () => [
        fileOf(
          new TextEncoder().encode(
            xfdfDocument('<square page="0" rect="0,0,50,50" name="imported" title="X" />'),
          ),
          "more.xfdf",
        ),
      ]),
    });
    const viewer = await renderReadOnly(undefined, platform);
    const before = viewer.doc();

    await forEachTab(() => tryClick(t("importXfdf")));

    expectUnchanged(viewer, before);
  });

  it("does not clear comments", async () => {
    const viewer = await renderReadOnly();
    const before = viewer.doc();

    await forEachTab(() => tryClick(t("clearComments")));

    expectUnchanged(viewer, before);
  });

  it("does not insert, delete, rotate or reorder pages from the pages panel", async () => {
    const platform = fakePlatform({
      pickFiles: vi.fn(async () => [fileOf(await makePdf(1), "extra.pdf", "application/pdf")]),
    });
    const viewer = await renderReadOnly(undefined, platform);
    // The pages panel (left sidebar) is open by default; make sure it is, so absent buttons mean
    // hidden, not just a closed panel.
    expect(screen.getAllByRole("list", { name: t("pages") }).length).toBeGreaterThan(0);
    viewer.store.setState({ selectedPageIds: [viewer.doc()!.pages[0].id] });
    const before = viewer.doc();

    for (const name of [
      t("rotateLeft"),
      t("rotateRight"),
      t("movePageUp"),
      t("movePageDown"),
      t("deletePage"),
      t("insertPages"),
      t("insertBlank"),
    ])
      await tryClick(name);

    expectUnchanged(viewer, before);
  });

  it("does not attach files", async () => {
    const platform = fakePlatform({
      pickFiles: vi.fn(async () => [fileOf(new Uint8Array([1, 2, 3]), "notes.bin")]),
    });
    const viewer = await renderReadOnly(undefined, platform);
    const before = viewer.doc();

    await forEachTab(() => tryClick(t("attachFile")));
    const attachmentsTab = screen.queryAllByRole("tab", { name: t("attachments") })[0];
    if (attachmentsTab) {
      fireEvent.click(attachmentsTab);
      await tryClick(t("attachFile"));
    }

    expectUnchanged(viewer, before);
  });

  it("does not enter form design mode", async () => {
    const viewer = await renderReadOnly();
    const before = viewer.doc();

    await forEachTab(() => tryClick(t("formDesign")));

    expect(viewer.store.getState().formDesign).toBe(false);
    expectUnchanged(viewer, before);
  });

  it("does not place a pending stamp or signature on the page", async () => {
    const viewer = await renderReadOnly();
    const before = viewer.doc();

    for (const isSignature of [false, true]) {
      viewer.store.setState({
        pending: {
          appearance: { kind: "text", label: "APPROVED", color: "#FF0000" },
          isSignature,
          width: 100,
          height: 30,
        },
      });
      await clickOnPage();
    }

    expectUnchanged(viewer, before);
  });

  it("does not let form fields be filled", async () => {
    const { bytes } = await buildFormPdf();
    const viewer = await renderReadOnly(bytes);
    const before = viewer.doc();

    const name = await screen.findByDisplayValue("Jane Example");
    fireEvent.change(name, { target: { value: "Changed" } });
    fireEvent.blur(name);
    for (const box of screen.queryAllByRole("checkbox")) fireEvent.click(box);
    for (const radio of screen.queryAllByRole("radio").filter((r) => r.closest(".ndv-page")))
      fireEvent.click(radio);
    await flush();

    expectUnchanged(viewer, before);
  });

  it("shows comments read-only without reply, done or delete actions", async () => {
    const viewer = await renderReadOnly();
    viewer.store.getState().select({ kind: "annotation", ids: ["stored-note"] });
    viewer.store.getState().openRightTab("comments");
    await flush();
    await expandAll();

    const cards = commentCards();
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(isReadOnly(commentText(card))).toBe(true);
      expect(within(card).queryByRole("textbox", { name: t("reply") })).toBeNull();
      for (const name of [t("reply"), t("markDone"), t("delete")]) {
        const button = within(card).queryByRole("button", { name });
        if (button) expect(button).toBeDisabled();
      }
    }
  });

  it("opens text files without an editable editor", async () => {
    const viewer = await renderViewer({
      file: { bytes: new TextEncoder().encode("line one\nline two\n"), name: "notes.txt" },
      readOnly: true,
    });
    expect(viewer.store.getState().mode).toBe("text");

    // CodeMirror's content element is the editable surface of the text view.
    await vi.waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
    expect(document.querySelector(".cm-content")).toHaveAttribute("contenteditable", "false");
  });
});
