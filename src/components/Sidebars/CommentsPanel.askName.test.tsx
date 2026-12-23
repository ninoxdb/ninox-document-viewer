/**
 * Issue #120: the Comments panel asks for a name while there is none (AC1-AC9 of the spec).
 *
 * "Own" items are created through the UI only (tools, paste, reply form, signature field): a store
 * commit does not make an item own. Items of other people come from files (PDF, XFDF).
 * Negative tests save the name on an own item in the same document as positive control.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { buildFormPdf } from "../../../tests/fixtures/e2e/generate";
import { buildTwoUserPdf } from "../../../tests/fixtures/twoUsers";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import type { Annotation } from "../../lib/model/types";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../../lib/storage/settings";
import {
  addCommentViaUi,
  chooseTool,
  fileOf,
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  press,
  renderViewer,
  ribbon,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "../NinoxDocumentViewer/NinoxDocumentViewer";

const LABEL = "Your name (shown on comments)";
const HINT = "You can change this later in Settings.";
const FOREIGN_TEXT = "Imported without a name";

/** One unnamed square of somebody else, as XFDF. */
const foreignXfdf = (name = "foreign-1") =>
  xfdfDocument(
    `<square page="0" rect="400,600,500,700" color="#FF0000" name="${name}" ` +
      `date="D:20260101100000Z" creationdate="D:20260101100000Z">` +
      `<contents>${FOREIGN_TEXT}</contents></square>`,
  );

/** The same as an annotation of a PDF. */
const foreignPdf = () =>
  buildTwoUserPdf([
    { id: "foreign-1", author: "", contents: FOREIGN_TEXT, rect: [400, 600, 500, 700] },
  ]);

const pdfFile = async (name = "doc.pdf") => ({ bytes: await makePdf(1), name });

// ------------------------------------------------------------------ panel and row

const queryPanel = () => screen.queryByRole("complementary", { name: "Comments" });
const panel = () => screen.getByRole("complementary", { name: "Comments" });
const nameField = () => within(panel()).getByRole<HTMLInputElement>("textbox", { name: LABEL });
const queryNameField = () => within(panel()).queryByRole("textbox", { name: LABEL });
const rowButton = (name: "Save" | "Not now") => within(panel()).getByRole("button", { name });

async function showComments(viewer: RenderedViewer) {
  act(() => viewer.store.getState().openRightTab("comments"));
  await flush();
}

/** Opens a document (a blank page by default) with the Comments panel shown, at 100 % zoom. */
async function open(props: NinoxDocumentViewerProps = {}) {
  const viewer = await renderViewer({ file: await pdfFile(), ...props });
  act(() => viewer.store.getState().setZoom(1));
  await showComments(viewer);
  return viewer;
}

async function saveName(name: string) {
  await userEvent.type(nameField(), name);
  await userEvent.click(rowButton("Save"));
  await flush();
}

async function chooseNotNow() {
  await userEvent.click(rowButton("Not now"));
  await flush();
}

async function storageWithAuthor(author: string) {
  const storage = createMemoryStore();
  await storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, author });
  return storage;
}

const storedAuthor = async (storage: KeyValueStore) =>
  ((await storage.get(SETTINGS_KEY)) as { author?: string } | undefined)?.author;

/** Opens Settings from the main menu and returns its name field. */
async function openNameSetting(): Promise<HTMLElement> {
  openMainMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "Settings" }));
  await flush();
  return within(openDialog()).getByRole("textbox", { name: LABEL });
}

/** Changes the name in Settings and closes the dialog. */
async function setNameInSettings(name: string) {
  fireEvent.change(await openNameSetting(), { target: { value: name } });
  fireEvent.click(within(openDialog()).getByRole("button", { name: "Done" }));
  await flush();
}

// ------------------------------------------------------------------ own items, through the UI

const firstPage = () => {
  const page = document.querySelector<HTMLElement>(".ndv-page");
  if (!page) throw new Error("No page rendered");
  return page;
};

/** The annotation added by `action`. */
async function added(viewer: RenderedViewer, action: () => Promise<void>): Promise<Annotation> {
  const before = new Set(viewer.doc()!.annotations.map((a) => a.id));
  await action();
  const fresh = viewer.doc()!.annotations.filter((a) => !before.has(a.id));
  if (fresh.length !== 1) throw new Error(`Expected one new annotation, got ${fresh.length}`);
  return fresh[0];
}

