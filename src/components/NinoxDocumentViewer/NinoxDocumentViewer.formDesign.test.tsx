/**
 * spec-form-designer, viewer side of FD1–FD4:
 * - FD1: the field's own text keeps scaling with zoom (the option list's UI size is checked in
 *   Playwright, `tests/e2e/form-designer.spec.ts`, since it depends on CSS).
 * - FD2: no native `title`; the viewer tooltip shows the field's tooltip (else its name) on hover
 *   and keyboard focus; design-mode hover shows name and tooltip; read-only fields are not
 *   `disabled`, so hover still reaches the tooltip (C2); `aria-label` stays tooltip or name.
 * - FD3: the Label tool places a `label` field with the text "Label" (stored on the widget),
 *   selects it and focuses the Text input; a drag sets its box; in fill mode it is a plain,
 *   non-focusable `<div>`; its name never appears in form values or XFDF `<fields>`.
 * - FD4: check boxes and radio buttons have Caption and Font size; the caption is a linked label
 *   to the right (gap 0.3 × font size, vertically centred); the box is 1.2 × font size and keeps
 *   its top-left corner on resize; moving or deleting the box carries the caption; an empty
 *   caption has no label element; new check boxes get font size 10 and the caption "Option".
 *
 * jsdom has no layout: at zoom 1 a page's client point (x, y) is PDF point (x, 800 - y).
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildFormPdf } from "../../../tests/fixtures/export/builders";
import { makeWidget } from "../../../tests/fixtures/factories";
import { addWidget, updateWidget } from "../../lib/model/mutations";
import type { FormWidget, Point } from "../../lib/model/types";
import {
  chooseTool,
  flush,
  makePdf,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const PAGE_HEIGHT = 800;
/** Panel labels: the spec says "Font size" and "Text"; the catalog's existing size label is "Size". */
const FONT_SIZE = /^(font )?size$/i;
const TEXT = /^text$/i;
const CAPTION = /^caption$/i;

type SpecWidget = FormWidget & { text?: string };

const pageEl = () => document.querySelectorAll<HTMLElement>(".ndv-page")[0]!;
const client = (p: Point) => ({ clientX: p.x, clientY: PAGE_HEIGHT - p.y });

async function open(props: Partial<NinoxDocumentViewerProps> & Record<string, unknown> = {}) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(1), name: "doc.pdf" },
    author: "Me",
    // Field edits are structural changes and only allowed with structural save (D-6).
    ...({ structuralSave: true } as object),
    ...props,
  });
  act(() => viewer.store.getState().setZoom(1));
  await flush(150);
  return viewer;
}

const fields = (viewer: RenderedViewer) => viewer.doc()!.fields as SpecWidget[];
const labels = (viewer: RenderedViewer) =>
  fields(viewer).filter((w) => (w.type as string) === "label");
const byId = (viewer: RenderedViewer, id: string) => fields(viewer).find((w) => w.id === id);
const captionOf = (viewer: RenderedViewer, text: string) => {
  const found = labels(viewer).filter((w) => w.text === text);
  expect(found, `caption "${text}"`).toHaveLength(1);
  return found[0];
};
const formPanel = () => screen.getByRole("complementary", { name: "Form" });

function seed(viewer: RenderedViewer, widget: Partial<FormWidget>): FormWidget {
  const w = makeWidget({ pageId: viewer.doc()!.pages[0].id, ...widget });
  act(() => viewer.store.getState().commit((d) => addWidget(d, w)));
  return w;
}

function setDesign(viewer: RenderedViewer, on: boolean) {
  act(() => viewer.store.setState({ formDesign: on, selection: null }));
}

async function selectInDesign(viewer: RenderedViewer, id: string): Promise<HTMLElement> {
  act(() => {
    viewer.store.setState({ formDesign: true });
    viewer.store.getState().select({ kind: "widget", ids: [id] });
    viewer.store.getState().openRightTab("form");
  });
  await flush();
  return formPanel();
}

async function typeInto(input: HTMLElement, value: string): Promise<void> {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
  await flush();
}

