import { describe, expect, it } from "vitest";
import {
  makeAnnotation,
  makeInk,
  makeModel,
  makePage,
  makeSquare,
  makeWidget,
} from "../../../tests/fixtures/factories";
import { makeAttachment, makeBookmark, makeReply } from "../../../tests/fixtures/modelFactories";
import {
  addAnnotations,
  addAttachment,
  addReply,
  addWidget,
  bringToFront,
  clearComments,
  deleteAnnotations,
  deletePages,
  deleteWidgets,
  insertPages,
  movePages,
  removeAttachment,
  removeBookmark,
  renameBookmark,
  rotatePages,
  setFormValue,
  setLayerVisibility,
  setStatus,
  toggleBookmark,
  updateAnnotation,
  updateWidget,
} from "./mutations";
import type { NoteAnnotation } from "./types";

const NOW = "2026-03-04T05:06:07.000Z";

const threePages = () =>
  makeModel({
    pages: [makePage({ id: "p1" }), makePage({ id: "p2" }), makePage({ id: "p3" })],
  });

const pageIds = (doc: { pages: { id: string }[] }) => doc.pages.map((p) => p.id);

describe("addAnnotations", () => {
  it("appends annotations after the existing ones", () => {
    const first = makeSquare();
    const second = makeInk();
    const doc = makeModel({ annotations: [first] });

    const result = addAnnotations(doc, [second]);

    expect(result.annotations).toEqual([first, second]);
  });

  it("leaves the input document unchanged", () => {
    const doc = makeModel();

    addAnnotations(doc, [makeSquare()]);

    expect(doc.annotations).toEqual([]);
  });

  it("returns an equal annotation list for an empty input", () => {
    const doc = makeModel({ annotations: [makeSquare()] });

    const result = addAnnotations(doc, []);

    expect(result.annotations).toEqual(doc.annotations);
  });
});

describe("updateAnnotation", () => {
  it("applies the update and stamps the modification date", () => {
    const square = makeSquare({ color: "#000000" });
    const doc = makeModel({ annotations: [square] });

    const result = updateAnnotation(doc, square.id, (a) => ({ ...a, color: "#FFFFFF" }), NOW);

    expect(result.annotations[0]).toMatchObject({ color: "#FFFFFF", modifiedAt: NOW });
  });

  it("keeps the annotation's position in the list", () => {
    const [a, b, c] = [makeSquare(), makeSquare(), makeSquare()];
    const doc = makeModel({ annotations: [a, b, c] });

    const result = updateAnnotation(doc, b.id, (x) => ({ ...x, contents: "x" }), NOW);

    expect(result.annotations.map((x) => x.id)).toEqual([a.id, b.id, c.id]);
  });

  it("returns the same document object for an unknown id", () => {
    const doc = makeModel({ annotations: [makeSquare()] });

    const result = updateAnnotation(doc, "missing", (a) => a, NOW);

    expect(result).toBe(doc);
  });
});

describe("deleteAnnotations", () => {
  it("removes the annotations with the given ids", () => {
    const [a, b] = [makeSquare(), makeSquare()];
    const doc = makeModel({ annotations: [a, b] });

    const result = deleteAnnotations(doc, [a.id]);

    expect(result.annotations).toEqual([b]);
  });

  it("keeps locked annotations", () => {
    const locked = makeSquare({ locked: true });
    const doc = makeModel({ annotations: [locked] });

    const result = deleteAnnotations(doc, [locked.id]);

    expect(result.annotations).toEqual([locked]);
  });

  it("removes nothing for an empty id list", () => {
    const doc = makeModel({ annotations: [makeSquare()] });

    const result = deleteAnnotations(doc, []);

    expect(result.annotations).toEqual(doc.annotations);
  });
});

describe("bringToFront", () => {
  it("moves the annotation to the end of the list", () => {
    const [a, b, c] = [makeSquare(), makeSquare(), makeSquare()];
    const doc = makeModel({ annotations: [a, b, c] });

    const result = bringToFront(doc, a.id);

    expect(result.annotations).toEqual([b, c, a]);
  });

  it("returns the same document object for an unknown id", () => {
    const doc = makeModel({ annotations: [makeSquare()] });

    const result = bringToFront(doc, "missing");

    expect(result).toBe(doc);
  });
});

