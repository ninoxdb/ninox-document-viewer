import { describe, expect, it } from "vitest";
import { makePage, makeWidget } from "../../../tests/fixtures/factories";
import { HOST_SAMPLE_XFDF } from "../../../tests/fixtures/xfdf/hostSample";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { parseXfdf, XfdfParseError } from "./parseXfdf";

const pages = [makePage({ id: "page-a" }), makePage({ id: "page-b" })];

const square = (name: string, page = 0, extra = "") =>
  `<square page="${page}" rect="0,0,10,10" name="${name}" title="Test User" ${extra}/>`;

const text = (attributes: string, contents = "") =>
  `<text page="0" rect="0,0,10,10" ${attributes}><contents>${contents}</contents></text>`;

describe("parseXfdf", () => {
  it("reads the host sample with squiggly, ink and circle", () => {
    const xml = HOST_SAMPLE_XFDF;
    const result = parseXfdf(xml, pages);
    expect(result.warnings).toEqual([]);
    expect(result.annotations.map((a) => a.type)).toEqual(["squiggly", "ink", "circle"]);
    const [squiggly, ink, circle] = result.annotations;
    expect(squiggly).toMatchObject({
      pageId: "page-a",
      color: "#E44234",
      createdAt: "2026-10-18T15:32:16.000Z",
    });
    expect(squiggly.type === "squiggly" && squiggly.quadPoints).toHaveLength(40);
    expect(squiggly.type === "squiggly" && squiggly.text).toMatch(/\n/);
    expect(ink.type === "ink" && ink.strokes.map((s) => s.length)).toEqual([28, 39]);
    expect(circle).toMatchObject({ type: "circle", strokeWidth: 15, color: "#25D2D1" });
  });

  it("maps the 0-based page index to the page id", () => {
    const { annotations } = parseXfdf(xfdfDocument(square("s1", 1)), pages);
    expect(annotations[0].pageId).toBe("page-b");
  });

  it("skips annotations on pages that do not exist and warns", () => {
    const xml = xfdfDocument(
      square("s1", 2) + '<square rect="0,0,1,1" name="s2"/>' + square("s3", -1),
    );
    const { annotations, warnings } = parseXfdf(xml, pages);
    expect(annotations).toEqual([]);
    expect(warnings).toEqual([
      'Skipped square annotation "s1" on page 2: the document has 2 page(s).',
      'Skipped square annotation "s2" on page (none): the document has 2 page(s).',
      'Skipped square annotation "s3" on page -1: the document has 2 page(s).',
    ]);
  });

  it("attaches replies, including replies to replies, to the thread's annotation", () => {
    const xml = xfdfDocument(
      square("s1") +
        text(
          'name="r1" inreplyto="s1" title="Reviewer" creationdate="D:20260101000000Z"',
          "First",
        ) +
        text('name="r2" inreplyto="r1"', "Second"),
    );
    const { annotations } = parseXfdf(xml, pages);
    expect(annotations).toHaveLength(1);
    expect(annotations[0].replies).toEqual([
      { id: "r1", author: "Reviewer", contents: "First", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "r2", author: "", contents: "Second", createdAt: "" },
    ]);
  });

  it("warns about replies to unknown annotations, including reply cycles", () => {
    const xml = xfdfDocument(
      text('name="r1" inreplyto="missing"') +
        text('name="r2" inreplyto="r3"') +
        text('name="r3" inreplyto="r2"'),
    );
    const { annotations, warnings } = parseXfdf(xml, pages);
    expect(annotations).toEqual([]);
    expect(warnings).toEqual([
      'Skipped reply "r1" to unknown annotation "missing".',
      'Skipped reply "r2" to unknown annotation "r3".',
      'Skipped reply "r3" to unknown annotation "r2".',
    ]);
  });

  it("sets the review status from the latest state annotation", () => {
    const xml = xfdfDocument(
      square("s1") +
        text(
          'name="st2" inreplyto="s1" statemodel="Review" state="Completed" date="D:20260301000000Z"',
        ) +
        text(
          'name="st1" inreplyto="s1" statemodel="Review" state="Rejected" date="D:20260201000000Z"',
        ) +
        text(
          'name="st3" inreplyto="s1" statemodel="Marked" state="Marked" date="D:20260401000000Z"',
        ) +
        text('name="st4" inreplyto="gone" statemodel="Review" state="Accepted"'),
    );
    const { annotations, warnings } = parseXfdf(xml, pages);
    expect(annotations[0].status).toBe("completed");
    expect(annotations[0].replies).toEqual([]);
    expect(warnings).toEqual(['Skipped review state for unknown annotation "gone".']);
  });

  it("reads XFDF add, modify and delete commands", () => {
    const xml =
      `<?xml version="1.0" encoding="UTF-8" ?><xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">` +
      `<add>${square("s1")}</add>` +
      `<modify>${square("s1", 0, 'color="#00FF00"')}${square("s2")}</modify>` +
      `<delete><id page="0">s3</id><id page="1"> s4 </id><other>x</other><id page="0"></id></delete></xfdf>`;
    const result = parseXfdf(xml, pages);
    expect(result.annotations.map((a) => [a.id, a.color])).toEqual([
      ["s1", "#00FF00"],
      ["s2", "#000000"],
    ]);
    expect(result.deletedIds).toEqual(["s3", "s4"]);
  });

  it("skips unsupported annotation types with a warning and popups silently", () => {
    const xml = xfdfDocument(
      '<sound page="0" rect="0,0,1,1" name="c1"/><popup page="0" rect="0,0,1,1"/><redact page="0" rect="0,0,1,1"/>',
    );
    expect(parseXfdf(xml, pages).warnings).toEqual([
      'Skipped unsupported annotation type "sound" (c1).',
      'Skipped unsupported annotation type "redact" ().',
    ]);
  });

  // spec AP3.5: carets are supported now (was "Skipped unsupported annotation type caret").
  it("reads carets instead of skipping them", () => {
    const xml = xfdfDocument('<caret page="0" rect="0,0,1,1" name="c1"/>');
    const result = parseXfdf(xml, pages);
    expect(result.warnings).toEqual([]);
    expect(result.annotations.map((a) => [a.id, a.type])).toEqual([["c1", "caret"]]);
  });

  it("continues after a broken annotation", () => {
    const xml = xfdfDocument('<line page="0" name="l1"/>' + square("s1"));
    const { annotations, warnings } = parseXfdf(xml, pages);
    expect(annotations.map((a) => a.id)).toEqual(["s1"]);
    expect(warnings).toHaveLength(1);
  });

  it("reads nested field names and multiple values", () => {
    const fields =
      '<fields><field name="person"><field name="name"><value>Jane</value></field>' +
      '<field name="address"><field name="city"><value>Town</value></field></field></field>' +
      '<field name="langs"><value>en</value><value>fr</value></field>' +
      '<field name="empty"></field><field><value>anonymous</value></field></fields>';
    const { formValues } = parseXfdf(xfdfDocument("", fields), pages);
    expect(formValues).toEqual({
      "person.name": "Jane",
      "person.address.city": "Town",
      langs: ["en", "fr"],
      empty: "",
    });
  });

  it("converts field values to model types when widgets are given", () => {
    const fields =
      '<fields><field name="agree"><value>Yes</value></field><field name="optOut"><value>Off</value></field>' +
      '<field name="plan"><value>Off</value></field><field name="size"><value>L</value></field>' +
      '<field name="langs"><value>en</value></field><field name="none"></field><field name="multi"><value>a</value><value>b</value></field>' +
      '<field name="title"><value>a</value><value>b</value></field><field name="other"><value>x</value></field></fields>';
    const widgets = [
      makeWidget({ name: "agree", type: "checkbox" }),
      makeWidget({ name: "optOut", type: "checkbox" }),
      makeWidget({ name: "plan", type: "radio" }),
      makeWidget({ name: "size", type: "radio" }),
      makeWidget({ name: "langs", type: "listbox" }),
      makeWidget({ name: "none", type: "listbox" }),
      makeWidget({ name: "multi", type: "listbox" }),
      makeWidget({ name: "title", type: "text" }),
    ];
    expect(parseXfdf(xfdfDocument("", fields), pages, widgets).formValues).toEqual({
      agree: true,
      optOut: false,
      plan: "",
      size: "L",
      langs: ["en"],
      none: [],
      multi: ["a", "b"],
      title: "a",
      other: "x",
    });
  });

  it("warns when the root element is not xfdf but still reads it", () => {
    const xml = `<other xmlns="http://ns.adobe.com/xfdf/"><annots>${square("s1")}</annots></other>`;
    const result = parseXfdf(xml, pages);
    expect(result.warnings).toEqual(["Root element is <other>, expected <xfdf>."]);
    expect(result.annotations).toHaveLength(1);
  });

  it("throws XfdfParseError for empty input", () => {
    expect(() => parseXfdf("  ", pages)).toThrow(XfdfParseError);
  });

  it("throws XfdfParseError for input that is not XML", () => {
    expect(() => parseXfdf('{"annots": []}', pages)).toThrow(XfdfParseError);
    expect(() => parseXfdf("<xfdf><annots></xfdf>", pages)).toThrow(/not well-formed/);
  });
});

describe("XfdfParseError", () => {
  it("is an Error with its own name", () => {
    const error = new XfdfParseError("broken");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("XfdfParseError");
    expect(error.message).toBe("broken");
  });
});