async function clickPage(at: Point) {
  const point = client(at);
  fireEvent.pointerDown(pageEl(), { button: 0, pointerId: 1, detail: 1, ...point });
  fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...point });
  await flush(0);
}

async function dragPage(from: Point, to: Point) {
  fireEvent.pointerDown(pageEl(), { button: 0, pointerId: 1, detail: 1, ...client(from) });
  fireEvent.pointerMove(pageEl(), { button: 0, pointerId: 1, ...client(to) });
  fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...client(to) });
  await flush(0);
}

/** The design-mode box of a field (role button named after the field). */
/** A design-mode box by its accessible name: the name, or a label's text (C6). */
const designBox = (name: string) => within(pageEl()).getByRole("button", { name });

/** Drags a design-mode box by (dx, dy) PDF points (screen y grows downwards). */
async function dragBox(el: HTMLElement, dx: number, dy: number) {
  const start = { clientX: 5, clientY: 5 };
  fireEvent.pointerDown(el, { button: 0, pointerId: 1, ...start });
  fireEvent.pointerMove(el, { pointerId: 1, clientX: 5 + dx, clientY: 5 - dy });
  fireEvent.pointerUp(el, { pointerId: 1, clientX: 5 + dx, clientY: 5 - dy });
  await flush(0);
}

const centreY = (r: readonly number[]) => (r[1] + r[3]) / 2;

/** Text of the viewer tooltip while it is open, else null. */
function openTooltip(): string | null {
  const tip = document.querySelector<HTMLElement>(".ndv-tooltip");
  if (!tip || tip.hidden || !tip.textContent) return null;
  return tip.textContent;
}

/** Hovers like a mouse; jsdom has no layout, so controls get a non-empty box for the tooltip. */
async function hover(el: HTMLElement) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    left: 10,
    top: 10,
    right: 30,
    bottom: 30,
    x: 10,
    y: 10,
    width: 20,
    height: 20,
    toJSON: () => ({}),
  } as DOMRect);
  fireEvent.pointerOver(el, { pointerType: "mouse" });
  await flush(700);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("FD1 field text scales with zoom (guard)", { timeout: 30000 }, () => {
  it("the combo box's own font size doubles from zoom 100 % to 200 %", async () => {
    const viewer = await open();
    seed(viewer, {
      name: "Country",
      type: "combobox",
      options: ["DE", "AT"],
      fontSize: 10,
      rect: [100, 600, 250, 620],
    });
    await flush();
    const size = () =>
      parseFloat(within(pageEl()).getByRole("combobox", { name: "Country" }).style.fontSize);
    const at100 = size();

    act(() => viewer.store.getState().setZoom(2));
    await flush();

    expect(size()).toBeCloseTo(at100 * 2);
  });
});

