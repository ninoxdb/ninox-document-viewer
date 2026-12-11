/**
 * spec-hardening D-6 (viewer part): structural save with the `structuralSave` prop.
 * - a: "structural change in the session" is detected at `store.commit`/`commitPreview`, so every
 *   origin reaches the gate; undo back to the opened state clears it.
 * - b: structural controls are disabled with a tooltip naming the reason.
 * - c/d/e: confirm dialogs (signed PDF, unclean .xfdf, foreign annotations, deleting a page with
 *   annotations) with hold semantics: commits during a pending confirm are queued and applied as
 *   one batch, or all discarded on Cancel.
 *
 * Dialog and tooltip wordings are fixed by the spec where it gives them; the tooltip reasons and
 * the Cancel-only dialog texts are chosen by these tests (see REASON and the dialog matchers).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
} from "@cantoo/pdf-lib";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  buildDirectAnnotationPdf,
  buildForeignAnnotationPdf,
  buildLargePdf,
  buildSignedWidgetPdf,
  FOREIGN_MARKERS,
  FOREIGN_NM,
} from "../../../tests/fixtures/dataSafetyPdfs";
import { streamText } from "../../../tests/fixtures/export/inspect";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { createTranslator } from "../../lib/i18n";
import { addAnnotations, addAttachment, addWidget, deletePages } from "../../lib/model/mutations";
import {
  chooseTool,
  clickOnPage,
  fakePlatform,
  fileOf,
  flush,
  makePdf,
  openDialog,
  press,
  renderViewer,
  ribbon,
  type RenderedViewer,
} from "../../test/renderViewer";
import { makeSquare, makeWidget } from "../../../tests/fixtures/factories";
import { isFieldTool, TAB_TOOLS } from "../../lib/tools";
import { ViewerRuntime } from "../../state/runtime.browser";
import { toolLabel } from "../toolLabel";
import type { NinoxDocumentViewerHandle, NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const t = createTranslator("en-US");

/** When set, pdf-lib "cannot read" the opened file (pdf.js still can). */
const extrasFail = vi.hoisted(() => ({ on: false }));
vi.mock("../../lib/pdf/importAnnotations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/pdf/importAnnotations")>();
  return {
    ...actual,
    readAnnotationExtras: (...args: Parameters<typeof actual.readAnnotationExtras>) =>
      extrasFail.on
        ? Promise.reject(new Error("unreadable"))
        : actual.readAnnotationExtras(...args),
  };
});

/** Declared here so the test runs before the method exists on the handle type. */
type StructuralHandle = NinoxDocumentViewerHandle & { hasStructuralChanges(): boolean };
const structural = (viewer: RenderedViewer) =>
  (viewer.handle as StructuralHandle).hasStructuralChanges();

/** Tooltips of disabled structural controls, by reason (wording chosen with these tests). */
const REASON = {
  encrypted: "Page changes cannot be saved for encrypted PDFs.",
  notPdf: "Page changes can only be saved for PDF files.",
  tooLarge: "Page changes cannot be saved for files larger than 50 MB.",
  unknownIds:
    "Page changes cannot be saved because some annotations in this PDF have no stable id.",
  unreadable: "Page changes cannot be saved because this PDF could not be fully read.",
  off: "Page changes cannot be saved here.",
  loading: "Loading…",
} as const;

const SIGNED_TEXT = "The digital signatures in this PDF will become invalid when it is saved.";
/** D-6d Cancel-only dialog for an .xfdf that did not import cleanly. */
const UNCLEAN_XFDF_TEXT = /existing annotations cannot be merged/i;
/** D-6b Cancel-only dialog for a batch that introduces annotations without a stable id. */
const UNKNOWN_IDS_TEXT = /no stable id/i;
/** D-6d flatten dialog: says the flattened annotations' comments are not kept. */
const FLATTEN_TEXT = /not kept as editable comments/i;

const ENCRYPTED_PDF = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, "../../../tests/fixtures/documents/encrypted.pdf")),
);
/** Fixture-only password of `tests/fixtures/documents/encrypted.pdf` (see AGENTS.md). */
const ENCRYPTED_FIXTURE_PASSWORD = "test";