describe("addReply", () => {
  it("appends the reply and uses its creation date as modification date", () => {
    const existing = makeReply();
    const square = makeSquare({ replies: [existing] });
    const reply = makeReply({ createdAt: NOW });
    const doc = makeModel({ annotations: [square] });

    const result = addReply(doc, square.id, reply);

    expect(result.annotations[0]).toMatchObject({ replies: [existing, reply], modifiedAt: NOW });
  });

  it("returns the same document object for an unknown id", () => {
    const doc = makeModel({ annotations: [makeSquare()] });

    const result = addReply(doc, "missing", makeReply());

    expect(result).toBe(doc);
  });
});

describe("setStatus", () => {
  it("sets the review status and modification date", () => {
    const square = makeSquare({ status: "none" });
    const doc = makeModel({ annotations: [square] });

    const result = setStatus(doc, square.id, "completed", NOW);

    expect(result.annotations[0]).toMatchObject({ status: "completed", modifiedAt: NOW });
  });

  it("returns the same document object for an unknown id", () => {
    const doc = makeModel();

    const result = setStatus(doc, "missing", "accepted", NOW);

    expect(result).toBe(doc);
  });
});

describe("clearComments", () => {
  it("deletes sticky notes", () => {
    const note = makeAnnotation<NoteAnnotation>({ type: "note", icon: "Comment" });
    const doc = makeModel({ annotations: [note] });

    const result = clearComments(doc);

    expect(result.annotations).toEqual([]);
  });

  it("strips contents, replies and status but keeps the markup", () => {
    const square = makeSquare({
      contents: "Please check",
      replies: [makeReply()],
      status: "rejected",
      color: "#00FF00",
    });
    const doc = makeModel({ annotations: [square] });

    const result = clearComments(doc);

    expect(result.annotations).toEqual([{ ...square, contents: "", replies: [], status: "none" }]);
  });

  it("leaves annotations the predicate does not own unchanged", () => {
    const note = makeAnnotation<NoteAnnotation>({ type: "note", icon: "Comment", author: "Ben" });
    const square = makeSquare({ contents: "Mine", author: "Anna" });
    const doc = makeModel({ annotations: [note, square] });

    const result = clearComments(doc, (a) => a.author === "Anna");

    expect(result.annotations).toEqual([note, { ...square, contents: "" }]);
  });

  it("returns an empty list for a document without annotations", () => {
    const result = clearComments(makeModel());

    expect(result.annotations).toEqual([]);
  });
});

describe("movePages", () => {
  it("moves a page forward before the target index", () => {
    const doc = threePages();

    const result = movePages(doc, ["p1"], 3);

    expect(pageIds(result)).toEqual(["p2", "p3", "p1"]);
  });

  it("moves a page backward to the start", () => {
    const doc = threePages();

    const result = movePages(doc, ["p3"], 0);

    expect(pageIds(result)).toEqual(["p3", "p1", "p2"]);
  });

  it("keeps the relative order of several moved pages", () => {
    const doc = threePages();

    const result = movePages(doc, ["p3", "p1"], 2);

    expect(pageIds(result)).toEqual(["p2", "p1", "p3"]);
  });

  it("returns the same document object when no page id matches", () => {
    const doc = threePages();

    const result = movePages(doc, ["missing"], 0);

    expect(result).toBe(doc);
  });

  it("returns the same document object for an empty id list", () => {
    const doc = threePages();

    const result = movePages(doc, [], 1);

    expect(result).toBe(doc);
  });
});

