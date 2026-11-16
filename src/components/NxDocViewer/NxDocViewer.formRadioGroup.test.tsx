/**
 * spec-form-designer FD5 (G3): radio groups with options.
 * - A click with the radio tool opens "Options (one per line)" prefilled with "Option 1–3", OK and
 *   Cancel. OK creates one radio button per non-empty line, below each other 1.6 × font size apart
 *   from the click point, one new group name ("Radio Group n"), export value = line text
 *   (duplicates get a number suffix), each with a caption of its line text. Cancel creates nothing.
 * - Form panel: add an option (new button below the last one), remove one (button and caption),
 *   edit its caption and export value; removing the selected option clears the group value,
 *   renaming the selected export value keeps it selected, duplicates are rejected.
 * - Filling: choosing an option sets the group value and deselects the others.
 * - Keep tool active no longer joins the previous group: each click makes a new group.
 *
 * Panel wording not fixed by the spec (chosen by these tests): "Add option". Removing an option
 * uses the panel's existing Delete on the selected radio button.
 * jsdom has no layout: at zoom 1 a page's client point (x, y) is PDF point (x, 800 - y).
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { updateWidget } from "../../lib/model/mutations";
import type { FormWidget, Point } from "../../lib/model/types";
import {
  chooseTool,
  flush,
  makePdf,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";

const PAGE_HEIGHT = 800;
const OPTIONS = /^options \(one per line\)$/i;
const CAPTION = /^caption$/i;
const ADD_OPTION = /^add option$/i;

type SpecWidget = FormWidget & { text?: string };

const pageEl = () => document.querySelectorAll<HTMLElement>(".nxdv-page")[0]!;
const client = (p: Point) => ({ clientX: p.x, clientY: PAGE_HEIGHT - p.y });

async function open() {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(1), name: "doc.pdf" },
    author: "Me",
    ...({ structuralSave: true } as object),
  });
  act(() => viewer.store.getState().setZoom(1));
  await flush(150);
  return viewer;
}

const fields = (viewer: RenderedViewer) => viewer.doc()!.fields as SpecWidget[];
const radios = (viewer: RenderedViewer, group?: string) =>
  fields(viewer).filter((w) => w.type === "radio" && (group === undefined || w.name === group));
const labels = (viewer: RenderedViewer) =>
  fields(viewer).filter((w) => (w.type as string) === "label");
const captionTexts = (viewer: RenderedViewer) =>
  labels(viewer)
    .map((l) => l.text)
    .sort();
const formPanel = () => screen.getByRole("complementary", { name: "Form" });
const value = (viewer: RenderedViewer, group: string) => viewer.doc()!.formValues[group];

async function clickWithRadioTool(at: Point = { x: 100, y: 700 }) {
  chooseTool("Forms", "Radio button");
  fireEvent.pointerDown(pageEl(), { button: 0, pointerId: 1, detail: 1, ...client(at) });
  fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...client(at) });
  await flush(50);
}

/** The open options dialog: the dialog holding the "Options (one per line)" text box. */
async function optionsDialog(): Promise<HTMLElement> {
  const box = await screen.findByRole("textbox", { name: OPTIONS }, { timeout: 2000 });
  const dialog = box.closest<HTMLElement>("dialog, [role=dialog]");
  if (!dialog) throw new Error("The options text box is not inside a dialog");
  return dialog;
}