/** Draws with a tool of the Draw tab by dragging from `x, 40` to `x + 60, 90` (client px). */
const draw = (viewer: RenderedViewer, tool: "Rectangle" | "Pen" = "Rectangle", x = 40) =>
  added(viewer, async () => {
    chooseTool("Draw", tool);
    const base = { button: 0, pointerId: 1, detail: 1 };
    fireEvent.pointerDown(firstPage(), { ...base, clientX: x, clientY: 40 });
    fireEvent.pointerMove(firstPage(), { ...base, clientX: x + 60, clientY: 90 });
    fireEvent.pointerUp(firstPage(), { ...base, clientX: x + 60, clientY: 90 });
    await flush();
  });

/** The comment card whose text is `text`. */
function card(text: string): HTMLElement {
  const field = within(panel())
    .getAllByRole<HTMLTextAreaElement>("textbox", { name: "Add a comment…" })
    .find((el) => el.value === text);
  const item = field?.closest("li");
  if (!item) throw new Error(`No comment card with the text "${text}"`);
  return item;
}

async function selectCard(text: string) {
  fireEvent.click(card(text));
  await flush();
}

async function reply(text: string, contents: string) {
  await selectCard(text);
  await userEvent.type(
    within(card(text)).getByRole("textbox", { name: "Reply" }),
    `${contents}{Enter}`,
  );
  await flush();
}

const ribbonButton = (name: string) => within(ribbon()).getByRole("button", { name });

async function clickRibbon(name: "Undo" | "Redo") {
  fireEvent.click(ribbonButton(name));
  await flush();
}

/** Makes the next file picker return `bytes`. */
const pickNext = (viewer: RenderedViewer, bytes: Uint8Array, name: string) =>
  viewer.platform.pickFiles.mockResolvedValueOnce([fileOf(bytes, name)]);

async function importXfdfViaUi(viewer: RenderedViewer, xfdf: string) {
  pickNext(viewer, new TextEncoder().encode(xfdf), "comments.xfdf");
  chooseTool("Annotate", "Import annotations (XFDF)");
  await flush(50);
}

// ------------------------------------------------------------------ reading the document

function byId(viewer: RenderedViewer, id: string): Annotation {
  const found = viewer.doc()!.annotations.find((a) => a.id === id);
  if (!found) throw new Error(`No annotation ${id}`);
  return found;
}
const authorOf = (viewer: RenderedViewer, id: string) => byId(viewer, id).author;
const authors = (viewer: RenderedViewer) => viewer.doc()!.annotations.map((a) => a.author);

/** Draws an own rectangle, saves the name and checks that the rectangle got it. */
async function saveNameWithOwnControl(viewer: RenderedViewer) {
  const own = await draw(viewer);
  await saveName("Anna Berg");
  expect(authorOf(viewer, own.id)).toBe("Anna Berg");
}

