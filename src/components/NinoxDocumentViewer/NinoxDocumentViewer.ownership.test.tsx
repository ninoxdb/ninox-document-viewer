/**
 * spec-edit-flatten-upload EF1-EF4: every user who may write the document moves, restyles, edits,
 * locks and deletes ANY annotation, whoever wrote it; only the Locked flag and read-only block.
 * "Clear all comments" still touches only the viewer's own comments. AC9 (earlier spec): the
 * author is asked before editing an own comment that has replies.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildTwoUserPdf,
  TWO_USER_TEXTS,
  USER_LIST,
  USERS,
} from "../../../tests/fixtures/twoUsers";
import { updateAnnotation } from "../../lib/model/mutations";
import {
  commentCard,
  commentText,
  editWarning,
  expandAll,
  isReadOnly,
  renderAsAnna,
  textOf,
} from "../../test/comments";
import {
  chooseTool,
  flush,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const contentsOf = (viewer: RenderedViewer, id: string) =>
  viewer.doc()!.annotations.find((a) => a.id === id)?.contents;

const annotation = (viewer: RenderedViewer, id: string) =>
  viewer.doc()!.annotations.find((a) => a.id === id);

/** Anna's comment without replies; Ben is the viewer in these tests. */
const ANNAS = "own-square";
const ANNAS_TEXT = TWO_USER_TEXTS.own;

/** Opens the two-user document as Ben (`u-ben`) with the comments panel shown in "Expand all". */
async function renderAsBen(props: NinoxDocumentViewerProps = {}) {
  const viewer = await renderViewer({
    file: { bytes: await buildTwoUserPdf(), name: "review.pdf" },
    author: USERS.ben.name,
    authorId: USERS.ben.id,
    users: USER_LIST,
    ...props,
  });
  viewer.store.getState().openRightTab("comments");
  await flush();
  await expandAll();
  return viewer;
}

function lock(viewer: RenderedViewer, id: string) {
  viewer.store
    .getState()
    .commit((d) =>
      updateAnnotation(d, id, (x) => ({ ...x, locked: true }), new Date().toISOString()),
    );
}

async function selectInProperties(viewer: RenderedViewer, id: string) {
  viewer.store.getState().select({ kind: "annotation", ids: [id] });
  viewer.store.getState().openRightTab("style");
  await flush();
  return screen.getByRole("complementary", { name: "Properties" });
}

/** The button is missing or disabled. */
function expectUnavailable(button: HTMLElement | null) {
  if (button) expect(button).toBeDisabled();
}