describe("deletePages", () => {
  it("removes the page with its annotations, widgets and bookmarks", () => {
    const keep = makeSquare({ pageId: "p1" });
    const drop = makeSquare({ pageId: "p2" });
    const keptWidget = makeWidget({ pageId: "p1", name: "kept" });
    const droppedWidget = makeWidget({ pageId: "p2", name: "dropped" });
    const keptBookmark = makeBookmark({ pageId: "p1" });
    const doc = makeModel({
      ...threePages(),
      annotations: [keep, drop],
      fields: [keptWidget, droppedWidget],
      bookmarks: [keptBookmark, makeBookmark({ pageId: "p2" })],
    });

    const result = deletePages(doc, ["p2"]);

    expect(result).toMatchObject({
      annotations: [keep],
      fields: [keptWidget],
      bookmarks: [keptBookmark],
    });
    expect(pageIds(result)).toEqual(["p1", "p3"]);
  });

  it("drops values of fields that lost all widgets", () => {
    const doc = makeModel({
      ...threePages(),
      fields: [
        makeWidget({ pageId: "p1", name: "kept" }),
        makeWidget({ pageId: "p2", name: "gone" }),
      ],
      formValues: { kept: "a", gone: "b" },
    });

    const result = deletePages(doc, ["p2"]);

    expect(result.formValues).toEqual({ kept: "a" });
  });

  it("keeps values of fields that still have a widget on another page", () => {
    const doc = makeModel({
      ...threePages(),
      fields: [
        makeWidget({ pageId: "p1", name: "shared" }),
        makeWidget({ pageId: "p2", name: "shared" }),
      ],
      formValues: { shared: "value" },
    });

    const result = deletePages(doc, ["p2"]);

    expect(result.formValues).toEqual({ shared: "value" });
  });

  it("keeps values that belong to no widget at all", () => {
    const doc = makeModel({ ...threePages(), formValues: { orphan: true } });

    const result = deletePages(doc, ["p2"]);

    expect(result.formValues).toEqual({ orphan: true });
  });

  it("refuses to delete every page", () => {
    const doc = threePages();

    const result = deletePages(doc, ["p1", "p2", "p3"]);

    expect(result).toBe(doc);
  });

  it("returns the same document object when no page id matches", () => {
    const doc = threePages();

    const result = deletePages(doc, ["missing"]);

    expect(result).toBe(doc);
  });
});

describe("rotatePages", () => {
  it("rotates the selected pages clockwise", () => {
    const doc = threePages();

    const result = rotatePages(doc, ["p2"], 90);

    expect(result.pages.map((p) => p.rotation)).toEqual([0, 90, 0]);
  });

  it("wraps around after a full turn", () => {
    const doc = makeModel({ pages: [makePage({ id: "p1", rotation: 270 })] });

    const result = rotatePages(doc, ["p1"], 90);

    expect(result.pages[0].rotation).toBe(0);
  });

  it("normalizes counter-clockwise rotation to a positive angle", () => {
    const doc = makeModel({ pages: [makePage({ id: "p1", rotation: 0 })] });

    const result = rotatePages(doc, ["p1"], -90);

    expect(result.pages[0].rotation).toBe(270);
  });

  it("keeps untouched pages as the same objects", () => {
    const doc = threePages();

    const result = rotatePages(doc, [], 90);

    expect(result.pages).toEqual(doc.pages);
    expect(result.pages[0]).toBe(doc.pages[0]);
  });
});

describe("insertPages", () => {
  const content = (overrides = {}) => ({
    pages: [makePage({ id: "new" })],
    annotations: [],
    fields: [],
    formValues: {},
    ...overrides,
  });

  it("inserts pages at the given index", () => {
    const doc = threePages();

    const result = insertPages(doc, 1, content());

    expect(pageIds(result)).toEqual(["p1", "new", "p2", "p3"]);
  });

  it("clamps a negative index to the start", () => {
    const doc = threePages();

    const result = insertPages(doc, -5, content());

    expect(pageIds(result)).toEqual(["new", "p1", "p2", "p3"]);
  });

  it("clamps an index past the end to the end", () => {
    const doc = threePages();

    const result = insertPages(doc, 99, content());

    expect(pageIds(result)).toEqual(["p1", "p2", "p3", "new"]);
  });

  it("adds the inserted annotations and widgets", () => {
    const annotation = makeSquare({ pageId: "new" });
    const widget = makeWidget({ pageId: "new" });
    const doc = threePages();

    const result = insertPages(doc, 0, content({ annotations: [annotation], fields: [widget] }));

    expect(result).toMatchObject({ annotations: [annotation], fields: [widget] });
  });

  it("lets existing form values win over inserted ones", () => {
    const doc = makeModel({ formValues: { shared: "old" } });

    const result = insertPages(doc, 0, content({ formValues: { shared: "new", extra: true } }));

    expect(result.formValues).toEqual({ shared: "old", extra: true });
  });
});