/** Opens `bytes` as the host file with structural save on and waits for the gate inputs. */
async function openStructural(
  bytes: Uint8Array,
  props: Partial<NinoxDocumentViewerProps> & Record<string, unknown> = {},
  name = "doc.pdf",
): Promise<RenderedViewer> {
  const viewer = await renderViewer({
    file: { bytes, name },
    author: "Me",
    ...({ structuralSave: true } as object),
    ...props,
  });
  // Signature info, foreign set and id checks are computed after the open resolved.
  await flush(150);
  return viewer;
}

/** The open confirm dialog containing `text`. */
async function dialogWith(text: string | RegExp): Promise<HTMLElement> {
  const node = await screen.findByText(text, {}, { timeout: 3000 });
  const dialog = node.closest<HTMLElement>("dialog, [role=dialog], [role=alertdialog]");
  if (!dialog) throw new Error(`"${String(text)}" is not inside a dialog`);
  return dialog;
}

const buttonNames = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "")
    .filter((name) => name !== "Close");

const click = async (dialog: HTMLElement, name: string) => {
  fireEvent.click(within(dialog).getByRole("button", { name }));
  await flush(100);
};

/** No confirm dialog is open. */
const expectNoDialog = () =>
  expect(document.querySelector("dialog[open], [role=alertdialog]")).toBeNull();

function thumbsList(): HTMLElement {
  return screen.getAllByRole("list", { name: t("pages") })[0];
}

/** Selects pages in the pages panel (1-based), extending the selection with Ctrl. */
function selectPages(...pageNumbers: number[]): void {
  pageNumbers.forEach((n, i) =>
    fireEvent.click(screen.getByRole("button", { name: `${t("page")} ${n}` }), {
      ctrlKey: i > 0,
    }),
  );
}

/** Deletes the selected pages with the Delete key in the pages panel. */
async function deleteWithKey(...pageNumbers: number[]): Promise<void> {
  selectPages(...pageNumbers);
  fireEvent.keyDown(thumbsList(), { key: "Delete" });
  await flush(100);
}

/** The tooltip shown for a control: its own `data-tooltip` or that of a wrapper. */
const tooltipOf = (element: HTMLElement) =>
  element.closest("[data-tooltip]")?.getAttribute("data-tooltip") ?? null;

/** The structural controls that exist: pages panel delete/insert, ribbon insert/attach/design. */
function structuralControls(): HTMLElement[] {
  const found: HTMLElement[] = [];
  const panel = screen.queryAllByRole("button", { name: t("deletePage") });
  found.push(...panel, ...screen.queryAllByRole("button", { name: t("insertBlank") }));
  const visit = (tab: string, names: string[]) => {
    const tabButton = within(ribbon()).queryAllByRole("tab", { name: tab })[0];
    if (tabButton) fireEvent.click(tabButton);
    for (const name of names) found.push(...within(ribbon()).queryAllByRole("button", { name }));
  };
  visit(t("tabInsert"), [t("insertPages"), t("attachFile")]);
  visit(t("tabForms"), [
    t("formDesign"),
    ...TAB_TOOLS.forms.filter(isFieldTool).map((tool) => t(toolLabel(tool))),
  ]);
  return found;
}

function expectDisabledWith(reason: string): void {
  const controls = structuralControls();
  expect(controls.length).toBeGreaterThan(0);
  for (const control of controls) {
    const name = control.getAttribute("aria-label") ?? control.textContent;
    expect(control, String(name)).toBeDisabled();
    expect(tooltipOf(control), String(name)).toBe(reason);
  }
}

/** The pdf.js-free check for "the document did not change": same model object. */
function expectUnchanged(viewer: RenderedViewer, before: ReturnType<RenderedViewer["doc"]>) {
  expect(viewer.doc()).toBe(before);
}

function pdfPicker(files: Array<{ bytes: Uint8Array; name: string }>) {
  return fakePlatform({
    pickFiles: vi.fn(async () => files.map((f) => fileOf(f.bytes, f.name, "application/pdf"))),
  });
}

