// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeModel, makePage, makeSquare } from "../../../tests/fixtures/factories";
import type { StampAnnotation } from "../model/types";
import * as create from "./factories";
import * as mutations from "./mutations";

const who = { author: "Review agent", authorId: "agent-1", now: "2026-12-16T10:00:00.000Z" };
const NOW = "2026-12-16T11:00:00.000Z";
const page = makePage({ id: "p1" });
const stamp = create.imageStamp({
  ...who,
  pageId: "p1",
  center: { x: 100, y: 100 },
  dataUrl: "data:image/png;base64,AA==",
  width: 40,
  height: 20,
});
/** A signature a user placed in the viewer, as read from a document. */
const signature: StampAnnotation = {
  ...stamp,
  id: "sig",
  isSignature: true,
  signingLine: "Signed with Viewer | Jane Doe [u-1] | 2026-12-01 09:00 UTC",
};
const refused = { code: "SIGNATURE_NOT_ALLOWED" };

describe("core mutations and handwritten signatures (owner decision, R1-04)", () => {
  const model = makeModel({ pages: [page], annotations: [stamp, signature] });

  it("refuses to turn an annotation into a signature", () => {
    expect(() =>
      mutations.updateAnnotation(model, stamp.id, (a) => ({ ...a, isSignature: true }), NOW),
    ).toThrow(expect.objectContaining(refused));
    expect(() =>
      mutations.updateAnnotation(model, stamp.id, (a) => ({ ...a, signingLine: "Signed" }), NOW),
    ).toThrow(expect.objectContaining(refused));
    const square = makeSquare({ id: "sq", pageId: "p1" });
    expect(() =>
      mutations.updateAnnotation(
        { ...model, annotations: [square] },
        "sq",
        () => ({ ...stamp, id: "sq", isSignature: true }),
        NOW,
      ),
    ).toThrow(expect.objectContaining(refused));
  });

  it("refuses to change or remove a signature's signing line or flag", () => {
    for (const update of [
      (a: StampAnnotation) => ({ ...a, signingLine: "Signed by someone else" }),
      (a: StampAnnotation) => ({ ...a, signingLine: undefined }),
      (a: StampAnnotation) => ({ ...a, isSignature: false }),
    ])
      expect(() =>
        mutations.updateAnnotation(model, "sig", (a) => update(a as StampAnnotation), NOW),
      ).toThrow(expect.objectContaining(refused));
  });

  it("refuses new signatures and signing lines in added or inserted annotations", () => {
    expect(() => mutations.addAnnotations(model, [{ ...signature, id: "new" }])).toThrow(
      expect.objectContaining(refused),
    );
    expect(() =>
      mutations.addAnnotations(model, [{ ...stamp, id: "line", signingLine: "Signed" }]),
    ).toThrow(expect.objectContaining(refused));
    expect(() =>
      mutations.insertPages(model, 0, {
        pages: [makePage({ id: "p2" })],
        annotations: [{ ...signature, id: "new", pageId: "p2" }],
        fields: [],
        formValues: {},
      }),
    ).toThrow(expect.objectContaining(refused));
  });

  it("still adds, inserts and edits everything else", () => {
    const square = makeSquare({ id: "sq", pageId: "p1" });
    let next = mutations.addAnnotations(model, [square]);
    next = mutations.insertPages(next, 0, {
      pages: [makePage({ id: "p0" })],
      annotations: [{ ...stamp, id: "st2", pageId: "p0" }],
      fields: [],
      formValues: {},
    });
    next = mutations.updateAnnotation(next, stamp.id, (a) => ({ ...a, contents: "ok" }), NOW);
    expect(next.annotations.map((a) => a.id)).toEqual([stamp.id, "sig", "sq", "st2"]);
    expect(mutations.updateAnnotation(next, "unknown", (a) => a, NOW)).toBe(next);
  });

  it("keeps existing signatures movable, resizable and deletable", () => {
    const moved = mutations.updateAnnotation(
      model,
      "sig",
      (a) => mutations.translateAnnotation(a, 10, -5),
      NOW,
    );
    const after = moved.annotations.find((a) => a.id === "sig") as StampAnnotation;
    expect(after.rect[0]).toBe(signature.rect[0] + 10);
    expect(after.isSignature).toBe(true);
    expect(after.signingLine).toBe(signature.signingLine);
    const resized = mutations.updateAnnotation(
      model,
      "sig",
      (a) => mutations.resizeAnnotation(a, [a.rect[0], a.rect[1], a.rect[2] + 20, a.rect[3]]),
      NOW,
    );
    expect(resized.annotations[1].rect[2]).toBe(signature.rect[2] + 20);
    expect(mutations.deleteAnnotations(model, ["sig"]).annotations.map((a) => a.id)).toEqual([
      stamp.id,
    ]);
  });
});

describe("core addReply (R1-05)", () => {
  const model = makeModel({ pages: [page], annotations: [stamp] });
  const reply = create.reply({ ...who, contents: "Agreed" });

  it("requires an author and an author id", () => {
    for (const bad of [
      { ...reply, author: "" },
      { ...reply, author: "  " },
      { ...reply, authorId: undefined },
      { ...reply, authorId: "" },
    ])
      expect(() => mutations.addReply(model, stamp.id, bad)).toThrow(
        expect.objectContaining({ code: "AUTHOR_REQUIRED" }),
      );
  });

  it("adds a reply with both", () => {
    const next = mutations.addReply(model, stamp.id, reply);
    expect(next.annotations[0].replies).toEqual([reply]);
  });
});