describe("toggleBookmark", () => {
  it("adds a bookmark when the page has none", () => {
    const bookmark = makeBookmark({ pageId: "page-1" });
    const doc = makeModel();

    const result = toggleBookmark(doc, bookmark);

    expect(result.bookmarks).toEqual([bookmark]);
  });

  it("removes the existing bookmark of the page", () => {
    const other = makeBookmark({ pageId: "page-2" });
    const doc = makeModel({ bookmarks: [makeBookmark({ pageId: "page-1" }), other] });

    const result = toggleBookmark(doc, makeBookmark({ pageId: "page-1" }));

    expect(result.bookmarks).toEqual([other]);
  });
});

describe("renameBookmark", () => {
  it("changes the title of the matching bookmark only", () => {
    const [a, b] = [makeBookmark({ title: "A" }), makeBookmark({ title: "B" })];
    const doc = makeModel({ bookmarks: [a, b] });

    const result = renameBookmark(doc, a.id, "Renamed");

    expect(result.bookmarks).toEqual([{ ...a, title: "Renamed" }, b]);
  });

  it("accepts an empty title", () => {
    const bookmark = makeBookmark();
    const doc = makeModel({ bookmarks: [bookmark] });

    const result = renameBookmark(doc, bookmark.id, "");

    expect(result.bookmarks[0].title).toBe("");
  });

  it("changes nothing for an unknown id", () => {
    const doc = makeModel({ bookmarks: [makeBookmark()] });

    const result = renameBookmark(doc, "missing", "Renamed");

    expect(result.bookmarks).toEqual(doc.bookmarks);
  });
});

describe("removeBookmark", () => {
  it("removes the bookmark with the given id", () => {
    const [a, b] = [makeBookmark(), makeBookmark()];
    const doc = makeModel({ bookmarks: [a, b] });

    const result = removeBookmark(doc, a.id);

    expect(result.bookmarks).toEqual([b]);
  });

  it("changes nothing for an unknown id", () => {
    const doc = makeModel({ bookmarks: [makeBookmark()] });

    const result = removeBookmark(doc, "missing");

    expect(result.bookmarks).toEqual(doc.bookmarks);
  });
});

describe("addWidget", () => {
  it("appends the widget to the fields", () => {
    const existing = makeWidget();
    const widget = makeWidget();
    const doc = makeModel({ fields: [existing] });

    const result = addWidget(doc, widget);

    expect(result.fields).toEqual([existing, widget]);
  });
});

describe("updateWidget", () => {
  it("applies the patch to the matching widget", () => {
    const widget = makeWidget({ required: false });
    const doc = makeModel({ fields: [widget] });

    const result = updateWidget(doc, widget.id, { required: true });

    expect(result.fields[0]).toEqual({ ...widget, required: true });
  });

  it("returns the same document object for an unknown id", () => {
    const doc = makeModel({ fields: [makeWidget()] });

    const result = updateWidget(doc, "missing", { required: true });

    expect(result).toBe(doc);
  });

  it("moves the stored value along when the field is renamed", () => {
    const widget = makeWidget({ name: "old" });
    const doc = makeModel({ fields: [widget], formValues: { old: "value" } });

    const result = updateWidget(doc, widget.id, { name: "new" });

    expect(result.formValues).toEqual({ new: "value" });
  });

  it("keeps the old value while another widget still uses the old name", () => {
    const widget = makeWidget({ name: "old" });
    const sibling = makeWidget({ name: "old" });
    const doc = makeModel({ fields: [widget, sibling], formValues: { old: "value" } });

    const result = updateWidget(doc, widget.id, { name: "new" });

    expect(result.formValues).toEqual({ old: "value", new: "value" });
  });

  it("keeps the existing value of the target name", () => {
    const widget = makeWidget({ name: "old" });
    const doc = makeModel({ fields: [widget], formValues: { old: "a", new: "b" } });

    const result = updateWidget(doc, widget.id, { name: "new" });

    expect(result.formValues).toEqual({ new: "b" });
  });

  it("leaves form values untouched when the renamed field has no value", () => {
    const widget = makeWidget({ name: "old" });
    const doc = makeModel({ fields: [widget], formValues: { other: "x" } });

    const result = updateWidget(doc, widget.id, { name: "new" });

    expect(result.formValues).toBe(doc.formValues);
  });

  it("leaves form values untouched when the name does not change", () => {
    const widget = makeWidget({ name: "same" });
    const doc = makeModel({ fields: [widget], formValues: { same: "x" } });

    const result = updateWidget(doc, widget.id, { name: "same" });

    expect(result.formValues).toBe(doc.formValues);
  });
});

