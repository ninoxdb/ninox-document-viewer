/**
 * spec-live-check-2 L2-1..L2-3, L2-5: `resizeWidget(doc, id, rect)` turns the rectangle a resize
 * drag asks for into the committed document. Check boxes and radio buttons stay square (side =
 * longest side, at least 8) around their fixed top-left corner, captions follow, a radio resize
 * applies to the whole group; every other widget takes the free rectangle.
 */
import { describe, expect, it } from "vitest";
import { makeModel, makePage, makeWidget } from "../../../tests/fixtures/factories";
import { createWidget } from "../annotations/create";
import {
  addRadioGroup,
  addWithCaption,
  captionRect,
  resizeWidget,
  setFontSize,
} from "./formDesign";
import type { DocumentModel, FormWidget, PdfRect } from "./types";

type Caption = FormWidget & { text?: string };

const BOX: PdfRect = [100, 688, 112, 700];

const doc2 = (fields: FormWidget[] = []): DocumentModel =>
  makeModel({
    pages: [makePage({ id: "page-1" }), makePage({ id: "page-2" })],
    fields,
  });

const checkbox = (rect: PdfRect = BOX, fontSize = 10): FormWidget => ({
  ...createWidget("page-1", "checkbox", rect, "agree", "Yes"),
  fontSize,
});

const find = (doc: DocumentModel, id: string) => doc.fields.find((w) => w.id === id)!;
const captionOf = (doc: DocumentModel, boxId: string) =>
  doc.fields.find((w) => w.captionOf === boxId)! as Caption;
const side = (r: PdfRect) => [r[2] - r[0], r[3] - r[1]];

/** A check box with caption "Ja oder nein" in a caption font size of 14 (differs from the box). */
function withCheckbox(): { doc: DocumentModel; box: FormWidget } {
  const box = checkbox();
  const doc = addWithCaption(doc2(), box, "Ja oder nein");
  const caption = captionOf(doc, box.id);
  return {
    box,
    doc: {
      ...doc,
      fields: doc.fields.map((w) =>
        w.id === caption.id
          ? { ...w, fontSize: 14, rect: captionRect(box.rect, 14, "Ja oder nein") }
          : w,
      ),
    },
  };
}

