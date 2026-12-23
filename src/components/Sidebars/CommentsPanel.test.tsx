/**
 * spec-comments-panel CP1-CP3: the comments panel shows each annotation's type, collapses cards to
 * one header line, and offers the panel mode "Collapse all / Expand all / Auto".
 * - CP1: type label before the author, per annotation kind, in the user's language.
 * - CP2 (with C1, C2): the toggle is a chevron `<button aria-expanded>` in the header; a click on
 *   the header text selects the card; a collapsed card shows type, author, page, reply count and
 *   the start of the marked text, nothing editable; an empty card collapses when it is left
 *   (focus anywhere in the card but the chevron keeps it); typed text is committed first and
 *   keeps the card open.
 * - CP3: Auto by default and on every mount, not stored; precedence selection > manual toggle >
 *   mode; choosing a mode (also the active one) clears manual toggles.
 *
 * Cards are found by their author (unique per annotation). "Selecting on the page" uses the
 * store's selection, which is what a click on the page sets.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { makeAnnotation, makeInk, makeSquare } from "../../../tests/fixtures/factories";
import { makeLine, makePoly, makeTextMarkup } from "../../../tests/fixtures/annotationFactories";
import { makeReply } from "../../../tests/fixtures/modelFactories";
import { addAnnotations } from "../../lib/model/mutations";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { SETTINGS_KEY } from "../../lib/storage/settings";
import type {
  Annotation,
  CaretAnnotation,
  FreeTextAnnotation,
  NoteAnnotation,
  StampAnnotation,
} from "../../lib/model/types";
import { flush, makePdf, renderViewer, type RenderedViewer } from "../../test/renderViewer";

const ME = { author: "Mia Me", authorId: "u-me" };
const COMMENT_TEXT = "Add a comment…";

async function open(props: Parameters<typeof renderViewer>[0] = {}) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(2), name: "doc.pdf" },
    ...ME,
    ...props,
  });
  viewer.store.getState().openRightTab("comments");
  await flush();
  return viewer;
}

/** Opens the viewer with `annotations` on page 1 and the comments panel shown. */
async function openWith(annotations: Annotation[], props: Parameters<typeof renderViewer>[0] = {}) {
  const viewer = await open(props);
  const pageId = viewer.doc()!.pages[0].id;
  act(() =>
    viewer.store.getState().commit((d) =>
      addAnnotations(
        d,
        annotations.map((a) => ({ ...a, pageId })),
      ),
    ),
  );
  await flush();
  return viewer;
}

const panel = () => {
  const el = document.querySelector<HTMLElement>(".ndv-comments-panel");
  if (!el) throw new Error("Comments panel not rendered");
  return el;
};

/** The comment card (top-level list item of the panel) of the annotation by `author`. */
function card(author: string): HTMLElement {
  const matches = [...panel().querySelectorAll<HTMLElement>("li")]
    .filter((li) => li.parentElement?.closest("li") === null)
    .filter((li) => li.textContent?.includes(author));
  if (matches.length !== 1)
    throw new Error(`Expected one comment card by "${author}", found ${matches.length}`);
  return matches[0];
}

/** The card's expand toggle (C1): the one button with `aria-expanded`, the chevron. */
function toggle(cardEl: HTMLElement): HTMLElement {
  const buttons = within(cardEl)
    .queryAllByRole("button")
    .filter((b) => b.hasAttribute("aria-expanded"));
  if (buttons.length !== 1)
    throw new Error(`Expected one chevron button with aria-expanded, found ${buttons.length}`);
  return buttons[0];
}

const expanded = (author: string) => toggle(card(author)).getAttribute("aria-expanded") === "true";
const textField = (author: string) =>
  within(card(author)).queryByRole("textbox", { name: COMMENT_TEXT });

/** Text before the author in the card: the type label (trailing separators dropped). */
function labelOf(author: string): string {
  const text = card(author).textContent ?? "";
  const at = text.indexOf(author);
  return text
    .slice(0, Math.max(0, at))
    .replace(/[\s·•|:–—,]+$/u, "")
    .trim();
}