describe("NinoxDocumentViewer shared annotation editing (EF1-EF4)", { timeout: 30000 }, () => {
  afterEach(() => vi.restoreAllMocks());

  describe("in the comments panel, Ben on Anna's comment", () => {
    it("edits the comment text; the author stays Anna and modifiedAt changes (EF1, EF3)", async () => {
      const viewer = await renderAsBen();
      const before = annotation(viewer, ANNAS)!;
      const box = commentText(commentCard(ANNAS_TEXT));
      expect(isReadOnly(box)).toBe(false);

      fireEvent.change(box, { target: { value: "Edited by Ben" } });
      fireEvent.blur(box);
      await flush();

      const after = annotation(viewer, ANNAS)!;
      expect(after.contents).toBe("Edited by Ben");
      expect(after.author).toBe(USERS.anna.name);
      expect(after.authorId).toBe(USERS.anna.id);
      expect(after.modifiedAt).not.toBe(before.modifiedAt);
      expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    });

    it("deletes Anna's comment with the card's Delete button", async () => {
      const viewer = await renderAsBen();
      const button = within(commentCard(ANNAS_TEXT)).getByRole("button", { name: "Delete" });
      expect(button).toBeEnabled();

      fireEvent.click(button);
      await flush();

      expect(annotation(viewer, ANNAS)).toBeUndefined();
    });

    it("edits the text of Anna's comment that has a reply", async () => {
      await renderAsBen();

      expect(isReadOnly(commentText(commentCard(TWO_USER_TEXTS.answered)))).toBe(false);
    });

    it("edits an annotation with the same name but another author id", async () => {
      await renderAsAnna({}, [
        {
          id: "namesake",
          author: USERS.anna.name,
          authorId: "u-namesake",
          contents: "Same name, other user",
          rect: [60, 640, 200, 740],
        },
      ]);

      expect(isReadOnly(commentText(commentCard("Same name, other user")))).toBe(false);
    });

    it("lets Ben reply to Anna's comment and mark it as done", async () => {
      const viewer = await renderAsBen();
      viewer.store.getState().select({ kind: "annotation", ids: [ANNAS] });
      await flush();
      const card = commentCard(ANNAS_TEXT);

      fireEvent.change(within(card).getByRole("textbox", { name: "Reply" }), {
        target: { value: "Reply from Ben" },
      });
      fireEvent.click(within(card).getByRole("button", { name: "Reply" }));
      fireEvent.click(within(card).getByRole("button", { name: "Mark as done" }));
      await flush();

      const anna = annotation(viewer, ANNAS)!;
      expect(anna.replies.map((r) => r.contents)).toEqual(["Reply from Ben"]);
      expect(anna.status).toBe("completed");
    });

    it("makes the text read-only and disables Delete when Anna's comment is locked", async () => {
      const viewer = await renderAsBen();
      lock(viewer, ANNAS);
      await flush();
      const card = commentCard(ANNAS_TEXT);

      // CommentsPanel:134 becomes `readOnly || a.locked`.
      expect(isReadOnly(commentText(card))).toBe(true);
      expect(within(card).getByRole("button", { name: "Delete" })).toBeDisabled();
    });
  });

  it("makes a locked comment's text read-only even for its author (CommentsPanel: readOnly || locked)", async () => {
    const viewer = await renderAsAnna();
    lock(viewer, ANNAS);
    await flush();

    expect(isReadOnly(commentText(commentCard(ANNAS_TEXT)))).toBe(true);
  });

  describe("on the page, Ben on Anna's annotation", () => {
    it.each(["Delete", "Backspace"])("deletes it with %s", async (key) => {
      const viewer = await renderAsBen();
      viewer.store.getState().select({ kind: "annotation", ids: [ANNAS] });

      press(key);
      await flush();

      expect(annotation(viewer, ANNAS)).toBeUndefined();
    });

    it("moves it with the arrow keys", async () => {
      const viewer = await renderAsBen();
      viewer.store.getState().select({ kind: "annotation", ids: [ANNAS] });
      const rect = annotation(viewer, ANNAS)!.rect;

      press("ArrowLeft");
      await flush();

      expect(annotation(viewer, ANNAS)!.rect).not.toEqual(rect);
      expect(annotation(viewer, ANNAS)!.author).toBe(USERS.anna.name);
    });

    it("offers an enabled Delete in the selection toolbar", async () => {
      const viewer = await renderAsBen();
      viewer.store.getState().select({ kind: "annotation", ids: [ANNAS] });
      await flush();

      const quickBar = screen.getByRole("toolbar", { name: "Properties" });

      expect(within(quickBar).getByRole("button", { name: "Delete" })).toBeEnabled();
    });

    it("ignores Delete and arrow keys when the annotation is locked", async () => {
      const viewer = await renderAsBen();
      lock(viewer, ANNAS);
      viewer.store.getState().select({ kind: "annotation", ids: [ANNAS] });
      await flush();
      const rect = annotation(viewer, ANNAS)!.rect;

      press("Delete");
      press("ArrowLeft");
      await flush();

      expect(annotation(viewer, ANNAS)?.rect).toEqual(rect);
    });
  });

  describe("in the Properties panel, Ben on Anna's annotation", () => {
    it("restyles it; the author stays Anna", async () => {
      const viewer = await renderAsBen();
      const panel = await selectInProperties(viewer, ANNAS);

      const opacity = within(panel).getByLabelText("Opacity");
      fireEvent.change(opacity, { target: { value: "50" } });
      await flush();

      expect(annotation(viewer, ANNAS)!.opacity).toBe(0.5);
      expect(annotation(viewer, ANNAS)!.author).toBe(USERS.anna.name);
    });

    it("locks and unlocks it (EF1b)", async () => {
      const viewer = await renderAsBen();
      const panel = await selectInProperties(viewer, ANNAS);

      fireEvent.click(within(panel).getByRole("button", { name: "Lock" }));
      await flush();
      expect(annotation(viewer, ANNAS)!.locked).toBe(true);

      fireEvent.click(
        within(screen.getByRole("complementary", { name: "Properties" })).getByRole("button", {
          name: "Unlock",
        }),
      );
      await flush();
      expect(annotation(viewer, ANNAS)!.locked).toBe(false);
    });

    it("deletes it", async () => {
      const viewer = await renderAsBen();
      const panel = await selectInProperties(viewer, ANNAS);

      fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
      await flush();

      expect(annotation(viewer, ANNAS)).toBeUndefined();
    });

    it("offers no style controls and no Delete while it is locked", async () => {
      const viewer = await renderAsBen();
      lock(viewer, ANNAS);
      const panel = await selectInProperties(viewer, ANNAS);

      expectUnavailable(within(panel).queryByLabelText("Opacity"));
      expectUnavailable(within(panel).queryByRole("button", { name: "Delete" }));
    });
  });

  describe("read-only (EF2)", () => {
    it("blocks Ben from editing, deleting, moving and locking Anna's annotation", async () => {
      const viewer = await renderAsBen({ readOnly: true });
      const card = commentCard(ANNAS_TEXT);
      expect(isReadOnly(commentText(card))).toBe(true);
      expectUnavailable(within(card).queryByRole("button", { name: "Delete" }));

      viewer.store.getState().select({ kind: "annotation", ids: [ANNAS] });
      const before = viewer.doc();
      press("Delete");
      press("ArrowLeft");
      await flush();
      expect(viewer.doc()).toBe(before);

      viewer.store.getState().openRightTab("style");
      await flush();
      expectUnavailable(screen.queryByRole("button", { name: "Lock" }));
    });
  });

  it("clears only the viewer's own comments with Clear all comments (EF4)", async () => {
    const viewer = await renderAsBen();

    // MF5: the viewer's own dialog, not window.confirm (blocked or unstyled in the app web views).
    const confirm = vi.spyOn(window, "confirm");
    chooseTool("Annotate", "Clear all comments");
    await flush();
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Delete all comments and replies? Markups stay.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await flush();
    expect(contentsOf(viewer, "other-square")).not.toBe("");

    chooseTool("Annotate", "Clear all comments");
    await flush();
    const clear = within(screen.getByRole("dialog")).getByRole("button", {
      name: "Clear all comments",
    });
    // #90: a document-wide delete is confirmed with a destructive-styled button.
    expect(clear.classList).toContain("ndv-button-danger");
    fireEvent.click(clear);
    await flush();

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(contentsOf(viewer, "other-square")).toBe("");
    expect(contentsOf(viewer, "near-miss-square")).toBe("");
    expect(contentsOf(viewer, ANNAS)).toBe(ANNAS_TEXT);
    expect(contentsOf(viewer, "answered-square")).toBe(TWO_USER_TEXTS.answered);
  });
});

