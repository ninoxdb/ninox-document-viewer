// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MAX_DEPTH, parseXml, XmlSyntaxError } from "./xml";

describe("parseXml", () => {
  it("reads elements, attributes and text like the DOM", () => {
    const root = parseXml(
      `\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- note -->\n<!DOCTYPE xfdf>\n<x:xfdf xmlns:x="ns" a='1' b = "two"><annots><square name="s"/><text>Hi <b>there</b><![CDATA[ <raw> ]]><?pi x?><!-- c --></text></annots></x:xfdf>\n<!-- end -->`,
    );
    expect(root.localName).toBe("xfdf");
    expect(root.getAttribute("a")).toBe("1");
    expect(root.getAttribute("b")).toBe("two");
    expect(root.getAttribute("x:xfdf")).toBeNull();
    expect(root.hasAttribute("xmlns:x")).toBe(true);
    expect(root.hasAttribute("c")).toBe(false);
    const annots = root.children[0];
    expect(Array.from(annots.children).map((c) => c.localName)).toEqual(["square", "text"]);
    expect(annots.children[1].textContent).toBe("Hi there <raw> ");
  });

  it("decodes references and normalizes line ends and attribute whitespace", () => {
    const root = parseXml(
      '<r v="a\tb\r\nc&#10;d&#x9;&amp;&lt;&gt;&quot;&apos;">x\r\ny\rz&#13;&#x1F600;</r>',
    );
    expect(root.getAttribute("v")).toBe("a b c\nd\t&<>\"'");
    expect(root.textContent).toBe("x\ny\nz\r😀");
  });

  it.each([
    ["", "Root element expected"],
    ["text", "Root element expected"],
    ["<a>", "is not closed"],
    ["<a></b>", "Closing tag does not match"],
    ["<a></a><b/>", "Content after the root element"],
    ["<a b='1' b='2'/>", "Duplicate attribute"],
    ['<a b="1"c="2"/>', "Whitespace expected"],
    ["<a b=1/>", "Quoted attribute value expected"],
    ['<a b="1/>', "Attribute value is not closed"],
    ['<a b="<"/>', '"<" in attribute value'],
    ["<a b/>", '"=" expected'],
    ["<a>&nbsp;</a>", "Unknown entity"],
    ["<a>& b</a>", "Unterminated reference"],
    ["<a>&#1;</a>", "Invalid character reference"],
    ["<a>&#xFFFFFFFF;</a>", "Invalid character reference"],
    ["<a>\u0001</a>", "Invalid character"],
    ["<a><![CDATA[x</a>", "CDATA section is not closed"],
    ["<a><!-- x</a>", "Comment is not closed"],
    ["<a><?x</a>", "Processing instruction is not closed"],
    ['<!DOCTYPE a [<!ENTITY e "x">]><a/>', "internal subset"],
    ["<!DOCTYPE a", "DOCTYPE is not closed"],
    ["<1/>", "Name expected"],
    ["<a></a >x", "Content after the root element"],
  ])("refuses %j", (xml, message) => {
    expect(() => parseXml(xml)).toThrow(XmlSyntaxError);
    expect(() => parseXml(xml)).toThrow(message);
  });

  it("reads nesting up to the limit without recursion", () => {
    const xml = "<a>".repeat(MAX_DEPTH) + "deep" + "</a>".repeat(MAX_DEPTH);
    const root = parseXml(xml);
    expect(root.textContent).toBe("deep");
    let depth = 1;
    for (let e = root; e.children.length > 0; e = e.children[0]) depth++;
    expect(depth).toBe(MAX_DEPTH);
  });

  it("refuses deeper nesting with a syntax error, not a stack overflow", () => {
    expect(() => parseXml("<a>".repeat(MAX_DEPTH + 1) + "</a>".repeat(MAX_DEPTH + 1))).toThrow(
      XmlSyntaxError,
    );
    expect(() => parseXml("<a>".repeat(200_000) + "</a>".repeat(200_000))).toThrow(
      /nested deeper than 1000/,
    );
  });

  it("reports the offset of the problem", () => {
    try {
      parseXml("<a>\n<b></c></a>");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(XmlSyntaxError);
      expect((error as XmlSyntaxError).offset).toBe(9);
      expect((error as XmlSyntaxError).name).toBe("XmlSyntaxError");
    }
  });
});
