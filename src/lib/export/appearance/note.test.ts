// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../../tests/fixtures/export/context";
import { streamText } from "../../../../tests/fixtures/export/inspect";
import { makeAnnotation } from "../../../../tests/fixtures/factories";
import type { NoteAnnotation, NoteIcon } from "../../model/types";
import { buildNoteAppearance } from "./note";

const ICONS: NoteIcon[] = ["Comment", "Note", "Help", "Insert", "Key", "NewParagraph", "Paragraph"];

describe("buildNoteAppearance", () => {
  it.each(ICONS)("draws the %s icon scaled into the rectangle", async (icon) => {
    const { ctx } = await makeTestContext();
    const note = makeAnnotation<NoteAnnotation>({ type: "note", rect: [10, 10, 50, 50], icon });
    const built = buildNoteAppearance(ctx, note);
    const text = streamText(ctx.doc, built.stream);
    expect(text).toContain("2 0 0 2 10 10 cm");
    expect(text).toMatch(/\b[BSf]\b/);
    expect(built.entries[0][1].toString()).toBe(`/${icon}`);
    expect(built.entries[1][1].toString()).toBe("false");
  });

  it("applies transparency", async () => {
    const { ctx } = await makeTestContext();
    const note = makeAnnotation<NoteAnnotation>({
      type: "note",
      rect: [0, 0, 20, 20],
      icon: "Note",
      opacity: 0.5,
    });
    expect(streamText(ctx.doc, buildNoteAppearance(ctx, note).stream)).toContain("/GS0 gs");
  });
});