describe("FD2 tooltips", { timeout: 30000 }, () => {
  async function withTextField(widget: Partial<FormWidget> = {}) {
    const viewer = await open();
    seed(viewer, { name: "applicant", type: "text", tooltip: "Your full name", ...widget });
    await flush();
    return viewer;
  }

  it("the hover helper opens the viewer tooltip of a ribbon button (guard)", async () => {
    await withTextField();

    await hover(
      within(document.querySelector<HTMLElement>(".ndv-ribbon")!).getAllByRole("button")[0],
    );

    expect(openTooltip()).toBeTruthy();
  });

  it("a field has no native title attribute", async () => {
    await withTextField();

    const input = within(pageEl()).getByRole("textbox", { name: "Your full name" });

    expect(input).not.toHaveAttribute("title");
  });

  it("hovering a field shows the viewer tooltip with its tooltip text", async () => {
    await withTextField();

    await hover(within(pageEl()).getByRole("textbox", { name: "Your full name" }));

    expect(openTooltip()).toBe("Your full name");
  });

  it("keyboard focus on a field reaches the viewer tooltip with its tooltip text", async () => {
    await withTextField();
    const input = within(pageEl()).getByRole("textbox", { name: "Your full name" });

    input.focus();

    // TooltipLayer opens on keyboard focus for the nearest [data-tooltip] (its own tests cover that).
    expect(document.activeElement).toBe(input);
    expect(input.closest<HTMLElement>("[data-tooltip]")?.dataset.tooltip).toBe("Your full name");
  });

  it("without a tooltip, hovering shows the field name", async () => {
    await withTextField({ tooltip: "" });

    await hover(within(pageEl()).getByRole("textbox", { name: "applicant" }));

    expect(openTooltip()).toBe("applicant");
  });

  it("keeps aria-label as the tooltip, or the name without one", async () => {
    const viewer = await withTextField();
    seed(viewer, { name: "other", type: "text", tooltip: "" });
    await flush();

    expect(within(pageEl()).getByRole("textbox", { name: "Your full name" })).toBeInTheDocument();
    expect(within(pageEl()).getByRole("textbox", { name: "other" })).toBeInTheDocument();
  });

  it("design-mode hover shows the name and the tooltip", async () => {
    const viewer = await withTextField();
    setDesign(viewer, true);
    await flush();

    await hover(designBox("applicant"));

    expect(openTooltip()).toContain("applicant");
    expect(openTooltip()).toContain("Your full name");
  });

  it.each([
    ["text", { type: "text" }, "textbox"],
    ["check box", { type: "checkbox" }, "checkbox"],
  ] as const)(
    "a read-only %s is not disabled and still shows its tooltip on hover (C2)",
    async (_label, widget, role) => {
      const viewer = await withTextField({ ...widget, readOnly: true });

      const el = within(pageEl()).getByRole(role, { name: "Your full name" });
      await hover(el);

      expect(el).not.toBeDisabled();
      expect(openTooltip()).toBe("Your full name");
      // Still cannot be filled.
      if (role === "checkbox") {
        fireEvent.click(el);
        await flush(0);
        expect(viewer.doc()!.formValues.applicant).not.toBe(true);
      }
    },
  );

  it("in a read-only viewer a field is not disabled and shows its tooltip on hover (C2)", async () => {
    const viewer = await open();
    seed(viewer, { name: "applicant", type: "text", tooltip: "Your full name" });
    act(() => viewer.store.setState({ readOnly: true }));
    await flush();

    const el = within(pageEl()).getByRole("textbox", { name: "Your full name" });
    await hover(el);

    expect(el).not.toBeDisabled();
    expect(openTooltip()).toBe("Your full name");
  });
});

