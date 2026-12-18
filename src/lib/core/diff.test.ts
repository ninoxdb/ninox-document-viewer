// @vitest-environment node
import { describe, expect, it } from "vitest";
import { makeModel, makePage, makeSquare, makeWidget } from "../../../tests/fixtures/factories";
import { makeAttachment, makeBookmark, makeReply } from "../../../tests/fixtures/modelFactories";
import { A4, blankPageAt } from "../model/blankPage";
import { CUSTOM_STAMP_COLOR, PRESET_STAMPS, stampSubLabel } from "../stamps";
import { diff } from "./diff";
import * as create from "./factories";
import * as mutations from "./mutations";
import { CoreError } from "./errors";

const author = { author: "Agent", authorId: "agent-1" };

describe("diff", () => {
  const page = makePage({ id: "p1" });
  const square = makeSquare({ id: "s1", pageId: "p1", replies: [makeReply({ id: "r1" })] });
  const base = makeModel({
    pages: [page, makePage({ id: "p2" })],
    annotations: [square, makeSquare({ id: "s2", pageId: "p1" })],
    fields: [makeWidget({ id: "w1", name: "a" })],
    formValues: { a: "x", b: true },
    bookmarks: [makeBookmark({ id: "b1", pageId: "p1" })],
    attachments: [makeAttachment({ id: "f1" })],
  });

  it("finds nothing between equal states", () => {
    const d = diff(base, structuredClone(base));
    expect(d.empty).toBe(true);
    expect(d.structural).toBe(false);
  });

  it("compares by value: key order and undefined properties do not count (R1-02)", () => {
    const reorder = <T extends object>(o: T) =>
      Object.fromEntries(Object.entries(o).reverse()) as T;
    const after = {
      ...base,
      annotations: base.annotations.map((a) => ({
        ...reorder(a),
        replies: a.replies.map(reorder),
        ...({ notInTheFile: undefined } as object),
      })),
    };
    expect(diff(base, after).empty).toBe(true);
    const renamed = { ...base, attachments: [{ ...reorder(base.attachments[0]), name: "x" }] };
    expect(diff(base, renamed).attachments.changed[0].keys).toEqual(["name"]);
    const list = { ...base, formValues: { ...base.formValues, b: ["x"] } };
    expect(
      diff(list, { ...list, formValues: { ...list.formValues, b: ["x", "y"] } }).formValues,
    ).toHaveLength(1);
    expect(
      diff(list, { ...list, formValues: { ...list.formValues, b: "x" } }).formValues,
    ).toHaveLength(1);
    expect(
      diff(list, { ...list, formValues: { ...list.formValues, b: { 0: "x" } as never } }).empty,
    ).toBe(false);
  });

  it("lists annotation, reply and value changes, which are not structural", () => {
    const after = {
      ...base,
      annotations: [
        { ...square, contents: "new", replies: [makeReply({ id: "r2", contents: "hi" })] },
        makeSquare({ id: "s3", pageId: "p1" }),
      ],
      formValues: { a: "y", c: "z" },
    };
    const d = diff(base, after);
    expect(d.annotations.added.map((a) => a.id)).toEqual(["s3"]);
    expect(d.annotations.removed.map((a) => a.id)).toEqual(["s2"]);
    expect(d.annotations.changed).toEqual([
      expect.objectContaining({ keys: ["contents"], before: square }),
    ]);
    expect(d.replies.added).toEqual([
      { annotationId: "s1", reply: expect.objectContaining({ id: "r2" }) },
    ]);
    expect(d.replies.removed.map((r) => r.reply.id)).toEqual(["r1"]);
    expect(d.formValues).toEqual([
      { name: "a", before: "x", after: "y" },
      { name: "b", before: true, after: undefined },
      { name: "c", before: undefined, after: "z" },
    ]);
    expect(d.structural).toBe(false);
    expect(d.empty).toBe(false);
  });

  it("reports stacking order and layer visibility, which are not structural (R1-03)", () => {
    const front = mutations.bringToFront(base, "s1");
    const order = diff(base, front);
    expect(order.annotations.reordered).toBe(true);
    expect(order.annotations.changed).toEqual([]);
    expect(order.empty).toBe(false);
    expect(order.structural).toBe(false);
    // Adding an annotation on top is not a reorder of the kept ones.
    const added = { ...base, annotations: [...base.annotations, makeSquare({ id: "s9" })] };
    expect(diff(base, added).annotations.reordered).toBe(false);

    const hidden = mutations.setLayerVisibility(base, "src", { l1: false });
    const layers = diff(base, hidden);
    expect(layers.layers).toEqual([
      { sourceKey: "src", layerId: "l1", before: undefined, after: false },
    ]);
    expect(layers.empty).toBe(false);
    expect(layers.structural).toBe(false);
    const shown = mutations.setLayerVisibility(hidden, "src", { l1: true, l2: true });
    expect(diff(hidden, shown).layers).toEqual([
      { sourceKey: "src", layerId: "l1", before: false, after: true },
      { sourceKey: "src", layerId: "l2", before: undefined, after: true },
    ]);
    expect(diff(hidden, base).layers).toEqual([
      { sourceKey: "src", layerId: "l1", before: false, after: undefined },
    ]);
    expect(diff(hidden, structuredClone(hidden)).empty).toBe(true);
  });

  it("marks page, field and attachment changes as structural", () => {
    const [p1, p2] = base.pages;
    expect(diff(base, { ...base, pages: [p2, p1] })).toMatchObject({
      structural: true,
      pages: { reordered: true },
    });
    const rotated = diff(base, { ...base, pages: [{ ...p1, rotation: 90 }, p2] });
    expect(rotated.pages.changed[0].keys).toEqual(["rotation"]);
    expect(rotated.structural).toBe(true);
    expect(diff(base, { ...base, pages: [p1] }).pages.removed).toEqual([p2]);
    expect(diff(base, { ...base, fields: [] }).structural).toBe(true);
    expect(diff(base, { ...base, attachments: [] }).structural).toBe(true);
    const renamed = diff(base, { ...base, bookmarks: [{ ...base.bookmarks[0], title: "T" }] });
    expect(renamed.bookmarks.changed[0].keys).toEqual(["title"]);
    expect(renamed.structural).toBe(false);
  });
});