/** Picks a panel mode; works for a segmented control and for a menu behind a button. */
async function chooseMode(name: "Collapse all" | "Expand all" | "Auto") {
  const exact = new RegExp(`^${name}$`);
  const find = () =>
    (["radio", "tab", "button", "menuitemradio", "menuitem", "option"] as const)
      .flatMap((role) => within(panel()).queryAllByRole(role, { name: exact }))
      .concat(screen.queryAllByRole("menuitemradio", { name: exact }))
      .concat(screen.queryAllByRole("menuitem", { name: exact }))[0];
  let target = find();
  if (!target) {
    const opener = within(panel())
      .queryAllByRole("button")
      .find((b) => b.hasAttribute("aria-haspopup") && !b.hasAttribute("aria-expanded"));
    if (opener) fireEvent.click(opener);
    target = find();
  }
  if (!target) throw new Error(`No panel mode "${name}"`);
  fireEvent.click(target);
  await flush();
}

function select(viewer: RenderedViewer, ...ids: string[]) {
  act(() => viewer.store.getState().select(ids.length ? { kind: "annotation", ids } : null));
}
const selectedIds = (viewer: RenderedViewer) => viewer.store.getState().selection?.ids ?? [];
const contentsOf = (viewer: RenderedViewer, id: string) =>
  viewer.doc()!.annotations.find((a) => a.id === id)?.contents;

const note = (
  id: string,
  author: string,
  contents = "",
  rect: NoteAnnotation["rect"] = [100, 500, 124, 524],
) =>
  makeAnnotation<NoteAnnotation>({
    type: "note",
    id,
    author,
    contents,
    icon: "Comment",
    rect,
  });

const caret = (id: string, author: string, replaced: boolean) =>
  makeAnnotation<CaretAnnotation>({
    type: "caret",
    id,
    author,
    rect: [300, 300, 320, 320],
    symbol: "None",
    rd: [0, 0, 0, 0],
    ...(replaced ? { replaced: { quadPoints: [200, 320, 300, 320, 200, 300, 300, 300] } } : {}),
  });

const freetext = (id: string, author: string, callout: boolean) =>
  makeAnnotation<FreeTextAnnotation>({
    type: "freetext",
    id,
    author,
    rect: [100, 200, 250, 240],
    text: "Box text",
    font: { family: "Helvetica", size: 12, bold: false, italic: false },
    textColor: "#000000",
    align: "left",
    fillColor: null,
    borderWidth: 1,
    ...(callout
      ? {
          callout: {
            tip: { x: 60, y: 150 },
            end: { x: 100, y: 220 },
            lineEnd: "OpenArrow",
            rd: [0, 0, 0, 0],
          },
        }
      : {}),
  });

