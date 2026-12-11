/**
 * spec-form-designer, export side (FD0, FD3, FD4), through the real viewer and its export:
 * - FD0: property edits on imported (reopened) fields are written: `/DA` on every holder that had
 *   one (else the widget), `/TU` on field and widgets, `Ff` ReadOnly/Required, `/MK` BC/BG, the
 *   regenerated appearance at the new size, and a check box / radio export value renamed from the
 *   opened state key (C1); in a group with `/Opt` the entry at the option's index is replaced,
 *   state keys and `/AS` stay, and the reopened group shows the new values (C3). Untouched
 *   fields keep their dictionaries.
 * - FD3: a label exports as a read-only `/Tx` with `/V` and an appearance, comes back as a label
 *   (a foreign read-only text field stays text), is never overridden by a sidecar `.xfdf`, is not
 *   in the XFDF `<fields>`, and "Flatten form fields" turns it into page text.
 * - FD4: the caption link survives save → reopen; a caption font size change after reopen is
 *   written to its `/DA`.
 *
 * jsdom has no layout: at zoom 1 a page's client point (x, y) is PDF point (x, 800 - y).
 * Exports run with the browser font provider; `installExportFonts` serves its font files.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFField,
} from "@cantoo/pdf-lib";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  buildForeignReadOnlyTextPdf,
  buildReopenedFormPdf,
  REOPENED,
} from "../../../tests/fixtures/export/formDesignPdfs";
import { annotDicts, streamText, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { updateWidget } from "../../lib/model/mutations";
import type { FormWidget } from "../../lib/model/types";
import { installExportFonts } from "../../test/exportFonts";
import {
  chooseTool,
  clickOnPage,
  flush,
  makePdf,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerHandle, NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const PAGE_HEIGHT = 800;
/** Panel labels: the spec says "Font size" and "Text"; the catalog's existing size label is "Size". */
const FONT_SIZE = /^(font )?size$/i;
const TEXT = /^text$/i;

/** Spec names declared loosely so the tests compile before the model has them. */
type SpecWidget = FormWidget & { text?: string };
type StructuralHandle = NinoxDocumentViewerHandle & { hasStructuralChanges(): boolean };

beforeEach(() => installExportFonts());

async function openPdf(
  bytes: Uint8Array,
  props: Partial<NinoxDocumentViewerProps> & Record<string, unknown> = {},
): Promise<RenderedViewer> {
  const viewer = await renderViewer({
    file: { bytes, name: "form.pdf" },
    author: "Me",
    ...({ structuralSave: true } as object),
    ...props,
  });
  act(() => viewer.store.getState().setZoom(1));
  await flush(150);
  return viewer;
}

const widgets = (viewer: RenderedViewer, name: string) =>
  viewer.doc()!.fields.filter((w) => w.name === name) as SpecWidget[];
const only = (viewer: RenderedViewer, name: string) => {
  const list = widgets(viewer, name);
  expect(list, name).toHaveLength(1);
  return list[0];
};
const labels = (viewer: RenderedViewer) =>
  (viewer.doc()!.fields as SpecWidget[]).filter((w) => (w.type as string) === "label");
const captionOf = (viewer: RenderedViewer, text: string) => {
  const found = labels(viewer).filter((w) => w.text === text);
  expect(found, `caption "${text}"`).toHaveLength(1);
  return found[0];
};

function patch(viewer: RenderedViewer, id: string, p: Partial<SpecWidget>) {
  act(() => viewer.store.getState().commit((d) => updateWidget(d, id, p as Partial<FormWidget>)));
}

/** Selects a field in design mode and shows the Form panel. */
async function selectInDesign(viewer: RenderedViewer, id: string): Promise<HTMLElement> {
  act(() => {
    viewer.store.setState({ formDesign: true });
    viewer.store.getState().select({ kind: "widget", ids: [id] });
    viewer.store.getState().openRightTab("form");
  });
  await flush();
  return screen.getByRole("complementary", { name: "Form" });
}

/** Types into a panel input the way a user does: change, then leave the field. */
async function typeInto(input: HTMLElement, value: string): Promise<void> {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
  await flush();
}