describe("Comments panel asks for a name (#120)", { timeout: 30000 }, () => {
  describe("row shown (AC1)", () => {
    it("AC1: shows the row above the toolbar before the first comment", async () => {
      const viewer = await open();

      expect(viewer.doc()!.annotations).toHaveLength(0);
      const filter = within(panel()).getByRole("radiogroup", { name: "Comments" });
      expect(
        nameField().compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("AC1: a stored name of spaces counts as no name", async () => {
      await open({ storage: await storageWithAuthor("   ") });

      expect(nameField()).toBeVisible();
    });

    it("AC1: opening the panel leaves the focus on the Comments tab", async () => {
      const viewer = await open();
      act(() => viewer.store.getState().openRightTab("style"));
      await flush();
      const tab = screen.getByRole("tab", { name: "Comments" });

      await userEvent.click(tab);
      await flush();

      expect(nameField()).toBeVisible();
      expect(tab).toHaveFocus();
    });

    it("AC1: a new comment can be written right away while the row is shown", async () => {
      const viewer = await open();

      const note = await added(viewer, addCommentViaUi);
      await userEvent.keyboard("Looks good");
      await userEvent.tab();

      expect(nameField()).toHaveValue("");
      expect(byId(viewer, note.id).contents).toBe("Looks good");
    });
  });

  describe("row content (AC2)", () => {
    it("AC2: the name field takes 100 characters and offers the browser's name", async () => {
      await open();

      expect(nameField()).toHaveAttribute("maxlength", "100");
      expect(nameField()).toHaveAttribute("autocomplete", "name");
    });

    it("AC2: shows the hint, Save as the submit button and Not now as a plain button", async () => {
      await open();

      const form = nameField().closest("form")!;
      expect(within(form).getByText(HINT)).toBeVisible();
      expect(within(form).getByRole("button", { name: "Save" })).toHaveAttribute("type", "submit");
      expect(within(form).getByRole("button", { name: "Not now" })).toHaveAttribute(
        "type",
        "button",
      );
    });

    it("AC2: Save is disabled until the name has more than spaces", async () => {
      await open();

      expect(rowButton("Save")).toBeDisabled();
      await userEvent.type(nameField(), "   ");
      expect(rowButton("Save")).toBeDisabled();
      await userEvent.type(nameField(), "Anna");
      expect(rowButton("Save")).toBeEnabled();
    });

    it("AC2: Enter with only spaces keeps the row and stores no name", async () => {
      const viewer = await open();

      await userEvent.type(nameField(), "   {Enter}");
      await flush();

      expect(nameField()).toBeVisible();
      expect((await draw(viewer)).author).toBe("");
    });

    it("AC2: Enter submits the name", async () => {
      const viewer = await open();

      await userEvent.type(nameField(), "Anna Berg{Enter}");
      await flush();

      expect(queryNameField()).toBeNull();
      expect((await draw(viewer)).author).toBe("Anna Berg");
    });

    it("AC2: typing in the name field triggers no viewer shortcut", async () => {
      const viewer = await open();
      await draw(viewer);
      const before = viewer.doc();

      // ? = shortcuts dialog, Backspace and arrows = selected annotation, h = Pan.
      await userEvent.type(nameField(), "?x{Backspace}{ArrowLeft}h");
      await flush();

      expect(nameField()).toHaveValue("h?");
      expect(document.querySelector("dialog[open]")).toBeNull();
      expect(viewer.doc()).toBe(before);
      expect(ribbonButton("Select")).toHaveAttribute("aria-pressed", "true");
      // Control: outside the field the same key does switch the tool.
      act(() => nameField().blur());
      press("h");
      await flush();
      expect(ribbonButton("Select")).toHaveAttribute("aria-pressed", "false");
    });

    it("AC2: Ctrl+S and Cmd+S in the name field save the document, not the browser page", async () => {
      const onSave = vi.fn();
      const viewer = await open({ onSave });
      await draw(viewer);
      nameField().focus();

      // fireEvent returns false when the browser's own action is prevented.
      expect(fireEvent.keyDown(nameField(), { key: "s", ctrlKey: true })).toBe(false);
      await flush(50);
      expect(onSave).toHaveBeenCalledTimes(1);

      await draw(viewer, "Rectangle", 200);
      expect(fireEvent.keyDown(nameField(), { key: "s", metaKey: true })).toBe(false);
      await flush(50);
      expect(onSave).toHaveBeenCalledTimes(2);
    });

    it("AC2: Enter in the name field submits it and leaves a half-drawn polygon unfinished", async () => {
      const viewer = await open();
      chooseTool("Draw", "Polygon");
      for (const [clientX, clientY] of [
        [40, 40],
        [120, 40],
        [120, 120],
      ]) {
        const at = { button: 0, pointerId: 1, detail: 1, clientX, clientY };
        fireEvent.pointerDown(firstPage(), at);
        fireEvent.pointerUp(firstPage(), at);
      }
      await flush();

      await userEvent.type(nameField(), "Anna Berg{Enter}");
      await flush();

      expect(queryNameField()).toBeNull();
      expect(viewer.doc()!.annotations).toHaveLength(0);
      // Control: the draft is still there, Enter outside the field finishes it.
      press("Enter");
      await flush();
      expect(viewer.doc()!.annotations).toMatchObject([
        { type: "polygon", author: "Anna Berg", vertices: { length: 3 } },
      ]);
    });
  });

  describe("Save (AC3)", () => {
    it("AC3: hides the row and stores the trimmed name", async () => {
      const storage = createMemoryStore();
      await open({ storage });

      await saveName("  Anna Berg  ");

      expect(queryNameField()).toBeNull();
      await waitFor(async () => expect(await storedAuthor(storage)).toBe("Anna Berg"));
    });

    it("AC3: Settings shows the saved name", async () => {
      await open();

      await saveName("Anna Berg");

      expect(await openNameSetting()).toHaveValue("Anna Berg");
    });

    it("AC3: a later annotation carries the name", async () => {
      const viewer = await open();

      await saveName("Anna Berg");

      expect((await draw(viewer)).author).toBe("Anna Berg");
    });

    it("AC3: a later reply carries the name", async () => {
      const viewer = await open({ xfdf: foreignXfdf() });

      await saveName("Anna Berg");
      await reply(FOREIGN_TEXT, "Agreed");

      expect(byId(viewer, "foreign-1").replies).toMatchObject([
        { author: "Anna Berg", contents: "Agreed" },
      ]);
    });
  });

  describe("earlier own items (AC4)", () => {
    it("AC4: names my reply and my rectangle, not the imported note, and changes nothing else", async () => {
      const viewer = await open({ xfdf: foreignXfdf() });
      await reply(FOREIGN_TEXT, "My reply");
      const q = await draw(viewer);
      const n = byId(viewer, "foreign-1");
      expect([n.author, n.replies[0].author, q.author]).toEqual(["", "", ""]);

      await saveName("Anna");

      expect(byId(viewer, n.id)).toEqual({ ...n, replies: [{ ...n.replies[0], author: "Anna" }] });
      expect(byId(viewer, q.id)).toEqual({ ...q, author: "Anna" });
    });

    it("AC4: keeps modifiedAt of my rectangle and of the note I replied to", async () => {
      const viewer = await open({ xfdf: foreignXfdf() });
      await reply(FOREIGN_TEXT, "My reply");
      const q = await draw(viewer);
      const n = byId(viewer, "foreign-1");

      await saveName("Anna");

      expect(authorOf(viewer, q.id)).toBe("Anna");
      expect(byId(viewer, n.id).replies[0].author).toBe("Anna");
      expect(byId(viewer, q.id).modifiedAt).toBe(q.modifiedAt);
      expect(byId(viewer, n.id).modifiedAt).toBe(n.modifiedAt);
    });

    it.each(["Rectangle", "Pen"] as const)(
      "AC4 source tool: names what I drew with %s",
      async (tool) => {
        const viewer = await open();
        const own = await draw(viewer, tool);
        expect(own.author).toBe("");

        await saveName("Anna Berg");

        expect(authorOf(viewer, own.id)).toBe("Anna Berg");
      },
    );

    it("AC4 source tool: names the comment I placed", async () => {
      const viewer = await open();
      const own = await added(viewer, addCommentViaUi);
      expect(own.author).toBe("");

      await saveName("Anna Berg");

      expect(authorOf(viewer, own.id)).toBe("Anna Berg");
    });

    it("AC4 source paste: names my pasted copy, not the imported original", async () => {
      const viewer = await open({ xfdf: foreignXfdf() });
      await selectCard(FOREIGN_TEXT);
      press("c", { ctrlKey: true });
      const copy = await added(viewer, async () => {
        press("v", { ctrlKey: true });
        await flush();
      });
      expect(copy.author).toBe("");

      await saveName("Anna Berg");

      expect(authorOf(viewer, copy.id)).toBe("Anna Berg");
      expect(authorOf(viewer, "foreign-1")).toBe("");
    });

    it("AC4 source reply: names my reply, not the imported comment", async () => {
      const viewer = await open({ xfdf: foreignXfdf() });
      await reply(FOREIGN_TEXT, "My reply");

      await saveName("Anna Berg");

      expect(byId(viewer, "foreign-1")).toMatchObject({
        author: "",
        replies: [{ author: "Anna Berg", contents: "My reply" }],
      });
    });

    it("AC4 source signature (AC7): names my signature in a form field", async () => {
      const viewer = await open({ file: { bytes: await buildFormPdf(), name: "form.pdf" } });
      const signature = await added(viewer, signField);

      await saveName("Anna Berg");

      expect(authorOf(viewer, signature.id)).toBe("Anna Berg");
    });

    it("AC4: names an own item whose author is only spaces", async () => {
      const viewer = await open({ storage: await storageWithAuthor("  ") });
      const own = await draw(viewer);

      await saveName("Anna Berg");

      expect(authorOf(viewer, own.id)).toBe("Anna Berg");
    });

    it("AC4 import: leaves an unnamed annotation of the opened PDF unnamed", async () => {
      const viewer = await open({ file: { bytes: await foreignPdf(), name: "doc.pdf" } });

      await saveNameWithOwnControl(viewer);

      expect(authorOf(viewer, "foreign-1")).toBe("");
    });

    it("AC4 import: leaves an unnamed annotation of the host's xfdf unnamed", async () => {
      const viewer = await open({ xfdf: foreignXfdf() });

      await saveNameWithOwnControl(viewer);

      expect(authorOf(viewer, "foreign-1")).toBe("");
    });

    it("AC4 import: leaves an unnamed annotation of an XFDF file I import unnamed", async () => {
      const viewer = await open();
      await importXfdfViaUi(viewer, foreignXfdf());

      await saveNameWithOwnControl(viewer);

      expect(authorOf(viewer, "foreign-1")).toBe("");
    });

    it("AC4 import: leaves an unnamed annotation of inserted PDF pages unnamed", async () => {
      // Without a host file: a host document blocks page changes.
      const viewer = await renderViewer();
      pickNext(viewer, await makePdf(1), "doc.pdf");
      press("o", { ctrlKey: true });
      await waitFor(() => expect(viewer.doc()?.pages).toHaveLength(1), { timeout: 8000 });
      act(() => viewer.store.getState().setZoom(1));
      await showComments(viewer);
      pickNext(viewer, await foreignPdf(), "more.pdf");
      chooseTool("Insert", "Insert pages from file");
      await waitFor(() => expect(viewer.doc()!.pages).toHaveLength(2), { timeout: 8000 });
      const [inserted] = viewer.doc()!.annotations;
      expect(inserted.contents).toBe(FOREIGN_TEXT);

      await saveNameWithOwnControl(viewer);

      expect(authorOf(viewer, inserted.id)).toBe("");
    });

    it("AC4: an own item stays own when I reopen the document and import my export", async () => {
      const viewer = await open();
      const own = await draw(viewer);
      const xfdf = viewer.handle.exportXfdf();
      await viewer.rerender({ file: await pdfFile("again.pdf") });
      await waitFor(() => expect(viewer.doc()!.annotations).toHaveLength(0));
      await importXfdfViaUi(viewer, xfdf);
      expect(authorOf(viewer, own.id)).toBe("");

      await saveName("Anna Berg");

      expect(authorOf(viewer, own.id)).toBe("Anna Berg");
    });

    it("AC4: names a locked own item and keeps it locked", async () => {
      const viewer = await open();
      const own = await draw(viewer);
      act(() => viewer.store.getState().openRightTab("style"));
      await flush();
      fireEvent.click(
        within(screen.getByRole("complementary", { name: "Properties" })).getByRole("button", {
          name: "Lock",
        }),
      );
      await showComments(viewer);
      expect(byId(viewer, own.id).locked).toBe(true);

      await saveName("Anna Berg");

      expect(byId(viewer, own.id)).toMatchObject({ author: "Anna Berg", locked: true });
    });

    it("AC4: an own item with another name keeps it", async () => {
      const viewer = await open({ storage: await storageWithAuthor("Earlier Name") });
      const named = await draw(viewer);
      await setNameInSettings("");
      const unnamed = await draw(viewer, "Rectangle", 200);

      await saveName("Anna Berg");

      expect(authorOf(viewer, named.id)).toBe("Earlier Name");
      expect(authorOf(viewer, unnamed.id)).toBe("Anna Berg");
    });

    it("AC4 history: undo after Save removes the last drawn item and keeps the others named", async () => {
      const viewer = await open();
      const first = await draw(viewer);
      const second = await draw(viewer, "Rectangle", 200);
      const last = await draw(viewer, "Rectangle", 360);
      await saveName("Anna Berg");
      expect(authorOf(viewer, last.id)).toBe("Anna Berg");

      await clickRibbon("Undo");

      expect(viewer.doc()!.annotations.map((a) => [a.id, a.author])).toEqual([
        [first.id, "Anna Berg"],
        [second.id, "Anna Berg"],
      ]);
      await clickRibbon("Undo");
      expect(viewer.doc()!.annotations.map((a) => [a.id, a.author])).toEqual([
        [first.id, "Anna Berg"],
      ]);
    });

    it("AC4 history: an own item undone before Save has the name after redo", async () => {
      const viewer = await open();
      const own = await draw(viewer);
      await clickRibbon("Undo");
      expect(viewer.doc()!.annotations).toHaveLength(0);
      await saveName("Anna Berg");

      await clickRibbon("Redo");

      expect(viewer.doc()!.annotations.map((a) => [a.id, a.author])).toEqual([
        [own.id, "Anna Berg"],
      ]);
    });

    it("AC4 history: the Undo button of a delete toast stays and works after Save", async () => {
      const viewer = await open();
      const first = await draw(viewer);
      const second = await draw(viewer, "Rectangle", 200);
      press("Delete");
      await flush();
      const toastUndo = () => document.querySelector<HTMLElement>(".ndv-toast-undo");
      expect(viewer.doc()!.annotations.map((a) => a.id)).toEqual([first.id]);
      expect(toastUndo()).not.toBeNull();

      await saveName("Anna Berg");

      expect(toastUndo()).not.toBeNull();
      fireEvent.click(toastUndo()!);
      await flush();
      expect(viewer.doc()!.annotations.map((a) => [a.id, a.author])).toEqual([
        [first.id, "Anna Berg"],
        [second.id, "Anna Berg"],
      ]);
    });

    it("AC4 unsaved state: Save without own unnamed items leaves the document untouched", async () => {
      const viewer = await open({ xfdf: foreignXfdf() });
      const before = viewer.doc();

      await saveName("Anna Berg");

      expect(queryNameField()).toBeNull();
      expect(viewer.doc()).toBe(before);
      expect(viewer.handle.isChangedSinceOpen()).toBe(false);
    });

    it("AC4 unsaved state: undoing back to the opened document after Save gives the same document", async () => {
      const viewer = await open();
      const opened = viewer.doc();
      await draw(viewer);
      await saveName("Anna Berg");
      expect(authors(viewer)).toEqual(["Anna Berg"]);

      await clickRibbon("Undo");

      expect(viewer.doc()).toBe(opened);
      expect(viewer.handle.isChangedSinceOpen()).toBe(false);
    });

    it("AC4 unsaved state: naming an item of a saved document marks it unsaved", async () => {
      const viewer = await open();
      await draw(viewer);
      act(() => viewer.handle.markSaved());
      expect(viewer.handle.isChangedSinceOpen()).toBe(false);

      await saveName("Anna Berg");

      expect(viewer.handle.isChangedSinceOpen()).toBe(true);
    });
  });

  describe("Not now (AC5)", () => {
    it("AC5: hides the row, also after switching to Properties and back", async () => {
      const viewer = await open();

      await chooseNotNow();
      expect(queryNameField()).toBeNull();
      act(() => viewer.store.getState().openRightTab("style"));
      await flush();
      expect(queryPanel()).toBeNull();
      await showComments(viewer);

      expect(queryNameField()).toBeNull();
    });

    it("AC5: holds after closing and reopening the sidebar", async () => {
      const viewer = await open();

      await chooseNotNow();
      fireEvent.click(within(panel()).getByRole("button", { name: "Close" }));
      await flush();
      expect(queryPanel()).toBeNull();
      await showComments(viewer);

      expect(queryNameField()).toBeNull();
    });

    it("AC5: holds after another document is opened", async () => {
      const viewer = await open();

      await chooseNotNow();
      const before = viewer.doc();
      await viewer.rerender({ file: await pdfFile("other.pdf") });
      await waitFor(() => expect(viewer.doc()?.name).toBe("other.pdf"), { timeout: 8000 });
      await flush();
      expect(viewer.doc()).not.toBe(before);

      expect(queryNameField()).toBeNull();
    });

    it("AC5: is stored, so the next viewer on the same storage does not ask again", async () => {
      const storage = createMemoryStore();
      await open({ storage });
      await chooseNotNow();
      expect(queryNameField()).toBeNull();
      cleanup();
      await flush();

      await open({ storage });
      expect(queryPanel()).not.toBeNull();
      expect(queryNameField()).toBeNull();

      // Settings still takes a name.
      await setNameInSettings("Anna Berg");
      await waitFor(async () => expect(await storedAuthor(storage)).toBe("Anna Berg"));
    });

    it("AC5: commenting still works and stores an empty author", async () => {
      const viewer = await open();

      await chooseNotNow();
      const note = await added(viewer, addCommentViaUi);
      await userEvent.keyboard("Still possible");
      await userEvent.tab();

      expect(byId(viewer, note.id)).toMatchObject({ author: "", contents: "Still possible" });
    });
  });

  describe("host name and read-only (AC6)", () => {
    it("AC6: never shows the row while the host sets the author", async () => {
      const props = { file: await pdfFile(), storage: await storageWithAuthor("") };
      const viewer = await open(props);
      expect(nameField()).toBeVisible();

      await viewer.rerender({ ...props, author: "Host User" });

      expect(queryNameField()).toBeNull();
    });

    it("AC6: a host name of spaces also keeps the row away", async () => {
      const props = { file: await pdfFile(), storage: await storageWithAuthor("") };
      const viewer = await open({ ...props, author: "  " });
      expect(queryNameField()).toBeNull();

      await viewer.rerender({ ...props, author: "" });

      // Control: the stored name is blank, only the host's name kept the row away.
      expect(nameField()).toBeVisible();
    });

    it("AC6: never shows the row in a read-only viewer", async () => {
      const props = { file: await pdfFile(), storage: await storageWithAuthor("") };
      const viewer = await open({ ...props, readOnly: true });
      expect(queryNameField()).toBeNull();

      await viewer.rerender({ ...props, readOnly: false });

      // Control: only read-only kept it away.
      expect(nameField()).toBeVisible();
    });
  });

  it("AC7: a signature in a form field without a name stores an empty author", async () => {
    const viewer = await open({ file: { bytes: await buildFormPdf(), name: "form.pdf" } });

    const signature = await added(viewer, signField);

    expect(signature).toMatchObject({ type: "stamp", isSignature: true, author: "" });
  });

  describe("remembered (AC8)", () => {
    it("AC8: a new viewer on the same storage shows no row and uses the name", async () => {
      const storage = createMemoryStore();
      await open({ storage });
      await saveName("Anna Berg");
      cleanup();
      await flush();

      const viewer = await open({ storage });

      expect(queryNameField()).toBeNull();
      expect((await draw(viewer)).author).toBe("Anna Berg");
    });

    it("AC8: clearing the name in Settings brings the row back", async () => {
      await open({ storage: await storageWithAuthor("Anna Berg") });
      expect(queryNameField()).toBeNull();

      await setNameInSettings("");

      expect(nameField()).toHaveValue("");
    });

    it("AC8: clearing the name in Settings does not undo Not now", async () => {
      await open();
      await chooseNotNow();

      await setNameInSettings("Anna Berg");
      await setNameInSettings("");

      expect(queryNameField()).toBeNull();
    });
  });

  describe("accessibility (AC9)", () => {
    it("AC9: the hint describes the name field", async () => {
      await open();

      expect(nameField()).toHaveAccessibleDescription(HINT);
    });

    it.each([
      ["Save", () => saveName("Anna Berg")],
      ["Not now", chooseNotNow],
    ] as const)("AC9: %s moves the focus to the Comments panel", async (_button, leave) => {
      await open();

      await leave();

      const group = within(panel()).getByRole("group", { name: "Comments" });
      expect(group).toHaveFocus();
      expect(group).toHaveAttribute("tabindex", "-1");
      expect(group).toContainElement(within(panel()).getByRole("radiogroup", { name: "Comments" }));
    });
  });
});

/** Clicks the empty signature field of {@link buildFormPdf} and signs it with a drawn signature. */
async function signField() {
  fireEvent.click(screen.getByText(/Click to sign/));
  await flush();
  const pad = within(openDialog()).getByLabelText("Sign here");
  fireEvent.pointerDown(pad, { pointerId: 1, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(pad, { pointerId: 1, clientX: 90, clientY: 30 });
  fireEvent.pointerUp(pad, { pointerId: 1, clientX: 90, clientY: 30 });
  fireEvent.click(within(openDialog()).getByRole("button", { name: "Use" }));
  await flush(50);
}
