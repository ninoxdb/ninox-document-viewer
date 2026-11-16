/**
 * spec-live-check-2 L2-8..L2-11: search box and type filter above the field list of the Forms
 * panel.
 * - L2-8: "Search fields" matches a widget's name, tooltip or text, case-insensitive and trimmed;
 *   a check box also matches its caption's text; the caption label stays a list entry.
 * - L2-9: "Filter" opens a popover with one checkbox per widget type present (all checked), "Select
 *   all" / "Deselect all"; exclusion-based; ANDed with the search; aria-pressed only while an
 *   excluded type is present.
 * - L2-10: "No matching fields" when nothing is left; "no fields at all" is unchanged.
 * - L2-11: query and filter survive selecting a field and switching sidebar tabs, reset when
 *   another document is opened; the widgets on the page are not changed.
 *
 * Entries are found by the field name at the start of each list item's button; a caption label is
 * named "Label 1" by the designer.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeWidget } from "../../../tests/fixtures/factories";
import { createWidget } from "../../lib/annotations/create";
import { addWithCaption } from "../../lib/model/formDesign";
import { addWidget, deleteWidgets } from "../../lib/model/mutations";
import type { FormWidget } from "../../lib/model/types";
import { flush, makePdf, renderViewer, type RenderedViewer } from "../../test/renderViewer";

const SEARCH = "Search fields";
const NO_MATCH = "No matching fields";

const panel = () => screen.getByRole("complementary", { name: "Form" });
const searchBox = () => within(panel()).getByRole("textbox", { name: SEARCH });
const filterButton = () => within(panel()).getByRole("button", { name: "Filter" });

/** Field names of the list entries, in list order. */
function entries(): string[] {
  return within(panel())
    .queryAllByRole("listitem")
    .map((li) => li.querySelector("button")!.childNodes[0].textContent ?? "");
}

async function seedFields(viewer: RenderedViewer) {
  const pageId = viewer.doc()!.pages[0].id;
  const text = makeWidget({
    pageId,
    name: "applicant_name",
    type: "text",
    tooltip: "Your full name",
  });
  const city = makeWidget({ pageId, name: "city", type: "text", tooltip: "" });
  const agree = {
    ...createWidget(pageId, "checkbox", [100, 500, 112, 512], "accept_terms"),
    fontSize: 10,
  };
  const combo = makeWidget({
    pageId,
    name: "Country",
    type: "combobox",
    options: ["A", "B"],
    rect: [100, 400, 200, 420],
  });
  const heading = {
    ...createWidget(pageId, "label", [100, 300, 200, 316], "Heading"),
    text: "Personal details",
  } as FormWidget;
  act(() =>
    viewer.store.getState().commit((d) => {
      let next = addWidget(addWidget(d, text), city);
      next = addWithCaption(next, agree, "Newsletter please");
      return addWidget(addWidget(next, combo), heading);
    }),
  );
  await flush(50);
  return { text, city, agree, combo, heading };
}

async function open(file?: Uint8Array) {
  const viewer = await renderViewer({
    file: { bytes: file ?? (await makePdf(2)), name: "doc.pdf" },
    author: "Me",
    // Field edits are structural changes and only allowed with structural save (D-6).
    ...({ structuralSave: true } as object),
  });
  const fields = await seedFields(viewer);
  act(() => viewer.store.getState().openRightTab("form"));
  await flush();
  return { viewer, ...fields };
}

function search(text: string) {
  fireEvent.change(searchBox(), { target: { value: text } });
}

const typeBox = (name: string) => screen.getByRole("checkbox", { name });
async function openFilter() {
  fireEvent.click(filterButton());
  await flush(0);
}
const ALL = ["applicant_name", "city", "accept_terms", "Label 1", "Country", "Heading"];

