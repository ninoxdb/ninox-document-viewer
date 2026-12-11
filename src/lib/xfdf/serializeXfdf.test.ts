import { HOST_SAMPLE_XFDF } from "../../../tests/fixtures/xfdf/hostSample";
import { describe, expect, it } from "vitest";
import type {
  FreeTextAnnotation,
  LineAnnotation,
  StampAnnotation,
  TextMarkupAnnotation,
} from "../model/types";
import {
  makeAnnotation,
  makeInk,
  makeModel,
  makePage,
  makeSquare,
  makeWidget,
} from "../../../tests/fixtures/factories";
import {
  ALL_ANNOTATION_TYPES,
  arbitraryAnnotation,
  createRandom,
} from "../../../tests/fixtures/xfdf/arbitrary";
import { XFDF_NAMESPACE } from "../../../tests/fixtures/xfdf/xfdf";
import { parseXfdf } from "./parseXfdf";
import { serializeXfdf } from "./serializeXfdf";

const ROUNDS_PER_TYPE = 40;

function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, "application/xml");
}

function annotElements(xml: string): Element[] {
  return Array.from(parseXml(xml).getElementsByTagNameNS(XFDF_NAMESPACE, "annots")[0].children);
}

describe("serializeXfdf", () => {
  it("writes the stored XFDF document skeleton", () => {
    const xml = serializeXfdf(makeModel());
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8" ?><xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">' +
        '<fields /><annots /><pages><defmtx matrix="1,0,0,-1,0,841.89" /></pages></xfdf>',
    );
  });

  it("writes deleted names as a <delete> command that parseXfdf reads back", () => {
    const xml = serializeXfdf(makeModel(), ["gone-1", "0:7R"]);

    expect(xml).toContain("<delete><id>gone-1</id><id>0:7R</id></delete>");
    expect(parseXfdf(xml, makeModel().pages).deletedIds).toEqual(["gone-1", "0:7R"]);
    expect(serializeXfdf(makeModel())).not.toContain("<delete");
  });

  it("omits the default matrix for a model without pages", () => {
    expect(serializeXfdf(makeModel({ pages: [] }))).not.toContain("<pages>");
  });

  it("writes common attributes with the stored attribute names and PDF dates", () => {
    const square = makeSquare({
      id: "s1",
      locked: true,
      opacity: 0.5,
      subject: "Rectangle",
      dash: [3, 2],
      fillColor: "#00FF00",
      contents: "Look",
    });
    const [element] = annotElements(serializeXfdf(makeModel({ annotations: [square] })));
    expect(element.localName).toBe("square");
    expect(Object.fromEntries(Array.from(element.attributes, (a) => [a.name, a.value]))).toEqual({
      page: "0",
      rect: "100,100,200,150",
      color: "#E44234",
      flags: "print,locked",
      name: "s1",
      title: "Test User",
      subject: "Rectangle",
      date: "D:20260101100000Z",
      creationdate: "D:20260101100000Z",
      opacity: "0.5",
      width: "2",
      "interior-color": "#00FF00",
      style: "dash",
      dashes: "3,2",
    });
    expect(element.textContent).toBe("Look");
    expect(element.getElementsByTagName("trn-custom-data")).toHaveLength(0);
  });

  it("writes ink gestures like the host sample", () => {
    const xml = serializeXfdf(makeModel({ annotations: [makeInk({ id: "i1" })] }));
    expect(xml).toContain("<inklist><gesture>10,10;30,40;60,60</gesture></inklist>");
    expect(xml).toContain('width="3"');
  });

  it("writes line endings as head and tail", () => {
    const line = makeAnnotation<LineAnnotation>({
      type: "line",
      start: { x: 1, y: 2 },
      end: { x: 3, y: 4 },
      strokeWidth: 1,
      lineStart: "Circle",
      lineEnd: "ClosedArrow",
      dash: [],
      fillColor: null,
    });
    const [element] = annotElements(serializeXfdf(makeModel({ annotations: [line] })));
    expect(element.getAttribute("start")).toBe("1,2");
    expect(element.getAttribute("end")).toBe("3,4");
    expect(element.getAttribute("head")).toBe("Circle");
    expect(element.getAttribute("tail")).toBe("ClosedArrow");
    expect(element.hasAttribute("interior-color")).toBe(false);
  });

  it("writes free text with contents, default appearance and default style", () => {
    const freetext = makeAnnotation<FreeTextAnnotation>({
      type: "freetext",
      text: "Hello",
      font: { family: "Helvetica", size: 12, bold: false, italic: false },
      textColor: "#E44234",
      align: "left",
      fillColor: null,
      borderWidth: 0,
    });
    const xml = serializeXfdf(makeModel({ annotations: [freetext] }));
    expect(xml).toContain('TextColor="#E44234" FontSize="12"');
    expect(xml).toContain("<contents>Hello</contents>");
    expect(xml).toContain(
      "<defaultappearance>/Helv 12 Tf 0.8941 0.2588 0.2039 rg</defaultappearance>",
    );
    expect(xml).toContain(
      "<defaultstyle>font: Helvetica 12pt; text-align: left; color: #E44234</defaultstyle>",
    );
  });

  it("writes the marked text of text markups as preview data", () => {
    const markup = makeAnnotation<TextMarkupAnnotation>({
      type: "squiggly",
      quadPoints: [0, 1, 1, 1, 0, 0, 1, 0],
      text: "word",
    });
    const [element] = annotElements(serializeXfdf(makeModel({ annotations: [markup] })));
    expect(element.getAttribute("coords")).toBe("0,1,1,1,0,0,1,0");
    expect(JSON.parse(element.firstElementChild?.getAttribute("bytes") ?? "")).toEqual({
      "trn-annot-preview": "word",
    });
  });

  it("writes image stamps as imagedata and standard text stamps as icon", () => {
    const image = makeAnnotation<StampAnnotation>({
      type: "stamp",
      appearance: { kind: "image", dataUrl: "data:image/png;base64,AAAA" },
      isSignature: false,
      rotation: 90,
      color: "#000000",
    });
    const text = makeAnnotation<StampAnnotation>({
      type: "stamp",
      appearance: { kind: "text", label: "APPROVED", color: "#2E7D32" },
      isSignature: false,
      rotation: 0,
      color: "#2E7D32",
    });
    const [imageElement, textElement] = annotElements(
      serializeXfdf(makeModel({ annotations: [image, text] })),
    );
    expect(imageElement.getElementsByTagName("imagedata")[0].textContent).toBe(
      "data:image/png;base64,AAAA",
    );
    expect(imageElement.getAttribute("rotation")).toBe("270");
    expect(textElement.getAttribute("icon")).toBe("Approved");
    expect(textElement.hasAttribute("rotation")).toBe(false);
  });

  it("stores model-only properties as ndv-data in trn-custom-data", () => {
    const stamp = makeAnnotation<StampAnnotation>({
      type: "stamp",
      appearance: {
        kind: "ink",
        strokes: [[{ x: 0, y: 0 }]],
        color: "#000000",
        strokeWidth: 2,
        aspectRatio: 3,
      },
      isSignature: true,
      rotation: 0,
      sourceId: "12R",
    });
    const [element] = annotElements(serializeXfdf(makeModel({ annotations: [stamp] })));
    const bytes = JSON.parse(element.firstElementChild?.getAttribute("bytes") ?? "");
    expect(JSON.parse(bytes["ndv-data"])).toEqual({
      appearance: stamp.appearance,
      isSignature: true,
      sourceId: "12R",
    });
  });

  it("writes replies and review status as text annotations replying to the parent", () => {
    const square = makeSquare({
      id: "s1",
      status: "completed",
      replies: [
        { id: "r1", author: "Reviewer", contents: "Done", createdAt: "2026-01-02T00:00:00.000Z" },
      ],
    });
    const [, reply, state] = annotElements(serializeXfdf(makeModel({ annotations: [square] })));
    expect(reply.localName).toBe("text");
    expect(reply.getAttribute("inreplyto")).toBe("s1");
    expect(reply.getAttribute("name")).toBe("r1");
    expect(reply.getAttribute("title")).toBe("Reviewer");
    expect(reply.textContent).toBe("Done");
    expect(state.getAttribute("inreplyto")).toBe("s1");
    expect(state.getAttribute("statemodel")).toBe("Review");
    expect(state.getAttribute("state")).toBe("Completed");
    expect(state.getAttribute("flags")).toContain("hidden");
  });

  it("dates a state annotation by creation time when the modification time is unknown", () => {
    const square = makeSquare({ status: "accepted", modifiedAt: "" });
    const [, state] = annotElements(serializeXfdf(makeModel({ annotations: [square] })));
    expect(state.getAttribute("date")).toBe("D:20260101100000Z");
  });

  it("skips annotations whose page is not in the model", () => {
    const xml = serializeXfdf(makeModel({ annotations: [makeSquare({ pageId: "elsewhere" })] }));
    expect(xml).toContain("<annots />");
  });

  it("skips annotations without usable geometry", () => {
    const broken = makeSquare({ rect: [Number.NaN, 0, 1, 1] });
    const xml = serializeXfdf(makeModel({ annotations: [broken, makeSquare({ id: "ok" })] }));
    expect(annotElements(xml).map((element) => element.getAttribute("name"))).toEqual(["ok"]);
  });

  it("round-trips ink without strokes and polygons with a single vertex", () => {
    const ink = makeInk({ strokes: [] });
    const polygon = makeAnnotation({
      type: "polygon",
      vertices: [{ x: 1, y: 1 }],
      strokeWidth: 1,
      fillColor: null,
      dash: [],
    });
    const model = makeModel({ annotations: [ink, polygon] });
    expect(parseXfdf(serializeXfdf(model), model.pages).annotations).toEqual([ink, polygon]);
  });

  it("writes form values as nested fields with export values", () => {
    const model = makeModel({
      fields: [
        makeWidget({ name: "agree", type: "checkbox", exportValue: "On" }),
        makeWidget({ name: "plan", type: "radio" }),
      ],
      formValues: {
        "person.name": "Jane",
        "person.city": "Town",
        agree: true,
        unknownBox: true,
        optOut: false,
        plan: "",
        langs: ["en", "fr"],
        empty: [],
      },
    });
    const fields = parseXml(serializeXfdf(model)).getElementsByTagNameNS(
      XFDF_NAMESPACE,
      "fields",
    )[0];
    expect(fields.outerHTML).toContain(
      '<field name="person"><field name="name"><value>Jane</value></field><field name="city"><value>Town</value></field></field>',
    );
    expect(fields.outerHTML).toContain('<field name="agree"><value>On</value></field>');
    expect(fields.outerHTML).toContain('<field name="unknownBox"><value>Yes</value></field>');
    expect(fields.outerHTML).toContain('<field name="optOut"><value>Off</value></field>');
    expect(fields.outerHTML).toContain('<field name="plan"><value>Off</value></field>');
    expect(fields.outerHTML).toContain(
      '<field name="langs"><value>en</value><value>fr</value></field>',
    );
    expect(fields.outerHTML).toContain('<field name="empty"/>');
  });

  it("escapes markup characters and drops characters XML cannot hold", () => {
    const square = makeSquare({ author: 'A & "B" <C>\n', contents: "x\u0001y\r\n</contents>" });
    const xml = serializeXfdf(makeModel({ annotations: [square] }));
    expect(parseXml(xml).getElementsByTagName("parsererror")).toHaveLength(0);
    const [annotation] = parseXfdf(xml, makeModel().pages).annotations;
    expect(annotation.author).toBe('A & "B" <C>\n');
    expect(annotation.contents).toBe("x\u0001y\r\n</contents>");
  });

  it("round-trips the author id of annotations and replies", () => {
    const square = makeSquare({
      id: "owned",
      author: "Anna Berg",
      authorId: "u-anna",
      replies: [
        {
          id: "r1",
          author: "Ben Kraus",
          authorId: "u-ben",
          contents: "Reply",
          createdAt: "2026-01-02T00:00:00.000Z",
        },
      ],
    });
    const model = makeModel({ annotations: [square] });

    const [annotation] = parseXfdf(serializeXfdf(model), model.pages).annotations;

    expect(annotation.authorId).toBe("u-anna");
    expect(annotation.replies[0].authorId).toBe("u-ben");
  });

  it("round-trips the host sample through parse and serialize", () => {
    const pages = [makePage({ id: "page-1" })];
    const original = parseXfdf(HOST_SAMPLE_XFDF, pages);
    const model = makeModel({ pages, annotations: original.annotations });
    expect(parseXfdf(serializeXfdf(model), pages).annotations).toEqual(original.annotations);
  });

  it("round-trips form values when widgets are given", () => {
    const fields = [
      makeWidget({ name: "agree", type: "checkbox" }),
      makeWidget({ name: "optOut", type: "checkbox" }),
      makeWidget({ name: "plan", type: "radio" }),
      makeWidget({ name: "langs", type: "listbox" }),
      makeWidget({ name: "none", type: "listbox" }),
      makeWidget({ name: "person.name", type: "text" }),
      makeWidget({ name: "country", type: "combobox" }),
    ];
    const formValues = {
      agree: true,
      optOut: false,
      plan: "",
      langs: ["en", "fr"],
      none: [],
      "person.name": "Jane",
      country: "AT",
    };
    const model = makeModel({ fields, formValues });
    expect(parseXfdf(serializeXfdf(model), model.pages, fields).formValues).toEqual(formValues);
  });

  describe.each(ALL_ANNOTATION_TYPES)("round trip of %s annotations", (type) => {
    it(`parseXfdf(serializeXfdf(model)) returns ${ROUNDS_PER_TYPE} random annotations unchanged`, () => {
      const random = createRandom(type.length * 7919 + type.charCodeAt(0));
      const pages = [makePage({ id: "page-1" }), makePage({ id: "page-2" })];
      const annotations = Array.from({ length: ROUNDS_PER_TYPE }, (_, index) =>
        arbitraryAnnotation(random, type, random.pick(["page-1", "page-2"]), index),
      );
      const model = makeModel({ pages, annotations });
      const result = parseXfdf(serializeXfdf(model), pages);
      expect(result.warnings).toEqual([]);
      expect(result.annotations).toEqual(annotations);
    });
  });
});
