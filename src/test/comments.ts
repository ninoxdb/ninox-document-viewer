/**
 * Helpers for component tests of the comments panel with two users (see
 * `tests/fixtures/twoUsers.ts`).
 */
import { fireEvent, screen, within } from "@testing-library/react";
import {
  buildTwoUserPdf,
  USER_LIST,
  USERS,
  type FixtureAnnotation,
} from "../../tests/fixtures/twoUsers";
import type { NinoxDocumentViewerProps } from "../components/NinoxDocumentViewer/NinoxDocumentViewer";
import { flush, renderViewer } from "./renderViewer";

/** Accessible name of the comment text field of a card. */
export const COMMENT_TEXT = "Add a comment…";

/**
 * Switches the comments panel to "Expand all", so cards collapsed by the default Auto mode show
 * their text field.
 */
export async function expandAll() {
  fireEvent.click(screen.getByRole("radio", { name: "Expand all" }));
  await flush();
}

/**
 * Opens the two-user document as Anna (`u-anna`, all workspace users known) with the comments
 * panel shown in "Expand all".
 *
 * @param props - Extra or overriding viewer props.
 * @param annotations - Annotations of the document; defaults to the fixture's set.
 */
export async function renderAsAnna(
  props: NinoxDocumentViewerProps = {},
  annotations?: FixtureAnnotation[],
) {
  const viewer = await renderViewer({
    file: { bytes: await buildTwoUserPdf(annotations), name: "review.pdf" },
    author: USERS.anna.name,
    authorId: USERS.anna.id,
    users: USER_LIST,
    ...props,
  });
  viewer.store.getState().openRightTab("comments");
  await flush();
  await expandAll();
  return viewer;
}

/** The comment text field of a card (a textarea, or a read-only textbox). */
export function commentText(card: HTMLElement): HTMLElement {
  return within(card).getByRole("textbox", { name: COMMENT_TEXT });
}

/** Text shown in a comment text field, editable or not. */
export function textOf(box: HTMLElement): string {
  return box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement
    ? box.value
    : (box.textContent ?? "");
}

/** Whether a text field refuses typing (read-only, disabled or `aria-readonly`). */
export function isReadOnly(box: HTMLElement): boolean {
  if (box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement)
    return box.readOnly || box.disabled;
  return box.getAttribute("aria-readonly") === "true" || !box.isContentEditable;
}

/** All expanded comment cards (list items that hold a comment text field); see {@link expandAll}. */
export function commentCards(): HTMLElement[] {
  return screen
    .queryAllByRole("listitem")
    .filter((item) => within(item).queryByRole("textbox", { name: COMMENT_TEXT }) !== null)
    .filter((item) => item.parentElement?.closest("li") === null);
}

/** The one comment card whose comment text contains `text`. */
export function commentCard(text: string): HTMLElement {
  const matches = commentCards().filter((item) => textOf(commentText(item)).includes(text));
  if (matches.length !== 1)
    throw new Error(`Expected one comment card with "${text}", found ${matches.length}`);
  return matches[0];
}

/** The open confirm dialog that offers "Edit anyway", if any. */
export function editWarning(): HTMLElement | undefined {
  return [...screen.queryAllByRole("alertdialog"), ...screen.queryAllByRole("dialog")].find(
    (dialog) => within(dialog).queryByRole("button", { name: "Edit anyway" }) !== null,
  );
}
