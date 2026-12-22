/**
 * spec-live-check-2 L2-12..L2-15: the comments panel's Filter menu.
 * - L2-12: "Filter" opens a popover with sections "Types" and "Authors", one checkbox per type
 *   label / author present (an empty or missing author is one bucket "Author"), each section headed
 *   by a "Select all" checkbox: mixed while only some are checked, toggles the whole section.
 * - L2-13: exclusion-based (types or authors appearing later are shown), ANDed with All / Open /
 *   Mentions; a reply's author does not count; aria-pressed only while an excluded type or author
 *   is present among the annotations.
 * - L2-14: "No comments match the filter" when the filter hides everything; "No comments yet."
 *   without annotations.
 * - L2-15: survives switching sidebar tabs, reset when another document is opened; the page's
 *   annotations and selection are unaffected.
 *
 * Cards are identified by their comment text (each annotation has a unique one); all cards are
 * expanded so the text is in a textbox. Sections of the popover are found by their heading text.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeAnnotation, makeInk, makeSquare } from "../../../tests/fixtures/factories";
import { makeReply } from "../../../tests/fixtures/modelFactories";
import { addAnnotations, deleteAnnotations } from "../../lib/model/mutations";
import type { Annotation, NoteAnnotation } from "../../lib/model/types";
import { flush, makePdf, renderViewer, type RenderedViewer } from "../../test/renderViewer";

const NONE = "No comments match the filter";

const note = (
  id: string,
  author: string,
  contents: string,
  status: Annotation["status"] = "none",
) =>
  makeAnnotation<NoteAnnotation>({
    type: "note",
    id,
    author,
    contents,
    status,
    icon: "Comment",
    rect: [100, 500, 124, 524],
  });

function annotations(): Annotation[] {
  return [
    note("n1", "Alice", "c1"),
    note("n2", "Bob", "c2"),
    makeSquare({ id: "s1", author: "Alice", contents: "c3", status: "completed" }),
    makeSquare({ id: "s2", author: "", contents: "c4" }),
    makeSquare({ id: "s3", author: undefined as unknown as string, contents: "c5" }),
  ];
}

async function open(list: Annotation[] = annotations()) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(2), name: "doc.pdf" },
    author: "Mia Me",
    authorId: "u-me",
  });
  await seed(viewer, list);
  act(() => viewer.store.getState().openRightTab("comments"));
  await flush();
  expandAll();
  return viewer;
}

async function seed(viewer: RenderedViewer, list: Annotation[]) {
  const pageId = viewer.doc()!.pages[0].id;
  act(() =>
    viewer.store.getState().commit((d) =>
      addAnnotations(
        d,
        list.map((a) => ({ ...a, pageId })),
      ),
    ),
  );
  await flush();
}

const panel = () => {
  const el = document.querySelector<HTMLElement>(".ndv-comments-panel");
  if (!el) throw new Error("Comments panel not rendered");
  return el;
};

function expandAll() {
  fireEvent.click(within(panel()).getByRole("radio", { name: "Expand all" }));
}

/** Comment texts of the listed cards, in list order. */
function listed(): string[] {
  return [...panel().querySelectorAll<HTMLElement>(".ndv-comment-list > li")].map(
    (li) => within(li).getByRole<HTMLTextAreaElement>("textbox", { name: "Add a comment…" }).value,
  );
}

const filterButton = () => within(panel()).getByRole("button", { name: "Filter" });
async function openFilter() {
  fireEvent.click(filterButton());
  await flush(0);
}

/** The popover section with the heading `title`: the nearest ancestor of it holding checkboxes. */
function section(title: "Types" | "Authors"): HTMLElement {
  const other = title === "Types" ? "Authors" : "Types";
  let el: HTMLElement | null = screen.getByText(title, { exact: true });
  while (el && !(within(el).queryAllByRole("checkbox").length > 0)) el = el.parentElement;
  if (!el || within(el).queryByText(other, { exact: true }))
    throw new Error(`No separate "${title}" section`);
  return el;
}
const box = (name: string) => screen.getByRole("checkbox", { name });
const checkboxNames = (title: "Types" | "Authors") =>
  within(section(title))
    .getAllByRole("checkbox")
    .filter((c) => c !== selectAll(title))
    .map((c) => c.getAttribute("aria-label") ?? c.closest("label")?.textContent?.trim() ?? "")
    .sort();