const INK_APPEARANCE: StampAnnotation["appearance"] = {
  kind: "ink",
  strokes: [
    [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  ],
  color: "#000000",
  strokeWidth: 1,
  aspectRatio: 1,
};
const IMAGE_APPEARANCE: StampAnnotation["appearance"] = {
  kind: "image",
  dataUrl:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
};
const stamp = (
  id: string,
  author: string,
  overrides: Partial<StampAnnotation> = {},
): StampAnnotation =>
  makeAnnotation<StampAnnotation>({
    type: "stamp",
    id,
    author,
    rect: [400, 300, 450, 340],
    isSignature: false,
    rotation: 0,
    subject: "",
    appearance: { kind: "text", label: "APPROVED", color: "#22C55E" },
    ...overrides,
  });

describe("CommentsPanel", { timeout: 30000 }, () => {
  describe("type label (CP1)", () => {
    /** Author → expected English label; every annotation is empty, so its card is collapsed. */
    const KINDS: Array<[string, Annotation]> = [
      ["Highlight", makeTextMarkup({ id: "k-hl", author: "A01 Hl", type: "highlight", text: "x" })],
      ["Underline", makeTextMarkup({ id: "k-ul", author: "A02 Ul", type: "underline", text: "x" })],
      [
        "Strike-out",
        makeTextMarkup({ id: "k-so", author: "A03 So", type: "strikeout", text: "x" }),
      ],
      ["Squiggly", makeTextMarkup({ id: "k-sq", author: "A04 Sq", type: "squiggly", text: "x" })],
      ["Drawing", makeInk({ id: "k-ink", author: "A05 Ink" })],
      ["Line", makeLine({ id: "k-line", author: "A06 Line" })],
      ["Arrow", makeLine({ id: "k-arr-end", author: "A07 ArrEnd", lineEnd: "OpenArrow" })],
      ["Arrow", makeLine({ id: "k-arr-start", author: "A08 ArrStart", lineStart: "ClosedArrow" })],
      ["Rectangle", makeSquare({ id: "k-sqr", author: "A09 Sqr" })],
      ["Ellipse", makeSquare({ id: "k-circ", author: "A10 Circ", type: "circle" })],
      ["Polygon", makePoly({ id: "k-pgon", author: "A11 Pgon", type: "polygon" })],
      ["Polyline", makePoly({ id: "k-pline", author: "A12 Pline" })],
      ["Text", freetext("k-ft", "A13 Ft", false)],
      ["Callout", freetext("k-co", "A14 Co", true)],
      ["Comment", note("k-note", "A15 Note")],
      ["Insert text", caret("k-ins", "A16 Ins", false)],
      ["Replace text", caret("k-rep", "A17 Rep", true)],
      ["Stamp", stamp("k-stamp", "A18 Stamp", { subject: "Approved" })],
      ["Signature", stamp("k-sig", "A19 Sig", { isSignature: true, appearance: INK_APPEARANCE })],
      ["Check", stamp("k-check", "A20 Check", { subject: "Check", appearance: INK_APPEARANCE })],
      ["Cross", stamp("k-cross", "A21 Cross", { subject: "Cross", appearance: INK_APPEARANCE })],
      ["Image", stamp("k-img", "A22 Img", { appearance: IMAGE_APPEARANCE })],
      [
        "Signature",
        stamp("k-img-sig", "A23 ImgSig", { isSignature: true, appearance: IMAGE_APPEARANCE }),
      ],
      ["Stamp", stamp("k-other", "A24 Other", { subject: "Checked", appearance: INK_APPEARANCE })],
    ];

    it("shows the type before the author for every annotation kind", async () => {
      await openWith(KINDS.map(([, a]) => a));

      const labels = Object.fromEntries(KINDS.map(([, a]) => [a.author, labelOf(a.author)]));

      expect(labels).toEqual(Object.fromEntries(KINDS.map(([label, a]) => [a.author, label])));
    });

    it("shows the labels in German", async () => {
      await openWith(
        [
          makeTextMarkup({ id: "de-hl", author: "B01 Hl", text: "x" }),
          caret("de-rep", "B02 Rep", true),
        ],
        { locale: "de" },
      );

      expect(labelOf("B01 Hl")).toBe("Hervorheben");
      expect(labelOf("B02 Rep")).toBe("Text ersetzen");
    });
  });

  describe("collapsed and expanded cards (CP2)", () => {
    const MARKED = "The quick brown fox jumps over the lazy dog and keeps on running far away";

    it("shows a collapsed card as one header line with an Expand chevron, type, author, page, replies and a short quote", async () => {
      await openWith([
        makeTextMarkup({
          id: "hl",
          author: "Hugo Highlight",
          text: MARKED,
          replies: [makeReply({ id: "r1" }), makeReply({ id: "r2" })],
        }),
      ]);
      await chooseMode("Collapse all");
      const cardEl = card("Hugo Highlight");
      const header = toggle(cardEl);
      const text = cardEl.textContent ?? "";

      expect(header.tagName).toBe("BUTTON");
      expect(header).toHaveAttribute("aria-expanded", "false");
      // C1: the toggle is the chevron, not the header text.
      expect(header).toHaveAccessibleName("Expand");
      expect(text).toContain("Hugo Highlight");
      expect(text).toContain("Highlight");
      expect(text).toContain("Page 1");
      expect(text).toContain("2 replies");
      expect(text).toContain(MARKED.slice(0, 30));
      expect(text).not.toContain(MARKED);
      expect(text).toMatch(/…|\.\.\./);
    });

    it("shows nothing editable and no Done or Delete button while collapsed", async () => {
      await openWith([note("n", "Nora Note")]);
      const cardEl = card("Nora Note");

      expect(toggle(cardEl)).toHaveAttribute("aria-expanded", "false");
      expect(within(cardEl).queryByRole("button", { name: "Mark as done" })).toBeNull();
      expect(within(cardEl).queryByRole("button", { name: "Delete" })).toBeNull();
      expect(within(cardEl).queryByRole("textbox")).toBeNull();
      expect(
        toggle(cardEl).querySelectorAll("button, input, textarea, select, a[href], [tabindex]"),
      ).toHaveLength(0);
    });

    it("expands and selects a collapsed card on a chevron click", async () => {
      const viewer = await openWith([note("n", "Nora Note")]);

      fireEvent.click(toggle(card("Nora Note")));
      await flush();

      expect(expanded("Nora Note")).toBe(true);
      expect(selectedIds(viewer)).toEqual(["n"]);
      expect(textField("Nora Note")).not.toBeNull();
    });

    it("does not move focus to the chevron on mousedown (a card held open by focus would collapse first)", async () => {
      await openWith([note("n", "Nora Note")]);

      expect(fireEvent.mouseDown(toggle(card("Nora Note")))).toBe(false);
    });

    it.each([
      ["Enter", "{Enter}"],
      ["Space", " "],
    ])("expands and selects a collapsed card with %s on the chevron", async (_name, key) => {
      const viewer = await openWith([note("n", "Nora Note")]);
      const header = toggle(card("Nora Note"));
      header.focus();

      await userEvent.keyboard(key);
      await flush();

      expect(expanded("Nora Note")).toBe(true);
      expect(selectedIds(viewer)).toEqual(["n"]);
    });

    it("selects and expands a collapsed card on a click on its author (C1)", async () => {
      const viewer = await openWith([note("n", "Nora Note")]);

      fireEvent.click(within(card("Nora Note")).getByText("Nora Note"));
      await flush();

      expect(selectedIds(viewer)).toEqual(["n"]);
      expect(expanded("Nora Note")).toBe(true);
    });

    it("selects an expanded card on a click on its author and keeps it expanded (C1)", async () => {
      const viewer = await openWith([note("n", "Nora Note", "Some text")]);
      expect(expanded("Nora Note")).toBe(true);

      fireEvent.click(within(card("Nora Note")).getByText("Nora Note"));
      await flush();

      expect(selectedIds(viewer)).toEqual(["n"]);
      expect(expanded("Nora Note")).toBe(true);
      expect(toggle(card("Nora Note"))).toHaveAccessibleName("Collapse");
    });

    it("keeps an empty card open while Mark as done has the focus, so the focus is not lost (C2)", async () => {
      const viewer = await openWith([note("n", "Nora Note")]);
      select(viewer, "n");
      await flush();
      const done = within(card("Nora Note")).getByRole("button", { name: "Mark as done" });
      act(() => done.focus());

      select(viewer);
      await flush();

      expect(expanded("Nora Note")).toBe(true);
      expect(document.activeElement).toBe(done);

      act(() => toggle(card("Nora Note")).focus());
      await flush();
      expect(expanded("Nora Note")).toBe(false);
      expect(document.activeElement).toBe(toggle(card("Nora Note")));
    });

    it("expands the card of an annotation selected on the page", async () => {
      const viewer = await openWith([makeSquare({ id: "sq", author: "Sam Square" })]);
      expect(expanded("Sam Square")).toBe(false);

      select(viewer, "sq");
      await flush();

      expect(expanded("Sam Square")).toBe(true);
    });

    it("collapses an empty note when the focus leaves it without typing", async () => {
      const viewer = await openWith([note("n", "Nora Note")]);
      fireEvent.click(toggle(card("Nora Note")));
      await flush();
      const field = textField("Nora Note")!;
      act(() => field.focus());

      act(() => field.blur());
      select(viewer);
      await flush();

      expect(expanded("Nora Note")).toBe(false);
    });

    it("collapses an empty note when another annotation is selected", async () => {
      const viewer = await openWith([
        note("n", "Nora Note"),
        note("o", "Otto Other", "", [300, 500, 324, 524]),
      ]);
      fireEvent.click(toggle(card("Nora Note")));
      await flush();

      select(viewer, "o");
      await flush();

      expect(expanded("Nora Note")).toBe(false);
      expect(expanded("Otto Other")).toBe(true);
    });

    it("keeps a note expanded and stores the text when the user typed and then left", async () => {
      const viewer = await openWith([
        note("n", "Nora Note"),
        note("o", "Otto Other", "", [300, 500, 324, 524]),
      ]);
      fireEvent.click(toggle(card("Nora Note")));
      await flush();
      const field = textField("Nora Note")!;
      act(() => field.focus());
      fireEvent.change(field, { target: { value: "Typed text" } });

      act(() => field.blur());
      select(viewer, "o");
      await flush();

      expect(expanded("Nora Note")).toBe(true);
      expect(contentsOf(viewer, "n")).toBe("Typed text");
    });

    it("does not collapse a note with an uncommitted draft when another annotation is selected", async () => {
      const viewer = await openWith([
        note("n", "Nora Note"),
        note("o", "Otto Other", "", [300, 500, 324, 524]),
      ]);
      fireEvent.click(toggle(card("Nora Note")));
      await flush();
      const field = textField("Nora Note")!;
      act(() => field.focus());
      fireEvent.change(field, { target: { value: "Still typing" } });

      select(viewer, "o");
      await flush();

      expect(expanded("Nora Note")).toBe(true);
      act(() => textField("Nora Note")!.blur());
      await flush();
      expect(contentsOf(viewer, "n")).toBe("Still typing");
    });

    it("does not toggle on Enter in the text field; the body is not inside the header button", async () => {
      const viewer = await openWith([note("n", "Nora Note", "Some text")]);
      select(viewer, "n");
      await flush();
      const cardEl = card("Nora Note");
      const field = textField("Nora Note")!;

      fireEvent.keyDown(field, { key: "Enter" });
      fireEvent.keyDown(field, { key: " " });
      await flush();

      expect(expanded("Nora Note")).toBe(true);
      expect(toggle(cardEl).contains(field)).toBe(false);
      expect(toggle(cardEl).contains(within(cardEl).getByRole("textbox", { name: "Reply" }))).toBe(
        false,
      );
    });
  });

  describe("panel mode Collapse all / Expand all / Auto (CP3)", () => {
    const THREE = () => [
      note("t", "Tess Text", "Has text", [100, 600, 124, 624]),
      note("e", "Erik Empty", "", [100, 500, 124, 524]),
      makeSquare({ id: "r", author: "Rita Reply", replies: [makeReply({ id: "rr" })] }),
    ];

    it("starts in Auto: cards with text or replies expanded, empty ones collapsed", async () => {
      await openWith(THREE());

      expect(expanded("Tess Text")).toBe(true);
      expect(expanded("Rita Reply")).toBe(true);
      expect(expanded("Erik Empty")).toBe(false);
      expect(textField("Tess Text")).not.toBeNull();
      expect(textField("Erik Empty")).toBeNull();
    });

    it("Collapse all collapses every card but the selected one; Expand all expands all", async () => {
      const viewer = await openWith(THREE());
      select(viewer, "e");
      await flush();

      await chooseMode("Collapse all");

      expect(expanded("Tess Text")).toBe(false);
      expect(expanded("Rita Reply")).toBe(false);
      expect(expanded("Erik Empty")).toBe(true);

      select(viewer);
      await chooseMode("Expand all");

      expect(expanded("Tess Text")).toBe(true);
      expect(expanded("Rita Reply")).toBe(true);
      expect(expanded("Erik Empty")).toBe(true);
    });

    it("keeps an empty card expanded after leaving it in Expand all", async () => {
      const viewer = await openWith(THREE());
      await chooseMode("Expand all");
      select(viewer, "e");
      await flush();

      select(viewer, "t");
      await flush();

      expect(expanded("Erik Empty")).toBe(true);
    });

    it("does not collapse the selected card from its header", async () => {
      const viewer = await openWith(THREE());
      select(viewer, "t");
      await flush();
      const header = toggle(card("Tess Text"));

      expect(header).toHaveAttribute("aria-expanded", "true");
      expect(header).toHaveAttribute("aria-disabled", "true");

      fireEvent.click(header);
      await flush();

      expect(expanded("Tess Text")).toBe(true);
      expect(selectedIds(viewer)).toEqual(["t"]);
    });

    it("keeps a manual toggle until a mode is chosen; re-choosing the active mode clears it", async () => {
      const viewer = await openWith(THREE());

      fireEvent.click(toggle(card("Tess Text")));
      await flush();
      expect(expanded("Tess Text")).toBe(false);

      // Another selection re-renders the panel; the manual collapse holds over Auto.
      select(viewer, "r");
      await flush();
      expect(expanded("Tess Text")).toBe(false);

      select(viewer);
      await chooseMode("Auto");

      expect(expanded("Tess Text")).toBe(true);
    });

    it("clears manual toggles when another mode is chosen, also the active one", async () => {
      await openWith(THREE());
      fireEvent.click(toggle(card("Tess Text")));
      await flush();
      expect(expanded("Tess Text")).toBe(false);

      await chooseMode("Expand all");
      expect(expanded("Tess Text")).toBe(true);

      fireEvent.click(toggle(card("Rita Reply")));
      await flush();
      expect(expanded("Rita Reply")).toBe(false);

      await chooseMode("Expand all");
      expect(expanded("Rita Reply")).toBe(true);
    });

    it("does not store the mode: settings stay unchanged and a remount starts in Auto", async () => {
      const storage: KeyValueStore = createMemoryStore();
      const first = await openWith(THREE(), { storage });
      await flush(300);
      const storedBefore = await storage.get(SETTINGS_KEY);
      const settingsBefore = structuredClone(first.store.getState().settings);

      await chooseMode("Collapse all");
      await flush(300);

      expect(first.store.getState().settings).toEqual(settingsBefore);
      expect(await storage.get(SETTINGS_KEY)).toEqual(storedBefore);

      first.unmount();
      await openWith(THREE(), { storage });

      expect(expanded("Tess Text")).toBe(true);
      expect(expanded("Erik Empty")).toBe(false);
    });

    it("labels the mode group Cards and explains Auto in its tooltip (#100)", async () => {
      await openWith(THREE());

      const group = within(panel()).getByRole("radiogroup", { name: "Cards" });
      expect(within(panel()).getByText("Cards")).toBeVisible();
      expect(within(group).getByRole("radio", { name: "Auto" })).toHaveAttribute(
        "data-tooltip",
        "Expand cards with text or replies, collapse empty ones",
      );
    });
  });

  describe("app shortcuts in a comment's text fields", () => {
    const typing = async (props: Parameters<typeof renderViewer>[0] = {}) => {
      const viewer = await openWith([note("n", "Nora Note")], props);
      select(viewer, "n");
      await flush();
      const field = textField("Nora Note")!;
      act(() => field.focus());
      fireEvent.change(field, { target: { value: "Typed text" } });
      return { viewer, field };
    };

    it("Ctrl+S saves with the text typed so far and keeps the focus", async () => {
      let saved: string | undefined;
      const onSave = vi.fn(async () => void (saved = contentsOf(viewer, "n")));
      const { viewer, field } = await typing({ onSave });

      fireEvent.keyDown(field, { key: "s", ctrlKey: true });
      await flush();

      expect(onSave).toHaveBeenCalledOnce();
      expect(saved).toBe("Typed text");
      expect(document.activeElement).toBe(field);
    });

    it.each([
      ["s", "export"],
      ["p", "print"],
    ])("without a host save, Ctrl+%s opens %s with the typed text stored", async (key, dialog) => {
      const { viewer, field } = await typing();

      fireEvent.keyDown(field, { key, ctrlKey: true });

      expect(viewer.store.getState().dialog).toBe(dialog);
      expect(contentsOf(viewer, "n")).toBe("Typed text");
    });

    it("Ctrl+S in the reply field saves without sending the reply", async () => {
      const onSave = vi.fn(async () => undefined);
      const { viewer } = await typing({ onSave });
      const reply = within(card("Nora Note")).getByRole("textbox", { name: "Reply" });
      act(() => reply.focus());
      fireEvent.change(reply, { target: { value: "Unsent" } });

      fireEvent.keyDown(reply, { key: "s", ctrlKey: true });
      await flush();

      expect(onSave).toHaveBeenCalledOnce();
      expect(viewer.doc()!.annotations.find((a) => a.id === "n")!.replies).toEqual([]);
      expect(reply).toHaveValue("Unsent");
    });

    it("keeps the other viewer shortcuts to the field", async () => {
      const { viewer, field } = await typing();

      fireEvent.keyDown(field, { key: "Delete" });
      fireEvent.keyDown(field, { key: "z", ctrlKey: true });
      fireEvent.keyDown(field, { key: "Escape" });

      expect(viewer.doc()!.annotations).toHaveLength(1);
      expect(viewer.store.getState().selection).not.toBeNull();
      expect(field).toHaveValue("Typed text");
    });
  });
});
