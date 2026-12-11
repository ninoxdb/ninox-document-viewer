/** AC10: `@` mention picker in comment and reply fields. AC11: mention highlight and filter. */
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TWO_USER_TEXTS, USERS } from "../../../tests/fixtures/twoUsers";
import { commentCard, commentCards, commentText, renderAsAnna, textOf } from "../../test/comments";
import { flush } from "../../test/renderViewer";

const picker = () => screen.queryByRole("listbox");
const optionNames = () =>
  within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.textContent?.trim());

/** Types `value` into the own comment (no replies, so no edit warning) with the caret at its end. */
function typeInOwnComment(value: string): HTMLElement {
  const box = commentText(commentCard(TWO_USER_TEXTS.own));
  fireEvent.change(box, { target: { value } });
  return box;
}

describe("NinoxDocumentViewer mention picker", { timeout: 30000 }, () => {
  it("lists all users when @ is typed in a comment", async () => {
    await renderAsAnna();

    typeInOwnComment("Hi @");

    expect(optionNames()).toEqual([USERS.anna.name, USERS.ben.name, USERS.carla.name]);
  });

  it("filters the users case-insensitively by the text after @", async () => {
    await renderAsAnna();

    typeInOwnComment("Hi @CA");

    expect(optionNames()).toEqual([USERS.carla.name]);
  });

  it("moves through the list with the arrow keys and inserts the active user with Enter", async () => {
    await renderAsAnna();
    const box = typeInOwnComment("Hi @");

    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    expect(screen.getByRole("option", { name: USERS.ben.name })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.keyDown(box, { key: "Enter" });

    expect(textOf(box)).toBe(`Hi @${USERS.ben.name} `);
    expect(picker()).toBeNull();
  });

  it("inserts the active user with Tab, replacing the typed query", async () => {
    await renderAsAnna();
    const box = typeInOwnComment("Hi @ben");

    fireEvent.keyDown(box, { key: "Tab" });

    expect(textOf(box)).toBe(`Hi @${USERS.ben.name} `);
  });

  it("inserts a clicked user", async () => {
    await renderAsAnna();
    const box = typeInOwnComment("Hi @");

    await userEvent.click(screen.getByRole("option", { name: USERS.carla.name }));

    expect(textOf(box)).toBe(`Hi @${USERS.carla.name} `);
  });

  it("closes with Escape without inserting and without closing the viewer", async () => {
    const onClose = vi.fn();
    await renderAsAnna({ onClose });
    const box = typeInOwnComment("Hi @ca");

    fireEvent.keyDown(box, { key: "Escape" });
    await flush();

    expect(picker()).toBeNull();
    expect(textOf(box)).toBe("Hi @ca");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("opens in the reply field too", async () => {
    const viewer = await renderAsAnna();
    viewer.store.getState().select({ kind: "annotation", ids: ["other-square"] });
    await flush();
    const reply = within(commentCard(TWO_USER_TEXTS.other)).getByRole("textbox", {
      name: "Reply",
    });

    fireEvent.change(reply, { target: { value: "@an" } });

    expect(optionNames()).toContain(USERS.anna.name);
  });

  it("opens nothing when the host passes no users", async () => {
    await renderAsAnna({ users: undefined });

    typeInOwnComment("Hi @");

    expect(picker()).toBeNull();
  });
});

describe("NinoxDocumentViewer mention display", { timeout: 30000 }, () => {
  // EF1: a writer edits every comment text, so the highlight shows where the text is read-only.
  it("highlights a mention of a known user in another user's comment text when read-only", async () => {
    await renderAsAnna({ readOnly: true });

    const card = commentCard(TWO_USER_TEXTS.other);

    expect(within(card).getByText(`@${USERS.anna.name}`, { selector: "mark" })).toBeVisible();
  });

  it("highlights a mention of a known user in a reply", async () => {
    await renderAsAnna();

    const card = commentCard(TWO_USER_TEXTS.answered);

    expect(within(card).getByText(`@${USERS.anna.name}`, { selector: "mark" })).toBeVisible();
  });

  it("does not highlight a name that is not a known user", async () => {
    await renderAsAnna();

    const card = commentCard(TWO_USER_TEXTS.nearMiss);

    expect(within(card).queryAllByText(/@/, { selector: "mark" })).toHaveLength(0);
  });
});

describe("NinoxDocumentViewer Mentions me filter", { timeout: 30000 }, () => {
  it("shows only comments whose text or a reply mentions the viewer's author name", async () => {
    await renderAsAnna();
    const filter = screen.getByRole("radiogroup", { name: "Comments" });

    fireEvent.click(within(filter).getByRole("radio", { name: "Mentions me" }));
    await flush();

    expect(
      commentCards()
        .map((card) => textOf(commentText(card)))
        .sort(),
    ).toEqual([TWO_USER_TEXTS.answered, TWO_USER_TEXTS.other].sort());
  });
});