/** Clicks with the radio tool, enters `lines` (or keeps the prefill) and presses OK. */
async function createGroup(viewer: RenderedViewer, lines?: string, at?: Point) {
  await clickWithRadioTool(at);
  const dialog = await optionsDialog();
  if (lines !== undefined) {
    fireEvent.change(within(dialog).getByRole("textbox", { name: OPTIONS }), {
      target: { value: lines },
    });
  }
  fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
  await flush(50);
  return radios(viewer);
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

async function typeInto(input: HTMLElement, text: string): Promise<void> {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
  await flush();
}

const byExport = (viewer: RenderedViewer, exportValue: string) =>
  radios(viewer).find((w) => w.exportValue === exportValue)!;

function setValue(viewer: RenderedViewer, group: string, v: string) {
  act(() =>
    viewer.store.getState().commit((d) => ({ ...d, formValues: { ...d.formValues, [group]: v } })),
  );
}

describe("FD5 radio group with options", { timeout: 30000 }, () => {
  describe("accessible names (C6)", () => {
    it("in fill mode a radio button is named by its tooltip, else its caption", async () => {
      const viewer = await open();
      await createGroup(viewer);
      const first = byExport(viewer, "Option 1");
      act(() =>
        viewer.store.getState().commit((d) => updateWidget(d, first.id, { tooltip: "Tip" })),
      );
      act(() => viewer.store.setState({ formDesign: false }));
      await flush();

      const page = within(pageEl());
      expect(page.getByRole("radio", { name: "Tip" })).toBeInTheDocument();
      expect(page.getByRole("radio", { name: "Option 2" })).toBeInTheDocument();
      expect(page.getByRole("radio", { name: "Option 3" })).toBeInTheDocument();
    });

    it("in design mode a caption is named by its text", async () => {
      const viewer = await open();
      await createGroup(viewer);
      act(() => viewer.store.setState({ formDesign: true }));
      await flush();

      expect(within(pageEl()).getByRole("button", { name: "Option 2" })).toBeInTheDocument();
    });
  });

  describe("creating", () => {
    it("a click with the radio tool opens the options dialog with Option 1–3, OK and Cancel", async () => {
      const viewer = await open();

      await clickWithRadioTool();
      const dialog = await optionsDialog();

      expect(within(dialog).getByRole("textbox", { name: OPTIONS })).toHaveValue(
        "Option 1\nOption 2\nOption 3",
      );
      expect(within(dialog).getByRole("button", { name: "OK" })).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(radios(viewer)).toHaveLength(0);
    });

    it("OK creates one button per line in one new group, export values = lines", async () => {
      const viewer = await open();

      const created = await createGroup(viewer);

      expect(created).toHaveLength(3);
      expect(new Set(created.map((w) => w.name))).toEqual(new Set(["Radio Group 1"]));
      expect(created.map((w) => w.exportValue)).toEqual(["Option 1", "Option 2", "Option 3"]);
    });

    it("gives each button a caption with its line text", async () => {
      const viewer = await open();

      await createGroup(viewer);

      expect(captionTexts(viewer)).toEqual(["Option 1", "Option 2", "Option 3"]);
    });

    it("stacks the buttons below each other from the click point, 1.6 × font size apart", async () => {
      const viewer = await open();

      const created = await createGroup(viewer, undefined, { x: 100, y: 700 });

      const tops = created.map((w) => w.rect[3]);
      expect(tops[0]).toBeCloseTo(700);
      expect(created.map((w) => w.rect[0])).toEqual([100, 100, 100]);
      const step = 1.6 * created[0].fontSize;
      expect(tops[0] - tops[1]).toBeCloseTo(step);
      expect(tops[1] - tops[2]).toBeCloseTo(step);
    });

    it("skips empty lines", async () => {
      const viewer = await open();

      const created = await createGroup(viewer, "Red\n\n  \nBlue\n");

      expect(created.map((w) => w.exportValue)).toEqual(["Red", "Blue"]);
    });

    it("suffixes duplicate lines with a number so export values stay distinct", async () => {
      const viewer = await open();

      const created = await createGroup(viewer, "Yes\nYes\nNo");

      const values = created.map((w) => w.exportValue);
      expect(new Set(values).size).toBe(3);
      expect(values[0]).toBe("Yes");
      expect(values[1]).toMatch(/^Yes\s*\d+$/);
    });

    it("is one undo step for all buttons and captions (C4)", async () => {
      const viewer = await open();
      await createGroup(viewer);
      expect(fields(viewer)).toHaveLength(6);

      act(() => viewer.store.getState().undo());

      expect(fields(viewer)).toHaveLength(0);
    });

    it("Cancel creates nothing", async () => {
      const viewer = await open();
      await clickWithRadioTool();

      fireEvent.click(within(await optionsDialog()).getByRole("button", { name: "Cancel" }));
      await flush(50);

      expect(fields(viewer)).toHaveLength(0);
    });

    it("Keep tool active: every click makes a new group through the dialog", async () => {
      const viewer = await open();
      act(() => viewer.store.setState({ toolLocked: true }));

      await createGroup(viewer, "A\nB", { x: 100, y: 700 });
      fireEvent.pointerDown(pageEl(), {
        button: 0,
        pointerId: 1,
        detail: 1,
        ...client({ x: 300, y: 700 }),
      });
      fireEvent.pointerUp(pageEl(), { button: 0, pointerId: 1, ...client({ x: 300, y: 700 }) });
      await flush(50);
      const dialog = await optionsDialog();
      fireEvent.change(within(dialog).getByRole("textbox", { name: OPTIONS }), {
        target: { value: "C\nD" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "OK" }));
      await flush(50);

      expect(radios(viewer, "Radio Group 1").map((w) => w.exportValue)).toEqual(["A", "B"]);
      expect(radios(viewer, "Radio Group 2").map((w) => w.exportValue)).toEqual(["C", "D"]);
    });
  });

  describe("filling", () => {
    it("choosing an option sets the group value and deselects the others", async () => {
      const viewer = await open();
      await createGroup(viewer);
      act(() => viewer.store.setState({ formDesign: false, selection: null }));
      await flush();
      const inputs = () => within(pageEl()).getAllByRole("radio");
      expect(inputs()).toHaveLength(3);

      fireEvent.click(inputs()[1]);
      await flush(0);
      expect(value(viewer, "Radio Group 1")).toBe("Option 2");
      expect(inputs().map((r) => (r as HTMLInputElement).checked)).toEqual([false, true, false]);

      fireEvent.click(inputs()[2]);
      await flush(0);
      expect(value(viewer, "Radio Group 1")).toBe("Option 3");
      expect(inputs().map((r) => (r as HTMLInputElement).checked)).toEqual([false, false, true]);
    });
  });

  describe("Form panel", () => {
    it("Add option creates a button below the last one, in the group, with a caption", async () => {
      const viewer = await open();
      const created = await createGroup(viewer);
      const last = created[2];
      const panel = await selectInDesign(viewer, created[0].id);

      fireEvent.click(within(panel).getByRole("button", { name: ADD_OPTION }));
      await flush();

      const group = radios(viewer, "Radio Group 1");
      expect(group).toHaveLength(4);
      const added = group.find((w) => !created.some((c) => c.id === w.id))!;
      expect(added.rect[3]).toBeLessThan(last.rect[1]);
      expect(added.rect[0]).toBe(last.rect[0]);
      expect(new Set(group.map((w) => w.exportValue)).size).toBe(4);
      expect(labels(viewer).map((l) => l.text)).toContain(added.exportValue);
    });

    it("Delete removes the selected option's button and its caption", async () => {
      const viewer = await open();
      await createGroup(viewer);
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 2").id);

      fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
      await flush();

      expect(radios(viewer).map((w) => w.exportValue)).toEqual(["Option 1", "Option 3"]);
      expect(captionTexts(viewer)).toEqual(["Option 1", "Option 3"]);
    });

    it("removing the option that is the group's value clears the value", async () => {
      const viewer = await open();
      await createGroup(viewer);
      setValue(viewer, "Radio Group 1", "Option 2");
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 2").id);

      fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
      await flush();

      expect(value(viewer, "Radio Group 1") ?? "").toBe("");
    });

    it("removing another option keeps the value", async () => {
      const viewer = await open();
      await createGroup(viewer);
      setValue(viewer, "Radio Group 1", "Option 2");
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 3").id);

      fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
      await flush();

      expect(value(viewer, "Radio Group 1")).toBe("Option 2");
    });

    it("renaming the selected option's export value keeps it selected", async () => {
      const viewer = await open();
      await createGroup(viewer);
      setValue(viewer, "Radio Group 1", "Option 2");
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 2").id);

      await typeInto(within(panel).getByRole("textbox", { name: "Export value" }), "Two");

      expect(radios(viewer).map((w) => w.exportValue)).toEqual(["Option 1", "Two", "Option 3"]);
      expect(value(viewer, "Radio Group 1")).toBe("Two");
    });

    it("rejects an export value another option of the group already has", async () => {
      const viewer = await open();
      await createGroup(viewer);
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 2").id);
      const input = within(panel).getByRole("textbox", { name: "Export value" });

      await typeInto(input, "Option 1");

      expect(radios(viewer).map((w) => w.exportValue)).toEqual([
        "Option 1",
        "Option 2",
        "Option 3",
      ]);
      expect(input).toHaveValue("Option 2");
    });

    it("marks a rejected export value invalid and says why until the next edit", async () => {
      const viewer = await open();
      await createGroup(viewer);
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 2").id);
      const input = within(panel).getByRole("textbox", { name: /^export value/i });

      await typeInto(input, "Option 1");

      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(panel).toHaveTextContent('"Option 1" is already used in this group');
      fireEvent.change(input, { target: { value: "Option 9" } });
      expect(input).not.toHaveAttribute("aria-invalid");
      expect(panel).not.toHaveTextContent("already used");
    });

    it("does not carry the rejected-value message to another option", async () => {
      const viewer = await open();
      await createGroup(viewer);
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 2").id);
      await typeInto(within(panel).getByRole("textbox", { name: /^export value/i }), "Option 1");

      const next = await selectInDesign(viewer, byExport(viewer, "Option 3").id);

      expect(next).not.toHaveTextContent("already used");
    });

    it("editing Caption changes only that option's caption", async () => {
      const viewer = await open();
      await createGroup(viewer);
      const panel = await selectInDesign(viewer, byExport(viewer, "Option 2").id);

      await typeInto(within(panel).getByRole("textbox", { name: CAPTION }), "Express");

      expect(captionTexts(viewer)).toEqual(["Express", "Option 1", "Option 3"]);
      expect(byExport(viewer, "Option 2")).toBeDefined();
    });
  });
});
