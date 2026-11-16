import { describe, expect, it } from "vitest";
import { xmlElement } from "../../../tests/fixtures/xlsx/factories";
import { XlsxRenderError } from "./errors";
import {
  booleanAttribute,
  childNamed,
  childrenNamed,
  decodeOoxmlEscapes,
  numberAttribute,
  parseXmlPart,
  relationshipId,
  stringItemText,
} from "./xml";

describe("parseXmlPart", () => {
  it("returns the document element", () => {
    expect(parseXmlPart("<root><a/></root>", "part.xml").localName).toBe("root");
  });

  it("throws corrupt for malformed XML", () => {
    expect(() => parseXmlPart("<root><a></root>", "part.xml")).toThrow(XlsxRenderError);
    expect(() => parseXmlPart("<root><a></root>", "part.xml")).toThrow(/part\.xml/);
  });
});

describe("childrenNamed", () => {
  it("matches direct children by local name across namespaces", () => {
    const root = xmlElement('<r xmlns:x="urn:x"><x:row/><row/><other><row/></other></r>');

    expect(childrenNamed(root, "row")).toHaveLength(2);
  });

  it("returns an empty list for a missing parent", () => {
    expect(childrenNamed(null, "row")).toEqual([]);
  });
});

describe("childNamed", () => {
  it("returns the first matching child or null", () => {
    const root = xmlElement('<r><a id="1"/><a id="2"/></r>');

    expect(childNamed(root, "a")?.getAttribute("id")).toBe("1");
    expect(childNamed(root, "b")).toBeNull();
    expect(childNamed(null, "a")).toBeNull();
  });
});

describe("numberAttribute", () => {
  it("reads finite numbers", () => {
    expect(numberAttribute(xmlElement('<a v="1.5"/>'), "v")).toBe(1.5);
    expect(numberAttribute(xmlElement('<a v="-3"/>'), "v")).toBe(-3);
  });

  it("returns undefined for missing, empty or invalid values", () => {
    expect(numberAttribute(xmlElement("<a/>"), "v")).toBeUndefined();
    expect(numberAttribute(xmlElement('<a v=" "/>'), "v")).toBeUndefined();
    expect(numberAttribute(xmlElement('<a v="abc"/>'), "v")).toBeUndefined();
    expect(numberAttribute(null, "v")).toBeUndefined();
  });
});

describe("booleanAttribute", () => {
  it("reads 1/true and 0/false", () => {
    expect(booleanAttribute(xmlElement('<a v="1"/>'), "v", false)).toBe(true);
    expect(booleanAttribute(xmlElement('<a v="true"/>'), "v", false)).toBe(true);
    expect(booleanAttribute(xmlElement('<a v="0"/>'), "v", true)).toBe(false);
    expect(booleanAttribute(xmlElement('<a v="false"/>'), "v", true)).toBe(false);
  });

  it("uses the fallback for missing or invalid values", () => {
    expect(booleanAttribute(xmlElement("<a/>"), "v", true)).toBe(true);
    expect(booleanAttribute(xmlElement('<a v="yes"/>'), "v", false)).toBe(false);
    expect(booleanAttribute(null, "v", true)).toBe(true);
  });
});

describe("relationshipId", () => {
  it("reads r:id in transitional and strict namespaces", () => {
    const transitional = xmlElement(
      '<sheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" id="x" r:id="rId1"/>',
    );
    const strict = xmlElement(
      '<sheet xmlns:r="http://purl.oclc.org/ooxml/officeDocument/relationships" r:id="rId2"/>',
    );

    expect(relationshipId(transitional)).toBe("rId1");
    expect(relationshipId(strict)).toBe("rId2");
  });

  it("returns null without a namespaced id", () => {
    expect(relationshipId(xmlElement('<sheet id="rId1"/>'))).toBeNull();
  });
});

describe("decodeOoxmlEscapes", () => {
  it("replaces _xHHHH_ escapes", () => {
    expect(decodeOoxmlEscapes("a_x000D_b_x0041_")).toBe("a\rbA");
  });

  it("leaves other text unchanged", () => {
    expect(decodeOoxmlEscapes("_x12_ plain")).toBe("_x12_ plain");
  });
});

describe("stringItemText", () => {
  it("reads plain text", () => {
    expect(stringItemText(xmlElement("<si><t>Hello_x000A_World</t></si>"))).toBe("Hello\nWorld");
  });

  it("joins rich text runs and skips phonetic hints", () => {
    const item = xmlElement(
      "<si><r><t>Bold</t></r><r><rPr/><t> text</t></r><rPh><t>x</t></rPh></si>",
    );

    expect(stringItemText(item)).toBe("Bold text");
  });

  it("returns an empty string for an empty item", () => {
    expect(stringItemText(xmlElement("<si><r/></si>"))).toBe("");
  });
});