describe("NinoxDocumentViewer structural save (D-6)", { timeout: 60000 }, () => {
  describe("a: structural change detection", () => {
    it("is false right after open", async () => {
      const viewer = await openStructural(await makePdf(2));

      expect(structural(viewer)).toBe(false);
    });

    it("is true after a page was deleted and false again after undo", async () => {
      const viewer = await openStructural(await makePdf(2));

      act(() => viewer.store.getState().commit((d) => deletePages(d, [d.pages[1].id])));
      expect(viewer.doc()?.pages).toHaveLength(1);
      expect(structural(viewer)).toBe(true);

      act(() => viewer.store.getState().undo());
      expect(viewer.doc()?.pages).toHaveLength(2);
      expect(structural(viewer)).toBe(false);
    });

    it("is true after an attachment was added", async () => {
      const viewer = await openStructural(await makePdf(1));

      act(() =>
        viewer.store.getState().commit((d) =>
          addAttachment(d, {
            id: "att-1",
            name: "notes.txt",
            mimeType: "text/plain",
            description: "",
            relationship: "Supplement",
            sourceKey: "att-source",
            createdAt: new Date(0).toISOString(),
          }),
        ),
      );

      expect(structural(viewer)).toBe(true);
    });

    it("is true after a form field was added", async () => {
      const viewer = await openStructural(await makePdf(1));

      act(() =>
        viewer.store
          .getState()
          .commit((d) => addWidget(d, makeWidget({ pageId: d.pages[0].id, name: "New" }))),
      );

      expect(structural(viewer)).toBe(true);
    });

    it("is false after an annotation-only change", async () => {
      const viewer = await openStructural(await makePdf(1));

      act(() =>
        viewer.store
          .getState()
          .commit((d) => addAnnotations(d, [makeSquare({ pageId: d.pages[0].id, author: "Me" })])),
      );

      expect(viewer.doc()?.annotations).toHaveLength(1);
      expect(structural(viewer)).toBe(false);
    });
  });

  describe("b: disabled structural controls with the reason as tooltip", () => {
    it("prop off: a host file without structuralSave", async () => {
      await renderViewer({ file: { bytes: await makePdf(2), name: "doc.pdf" } });
      await flush(150);

      expectDisabledWith(REASON.off);
    });

    it("non-PDF document (image)", async () => {
      const { makePngBytes } = await import("../../../tests/fixtures/docx/factories");
      await openStructural(makePngBytes(), {}, "photo.png");

      expectDisabledWith(REASON.notPdf);
    });

    it("file larger than 50 MB", async () => {
      await openStructural(await buildLargePdf(51));

      expectDisabledWith(REASON.tooLarge);
    });

    it("an imported annotation whose id is not an object reference", async () => {
      const viewer = await openStructural(await buildDirectAnnotationPdf());
      expect(viewer.doc()?.annotations).toHaveLength(1);

      expectDisabledWith(REASON.unknownIds);
    });

    it("a PDF pdf-lib cannot read (the export could not rewrite it)", async () => {
      extrasFail.on = true;
      try {
        await openStructural(await makePdf(2));
      } finally {
        extrasFail.on = false;
      }

      expectDisabledWith(REASON.unreadable);
    });

    it("the form panel's field properties and Delete", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(1), name: "doc.pdf" } });
      await flush(150);
      const history = viewer.store.getState().history!;
      const widget = makeWidget({ pageId: history.present.pages[0].id, name: "Field" });
      act(() => {
        viewer.store.setState({
          history: { ...history, present: addWidget(history.present, widget) },
          selection: { kind: "widget", ids: [widget.id] },
        });
        viewer.store.getState().openRightTab("form");
      });

      const remove = await screen.findByRole("button", { name: t("delete") });
      expect(remove).toBeDisabled();
      expect(tooltipOf(remove)).toBe(REASON.off);
      expect(screen.getByDisplayValue("Field")).toBeDisabled();
    });

    it("password-protected PDF", async () => {
      const viewer = await renderViewer({
        file: { bytes: ENCRYPTED_PDF, name: "secret.pdf" },
        ...({ structuralSave: true } as object),
      });
      await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
      const input = openDialog().querySelector<HTMLInputElement>("input[type=password]")!;
      fireEvent.change(input, { target: { value: ENCRYPTED_FIXTURE_PASSWORD } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), {
        timeout: 8000,
      });
      await flush(150);

      expectDisabledWith(REASON.encrypted);
    });

    it("read-only: no structural control is enabled", async () => {
      await openStructural(await makePdf(2), { readOnly: true });

      for (const control of structuralControls()) expect(control).toBeDisabled();
    });

    it('shows "Loading…" until the gate inputs are known', async () => {
      // The host .xfdf is imported only after the open resolved, so the first render of the
      // pages panel cannot know hostXfdfImported yet.
      const seen: Array<{ disabled: boolean; tooltip: string | null }> = [];
      const observer = new MutationObserver(() => {
        const button = screen.queryAllByRole("button", { name: t("deletePage") })[0];
        if (button && seen.length === 0)
          seen.push({
            disabled: (button as HTMLButtonElement).disabled,
            tooltip: tooltipOf(button),
          });
      });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true });
      try {
        await openStructural(await makePdf(2), {
          xfdf: xfdfDocument(
            '<square page="0" rect="100,100,200,200" color="#FF0000" name="host-square" title="Me" />',
          ),
        });
      } finally {
        observer.disconnect();
      }

      expect(seen[0]).toEqual({ disabled: true, tooltip: REASON.loading });
      const button = screen.getByRole("button", { name: t("deletePage") });
      expect(button).toBeEnabled();
    });

    it("control: a plain PDF with structural save has the controls enabled", async () => {
      await openStructural(await makePdf(2));

      for (const control of structuralControls()) expect(control).toBeEnabled();
    });
  });

  describe("every origin reaches the gate (signed PDF: confirm first)", () => {
    const openSigned = async (platform = fakePlatform()) =>
      openStructural(await buildSignedWidgetPdf(2), { platform });

    async function expectSignedConfirm(viewer: RenderedViewer, before: unknown) {
      const dialog = await dialogWith(SIGNED_TEXT);
      expect(viewer.doc()).toBe(before);
      expect(buttonNames(dialog).sort()).toEqual(["Cancel", "Continue"]);
    }

    it("pages panel Delete key", async () => {
      const viewer = await openSigned();
      const before = viewer.doc();

      await deleteWithKey(2);

      await expectSignedConfirm(viewer, before);
    });

    it("drag reorder in the pages panel", async () => {
      const viewer = await openSigned();
      const before = viewer.doc();
      const items = within(thumbsList()).getAllByRole("listitem");
      const dataTransfer = {
        types: ["text/plain"],
        setData: vi.fn(),
        effectAllowed: "",
        dropEffect: "",
        files: [],
      };

      fireEvent.dragStart(items[1], { dataTransfer });
      fireEvent.dragOver(items[0], { dataTransfer, clientY: 0 });
      fireEvent.drop(thumbsList(), { dataTransfer });
      await flush(100);

      await expectSignedConfirm(viewer, before);
    });

    it("ribbon insert from file", async () => {
      const viewer = await openSigned(pdfPicker([{ bytes: await makePdf(1), name: "extra.pdf" }]));
      const before = viewer.doc();

      chooseTool(t("tabInsert"), t("insertPages"));
      await flush(300);

      await expectSignedConfirm(viewer, before);
    });

    it("ribbon attach file", async () => {
      const platform = fakePlatform({
        pickFiles: vi.fn(async () => [fileOf(new Uint8Array([1, 2, 3]), "notes.bin")]),
      });
      const viewer = await openSigned(platform);
      const before = viewer.doc();

      chooseTool(t("tabInsert"), t("attachFile"));
      await flush(100);

      await expectSignedConfirm(viewer, before);
    });

    it("form design: adding a text field", async () => {
      const viewer = await openSigned();
      const before = viewer.doc();

      chooseTool(t("tabForms"), t(toolLabel("field-text")));
      await clickOnPage(0, { x: 200, y: 200 });
      await flush(100);

      await expectSignedConfirm(viewer, before);
    });

    it("Delete key on a selected widget", async () => {
      const viewer = await openSigned();
      const before = viewer.doc();
      const widget = before!.fields[0];
      expect(widget).toBeDefined();

      act(() => {
        viewer.store.setState({ formDesign: true });
        viewer.store.getState().select({ kind: "widget", ids: [widget.id] });
      });
      press("Delete");
      await flush(100);

      await expectSignedConfirm(viewer, before);
    });
  });

  describe("c: signed PDF confirm", () => {
    it("Cancel leaves the document unchanged and the next structural change asks again", async () => {
      const viewer = await openStructural(await buildSignedWidgetPdf(2));
      const before = viewer.doc();

      await deleteWithKey(2);
      await click(await dialogWith(SIGNED_TEXT), "Cancel");

      expectUnchanged(viewer, before);
      expect(structural(viewer)).toBe(false);

      await deleteWithKey(2);
      expect(await dialogWith(SIGNED_TEXT)).toBeTruthy();
    });

    it("Continue applies the change; later structural changes do not ask again", async () => {
      const viewer = await openStructural(await buildSignedWidgetPdf(3));

      await deleteWithKey(3);
      await click(await dialogWith(SIGNED_TEXT), "Continue");

      expect(viewer.doc()?.pages).toHaveLength(2);
      expect(structural(viewer)).toBe(true);

      await deleteWithKey(2);
      expectNoDialog();
      expect(viewer.doc()?.pages).toHaveLength(1);
    });
  });

  describe("d: unclean .xfdf and foreign annotations", () => {
    it("an .xfdf that did not import cleanly: Cancel only, nothing changes", async () => {
      const viewer = await openStructural(await makePdf(2), {
        xfdf: '<xfdf xmlns="http://ns.adobe.com/xfdf/"><annots><square',
      });
      const before = viewer.doc();

      await deleteWithKey(2);
      const dialog = await dialogWith(UNCLEAN_XFDF_TEXT);

      expect(buttonNames(dialog)).toEqual(["Cancel"]);
      await click(dialog, "Cancel");
      expectUnchanged(viewer, before);
    });

    it("foreign annotations: the dialog offers Flatten or Cancel", async () => {
      await openStructural(await buildForeignAnnotationPdf());

      await deleteWithKey(2);
      const dialog = await dialogWith(FLATTEN_TEXT);

      expect(buttonNames(dialog).sort()).toEqual(["Cancel", "Flatten them into the page"]);
    });

    it("Flatten: the change applies and the foreign annotation is shown locked", async () => {
      const viewer = await openStructural(await buildForeignAnnotationPdf());

      await deleteWithKey(2);
      await click(await dialogWith(FLATTEN_TEXT), "Flatten them into the page");

      expect(viewer.doc()?.pages).toHaveLength(1);
      const root = viewer.doc()?.annotations.find((a) => a.id === FOREIGN_NM.root);
      expect(root?.locked).toBe(true);
    });

    it("Flatten: the export draws the original appearance into the page and removes the thread without drawing it", async () => {
      const viewer = await openStructural(await buildForeignAnnotationPdf());
      await deleteWithKey(2);
      await click(await dialogWith(FLATTEN_TEXT), "Flatten them into the page");

      const out = await PDFDocument.load(await viewer.handle.exportAnnotatedPdf(), {
        updateMetadata: false,
      });
      const page = out.getPage(0);

      const names = annotNames(out, 0);
      expect(names).not.toContain(FOREIGN_NM.root);
      expect(names).not.toContain(FOREIGN_NM.reply);
      expect(annotSubtypes(out, 0)).not.toContain("Popup");

      const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
      const drawn = (xobjects?.entries() ?? [])
        .filter(([, ref]) => ref instanceof PDFRef)
        .map(([name, ref]) => ({ name: name.decodeText(), text: streamText(out, ref as PDFRef) }));
      const root = drawn.find((x) => x.text.includes(FOREIGN_MARKERS.root));
      expect(root, "original /AP of the flattened annotation").toBeDefined();
      expect(contentText(out, 0)).toContain(`/${root!.name} Do`);
      expect(drawn.some((x) => x.text.includes(FOREIGN_MARKERS.reply))).toBe(false);
    });

    it("Cancel on the flatten dialog leaves the document unchanged", async () => {
      const viewer = await openStructural(await buildForeignAnnotationPdf());
      const before = viewer.doc();

      await deleteWithKey(2);
      await click(await dialogWith(FLATTEN_TEXT), "Cancel");

      expectUnchanged(viewer, before);
    });

    it("inserting a PDF with a foreign annotation asks; after Cancel no ghost remains", async () => {
      const platform = pdfPicker([
        { bytes: await buildForeignAnnotationPdf({ pageCount: 1 }), name: "foreign.pdf" },
      ]);
      const viewer = await openStructural(await makePdf(2), { platform });
      expect(await viewer.handle.canEmbedAnnotations()).toBe(true);
      const before = viewer.doc();

      chooseTool(t("tabInsert"), t("insertPages"));
      await click(await dialogWith(FLATTEN_TEXT), "Cancel");

      expectUnchanged(viewer, before);
      expect(await viewer.handle.canEmbedAnnotations()).toBe(true);

      await deleteWithKey(2);
      expectNoDialog();
      expect(viewer.doc()?.pages).toHaveLength(1);
    });

    it("inserting a PDF with a direct-object annotation: Cancel only", async () => {
      const platform = pdfPicker([{ bytes: await buildDirectAnnotationPdf(), name: "direct.pdf" }]);
      const viewer = await openStructural(await makePdf(1), { platform });
      const before = viewer.doc();

      chooseTool(t("tabInsert"), t("insertPages"));
      const dialog = await dialogWith(UNKNOWN_IDS_TEXT);

      expect(buttonNames(dialog)).toEqual(["Cancel"]);
      await click(dialog, "Cancel");
      expectUnchanged(viewer, before);
    });
  });

  describe("hold semantics: two inserted PDFs with overlapping /NM as the first structural change", () => {
    async function insertTwo() {
      const platform = pdfPicker([
        { bytes: await makePdf(1, [{ name: "dup", rect: [50, 600, 150, 700] }]), name: "a.pdf" },
        { bytes: await makePdf(1, [{ name: "dup", rect: [300, 600, 400, 700] }]), name: "b.pdf" },
      ]);
      const viewer = await openStructural(await buildSignedWidgetPdf(1), { platform });
      const before = viewer.doc();
      chooseTool(t("tabInsert"), t("insertPages"));
      const dialog = await dialogWith(SIGNED_TEXT);
      // Both files are read while the confirm is pending.
      await flush(300);
      return { viewer, before, dialog };
    }

    it("Cancel: the document is unchanged and no toast is shown", async () => {
      const { viewer, before, dialog } = await insertTwo();

      await click(dialog, "Cancel");

      expectUnchanged(viewer, before);
      expect(viewer.store.getState().toasts).toEqual([]);
    });

    it("Cancel releases the loaded sources of both PDFs", async () => {
      const addSource = vi.spyOn(ViewerRuntime.prototype, "addSource");
      try {
        const { dialog } = await insertTwo();
        const runtime = addSource.mock.contexts[0] as ViewerRuntime;
        expect(runtime.sources.size).toBe(3);

        await click(dialog, "Cancel");

        expect(runtime.sources.size).toBe(1);
        expect(runtime.pdfDocs.size).toBe(1);
      } finally {
        addSource.mockRestore();
      }
    });

    it("opening another file during the confirm: no insert toast", async () => {
      const { viewer } = await insertTwo();
      const other = await makePdf(1);

      await act(() => viewer.handle.open({ bytes: other, name: "other.pdf" }));
      await flush(200);

      expect(viewer.doc()?.name).toBe("other.pdf");
      expect(viewer.store.getState().toasts).toEqual([]);
    });

    it("Continue: both are inserted in order with unique annotation ids, then the toast", async () => {
      const { viewer, dialog } = await insertTwo();
      expect(viewer.store.getState().toasts).toEqual([]);

      await click(dialog, "Continue");
      await flush(200);

      const doc = viewer.doc()!;
      expect(doc.pages).toHaveLength(3);
      const onPage = (index: number) =>
        doc.annotations.filter((a) => a.pageId === doc.pages[index].id);
      expect(onPage(1).map((a) => a.rect[0])).toEqual([50]);
      expect(onPage(2).map((a) => a.rect[0])).toEqual([300]);
      const ids = doc.annotations.map((a) => a.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(viewer.store.getState().toasts.map((toast) => toast.message)).toContain(
        t("pagesInserted", { count: 2 }),
      );
    });
  });

  describe("e: deleting pages with annotations", () => {
    // Page 1: two own annotations and one by another user; page 2: one by another user;
    // page 3: two own annotations; page 4: none.
    const XFDF = xfdfDocument(
      [
        ["0", "Me", "own-1"],
        ["0", "Me", "own-2"],
        ["0", "Other", "other-1"],
        ["1", "Other", "other-2"],
        ["2", "Me", "own-3"],
        ["2", "Me", "own-4"],
      ]
        .map(
          ([page, title, name]) =>
            `<square page="${page}" rect="100,100,200,200" color="#FF0000" name="${name}" title="${title}" />`,
        )
        .join(""),
    );
    const openFour = async () => openStructural(await makePdf(4), { xfdf: XFDF });

    it("asks with the counts incl. other users'; Cancel keeps the page", async () => {
      const viewer = await openFour();
      const before = viewer.doc();

      await deleteWithKey(1);
      const dialog = await dialogWith(
        "Page 1 has 3 annotations (1 by other users). Delete the page with them?",
      );
      expect(buttonNames(dialog).sort()).toEqual(["Cancel", "Delete"]);
      await click(dialog, "Cancel");

      expectUnchanged(viewer, before);
    });

    it("Delete removes the page with its annotations", async () => {
      const viewer = await openFour();

      await deleteWithKey(1);
      await click(
        await dialogWith("Page 1 has 3 annotations (1 by other users). Delete the page with them?"),
        "Delete",
      );

      expect(viewer.doc()?.pages).toHaveLength(3);
      expect(
        viewer
          .doc()
          ?.annotations.map((a) => a.id)
          .sort(),
      ).toEqual(["other-2", "own-3", "own-4"]);
    });

    it('omits the "by other users" part when all annotations are the user\'s', async () => {
      await openFour();

      await deleteWithKey(3);

      expect(await dialogWith("Page 3 has 2 annotations. Delete the page with them?")).toBeTruthy();
    });

    it("sums the counts of a multi-page delete", async () => {
      await openFour();

      await deleteWithKey(1, 2);

      expect(await dialogWith(/4 annotations \(2 by other users\)/)).toBeTruthy();
    });

    it("deletes a page without annotations without asking", async () => {
      const viewer = await openFour();

      await deleteWithKey(4);

      expectNoDialog();
      expect(viewer.doc()?.pages).toHaveLength(3);
    });
  });

  it("the structural export reopens with the new page order and all annotations", async () => {
    const viewer = await openStructural(await makePdf(3, [{ name: "embedded-1" }]), {
      xfdf: xfdfDocument(
        '<square page="2" rect="100,100,200,200" color="#FF0000" name="host-square" title="Me" />',
      ),
    });
    await deleteWithKey(2);
    expect(viewer.doc()?.pages).toHaveLength(2);
    const bytes = await viewer.handle.exportAnnotatedPdf();
    viewer.unmount();

    const reopened = await renderViewer({ file: { bytes, name: "doc.pdf" } });
    const doc = reopened.doc()!;

    expect(doc.pages).toHaveLength(2);
    const pageOf = (id: string) =>
      doc.pages.findIndex((p) => p.id === doc.annotations.find((a) => a.id === id)?.pageId);
    expect(pageOf("embedded-1")).toBe(0);
    expect(pageOf("host-square")).toBe(1);
  });
});