async function exportOut(viewer: RenderedViewer, flattenForms = false): Promise<PDFDocument> {
  const bytes = await viewer.handle.exportPdf({ flattenForms });
  return PDFDocument.load(bytes, { updateMetadata: false });
}

const text = (value: unknown) =>
  value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined;
const daOf = (dict: PDFDict) => text(dict.lookup(PDFName.of("DA")));
const fieldOf = (doc: PDFDocument, name: string): PDFField => doc.getForm().getField(name);
const widgetDicts = (field: PDFField) => field.acroField.getWidgets().map((w) => w.dict);
const flagsOf = (field: PDFField) =>
  field.acroField.dict.lookupMaybe(PDFName.of("Ff"), PDFNumber)?.asNumber() ?? 0;
const colorArray = (dict: PDFDict | undefined, key: string) => {
  const arr = dict?.lookupMaybe(PDFName.of(key), PDFArray);
  return arr ? arr.asArray().map((n) => (n as PDFNumber).asNumber()) : undefined;
};
const stateKeys = (widget: PDFDict, which: "N" | "D") => {
  const ap = widget.lookupMaybe(PDFName.of("AP"), PDFDict);
  const states = ap?.lookupMaybe(PDFName.of(which), PDFDict);
  return (states?.keys() ?? []).map((k) => k.decodeText()).sort();
};
const asOf = (widget: PDFDict) => widget.lookupMaybe(PDFName.of("AS"), PDFName)?.decodeText();
const normalAppearanceText = (doc: PDFDocument, widget: PDFDict) => {
  const ap = widget.lookup(PDFName.of("AP"), PDFDict);
  const normal = ap.get(PDFName.of("N"));
  if (!(normal instanceof PDFRef)) throw new Error("No /AP /N stream");
  return streamText(doc, normal);
};
/** A dictionary's entries with references blanked, to compare dictionaries across saves. */
const shape = (dict: PDFDict) =>
  dict
    .entries()
    .map(([k, v]) => `${k.decodeText()}=${v instanceof PDFRef ? "ref" : v.toString()}`)
    .sort()
    .join(" ");
const sizeIn = (da: string | undefined) => /([\d.]+)\s+Tf/.exec(da ?? "")?.[1];

