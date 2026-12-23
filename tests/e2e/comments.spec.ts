import { ANNOTATION_TEXTS } from "../fixtures/e2e/generate";
import {
  buildTwoUserPdf,
  centerOf,
  DEFAULT_ANNOTATIONS,
  TWO_USER_TEXTS,
  USER_LIST,
  USERS,
} from "../fixtures/twoUsers";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { viewerUrl } from "./support/host";
import { storedSettings } from "./support/storage";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

test.describe("comments", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.annotated, 1);
    await viewer.expectAnnotationCount(5);
  });

  test("shows existing comments and replies from the PDF", async ({ viewer }) => {
    const note = viewer.commentCard(ANNOTATION_TEXTS.reply);
    await expect(note.getByRole("textbox", { name: "Add a comment…" })).toHaveValue(
      ANNOTATION_TEXTS.note,
    );
    await expect(note.getByText("Synthetic Reviewer")).toBeVisible();
    await expect(viewer.commentCard(ANNOTATION_TEXTS.highlight)).toHaveCount(1);
  });

  test("replies to a comment", async ({ viewer }) => {
    const note = viewer.commentCard(ANNOTATION_TEXTS.reply);
    await note.getByText("Synthetic Reviewer").click();
    const reply = note.getByRole("textbox", { name: "Reply" });
    await expect(note.getByRole("button", { name: "Reply" })).toBeDisabled();
    await reply.fill("A reply written by the e2e suite");
    await reply.press("Enter");
    await expect(note.getByText("A reply written by the e2e suite")).toBeVisible();
    await expect(reply).toHaveValue("");
  });

  test("asks for my name in the panel and still uses it after a reload (#120)", async ({
    viewer,
    page,
  }) => {
    const nameField = viewer.rightSidebar.getByRole("textbox", {
      name: "Your name (shown on comments)",
    });
    const card = viewer.commentCard(ANNOTATION_TEXTS.reply);
    const sendReply = async (text: string) => {
      await card.getByText("Synthetic Reviewer").click();
      const reply = card.getByRole("textbox", { name: "Reply" });
      await reply.fill(text);
      await reply.press("Enter");
    };
    const replyItem = (text: string) => card.getByRole("listitem").filter({ hasText: text });

    await sendReply("Sent before the name");
    await expect(replyItem("Sent before the name")).toBeVisible();
    await nameField.fill("E2E Author");
    await viewer.rightSidebar.getByRole("button", { name: "Save", exact: true }).click();
    await expect(nameField).toHaveCount(0);
    await expect(replyItem("Sent before the name")).toContainText("E2E Author");
    // Settings are written to IndexedDB shortly after the change; wait for that before reloading.
    await expect.poll(() => storedSettings(page)).toMatchObject({ author: "E2E Author" });

    await page.reload();
    await viewer.openDocument(files.annotated, 1);
    await viewer.expectAnnotationCount(5);
    await expect(nameField).toHaveCount(0);
    await sendReply("Sent after the reload");
    await expect(replyItem("Sent after the reload")).toContainText("E2E Author");
  });

  test("edits the text of a comment", async ({ viewer, page }) => {
    const text = viewer
      .commentCard(ANNOTATION_TEXTS.square)
      .getByRole("textbox", { name: "Add a comment…" });
    await text.fill("Edited rectangle comment");
    // Leaving the field saves the edit.
    await page.keyboard.press("Tab");
    await expect(viewer.undoButton).toBeEnabled();
    await expect(viewer.commentCard("Edited rectangle comment")).toHaveCount(1);
  });

  test("marks a comment as done, filters open comments and reopens it", async ({ viewer }) => {
    const card = viewer.commentCard(ANNOTATION_TEXTS.reply);
    await card.getByRole("button", { name: "Mark as done" }).click();
    await expect(card.getByRole("button", { name: "Reopen" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const filter = viewer.rightSidebar.getByRole("radiogroup", { name: "Comments" });
    await filter.getByRole("radio", { name: "Open" }).click();
    await expect(filter.getByRole("radio", { name: "Open" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(viewer.commentCards).toHaveCount(4);
    await expect(viewer.commentCard(ANNOTATION_TEXTS.reply)).toHaveCount(0);

    await filter.getByRole("radio", { name: "All" }).click();
    await expect(viewer.commentCards).toHaveCount(5);
    await viewer
      .commentCard(ANNOTATION_TEXTS.reply)
      .getByRole("button", { name: "Reopen" })
      .click();
    await filter.getByRole("radio", { name: "Open" }).click();
    await expect(viewer.commentCards).toHaveCount(5);
  });

  test("deletes a single comment", async ({ viewer }) => {
    await viewer.commentCard(ANNOTATION_TEXTS.ink).getByRole("button", { name: "Delete" }).click();
    await expect(viewer.commentCards).toHaveCount(4);
  });

  test("clears all comments after confirmation and keeps the markups", async ({ viewer }) => {
    await viewer.ribbonTab("Annotate").click();
    await viewer.tool("Clear all comments").click();
    const dialog = viewer.dialog("Clear all comments");
    await expect(dialog).toContainText("Delete all comments and replies? Markups stay.");
    await dialog.getByRole("button", { name: "Clear all comments" }).click();
    // The sticky note is removed; the other annotations stay without their comments. Emptied
    // cards collapse in Auto, so expand them to see that their text is gone, not hidden.
    await expect(viewer.commentCards).toHaveCount(4);
    await viewer.rightSidebar.getByRole("radio", { name: "Expand all" }).click();
    const textboxes = viewer.rightSidebar.getByRole("textbox", { name: "Add a comment…" });
    await expect(textboxes).toHaveCount(4);
    await expect(viewer.commentCard(ANNOTATION_TEXTS.reply)).toHaveCount(0);
    for (const textbox of await textboxes.all()) await expect(textbox).toHaveValue("");
    await expect(viewer.tool("Clear all comments")).toBeDisabled();
  });

  test("keeps all comments when clearing is cancelled", async ({ viewer }) => {
    await viewer.ribbonTab("Annotate").click();
    await viewer.tool("Clear all comments").click();
    await viewer.dialog("Clear all comments").getByRole("button", { name: "Cancel" }).click();
    await expect(viewer.commentCards).toHaveCount(5);
    await expect(viewer.commentCard(ANNOTATION_TEXTS.note)).toHaveCount(1);
  });
});

test("shows an empty state when the document has no comments", async ({ viewer }) => {
  await viewer.openDocument(files.text, 3);
  await viewer.openRightTab("Comments");
  await expect(viewer.rightSidebar.getByText("No comments yet.")).toBeVisible();
  await viewer.ribbonTab("Annotate").click();
  await expect(viewer.tool("Clear all comments")).toBeDisabled();
});

test.describe("comments of two users", () => {
  const other = DEFAULT_ANNOTATIONS.find((a) => a.id === "other-square")!;

  /** Anna's view of a document with her and Ben's comments. */
  test.beforeEach(async ({ viewer }) => {
    await viewer.goto(
      viewerUrl({ author: USERS.anna.name, authorId: USERS.anna.id, users: USER_LIST }),
    );
    await viewer.openDocument(
      {
        name: "review.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from(await buildTwoUserPdf()),
      },
      1,
    );
    await viewer.expectAnnotationCount(DEFAULT_ANNOTATIONS.length);
  });

  const editWarning = (viewer: ViewerPage) =>
    viewer.page
      .getByRole("alertdialog")
      .or(viewer.page.getByRole("dialog"))
      .filter({ has: viewer.page.getByRole("button", { name: "Edit anyway" }) });

  test("lets me edit and delete another user's comment, reply and mark it done", async ({
    viewer,
  }) => {
    const card = viewer.commentCard(TWO_USER_TEXTS.other);
    await expect(card.getByRole("textbox", { name: "Add a comment…" })).toBeEditable();
    await expect(card.getByRole("button", { name: "Delete" })).toBeEnabled();

    await card.getByText(USERS.ben.name).click();
    const reply = card.getByRole("textbox", { name: "Reply" });
    await reply.fill("Reply from Anna");
    await reply.press("Enter");
    await expect(card.getByText("Reply from Anna")).toBeVisible();
    await card.getByRole("button", { name: "Mark as done" }).click();
    await expect(card.getByRole("button", { name: "Reopen" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("moves another user's rectangle like my own", async ({ viewer }) => {
    const nudge = ([x, y]: [number, number]): [number, number] => [x + 0.05, y + 0.05];
    await viewer.clickOnPage(1, centerOf(other));
    await viewer.dragOnPage(1, [centerOf(other), nudge(centerOf(other))]);
    await expect(viewer.undoButton).toBeEnabled();
  });

  test("asks before I edit my comment that has a reply", async ({ viewer }) => {
    const text = viewer
      .commentCard(TWO_USER_TEXTS.answered)
      .getByRole("textbox", { name: "Add a comment…" });

    await text.fill("First try");
    await editWarning(viewer).getByRole("button", { name: "Cancel" }).click();
    await expect(editWarning(viewer)).toBeHidden();
    await expect(text).toHaveValue(TWO_USER_TEXTS.answered);

    await text.fill("Second try");
    await editWarning(viewer).getByRole("button", { name: "Edit anyway" }).click();
    // The change that opened the warning is kept; the card now shows it.
    const edited = viewer
      .commentCard("Second try")
      .getByRole("textbox", { name: "Add a comment…" });
    await expect(edited).toHaveValue("Second try");
    await edited.fill("Rewritten after the answer");
    await expect(editWarning(viewer)).toBeHidden();
    await viewer.page.keyboard.press("Tab");
    await expect(viewer.commentCard("Rewritten after the answer")).toHaveCount(1);
  });

  test("inserts a mention from the user picker and highlights it in the reply", async ({
    viewer,
  }) => {
    const card = viewer.commentCard(TWO_USER_TEXTS.other);
    await card.getByText(USERS.ben.name).click();
    const reply = card.getByRole("textbox", { name: "Reply" });

    await reply.pressSequentially("@ca");
    const picker = viewer.page.getByRole("listbox");
    await expect(picker.getByRole("option")).toHaveText([USERS.carla.name]);
    await reply.press("Enter");
    await expect(picker).toBeHidden();
    await expect(reply).toHaveValue(`@${USERS.carla.name} `);
    await reply.pressSequentially("please have a look");
    await reply.press("Enter");

    await expect(card.locator("mark", { hasText: `@${USERS.carla.name}` })).toBeVisible();
  });

  test("the mention picker has no serious a11y violations", async ({ viewer, page }) => {
    const text = viewer
      .commentCard(TWO_USER_TEXTS.own)
      .getByRole("textbox", { name: "Add a comment…" });
    await text.fill(`${TWO_USER_TEXTS.own} @`);
    await expect(page.getByRole("listbox")).toBeVisible();

    await expectNoSeriousA11yViolations(page);
  });

  test("filters the comments that mention me", async ({ viewer }) => {
    await viewer.commentsFilter("Mentions me").click();

    await expect(viewer.commentsFilter("Mentions me")).toHaveAttribute("aria-checked", "true");
    await expect(viewer.commentCards).toHaveCount(2);
    await expect(viewer.commentCard(TWO_USER_TEXTS.other)).toHaveCount(1);
    await expect(viewer.commentCard(TWO_USER_TEXTS.answered)).toHaveCount(1);
  });
});