const selectAll = (title: "Types" | "Authors") =>
  within(section(title)).getByRole("checkbox", { name: "Select all" });
const toggleAll = (title: "Types" | "Authors") => fireEvent.click(selectAll(title));
const pick = (name: "All" | "Open" | "Mentions me") =>
  fireEvent.click(within(panel()).getByRole("radio", { name }));

describe("L2-12 filter menu", { timeout: 30000 }, () => {
  it("lists all five annotations before any filtering (guard)", async () => {
    await open();

    expect(listed().sort()).toEqual(["c1", "c2", "c3", "c4", "c5"]);
  });

  it("has a Filter button that opens Types and Authors sections", async () => {
    await open();

    await openFilter();

    expect(section("Types")).toBeInTheDocument();
    expect(section("Authors")).toBeInTheDocument();
  });

  it("lists one checked checkbox per type, deduplicated", async () => {
    await open();

    await openFilter();

    expect(checkboxNames("Types")).toEqual(["Comment", "Rectangle"]);
    for (const c of within(section("Types")).getAllByRole("checkbox")) expect(c).toBeChecked();
  });

  it("lists one checkbox per author; an empty or missing author is the one bucket 'Author'", async () => {
    await open();

    await openFilter();

    expect(checkboxNames("Authors")).toEqual(["Alice", "Author", "Bob"]);
  });

  it("unchecking the 'Author' bucket hides annotations with an empty and a missing author", async () => {
    await open();
    await openFilter();

    fireEvent.click(box("Author"));

    expect(listed().sort()).toEqual(["c1", "c2", "c3"]);
  });

  it("Select all unchecks and checks its whole section", async () => {
    await open();
    await openFilter();

    toggleAll("Types");
    expect(listed()).toEqual([]);
    for (const c of within(section("Types")).getAllByRole("checkbox")) expect(c).not.toBeChecked();
    for (const c of within(section("Authors")).getAllByRole("checkbox")) expect(c).toBeChecked();

    toggleAll("Types");
    expect(listed()).toHaveLength(5);

    toggleAll("Authors");
    expect(listed()).toEqual([]);
    for (const c of within(section("Types")).getAllByRole("checkbox")) expect(c).toBeChecked();

    toggleAll("Authors");
    expect(listed()).toHaveLength(5);
  });

  it("Select all is mixed while only some are checked; checking it checks all", async () => {
    await open();
    await openFilter();
    expect(selectAll("Authors")).toBeChecked();

    fireEvent.click(box("Bob"));
    expect(selectAll("Authors")).toBePartiallyChecked();

    toggleAll("Authors");
    expect(selectAll("Authors")).toBeChecked();
    expect(box("Bob")).toBeChecked();
    expect(listed()).toHaveLength(5);
  });

  it("a reply's author is not an author entry", async () => {
    await open([
      { ...note("n1", "Alice", "c1"), replies: [makeReply({ author: "Carol", contents: "r" })] },
    ]);

    await openFilter();

    expect(checkboxNames("Authors")).toEqual(["Alice"]);
  });
});

describe("L2-13 semantics", { timeout: 30000 }, () => {
  it("unchecking a type hides its annotations", async () => {
    await open();
    await openFilter();

    fireEvent.click(box("Comment"));

    expect(listed().sort()).toEqual(["c3", "c4", "c5"]);
  });

  it("unchecking an author hides that author's annotations", async () => {
    await open();
    await openFilter();

    fireEvent.click(box("Alice"));

    expect(listed().sort()).toEqual(["c2", "c4", "c5"]);
  });

  it("type and author exclusions combine", async () => {
    await open();
    await openFilter();

    fireEvent.click(box("Comment"));
    fireEvent.click(box("Alice"));

    expect(listed().sort()).toEqual(["c4", "c5"]);
  });

  it("combines with Open (AND)", async () => {
    await open();
    await openFilter();
    fireEvent.click(box("Alice"));

    pick("Open");

    // c3 is done and c1 is Alice's: c2 (Bob) and the two author-less open ones stay.
    expect(listed().sort()).toEqual(["c2", "c4", "c5"]);
  });

  it("the thread's own author counts, not its replies", async () => {
    await open([
      { ...note("n1", "Alice", "c1"), replies: [makeReply({ author: "Bob", contents: "r" })] },
      note("n2", "Bob", "c2"),
    ]);
    await openFilter();

    fireEvent.click(box("Bob"));

    expect(listed()).toEqual(["c1"]);
  });

  it("shows a type that appears after unchecking Select all", async () => {
    const viewer = await open();
    await openFilter();
    toggleAll("Types");

    await seed(viewer, [{ ...makeInk({ id: "i1", author: "Alice" }), contents: "ink" }]);

    expect(listed()).toEqual(["ink"]);
    expect(box("Drawing")).toBeChecked();
  });

  it("shows an author that appears after unchecking Select all", async () => {
    const viewer = await open();
    await openFilter();
    toggleAll("Authors");

    await seed(viewer, [note("n9", "Dora", "c9")]);

    expect(listed()).toEqual(["c9"]);
    expect(box("Dora")).toBeChecked();
  });

  it("the Filter button is pressed only while an excluded type or author is present", async () => {
    const viewer = await open();
    expect(filterButton()).not.toHaveAttribute("aria-pressed", "true");

    await openFilter();
    fireEvent.click(box("Bob"));
    expect(filterButton()).toHaveAttribute("aria-pressed", "true");

    // Bob's only annotation is gone: nothing excluded is present any more.
    act(() => viewer.store.getState().commit((d) => deleteAnnotations(d, ["n2"])));
    await flush(0);
    expect(filterButton()).not.toHaveAttribute("aria-pressed", "true");
  });
});