describe("FD0 property changes on imported fields", { timeout: 30000 }, () => {
  async function reopened() {
    const viewer = await openPdf(await buildReopenedFormPdf());
    expect(viewer.doc()!.fields.every((w) => w.sourceId !== undefined)).toBe(true);
    return viewer;
  }

  it("exports the reopened form unchanged without warnings (guard)", async () => {
    const viewer = await reopened();

    await expect(viewer.handle.exportAnnotatedPdf()).resolves.toBeInstanceOf(Uint8Array);
  });

  it("writes font size and colour to the field's /DA when only the field had one", async () => {
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.fieldDa).id, { fontSize: 20, textColor: "#FF0000" });

    const field = fieldOf(await exportOut(viewer), REOPENED.fieldDa);

    const da = daOf(field.acroField.dict);
    expect(sizeIn(da)).toBe("20");
    expect(da).toMatch(/1 0 0 rg/);
    for (const widget of widgetDicts(field)) {
      // The widget had no /DA; if one is written it must not keep the old size either.
      if (daOf(widget) !== undefined) expect(sizeIn(daOf(widget))).toBe("20");
    }
  });

  it("writes the new /DA to field and widget when both had one", async () => {
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.bothDa).id, { fontSize: 20, textColor: "#FF0000" });

    const field = fieldOf(await exportOut(viewer), REOPENED.bothDa);

    for (const holder of [field.acroField.dict, ...widgetDicts(field)]) {
      expect(sizeIn(daOf(holder))).toBe("20");
      expect(daOf(holder)).toMatch(/1 0 0 rg/);
    }
  });

  it("keeps the /DA size 0 (auto) and adds no /MK on a colour-only change (C7)", async () => {
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.autoSize).id, { textColor: "#FF0000" });

    const field = fieldOf(await exportOut(viewer), REOPENED.autoSize);

    expect(sizeIn(daOf(field.acroField.dict))).toBe("0");
    expect(daOf(field.acroField.dict)).toMatch(/1 0 0 rg/);
    expect(widgetDicts(field).map((w) => w.has(PDFName.of("MK")))).toEqual([false]);
  });

  it("regenerates the field's appearance at the new size", async () => {
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.fieldDa).id, { fontSize: 20 });
    act(() =>
      viewer.store
        .getState()
        .commit((d) => ({ ...d, formValues: { ...d.formValues, [REOPENED.fieldDa]: "Jane" } })),
    );

    const out = await exportOut(viewer);
    const [widget] = widgetDicts(fieldOf(out, REOPENED.fieldDa));

    expect(normalAppearanceText(out, widget)).toMatch(/\b20 Tf/);
  });

  it("writes the tooltip as /TU on the field and on its widget", async () => {
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.fieldDa).id, { tooltip: "Your full name" });

    const field = fieldOf(await exportOut(viewer), REOPENED.fieldDa);

    expect(text(field.acroField.dict.lookup(PDFName.of("TU")))).toBe("Your full name");
    for (const widget of widgetDicts(field)) {
      expect(text(widget.lookup(PDFName.of("TU")))).toBe("Your full name");
    }
  });

  it("sets the ReadOnly and Required bits of Ff on the field", async () => {
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.fieldDa).id, { readOnly: true });
    patch(viewer, only(viewer, REOPENED.bothDa).id, { required: true });

    const out = await exportOut(viewer);

    expect(flagsOf(fieldOf(out, REOPENED.fieldDa)) & 1).toBe(1);
    expect(flagsOf(fieldOf(out, REOPENED.bothDa)) & 2).toBe(2);
    expect(flagsOf(fieldOf(out, REOPENED.untouched)) & 3).toBe(0);
  });

  it("writes border and background colour as /MK BC and BG on the widget", async () => {
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.fieldDa).id, {
      borderColor: "#00FF00",
      backgroundColor: "#0000FF",
    });

    const [widget] = widgetDicts(fieldOf(await exportOut(viewer), REOPENED.fieldDa));
    const mk = widget.lookupMaybe(PDFName.of("MK"), PDFDict);

    expect(colorArray(mk, "BC")).toEqual([0, 1, 0]);
    expect(colorArray(mk, "BG")).toEqual([0, 0, 1]);
  });

  describe("radio export value (C1)", () => {
    const { name, selected } = REOPENED.radio;

    async function renameInPanel(
      viewer: RenderedViewer,
      from: string,
      to: string,
      group: string = name,
    ) {
      const widget = widgets(viewer, group).find((w) => w.exportValue === from)!;
      const panel = await selectInDesign(viewer, widget.id);
      await typeInto(within(panel).getByRole("textbox", { name: "Export value" }), to);
      return widget;
    }

    it("renames the selected option's state key in /AP /N and /D and its /AS", async () => {
      const viewer = await reopened();
      expect(viewer.doc()!.formValues[name]).toBe(selected);
      await renameInPanel(viewer, "basic", "gold");

      const out = await exportOut(viewer);
      const [first, second] = widgetDicts(fieldOf(out, name));

      expect(stateKeys(first, "N")).toEqual(["Off", "gold"]);
      expect(stateKeys(first, "D")).toEqual(["Off", "gold"]);
      expect(asOf(first)).toBe("gold");
      expect(stateKeys(second, "N")).toEqual(["Off", "pro"]);
      expect(asOf(second)).toBe("Off");
      expect(fieldOf(out, name).acroField.dict.lookup(PDFName.of("V"))).toBe(PDFName.of("gold"));
    });

    it("renames /DV with /V when it was the old value (C7)", async () => {
      const viewer = await reopened();
      await renameInPanel(viewer, "basic", "gold");

      const dict = fieldOf(await exportOut(viewer), name).acroField.dict;

      expect(dict.lookup(PDFName.of("DV"))).toBe(PDFName.of("gold"));
    });

    it("keeps a /TU that only the parent field has when an option changes (C7)", async () => {
      const viewer = await reopened();
      const pro = widgets(viewer, name).find((w) => w.exportValue === "pro")!;
      expect(pro.tooltip).toBe("");
      await renameInPanel(viewer, "pro", "premium");
      patch(viewer, pro.id, { borderColor: "#FF0000" });

      const field = fieldOf(await exportOut(viewer), name);

      expect(text(field.acroField.dict.lookup(PDFName.of("TU")))).toBe(REOPENED.radio.tooltip);
      expect(widgetDicts(field).map((w) => w.has(PDFName.of("TU")))).toEqual([false, false]);
    });

    it("renames an unselected option's state key and leaves its /AS Off", async () => {
      const viewer = await reopened();
      await renameInPanel(viewer, "pro", "premium");

      const [first, second] = widgetDicts(fieldOf(await exportOut(viewer), name));

      expect(stateKeys(second, "N")).toEqual(["Off", "premium"]);
      expect(stateKeys(second, "D")).toEqual(["Off", "premium"]);
      expect(asOf(second)).toBe("Off");
      expect(asOf(first)).toBe("basic");
    });

    describe("a viewer-created group with /Opt (C3)", () => {
      const group = "Radio Group 1";
      const optTexts = (field: PDFField) =>
        field.acroField.dict
          .lookup(PDFName.of("Opt"), PDFArray)
          .asArray()
          .map((entry) => text(entry));

      /** Creates the group "A", "B" with the radio tool, selects "A", saves and reopens. */
      async function savedGroup() {
        const first = await openPdf(await makePdf(1));
        chooseTool("Forms", "Radio button");
        await clickOnPage(0, { x: 100, y: 100 });
        const box = await screen.findByRole("textbox", { name: /^options \(one per line\)$/i });
        fireEvent.change(box, { target: { value: "A\nB" } });
        fireEvent.click(within(box.closest("dialog")!).getByRole("button", { name: "OK" }));
        await flush(50);
        act(() =>
          first.store
            .getState()
            .commit((d) => ({ ...d, formValues: { ...d.formValues, [group]: "A" } })),
        );
        const saved = await first.handle.exportAnnotatedPdf();
        first.unmount();
        return saved;
      }

      it("replaces the /Opt entry of the renamed option; state keys and /AS stay", async () => {
        const saved = await savedGroup();
        const before = fieldOf(await PDFDocument.load(saved), group);
        expect(optTexts(before)).toEqual(["A", "B"]);
        const viewer = await openPdf(saved);
        await renameInPanel(viewer, "A", "Alpha", group);

        const field = fieldOf(await exportOut(viewer), group);

        expect(optTexts(field)).toEqual(["Alpha", "B"]);
        expect(widgetDicts(field).map((w) => stateKeys(w, "N"))).toEqual(
          widgetDicts(before).map((w) => stateKeys(w, "N")),
        );
        expect(widgetDicts(field).map(asOf)).toEqual(widgetDicts(before).map(asOf));
      });

      it("exports without rejecting and reopens with the new values, the option kept", async () => {
        const viewer = await openPdf(await savedGroup());
        await renameInPanel(viewer, "A", "Alpha", group);

        const out = await viewer.handle.exportAnnotatedPdf();
        viewer.unmount();
        const again = await openPdf(out);

        expect(widgets(again, group).map((w) => w.exportValue)).toEqual(["Alpha", "B"]);
        expect(again.doc()!.formValues[group]).toBe("Alpha");
      });
    });
  });

  it("keeps the dictionaries of fields nobody changed", async () => {
    const before = await PDFDocument.load(await buildReopenedFormPdf());
    const viewer = await reopened();
    patch(viewer, only(viewer, REOPENED.fieldDa).id, { fontSize: 20, tooltip: "x" });

    const out = await exportOut(viewer);

    for (const name of [REOPENED.untouched, REOPENED.bothDa]) {
      const was = fieldOf(before, name);
      const now = fieldOf(out, name);
      expect(shape(now.acroField.dict), name).toBe(shape(was.acroField.dict));
      expect(widgetDicts(now).map(shape), name).toEqual(widgetDicts(was).map(shape));
    }
  });

  it("writes a font size change of a field the viewer created and saved earlier", async () => {
    const first = await openPdf(await makePdf(1));
    chooseTool("Forms", "Text field");
    await clickOnPage(0, { x: 100, y: 100 });
    const created = first.doc()!.fields[0];
    const saved = await first.handle.exportAnnotatedPdf();
    first.unmount();

    const viewer = await openPdf(saved);
    const imported = only(viewer, created.name);
    expect(imported.sourceId).toBeDefined();
    patch(viewer, imported.id, { fontSize: 18 });

    const field = fieldOf(await exportOut(viewer), created.name);
    const sizes = [field.acroField.dict, ...widgetDicts(field)]
      .map(daOf)
      .filter((da) => da !== undefined)
      .map(sizeIn);

    expect(sizes.length).toBeGreaterThan(0);
    expect(new Set(sizes)).toEqual(new Set(["18"]));
  });
});