describe("FD3 label element", { timeout: 30000 }, () => {
  async function placeLabel(at: Point = { x: 100, y: 700 }) {
    const viewer = await open();
    chooseTool("Forms", "Label");
    await clickPage(at);
    return viewer;
  }

  it('the Label tool places a label with the text "Label", selects it and focuses Text', async () => {
    const viewer = await placeLabel();

    const [label] = labels(viewer);
    expect(label).toBeDefined();
    expect(label.text).toBe("Label");
    expect(viewer.store.getState().selection).toEqual({ kind: "widget", ids: [label.id] });
    expect(document.activeElement).toBe(within(formPanel()).getByRole("textbox", { name: TEXT }));
  });

  it("offers no enabled Label tool in a read-only viewer (guard)", async () => {
    await open({ readOnly: true });
    const tab = within(document.querySelector<HTMLElement>(".ndv-ribbon")!).queryAllByRole("tab", {
      name: "Forms",
    })[0];
    if (tab) fireEvent.click(tab);

    for (const button of screen.queryAllByRole("button", { name: "Label" })) {
      expect(button).toBeDisabled();
    }
  });

  it("stores the text on the widget, not in the form values", async () => {
    const viewer = await placeLabel();

    expect(viewer.doc()!.formValues).not.toHaveProperty(labels(viewer)[0].name);
  });

  it("a drag with the Label tool sets its box", async () => {
    const viewer = await open();
    chooseTool("Forms", "Label");

    await dragPage({ x: 100, y: 700 }, { x: 250, y: 660 });

    expect(labels(viewer)[0].rect).toEqual([100, 660, 250, 700]);
  });

  it("offers Text, Font size and Text colour, not tooltip or flags", async () => {
    await placeLabel();
    const panel = formPanel();

    expect(within(panel).getByRole("textbox", { name: TEXT })).toBeInTheDocument();
    expect(within(panel).getByRole("spinbutton", { name: FONT_SIZE })).toBeInTheDocument();
    expect(within(panel).getAllByLabelText(/^text colou?r$/i).length).toBeGreaterThan(0);
    expect(within(panel).queryByRole("textbox", { name: "Tooltip" })).toBeNull();
    expect(within(panel).queryByRole("checkbox", { name: "Required" })).toBeNull();
  });

  it("editing Text changes the label's text on the widget", async () => {
    const viewer = await placeLabel();

    await typeInto(within(formPanel()).getByRole("textbox", { name: TEXT }), "Customer details");

    expect(labels(viewer)[0].text).toBe("Customer details");
    expect(viewer.doc()!.formValues).not.toHaveProperty(labels(viewer)[0].name);
  });

  it("in fill mode is a plain, non-focusable div with the text", async () => {
    const viewer = await placeLabel();
    const [label] = labels(viewer);
    act(() =>
      viewer.store
        .getState()
        .commit((d) =>
          updateWidget(d, label.id, { text: "Customer details" } as Partial<FormWidget>),
        ),
    );
    setDesign(viewer, false);
    await flush();

    const el = within(pageEl()).getByText("Customer details");

    expect(el.tagName).toBe("DIV");
    expect(el.closest("input, textarea, select, button")).toBeNull();
    expect(el.tabIndex).toBeLessThan(0);
    expect(el).not.toHaveAttribute("contenteditable", "true");
    expect(within(pageEl()).queryByRole("textbox", { name: label.name })).toBeNull();
  });

  it("is not in the XFDF <fields>, even with a value set for its name", async () => {
    const viewer = await placeLabel();
    const [label] = labels(viewer);
    act(() =>
      viewer.store
        .getState()
        .commit((d) => ({ ...d, formValues: { ...d.formValues, [label.name]: "Sneaky" } })),
    );

    const xfdf = viewer.handle.exportXfdf();

    expect(xfdf).not.toContain(`name="${label.name}"`);
    expect(xfdf).not.toContain("Sneaky");
  });

  it("is selected, moved and deleted like other fields in design mode", async () => {
    const viewer = await placeLabel();
    const [label] = labels(viewer);

    await dragBox(designBox(label.text!), 20, -10);
    expect(byId(viewer, label.id)!.rect[0]).toBeCloseTo(label.rect[0] + 20);

    press("Delete");
    await flush(0);
    expect(labels(viewer)).toHaveLength(0);
  });
});