describe("L2-8 search", { timeout: 30000 }, () => {
  it("has a search box above the list and shows everything for an empty query", async () => {
    await open();

    expect(entries().sort()).toEqual([...ALL].sort());
    const list = within(panel()).getAllByRole("listitem")[0].closest("ul")!;
    expect(
      searchBox().compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("matches the name, case-insensitive", async () => {
    await open();

    search("APPLICANT_Name");

    expect(entries()).toEqual(["applicant_name"]);
  });

  it("trims the query", async () => {
    await open();

    search("   city  ");

    expect(entries()).toEqual(["city"]);
  });

  it("matches the tooltip", async () => {
    await open();

    search("full");

    expect(entries()).toEqual(["applicant_name"]);
  });

  it("matches the text of a label widget", async () => {
    await open();

    search("personal");

    expect(entries()).toEqual(["Heading"]);
  });

  it("a caption's text lists the box and the caption entry", async () => {
    await open();

    search("newsletter");

    expect(entries().sort()).toEqual(["Label 1", "accept_terms"]);
  });

  it("clearing the query shows all entries again", async () => {
    await open();
    search("city");

    search("");

    expect(entries()).toHaveLength(ALL.length);
  });
});

describe("L2-9 type filter", { timeout: 30000 }, () => {
  it("offers one checked checkbox per type present", async () => {
    await open();

    await openFilter();

    const names = ["Text field", "Check box", "Combo box", "Label"];
    for (const name of names) expect(typeBox(name)).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Radio button" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "List box" })).toBeNull();
  });

  it("unchecking a type hides its entries", async () => {
    await open();
    await openFilter();

    fireEvent.click(typeBox("Text field"));

    expect(entries().sort()).toEqual(["Country", "Heading", "Label 1", "accept_terms"]);
  });

  it("Deselect all hides everything and shows the empty message, Select all restores", async () => {
    await open();
    await openFilter();

    fireEvent.click(screen.getByRole("button", { name: "Deselect all" }));
    expect(entries()).toEqual([]);
    expect(within(panel()).getByText(NO_MATCH)).toBeInTheDocument();
    for (const name of ["Text field", "Check box", "Combo box", "Label"])
      expect(typeBox(name)).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(entries()).toHaveLength(ALL.length);
    expect(within(panel()).queryByText(NO_MATCH)).toBeNull();
  });

  it("combines with the search (AND)", async () => {
    await open();
    await openFilter();
    fireEvent.click(typeBox("Text field"));

    search("a");

    // Of the remaining entries, only these contain an "a" in name, tooltip or text.
    expect(entries().sort()).toEqual(["Heading", "Label 1", "accept_terms"]);
  });

  it("shows a type that appears after Deselect all", async () => {
    const { viewer } = await open();
    await openFilter();
    fireEvent.click(screen.getByRole("button", { name: "Deselect all" }));

    const pageId = viewer.doc()!.pages[0].id;
    const radio = createWidget(pageId, "radio", [10, 10, 22, 22], "Group", "One");
    act(() => viewer.store.getState().commit((d) => addWidget(d, radio)));
    await flush(0);

    expect(entries()).toEqual(["Group"]);
    expect(typeBox("Radio button")).toBeChecked();
  });

  it("aria-pressed is true only while an excluded type is present", async () => {
    const { viewer, combo } = await open();
    expect(filterButton()).not.toHaveAttribute("aria-pressed", "true");

    await openFilter();
    fireEvent.click(typeBox("Combo box"));
    expect(filterButton()).toHaveAttribute("aria-pressed", "true");

    // The excluded type is gone from the document: nothing excluded is present any more.
    act(() => viewer.store.getState().commit((d) => deleteWidgets(d, [combo.id])));
    await flush(0);
    expect(filterButton()).not.toHaveAttribute("aria-pressed", "true");
  });
});

describe("L2-10 empty result", { timeout: 30000 }, () => {
  it("shows the message when the search matches nothing", async () => {
    await open();

    search("zzz-nothing");

    expect(entries()).toEqual([]);
    expect(within(panel()).getByText(NO_MATCH)).toBeInTheDocument();
  });

  it("keeps the 'no form fields' message for a document without fields", async () => {
    const viewer = await renderViewer({
      file: { bytes: await makePdf(1), name: "empty.pdf" },
      author: "Me",
    });
    act(() => viewer.store.getState().openRightTab("form"));
    await flush();

    expect(within(panel()).getByText(/No form fields/)).toBeInTheDocument();
    expect(within(panel()).queryByText(NO_MATCH)).toBeNull();
  });
});

describe("L2-11 lifetime", { timeout: 30000 }, () => {
  it("query and type filter survive selecting a field and deselecting it again", async () => {
    const { viewer, city } = await open();
    search("city");
    await openFilter();
    fireEvent.click(typeBox("Combo box"));
    fireEvent.keyDown(document.body, { key: "Escape" });

    act(() => viewer.store.getState().select({ kind: "widget", ids: [city.id] }));
    await flush(0);
    act(() => viewer.store.getState().select(null));
    await flush(0);

    expect(searchBox()).toHaveValue("city");
    expect(entries()).toEqual(["city"]);
    expect(filterButton()).toHaveAttribute("aria-pressed", "true");
  });

  it("query and type filter survive switching the sidebar tab", async () => {
    const { viewer } = await open();
    search("Country");

    act(() => viewer.store.getState().openRightTab("comments"));
    await flush(0);
    act(() => viewer.store.getState().openRightTab("form"));
    await flush(0);

    expect(searchBox()).toHaveValue("Country");
    expect(entries()).toEqual(["Country"]);
  });

  it("are cleared when another document is opened", async () => {
    const { viewer } = await open();
    search("city");
    await openFilter();
    fireEvent.click(typeBox("Text field"));
    fireEvent.keyDown(document.body, { key: "Escape" });

    const other = await makePdf(2);
    await act(() => viewer.handle.open({ bytes: other, name: "other.pdf" }));
    await flush(50);
    await seedFields(viewer);
    act(() => viewer.store.getState().openRightTab("form"));
    await flush();

    expect(searchBox()).toHaveValue("");
    expect(entries()).toHaveLength(ALL.length);
    expect(filterButton()).not.toHaveAttribute("aria-pressed", "true");
  });

  it("does not change the widgets of the document", async () => {
    const { viewer } = await open();
    const before = viewer.doc()!.fields;

    search("city");
    await openFilter();
    fireEvent.click(typeBox("Text field"));

    expect(viewer.doc()!.fields).toBe(before);
  });
});