describe("factories", () => {
  it("require an author and an author id", () => {
    const pageId = "p1";
    expect(() =>
      create.note({ ...author, author: " ", pageId, at: { x: 0, y: 0 }, contents: "" }),
    ).toThrow(CoreError);
    expect(() => create.reply({ ...author, authorId: "", contents: "x" })).toThrow(/authorId/);
    expect(() =>
      create.reply({ author: undefined as unknown as string, authorId: "a", contents: "x" }),
    ).toThrow(/author is required/);
  });

  it("stamp the author, time and mentions", () => {
    const reply = create.reply({
      ...author,
      contents: "@Jane Doe please check",
      now: new Date("2026-12-15T10:00:00Z"),
    });
    expect(reply).toMatchObject({
      author: "Agent",
      authorId: "agent-1",
      createdAt: "2026-12-15T10:00:00.000Z",
    });
    const note = create.note({ ...author, pageId: "p1", at: { x: 0, y: 30 }, contents: "c" });
    expect(Date.parse(note.createdAt)).not.toBeNaN();
  });

  it("make form fields, signature fields, bookmarks and blank pages", () => {
    expect(
      create.widget({ pageId: "p1", type: "signature", rect: [0, 0, 180, 50], name: "Sign here" }),
    ).toMatchObject({
      type: "signature",
      name: "Sign here",
    });
    expect(
      create.widget({
        pageId: "p1",
        type: "checkbox",
        rect: [0, 0, 12, 12],
        name: "ok",
        exportValue: "On",
      }).exportValue,
    ).toBe("On");
    expect(
      create.bookmark({ pageId: "p1", title: "Intro", now: "2026-01-01T00:00:00.000Z" }),
    ).toMatchObject({
      pageId: "p1",
      title: "Intro",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(create.bookmark({ pageId: "p1", title: "x" }).createdAt).toMatch(/^\d{4}-/);
    expect(create.blankPage()).toMatchObject({
      width: 595.28,
      height: 841.89,
      source: { kind: "blank" },
    });
  });

  // Parity T3-03: the defaults are the viewer's, from the same source (src/lib/stamps.ts,
  // src/lib/model/blankPage.ts).
  it("make text stamps with the stamp dialog's defaults", () => {
    const now = "2026-12-16T09:05:00.000Z";
    const at = { ...author, now, pageId: "p1", center: { x: 100, y: 100 } };
    const approved = create.textStamp({ ...at, label: "GENEHMIGT" });
    expect(approved.appearance).toEqual({
      kind: "text",
      label: "GENEHMIGT",
      subLabel: stampSubLabel("Agent", new Date(now), "de-DE"),
      color: PRESET_STAMPS.find((p) => p.key === "approved")!.color,
    });
    expect(approved.rect[3] - approved.rect[1]).toBe(44);
    expect(create.textStamp({ ...at, label: "APPROVED" }).appearance).toMatchObject({
      color: "#15803D",
      subLabel: stampSubLabel("Agent", new Date(now), "en-US"),
    });
    const custom = create.textStamp({ ...at, label: "CHECKED", subLabel: null });
    expect(custom.appearance).toEqual({
      kind: "text",
      label: "CHECKED",
      color: CUSTOM_STAMP_COLOR,
    });
    expect(custom.rect[3] - custom.rect[1]).toBe(32);
    expect(
      create.textStamp({
        ...at,
        label: "REJECTED",
        color: "#000000",
        subLabel: "x",
        locale: "fr-FR",
      }).appearance,
    ).toMatchObject({ color: "#000000", subLabel: "x" });
  });

  it("size a blank page like its neighbour, as the viewer does", () => {
    const model = makeModel({
      pages: [
        makePage({ id: "a", width: 640, height: 400 }),
        makePage({ id: "b", width: 300, height: 500 }),
      ],
    });
    expect(create.blankPage({ model, index: 1 })).toMatchObject({ width: 640, height: 400 });
    expect(create.blankPage({ model, index: 0 })).toMatchObject({ width: 640, height: 400 });
    expect(create.blankPage({ model })).toMatchObject({ width: 300, height: 500 });
    expect(create.blankPage({ model, index: 2, width: 10 })).toMatchObject({
      width: 10,
      height: 500,
    });
    expect(create.blankPage({ model: makeModel({ pages: [] }) })).toMatchObject(A4);
    expect(blankPageAt(model.pages, 1)).toMatchObject({ width: 640, height: 400 });
  });

  it("export no signature factory", () => {
    expect(Object.keys(create).filter((name) => /sign/i.test(name))).toEqual([]);
  });

  it("export only the factories, no internal helpers (T1-01)", () => {
    expect(Object.keys(create).sort()).toEqual(
      [
        "blankPage",
        "bookmark",
        "callout",
        "caret",
        "date",
        "freeText",
        "imageStamp",
        "ink",
        "line",
        "mark",
        "note",
        "poly",
        "reply",
        "shape",
        "textMarkup",
        "textStamp",
        "widget",
      ].sort(),
    );
  });
});