describe("deleteWidgets", () => {
  it("removes the widgets and the values of fields without widgets", () => {
    const [a, b] = [makeWidget({ name: "a" }), makeWidget({ name: "b" })];
    const doc = makeModel({ fields: [a, b], formValues: { a: "1", b: "2" } });

    const result = deleteWidgets(doc, [a.id]);

    expect(result).toMatchObject({ fields: [b], formValues: { b: "2" } });
  });

  it("keeps the value while another widget shares the name", () => {
    const [a, b] = [makeWidget({ name: "radio" }), makeWidget({ name: "radio" })];
    const doc = makeModel({ fields: [a, b], formValues: { radio: "Yes" } });

    const result = deleteWidgets(doc, [a.id]);

    expect(result.formValues).toEqual({ radio: "Yes" });
  });

  it("drops values that belong to no widget", () => {
    const widget = makeWidget({ name: "a" });
    const doc = makeModel({ fields: [widget], formValues: { a: "1", orphan: "x" } });

    const result = deleteWidgets(doc, []);

    expect(result).toMatchObject({ fields: [widget], formValues: { a: "1" } });
  });
});

describe("setFormValue", () => {
  it("sets a new value", () => {
    const doc = makeModel();

    const result = setFormValue(doc, "agree", true);

    expect(result.formValues).toEqual({ agree: true });
  });

  it("overwrites an existing value", () => {
    const doc = makeModel({ formValues: { choice: ["a"] } });

    const result = setFormValue(doc, "choice", []);

    expect(result.formValues).toEqual({ choice: [] });
  });
});

describe("addAttachment", () => {
  it("appends the attachment", () => {
    const attachment = makeAttachment();
    const doc = makeModel();

    const result = addAttachment(doc, attachment);

    expect(result.attachments).toEqual([attachment]);
  });
});

describe("removeAttachment", () => {
  it("removes the attachment with the given id", () => {
    const [a, b] = [makeAttachment(), makeAttachment()];
    const doc = makeModel({ attachments: [a, b] });

    const result = removeAttachment(doc, a.id);

    expect(result.attachments).toEqual([b]);
  });

  it("changes nothing for an unknown id", () => {
    const doc = makeModel({ attachments: [makeAttachment()] });

    const result = removeAttachment(doc, "missing");

    expect(result.attachments).toEqual(doc.attachments);
  });
});

describe("setLayerVisibility", () => {
  it("records the first change of a source", () => {
    const doc = makeModel();

    const result = setLayerVisibility(doc, "s1", { "1R": false });

    expect(result.layerVisibility).toEqual({ s1: { "1R": false } });
  });

  it("merges with earlier changes and leaves other sources alone", () => {
    const doc = makeModel({ layerVisibility: { s1: { "1R": false }, s2: { "5R": true } } });

    const result = setLayerVisibility(doc, "s1", { "1R": true, "2R": false });

    expect(result.layerVisibility).toEqual({
      s1: { "1R": true, "2R": false },
      s2: { "5R": true },
    });
  });

  it("does not modify the input document", () => {
    const doc = makeModel({ layerVisibility: { s1: { "1R": false } } });

    setLayerVisibility(doc, "s1", { "1R": true });

    expect(doc.layerVisibility).toEqual({ s1: { "1R": false } });
  });
});