describe("L2-14 empty result", { timeout: 30000 }, () => {
  it("shows 'No comments match the filter' when the filter hides everything", async () => {
    await open();
    await openFilter();

    toggleAll("Types");

    expect(within(panel()).getByText(NONE)).toBeInTheDocument();
    expect(within(panel()).queryByText("No comments yet.")).toBeNull();
  });

  it("shows 'No comments yet.' without annotations", async () => {
    await open([]);

    expect(within(panel()).getByText("No comments yet.")).toBeInTheDocument();
    expect(within(panel()).queryByText(NONE)).toBeNull();
  });
});

describe("L2-15 lifetime and scope", { timeout: 30000 }, () => {
  it("survives switching the sidebar tab", async () => {
    const viewer = await open();
    await openFilter();
    fireEvent.click(box("Comment"));

    act(() => viewer.store.getState().openRightTab("form"));
    await flush(0);
    act(() => viewer.store.getState().openRightTab("comments"));
    await flush(0);
    expandAll();

    expect(listed().sort()).toEqual(["c3", "c4", "c5"]);
    expect(filterButton()).toHaveAttribute("aria-pressed", "true");
  });

  it("is cleared when another document is opened", async () => {
    const viewer = await open();
    await openFilter();
    fireEvent.click(box("Comment"));
    fireEvent.click(box("Alice"));
    const other = await makePdf(2);

    await act(() => viewer.handle.open({ bytes: other, name: "other.pdf" }));
    await flush(50);
    await seed(viewer, annotations());
    act(() => viewer.store.getState().openRightTab("comments"));
    await flush();
    expandAll();

    expect(listed()).toHaveLength(5);
    expect(filterButton()).not.toHaveAttribute("aria-pressed", "true");
  });

  it("does not change the annotations or the selection on the page", async () => {
    const viewer = await open();
    act(() => viewer.store.getState().select({ kind: "annotation", ids: ["n1"] }));
    const before = viewer.doc()!.annotations;

    await openFilter();
    fireEvent.click(box("Alice"));

    expect(viewer.doc()!.annotations).toBe(before);
    expect(viewer.store.getState().selection).toEqual({ kind: "annotation", ids: ["n1"] });
  });
});

describe("Filter popover focus and empty document", { timeout: 30000 }, () => {
  it("closes when the focus leaves it by Tab", async () => {
    await open();
    await openFilter();
    act(() => box("Alice").focus());

    act(() => within(panel()).getByRole("radio", { name: "Expand all" }).focus());
    await flush(0);

    expect(screen.queryByRole("checkbox", { name: "Alice" })).toBeNull();
    expect(filterButton()).toHaveAttribute("aria-expanded", "false");
  });

  it("stays open while the focus moves inside it", async () => {
    await open();
    await openFilter();
    act(() => box("Alice").focus());

    act(() => box("Bob").focus());
    await flush(0);

    expect(box("Alice")).toBeInTheDocument();
  });

  it("the Filter button is disabled without annotations", async () => {
    await open([]);

    expect(filterButton()).toBeDisabled();
  });
});
