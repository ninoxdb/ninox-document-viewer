/**
 * spec AP2.5 and AP3.5: XFDF for callouts and carets.
 * - Callout: `<freetext intent="FreeTextCallout" callout="x1,y1,x2,y2[,x3,y3]" head="…" fringe="…">`
 *   with the usual freetext attributes; the geometry is mirrored in `ndv-data` (key `callout`), which
 *   the new reader accepts (no warning) and an older reader rejects (→ read-only).
 * - Caret: `<caret symbol="None|P" fringe="…">` with its comment and replies; a replace mark is the
 *   caret plus a `<strikeout inreplyto=<caret id> replyType="group">` and reads back as ONE caret
 *   with `replaced`; Acrobat-style input in either group direction collapses the same way.
 */
import { describe, expect, it } from "vitest";
import {
  CALLOUT,
  CALLOUT_XFDF,
  CARET,
  INSERT_CARET_XFDF,
  replaceXfdf,
} from "../../../tests/fixtures/calloutCaretPdfs";
import { makeModel, makePage } from "../../../tests/fixtures/factories";
import { XFDF_NAMESPACE } from "../../../tests/fixtures/xfdf/xfdf";
import type { Annotation } from "../model/types";
import { parseXfdf } from "./parseXfdf";
import { readCustomData } from "./readElement";
import { serializeXfdf } from "./serializeXfdf";

const pages = [makePage({ id: "page-a", width: 600, height: 800 })];

function annotElements(xml: string): Element[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  return Array.from(doc.getElementsByTagNameNS(XFDF_NAMESPACE, "annots")[0].children);
}

/** Serializes the annotations and parses the result again. */
function roundTrip(annotations: Annotation[]) {
  const xml = serializeXfdf(makeModel({ pages, annotations }));
  return { xml, result: parseXfdf(xml, pages) };
}

const numbers = (value: string | null) => (value ?? "").split(",").map(Number);

describe("callout XFDF (AP2.5)", () => {
  it("reads an Acrobat-style callout as one editable free text with a callout", () => {
    const { annotations, warnings } = parseXfdf(CALLOUT_XFDF, pages);

    expect(warnings).toEqual([]);
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({ type: "freetext", id: "x-callout", text: CALLOUT.text });
    expect(annotations[0]).toHaveProperty("callout");
    expect((annotations[0] as { callout?: unknown }).callout).toBeTruthy();
  });

  it("reads the 4-number form without a knee", () => {
    const xml = CALLOUT_XFDF.replace(CALLOUT.cl.join(","), "110,510,180,600");
    const { annotations, warnings } = parseXfdf(xml, pages);

    expect(warnings).toEqual([]);
    expect((annotations[0] as { callout?: unknown }).callout).toBeTruthy();
  });

  it("writes intent, callout, head and fringe and keeps the free text attributes", () => {
    const [callout] = parseXfdf(CALLOUT_XFDF, pages).annotations;
    const { xml } = roundTrip([callout]);
    const [element] = annotElements(xml);

    expect(element.localName).toBe("freetext");
    expect(element.getAttribute("intent")).toBe("FreeTextCallout");
    expect(numbers(element.getAttribute("callout"))).toEqual([...CALLOUT.cl]);
    expect(element.getAttribute("head")).toBe("OpenArrow");
    expect(numbers(element.getAttribute("fringe"))).toEqual([...CALLOUT.rd]);
    expect(numbers(element.getAttribute("rect"))).toEqual([...CALLOUT.rect]);
    for (const name of ["width", "TextColor", "FontSize"])
      expect(element.hasAttribute(name)).toBe(true);
    expect(element.getElementsByTagNameNS(XFDF_NAMESPACE, "defaultappearance")).toHaveLength(1);
  });

  it("mirrors the callout geometry in ndv-data under the key callout", () => {
    const [callout] = parseXfdf(CALLOUT_XFDF, pages).annotations;
    const [element] = annotElements(roundTrip([callout]).xml);

    const ndvData = readCustomData(element)["ndv-data"];
    expect(typeof ndvData, "ndv-data present").toBe("string");
    expect(Object.keys(JSON.parse(ndvData as string))).toContain("callout");
  });

  it("round-trips a callout losslessly and the reader accepts its own mirror", () => {
    const [callout] = parseXfdf(CALLOUT_XFDF, pages).annotations;

    const { result } = roundTrip([callout]);

    expect(result.warnings).toEqual([]);
    expect(result.annotations).toEqual([callout]);
    expect(result.annotations[0]).toHaveProperty("callout");
  });

  it("a plain text box gets no callout attributes (guard)", () => {
    const plain = CALLOUT_XFDF.replace(
      / intent="[^"]*" callout="[^"]*" head="[^"]*" fringe="[^"]*"/,
      "",
    );
    const [text] = parseXfdf(plain, pages).annotations;
    const [element] = annotElements(roundTrip([text]).xml);

    expect(element.hasAttribute("callout")).toBe(false);
    expect(element.hasAttribute("intent")).toBe(false);
    expect(text).not.toHaveProperty("callout");
  });
});