describe("NinoxDocumentViewer answered-comment edit warning", { timeout: 30000 }, () => {
  it("asks before the first edit of an own comment with replies; Cancel keeps the text", async () => {
    const viewer = await renderAsAnna();
    const box = commentText(commentCard(TWO_USER_TEXTS.answered));

    fireEvent.change(box, { target: { value: `${TWO_USER_TEXTS.answered}!` } });
    const dialog = editWarning();
    expect(dialog).toBeDefined();
    fireEvent.click(within(dialog!).getByRole("button", { name: "Cancel" }));
    fireEvent.blur(box);
    await flush();

    expect(editWarning()).toBeUndefined();
    expect(textOf(box)).toBe(TWO_USER_TEXTS.answered);
    expect(contentsOf(viewer, "answered-square")).toBe(TWO_USER_TEXTS.answered);
  });

  it("lets the edit proceed after Edit anyway and does not ask again for that comment", async () => {
    const viewer = await renderAsAnna();
    const box = commentText(commentCard(TWO_USER_TEXTS.answered));
    fireEvent.change(box, { target: { value: `${TWO_USER_TEXTS.answered}!` } });
    fireEvent.click(within(editWarning()!).getByRole("button", { name: "Edit anyway" }));
    await flush();
    // The change that opened the warning is applied, not dropped.
    expect(textOf(box)).toBe(`${TWO_USER_TEXTS.answered}!`);

    fireEvent.change(box, { target: { value: "Rewritten after the answer" } });
    fireEvent.blur(box);
    await flush();
    fireEvent.change(box, { target: { value: "Rewritten twice" } });

    expect(editWarning()).toBeUndefined();
    expect(contentsOf(viewer, "answered-square")).toBe("Rewritten after the answer");
  });

  it("never asks for an own comment without replies", async () => {
    await renderAsAnna();
    const box = commentText(commentCard(TWO_USER_TEXTS.own));

    fireEvent.change(box, { target: { value: "Changed without asking" } });

    expect(editWarning()).toBeUndefined();
    expect(textOf(box)).toBe("Changed without asking");
  });
});