function annotDictsOf(doc: PDFDocument, pageIndex: number): PDFDict[] {
  const annots = doc.getPage(pageIndex).node.Annots();
  return (annots?.asArray() ?? []).map((entry) => doc.context.lookup(entry, PDFDict));
}

function annotNames(doc: PDFDocument, pageIndex: number): string[] {
  return annotDictsOf(doc, pageIndex).flatMap((d) => {
    const nm = d.lookup(PDFName.of("NM"));
    return nm instanceof PDFString || nm instanceof PDFHexString ? [nm.decodeText()] : [];
  });
}

function annotSubtypes(doc: PDFDocument, pageIndex: number): string[] {
  return annotDictsOf(doc, pageIndex).map(
    (d) => d.lookupMaybe(PDFName.of("Subtype"), PDFName)?.decodeText() ?? "",
  );
}

/** Decoded text of all content streams of a page. */
function contentText(doc: PDFDocument, pageIndex: number): string {
  const contents = doc.getPage(pageIndex).node.get(PDFName.of("Contents"));
  const resolved = contents instanceof PDFRef ? doc.context.lookup(contents) : contents;
  const refs =
    resolved instanceof PDFArray
      ? resolved.asArray().filter((r): r is PDFRef => r instanceof PDFRef)
      : contents instanceof PDFRef
        ? [contents]
        : [];
  return refs.map((ref) => streamText(doc, ref)).join("\n");
}