describe("resizeWidget", () => {
  describe("check box (L2-1)", () => {
    it("takes the longer requested side and keeps the top-left corner", () => {
      const { doc, box } = withCheckbox();

      const wide = find(resizeWidget(doc, box.id, [100, 690, 160, 700]), box.id).rect;
      const tall = find(resizeWidget(doc, box.id, [100, 650, 110, 700]), box.id).rect;

      expect(wide).toEqual([100, 640, 160, 700]);
      expect(tall).toEqual([100, 650, 150, 700]);
    });

    it("is at least 8 units square", () => {
      const { doc, box } = withCheckbox();

      const rect = find(resizeWidget(doc, box.id, [100, 695, 102, 700]), box.id).rect;

      expect(side(rect)).toEqual([8, 8]);
      expect([rect[0], rect[3]]).toEqual([100, 700]);
    });

    it("keeps the font size of box and caption", () => {
      const { doc, box } = withCheckbox();

      const next = resizeWidget(doc, box.id, [100, 650, 150, 700]);

      expect(find(next, box.id).fontSize).toBe(10);
      expect(captionOf(next, box.id).fontSize).toBe(14);
    });

    it("does not change the input document", () => {
      const { doc, box } = withCheckbox();
      const before = structuredClone(doc);

      resizeWidget(doc, box.id, [100, 650, 150, 700]);

      expect(doc).toEqual(before);
    });
  });

  describe("caption (L2-2)", () => {
    it("moves to captionRect of the new box with its own font size and text", () => {
      const { doc, box } = withCheckbox();

      const next = resizeWidget(doc, box.id, [100, 650, 150, 700]);

      const newBox = find(next, box.id).rect;
      expect(captionOf(next, box.id).rect).toEqual(captionRect(newBox, 14, "Ja oder nein"));
      expect(captionOf(next, box.id).rect[0]).toBeGreaterThan(newBox[2]);
      expect(captionOf(next, box.id).text).toBe("Ja oder nein");
    });

    it("leaves a box without caption alone and changes nothing else", () => {
      const other = makeWidget({ pageId: "page-1", type: "text", rect: [10, 10, 80, 30] });
      const box = checkbox();
      const doc = doc2([box, other]);

      const next = resizeWidget(doc, box.id, [100, 650, 150, 700]);

      expect(next.fields).toHaveLength(2);
      expect(find(next, box.id).rect).toEqual([100, 650, 150, 700]);
      expect(find(next, other.id)).toEqual(other);
    });
  });

  describe("radio group (L2-3)", () => {
    function group() {
      let doc = addRadioGroup(doc2(), "page-1", { x: 100, y: 700 }, ["A", "B", "C"]);
      const name = doc.fields.find((w) => w.type === "radio")!.name;
      // A fourth button of the same group on another page, at another size.
      const far = {
        ...createWidget("page-2", "radio", [300, 400, 320, 420], name, "D"),
        fontSize: 10,
      };
      doc = addWithCaption(doc, far, "D");
      const radios = doc.fields.filter((w) => w.type === "radio");
      return { doc, radios, name };
    }

    it("resizes every radio widget of the field to the same side, each keeping its top-left", () => {
      const { doc, radios } = group();
      const second = radios[1];
      const [x1, , , y2] = second.rect;

      const next = resizeWidget(doc, second.id, [x1, y2 - 30, x1 + 20, y2]);

      for (const r of radios) {
        const now = find(next, r.id).rect;
        expect(side(now), r.exportValue).toEqual([30, 30]);
        expect([now[0], now[3]], r.exportValue).toEqual([r.rect[0], r.rect[3]]);
      }
    });

    it("moves each caption next to its own button (also on the other page)", () => {
      const { doc, radios } = group();
      const second = radios[1];
      const [x1, , , y2] = second.rect;

      const next = resizeWidget(doc, second.id, [x1, y2 - 30, x1 + 20, y2]);

      for (const r of radios) {
        const caption = captionOf(next, r.id);
        expect(caption.rect, r.exportValue).toEqual(
          captionRect(find(next, r.id).rect, caption.fontSize, caption.text ?? ""),
        );
      }
    });

    it("leaves other radio groups and check boxes alone", () => {
      const { doc, radios } = group();
      const otherGroup = {
        ...createWidget("page-1", "radio", [200, 500, 212, 512], "Other Group", "X"),
      };
      const check = checkbox([50, 300, 62, 312]);
      const full = { ...doc, fields: [...doc.fields, otherGroup, check] };

      const next = resizeWidget(full, radios[0].id, [100, 650, 150, 700]);

      expect(find(next, otherGroup.id)).toEqual(otherGroup);
      expect(find(next, check.id)).toEqual(check);
    });
  });

  describe("other widget types (L2-5)", () => {
    it.each(["text", "combobox", "listbox", "signature"] as const)(
      "a %s takes the requested free rectangle and nothing else moves",
      (type) => {
        const widget = makeWidget({ pageId: "page-1", type, rect: [50, 600, 150, 620] });
        const { doc: base, box } = withCheckbox();
        const doc = { ...base, fields: [...base.fields, widget] };

        const next = resizeWidget(doc, widget.id, [50, 580, 230, 620]);

        expect(find(next, widget.id).rect).toEqual([50, 580, 230, 620]);
        expect(find(next, widget.id).fontSize).toBe(widget.fontSize);
        expect(find(next, box.id)).toEqual(find(doc, box.id));
        expect(captionOf(next, box.id)).toEqual(captionOf(doc, box.id));
      },
    );

    it("a caption label itself resizes freely and does not move its box", () => {
      const { doc, box } = withCheckbox();
      const caption = captionOf(doc, box.id);

      const next = resizeWidget(doc, caption.id, [
        caption.rect[0],
        caption.rect[1] - 5,
        caption.rect[2] + 40,
        caption.rect[3],
      ]);

      expect(find(next, caption.id).rect).toEqual([
        caption.rect[0],
        caption.rect[1] - 5,
        caption.rect[2] + 40,
        caption.rect[3],
      ]);
      expect(find(next, box.id).rect).toEqual(box.rect);
    });
  });
});

describe("setFontSize", () => {
  it("sets the size of a plain field and leaves other fields and the rectangle alone", () => {
    const text = makeWidget({ id: "w-text", rect: [10, 10, 110, 30] });
    const other = makeWidget({ id: "w-other" });
    const doc = makeModel({ pages: [makePage({ id: "page-1" })], fields: [text, other] });

    const next = setFontSize(doc, "w-text", 18);

    expect(find(next, "w-text")).toMatchObject({ fontSize: 18, rect: [10, 10, 110, 30] });
    expect(find(next, "w-other")).toBe(other);
  });

  it("only sets the size of a check box when it is 0 (auto) and keeps its square", () => {
    const box = checkbox();
    const doc = addWithCaption(doc2(), box, "Ja");

    const next = setFontSize(doc, box.id, 0);

    expect(find(next, box.id)).toMatchObject({ fontSize: 0, rect: BOX });
  });

  it("returns the same document for an unknown id", () => {
    const doc = doc2([checkbox()]);

    expect(setFontSize(doc, "missing", 12)).toBe(doc);
  });
});
