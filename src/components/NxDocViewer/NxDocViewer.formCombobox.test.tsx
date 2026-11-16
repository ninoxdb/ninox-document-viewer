/**
 * spec-live-check-2 L2-6: an editable combo box in fill mode has its own option list instead of
 * a `<datalist>` (which only suggests entries matching the current value).
 * - A toggle button "Show options" (also ArrowDown / Alt+ArrowDown in the input) opens a listbox
 *   with every option in field order; the current value is `aria-selected`.
 * - Click on an option or Enter on the highlighted one sets the value and closes; ArrowUp/Down
 *   move the highlight; Escape closes without change; typing free text still sets the value.
 * - ARIA: input role combobox with aria-expanded/aria-controls, list role listbox, options role
 *   option. Locked field: the list cannot be opened. Keys typed in the input are no shortcuts.
 * - Non-editable combo boxes (`<select>`) and design mode are unchanged.
 *
 * Wording not fixed by the spec (chosen by these tests): on opening, the highlight sits on the
 * current option (the first when there is none); the tests only use the value "Austria", which is
 * both. The list's position (above/below, inside the page) is checked in Playwright.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeWidget } from "../../../tests/fixtures/factories";
import { addWidget } from "../../lib/model/mutations";
import type { FormWidget } from "../../lib/model/types";
import { flush, makePdf, renderViewer, type RenderedViewer } from "../../test/renderViewer";

const OPTIONS = ["Austria", "Germany", "Switzerland"];
const SHOW_OPTIONS = "Show options";

const pageEl = () => document.querySelectorAll<HTMLElement>(".nxdv-page")[0]!;

async function open(widget: Partial<FormWidget> = {}, value?: string, onClose?: () => void) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(2), name: "doc.pdf" },
    author: "Me",
    onClose,
    // Field edits are structural changes and only allowed with structural save (D-6).
    ...({ structuralSave: true } as object),
  });
  act(() => viewer.store.getState().setZoom(1));
  const w = makeWidget({
    pageId: viewer.doc()!.pages[0].id,
    name: "Country",
    type: "combobox",
    editable: true,
    options: OPTIONS,
    fontSize: 10,
    rect: [100, 600, 250, 620],
    ...widget,
  });
  act(() =>
    viewer.store.getState().commit((d) => ({
      ...addWidget(d, w),
      formValues: value === undefined ? d.formValues : { ...d.formValues, Country: value },
    })),
  );
  await flush(100);
  return { viewer, w };
}

const input = () => within(pageEl()).getByRole("combobox", { name: "Country" });
const toggle = () => within(pageEl()).getByRole("button", { name: SHOW_OPTIONS });
const list = () => screen.queryByRole("listbox");
const optionNames = () =>
  within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((o) => o.textContent);
const value = (viewer: RenderedViewer) => viewer.doc()!.formValues.Country;

async function openList() {
  fireEvent.click(toggle());
  await flush(0);
}

/** A real click on the toggle: the browser focuses the pressed button unless mousedown prevents it. */
async function clickToggle() {
  const button = toggle();
  if (fireEvent.pointerDown(button) && fireEvent.mouseDown(button)) button.focus();
  fireEvent.click(button);
  await flush(0);
}
const key = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