describe("FD4 captions and font size", { timeout: 30000 }, () => {
  async function placeCheckBox(at: Point = { x: 100, y: 700 }) {
    const viewer = await open();
    chooseTool("Forms", "Check box");
    await clickPage(at);
    const box = fields(viewer).find((w) => w.type === "checkbox")!;
    return { viewer, box };
  }

  it('a new check box has font size 10, a 12 × 12 box and the caption "Option"', async () => {
    const { viewer, box } = await placeCheckBox();

    expect(box.fontSize).toBe(10);
    expect(box.rect).toEqual([100, 688, 112, 700]);
    expect(captionOf(viewer, "Option").fontSize).toBe(10);
  });

  it("places the caption to the right, 0.3 × font size away, vertically centred", async () => {
    const { viewer, box } = await placeCheckBox();

    const caption = captionOf(viewer, "Option");

    expect(caption.rect[0]).toBeCloseTo(box.rect[2] + 3);
    expect(centreY(caption.rect)).toBeCloseTo(centreY(box.rect));
  });

  it("the panel of a check box offers Caption and Font size", async () => {
    await placeCheckBox();

    expect(within(formPanel()).getByRole("textbox", { name: CAPTION })).toHaveValue("Option");
    expect(within(formPanel()).getByRole("spinbutton", { name: FONT_SIZE })).toHaveValue(10);
  });

  it("the panel of a radio button offers Caption and Font size", async () => {
    const viewer = await open();
    const radio = seed(viewer, {
      name: "Group",
      type: "radio",
      exportValue: "A",
      rect: [100, 688, 112, 700],
    });
    const panel = await selectInDesign(viewer, radio.id);

    expect(within(panel).getByRole("textbox", { name: CAPTION })).toBeInTheDocument();
    expect(within(panel).getByRole("spinbutton", { name: FONT_SIZE })).toBeInTheDocument();
  });

  it("a font size change resizes box (1.2×) and caption and keeps the box's top-left", async () => {
    const { viewer, box } = await placeCheckBox();

    await typeInto(within(formPanel()).getByRole("spinbutton", { name: FONT_SIZE }), "20");

    const resized = byId(viewer, box.id)!;
    const caption = captionOf(viewer, "Option");
    expect(resized.fontSize).toBe(20);
    expect(resized.rect).toEqual([100, 676, 124, 700]);
    expect(caption.fontSize).toBe(20);
    expect(caption.rect[0]).toBeCloseTo(resized.rect[2] + 6);
    expect(centreY(caption.rect)).toBeCloseTo(centreY(resized.rect));
  });

  it("editing Caption changes the linked label's text", async () => {
    const { viewer } = await placeCheckBox();

    await typeInto(within(formPanel()).getByRole("textbox", { name: CAPTION }), "I agree");

    expect(labels(viewer).map((l) => l.text)).toEqual(["I agree"]);
  });

  it("an empty caption leaves no label element", async () => {
    const { viewer } = await placeCheckBox();

    await typeInto(within(formPanel()).getByRole("textbox", { name: CAPTION }), "");

    expect(labels(viewer)).toHaveLength(0);
    expect(fields(viewer)).toHaveLength(1);
  });

  it("moving the box moves its caption by the same distance, one undo step", async () => {
    const { viewer, box } = await placeCheckBox();
    const caption = captionOf(viewer, "Option");

    await dragBox(designBox(box.name), 30, -20);

    expect(byId(viewer, box.id)!.rect[0]).toBeCloseTo(box.rect[0] + 30);
    expect(captionOf(viewer, "Option").rect[0]).toBeCloseTo(caption.rect[0] + 30);
    expect(captionOf(viewer, "Option").rect[1]).toBeCloseTo(caption.rect[1] - 20);
    act(() => viewer.store.getState().undo());
    expect(byId(viewer, box.id)!.rect).toEqual(box.rect);
    expect(captionOf(viewer, "Option").rect).toEqual(caption.rect);
  });

  it("deleting the box in the panel deletes its caption", async () => {
    const { viewer } = await placeCheckBox();

    fireEvent.click(within(formPanel()).getByRole("button", { name: "Delete" }));
    await flush(0);

    expect(fields(viewer)).toHaveLength(0);
  });

  it("selecting the caption selects its box (the box is the unit)", async () => {
    const { viewer, box } = await placeCheckBox();
    act(() => viewer.store.getState().select(null));
    const caption = captionOf(viewer, "Option");

    fireEvent.pointerDown(designBox(caption.text!), {
      button: 0,
      pointerId: 1,
      clientX: 5,
      clientY: 5,
    });
    fireEvent.pointerUp(designBox(caption.text!), { pointerId: 1, clientX: 5, clientY: 5 });
    await flush(0);

    expect(viewer.store.getState().selection?.ids).toContain(box.id);
  });
});

describe("existing forms keep working (guard)", { timeout: 30000 }, () => {
  it("imports a pdf-lib form without labels", async () => {
    const { bytes } = await buildFormPdf();
    const viewer = await renderViewer({ file: { bytes, name: "form.pdf" } });

    expect(labels(viewer)).toHaveLength(0);
    expect(
      fields(viewer)
        .map((w) => w.type)
        .sort(),
    ).toEqual(["checkbox", "combobox", "listbox", "radio", "radio", "text"].sort());
  });
});