describe("caret XFDF (AP3.5)", () => {
  it("reads an insert caret with its comment and replies", () => {
    const { annotations, warnings } = parseXfdf(INSERT_CARET_XFDF, pages);

    expect(warnings).toEqual([]);
    expect(annotations).toHaveLength(1);
    expect(annotations[0]).toMatchObject({
      type: "caret",
      id: "x-caret",
      contents: CARET.insertion,
      replies: [{ id: "x-caret-reply", contents: "Agreed" }],
    });
    expect(annotations[0]).not.toHaveProperty("replaced");
  });

  it("writes symbol and fringe and round-trips an insert caret", () => {
    const [caret] = parseXfdf(INSERT_CARET_XFDF, pages).annotations;

    const { xml, result } = roundTrip([caret]);
    const [element] = annotElements(xml);

    expect(element.localName).toBe("caret");
    expect(element.getAttribute("symbol")).toBe("P");
    expect(numbers(element.getAttribute("fringe"))).toEqual([1, 1, 1, 1]);
    expect(result.warnings).toEqual([]);
    expect(result.annotations).toEqual([caret]);
  });

  it.each(["caret", "strikeout"] as const)(
    "collapses a replace mark whose %s is the group parent into one caret with replaced",
    (parent) => {
      const { annotations, warnings } = parseXfdf(replaceXfdf(parent), pages);

      expect(warnings).toEqual([]);
      expect(annotations).toHaveLength(1);
      const [caret] = annotations;
      expect(caret).toMatchObject({ type: "caret", contents: CARET.replacement });
      const replaced = (caret as { replaced?: { quadPoints: number[] } }).replaced;
      expect(replaced?.quadPoints).toHaveLength(8);
      expect([...(replaced?.quadPoints ?? [])].sort((a, b) => a - b)).toEqual(
        [...CARET.quad].sort((a, b) => a - b),
      );
    },
  );

  it("writes a replace mark as the caret plus a grouped strike-out with id `${id}-s`", () => {
    const [caret] = parseXfdf(replaceXfdf("caret"), pages).annotations;

    const { xml, result } = roundTrip([caret]);
    const elements = annotElements(xml);

    const caretEl = elements.find((e) => e.localName === "caret");
    const strikes = elements.filter((e) => e.localName === "strikeout");
    expect(caretEl?.getAttribute("name")).toBe(caret.id);
    expect(caretEl?.getAttribute("symbol")).toBe("None");
    expect(caretEl?.hasAttribute("fringe")).toBe(true);
    expect(strikes).toHaveLength(1);
    expect(strikes[0].getAttribute("name")).toBe(`${caret.id}-s`);
    expect(strikes[0].getAttribute("inreplyto")).toBe(caret.id);
    expect(strikes[0].getAttribute("replyType")).toBe("group");
    expect(numbers(strikes[0].getAttribute("coords"))).toHaveLength(8);
    expect(result.warnings).toEqual([]);
    expect(result.annotations).toEqual([caret]);
  });

  it("a plain strike-out without a group link stays a strike-out (guard)", () => {
    const xml = replaceXfdf("caret")
      .replace(/<caret[^>]*>.*?<\/caret>/, "")
      .replace(/ inreplyto="x-caret" replyType="group"/, "");
    const { annotations } = parseXfdf(xml, pages);

    expect(annotations.map((a) => a.type)).toEqual(["strikeout"]);
  });
});