describe("FD3 label export and import", { timeout: 30000 }, () => {
  /** Creates a label with the Label tool and sets its text through the model. */
  async function withLabel(textValue = "Hello label") {
    const viewer = await openPdf(await makePdf(1));
    chooseTool("Forms", "Label");
    await clickOnPage(0, { x: 100, y: PAGE_HEIGHT - 700 });
    const [label] = labels(viewer);
    expect(label).toBeDefined();
    patch(viewer, label.id, { text: textValue });
    return { viewer, label: labels(viewer)[0] };
  }

  it("is a read-only /Tx with /V = its text, an appearance and no border or background", async () => {
    const { viewer, label } = await withLabel();

    const out = await exportOut(viewer);
    const field = fieldOf(out, label.name);
    const [widget] = widgetDicts(field);
    const mk = widget.lookupMaybe(PDFName.of("MK"), PDFDict);

    expect(field.acroField.dict.lookup(PDFName.of("FT"))).toBe(PDFName.of("Tx"));
    expect(flagsOf(field) & 1).toBe(1);
    expect(text(field.acroField.dict.lookup(PDFName.of("V")))).toBe("Hello label");
    expect(normalAppearanceText(out, widget)).toMatch(/T[jJ]/);
    expect(colorArray(mk, "BG") ?? []).toEqual([]);
    expect(colorArray(mk, "BC") ?? []).toEqual([]);
  });

  it("comes back as a label with its text after save and reopen, outside the form values", async () => {
    const { viewer, label } = await withLabel();
    const saved = await viewer.handle.exportAnnotatedPdf();
    viewer.unmount();

    const again = await openPdf(saved);
    const back = only(again, label.name);

    expect(back.type as string).toBe("label");
    expect(back.text).toBe("Hello label");
    expect(again.doc()!.formValues).not.toHaveProperty(label.name);
  });

  it("keeps a foreign read-only text field a text field", async () => {
    const { bytes, name } = await buildForeignReadOnlyTextPdf();

    const viewer = await openPdf(bytes);

    expect(only(viewer, name).type).toBe("text");
    expect(viewer.doc()!.formValues[name]).toBe("Printed by another tool");
  });

  it("ignores a sidecar .xfdf value for the label's name", async () => {
    const { viewer, label } = await withLabel();
    const saved = await viewer.handle.exportAnnotatedPdf();
    viewer.unmount();

    const again = await openPdf(saved, {
      xfdf: xfdfDocument(
        "",
        `<fields><field name="${label.name}"><value>Overridden</value></field></fields>`,
      ),
    });

    expect(only(again, label.name).text).toBe("Hello label");
    expect(again.doc()!.formValues).not.toHaveProperty(label.name);
  });

  it("editing the text of a label opened from the file is a structural change", async () => {
    const { viewer, label } = await withLabel();
    const saved = await viewer.handle.exportAnnotatedPdf();
    viewer.unmount();
    const again = await openPdf(saved);
    expect((again.handle as StructuralHandle).hasStructuralChanges()).toBe(false);

    const panel = await selectInDesign(again, only(again, label.name).id);
    await typeInto(within(panel).getByRole("textbox", { name: TEXT }), "Changed");

    expect(only(again, label.name).text).toBe("Changed");
    expect((again.handle as StructuralHandle).hasStructuralChanges()).toBe(true);
  });

  it("with Flatten form fields becomes page text and no field", async () => {
    const { viewer, label } = await withLabel();

    const bytes = await viewer.handle.exportPdf({ flattenForms: true });
    const out = await PDFDocument.load(bytes, { updateMetadata: false });

    expect(
      out
        .getForm()
        .getFields()
        .map((f) => f.getName()),
    ).not.toContain(label.name);
    expect(annotDicts(out, 0).filter((d) => subtypeOf(d) === "Widget")).toHaveLength(0);
    expect(await pageText(bytes)).toContain("Hello label");
  });
});