describe("L2-6 editable combo box in fill mode", { timeout: 30000 }, () => {
  it("has no datalist", async () => {
    await open();

    expect(document.querySelector("datalist")).toBeNull();
    expect(input()).not.toHaveAttribute("list");
  });

  it("opens with all options in field order although the value is the second option", async () => {
    await open({}, "Germany");

    await openList();

    expect(optionNames()).toEqual(OPTIONS);
  });

  it("marks the option equal to the value as selected, and only that one", async () => {
    await open({}, "Germany");

    await openList();

    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
  });

  it("shows all options after free text that matches none", async () => {
    const { viewer } = await open();

    fireEvent.change(input(), { target: { value: "Elsewhere" } });
    await flush(0);
    await openList();

    expect(value(viewer)).toBe("Elsewhere");
    expect(optionNames()).toEqual(OPTIONS);
  });

  it("has combobox / listbox / option roles with aria-expanded and aria-controls", async () => {
    await open();
    expect(input()).toHaveAttribute("aria-expanded", "false");
    expect(list()).toBeNull();

    await openList();

    const listbox = screen.getByRole("listbox");
    expect(input()).toHaveAttribute("aria-expanded", "true");
    expect(listbox.id).not.toBe("");
    expect(input()).toHaveAttribute("aria-controls", listbox.id);
  });

  it("a click on an option sets the value and closes the list", async () => {
    const { viewer } = await open({}, "Austria");
    await openList();

    fireEvent.click(screen.getByRole("option", { name: "Switzerland" }));
    await flush(0);

    expect(value(viewer)).toBe("Switzerland");
    expect(list()).toBeNull();
    expect(input()).toHaveValue("Switzerland");
  });

  it("ArrowDown moves the highlight, Enter sets that option and closes", async () => {
    const { viewer } = await open({}, "Austria");
    await openList();

    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "Enter" });
    await flush(0);

    expect(value(viewer)).toBe("Germany");
    expect(list()).toBeNull();
  });

  it("ArrowUp moves the highlight back up", async () => {
    const { viewer } = await open({}, "Austria");
    await openList();

    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    fireEvent.keyDown(input(), { key: "Enter" });
    await flush(0);

    expect(value(viewer)).toBe("Austria");
  });

  it("ArrowDown in the closed input opens the list without changing the value", async () => {
    const { viewer } = await open({}, "Austria");

    fireEvent.keyDown(input(), { key: "ArrowDown" });
    await flush(0);

    expect(list()).not.toBeNull();
    expect(optionNames()).toEqual(OPTIONS);
    expect(value(viewer)).toBe("Austria");
  });

  it("Alt+ArrowDown in the closed input opens the list", async () => {
    await open({}, "Austria");

    fireEvent.keyDown(input(), { key: "ArrowDown", altKey: true });
    await flush(0);

    expect(list()).not.toBeNull();
  });

  it("Escape closes the list without changing the value", async () => {
    const { viewer } = await open({}, "Austria");
    await openList();
    fireEvent.keyDown(input(), { key: "ArrowDown" });

    fireEvent.keyDown(input(), { key: "Escape" });
    await flush(0);

    expect(list()).toBeNull();
    expect(value(viewer)).toBe("Austria");
  });

  it("a click outside closes the list without changing the value", async () => {
    const { viewer } = await open({}, "Austria");
    await openList();

    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    await flush(0);

    expect(list()).toBeNull();
    expect(value(viewer)).toBe("Austria");
  });

  it("typing free text still sets the value", async () => {
    const { viewer } = await open();

    fireEvent.change(input(), { target: { value: "Liechtenstein" } });
    await flush(0);

    expect(value(viewer)).toBe("Liechtenstein");
  });

  it("a locked field cannot be opened and its input stays read-only", async () => {
    await open({ readOnly: true }, "Austria");

    expect(toggle()).toBeDisabled();
    fireEvent.click(toggle());
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    await flush(0);

    expect(list()).toBeNull();
    expect(input()).toHaveAttribute("readonly");
  });

  it("keys typed in the input are no viewer shortcuts: ArrowDown does not move the selected field", async () => {
    const { viewer, w } = await open({}, "Austria");
    act(() => viewer.store.getState().select({ kind: "widget", ids: [w.id] }));
    const rect = () => viewer.doc()!.fields.find((f) => f.id === w.id)!.rect;
    const page = viewer.store.getState().currentPage;
    input().focus();

    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    await flush(0);

    expect(rect()).toEqual(w.rect);
    expect(viewer.store.getState().currentPage).toBe(page);
  });

  it("Escape in the open list does not deselect the field", async () => {
    const { viewer, w } = await open({}, "Austria");
    act(() => viewer.store.getState().select({ kind: "widget", ids: [w.id] }));
    input().focus();
    await openList();

    fireEvent.keyDown(input(), { key: "Escape" });
    await flush(0);

    expect(viewer.store.getState().selection?.ids).toEqual([w.id]);
  });

  it("a click on the toggle keeps the focus in the input: ArrowDown + Enter set the second option", async () => {
    const { viewer } = await open({}, "Austria");

    await clickToggle();
    expect(document.activeElement).toBe(input());
    key("ArrowDown");
    key("Enter");
    await flush(0);

    expect(value(viewer)).toBe("Germany");
    expect(list()).toBeNull();
  });

  it("Escape after a click on the toggle closes the list, not the viewer", async () => {
    const onClose = vi.fn();
    const { viewer } = await open({}, "Austria", onClose);

    await clickToggle();
    key("Escape");
    await flush(0);

    expect(list()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(value(viewer)).toBe("Austria");
  });

  it("focus leaving the field by Tab closes the list", async () => {
    await open({}, "Austria");
    input().focus();
    await openList();
    const outside = screen.getAllByRole("button").find((b) => !b.closest(".nxdv-combo"))!;

    act(() => outside.focus());
    await flush(0);

    expect(list()).toBeNull();
  });

  it("a non-editable combo box stays a <select> without toggle", async () => {
    await open({ editable: false }, "Austria");

    expect(pageEl().querySelector("select")).not.toBeNull();
    expect(within(pageEl()).queryByRole("button", { name: SHOW_OPTIONS })).toBeNull();
  });

  it("design mode shows no toggle", async () => {
    const { viewer } = await open({}, "Austria");

    act(() => viewer.store.setState({ formDesign: true, selection: null }));
    await flush();

    expect(within(pageEl()).queryByRole("button", { name: SHOW_OPTIONS })).toBeNull();
  });
});