describe("FD4 caption link through save and reopen", { timeout: 30000 }, () => {
  async function savedCheckBoxWithCaption() {
    const viewer = await openPdf(await makePdf(1));
    chooseTool("Forms", "Check box");
    await clickOnPage(0, { x: 100, y: PAGE_HEIGHT - 700 });
    const box = viewer.doc()!.fields.find((w) => w.type === "checkbox")!;
    const caption = captionOf(viewer, "Option");
    const saved = await viewer.handle.exportAnnotatedPdf();
    viewer.unmount();
    return { saved, box, caption };
  }

  it("other tools see the box and its caption as two fields", async () => {
    const { saved, box, caption } = await savedCheckBoxWithCaption();

    const names = (await PDFDocument.load(saved))
      .getForm()
      .getFields()
      .map((f) => f.getName());

    expect(names).toEqual(expect.arrayContaining([box.name, caption.name]));
  });

  it("deleting the reopened box deletes its caption", async () => {
    const { saved, box } = await savedCheckBoxWithCaption();
    const viewer = await openPdf(saved);
    await selectInDesign(viewer, only(viewer, box.name).id);

    press("Delete");
    await flush(0);

    expect(viewer.doc()!.fields).toHaveLength(0);
  });

  it("moving the reopened box moves its caption by the same distance", async () => {
    const { saved, box } = await savedCheckBoxWithCaption();
    const viewer = await openPdf(saved);
    const reopenedBox = only(viewer, box.name);
    const caption = captionOf(viewer, "Option");
    await selectInDesign(viewer, reopenedBox.id);
    const el = screen.getByRole("button", { name: box.name });

    const start = {
      clientX: reopenedBox.rect[0] + 2,
      clientY: PAGE_HEIGHT - reopenedBox.rect[3] + 2,
    };
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, ...start });
    fireEvent.pointerMove(el, {
      pointerId: 1,
      clientX: start.clientX + 30,
      clientY: start.clientY + 10,
    });
    fireEvent.pointerUp(el, {
      pointerId: 1,
      clientX: start.clientX + 30,
      clientY: start.clientY + 10,
    });
    await flush(0);

    const movedCaption = captionOf(viewer, "Option");
    expect(only(viewer, box.name).rect[0]).toBeCloseTo(reopenedBox.rect[0] + 30);
    expect(movedCaption.rect[0]).toBeCloseTo(caption.rect[0] + 30);
    expect(movedCaption.rect[1]).toBeCloseTo(caption.rect[1] - 10);
  });

  it("a caption font size change after reopen is written to the caption's /DA", async () => {
    const { saved, box, caption } = await savedCheckBoxWithCaption();
    const viewer = await openPdf(saved);
    const panel = await selectInDesign(viewer, only(viewer, box.name).id);

    await typeInto(within(panel).getByRole("spinbutton", { name: FONT_SIZE }), "14");

    const field = fieldOf(await exportOut(viewer), caption.name);
    const sizes = [field.acroField.dict, ...widgetDicts(field)]
      .map(daOf)
      .filter((da) => da !== undefined)
      .map(sizeIn);
    expect(sizes.length).toBeGreaterThan(0);
    expect(new Set(sizes)).toEqual(new Set(["14"]));
  });
});

/** All text pdf.js extracts from page 1, flattened form fields included. */
async function pageText(bytes: Uint8Array): Promise<string> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    const content = await page.getTextContent();
    return content.items.map((item) => ("str" in item ? item.str : "")).join("");
  } finally {
    await task.destroy();
  }
}
