import { afterEach, describe, expect, it } from "vitest";
import {
  docxParagraph,
  loadSampleDocx,
  makeMinimalDocx,
  makeOleHeader,
  makeZip,
} from "../../../tests/fixtures/docx/factories";
import { DocxRenderError } from "./errors";
import { DEFAULT_DOCX_CLASS_PREFIX, DOCX_STYLE_ATTRIBUTE, renderDocx } from "./renderDocx";

function makeContainer(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  return container;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("renderDocx", () => {
  it("renders one section per page of the sample document with its A4 size", async () => {
    const container = makeContainer();

    const result = await renderDocx(loadSampleDocx(), container, { tabStopSettleMs: 0 });

    expect(result.classNamePrefix).toBe(DEFAULT_DOCX_CLASS_PREFIX);
    expect(result.pages).toHaveLength(3);
    for (const page of result.pages) {
      expect(page.element.tagName).toBe("SECTION");
      expect(page.widthPt).toBeCloseTo(595.3, 1);
      expect(page.heightPt).toBeCloseTo(841.9, 1);
    }
  });

  it("renders text, a table and the image as a data URL", async () => {
    const container = makeContainer();

    const { pages } = await renderDocx(loadSampleDocx(), container, { tabStopSettleMs: 0 });

    expect(pages[0].element.textContent).toContain("Quarterly Widget Report");
    expect(pages[0].element.querySelector("img")?.getAttribute("src")).toMatch(
      /^data:image\/png;base64,/,
    );
    expect(pages[1].element.querySelector("table")?.textContent).toContain("Region");
    expect(pages[0].element.querySelector("header")?.textContent).toContain("header");
    expect(pages[0].element.querySelector("footer")?.textContent).toContain("footer");
  });

  it("tags the generated style elements with the class prefix", async () => {
    const container = makeContainer();
    const styleContainer = makeContainer();

    await renderDocx(await makeMinimalDocx(), container, { styleContainer, classNamePrefix: "x1" });

    const styles = styleContainer.querySelectorAll("style");
    expect(styles.length).toBeGreaterThan(0);
    for (const style of styles) expect(style.getAttribute(DOCX_STYLE_ATTRIBUTE)).toBe("x1");
    expect(container.querySelector("style")).toBeNull();
  });

  it("uses the custom class prefix for pages", async () => {
    const container = makeContainer();

    const { pages } = await renderDocx(await makeMinimalDocx(), container, {
      classNamePrefix: "custom",
    });

    expect(pages).toHaveLength(1);
    expect(pages[0].element).toHaveClass("custom");
    expect(pages[0].widthPt).toBe(612);
    expect(pages[0].heightPt).toBe(792);
  });

  it("splits pages at Word's rendered page breaks by default", async () => {
    const body =
      docxParagraph("first") + "<w:p><w:r><w:lastRenderedPageBreak/><w:t>second</w:t></w:r></w:p>";

    const withBreaks = await renderDocx(await makeMinimalDocx(body), makeContainer());
    const withoutBreaks = await renderDocx(await makeMinimalDocx(body), makeContainer(), {
      useRenderedPageBreaks: false,
    });

    expect(withBreaks.pages).toHaveLength(2);
    expect(withoutBreaks.pages).toHaveLength(1);
  });

  it("accepts an ArrayBuffer", async () => {
    const bytes = await makeMinimalDocx();
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    const { pages } = await renderDocx(buffer as ArrayBuffer, makeContainer());

    expect(pages).toHaveLength(1);
  });

  it("falls back to A4 when the section has no page size", async () => {
    const container = makeContainer();
    const bytes = await makeZip({
      "word/document.xml":
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>',
      "_rels/.rels":
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      "[Content_Types].xml":
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    });

    const { pages } = await renderDocx(bytes, container);

    expect(pages[0].widthPt).toBeCloseTo(595.28);
    expect(pages[0].heightPt).toBeCloseTo(841.89);
  });

  it("drops javascript: hyperlink targets and opens web links in a new tab", async () => {
    const container = makeContainer();
    const W =
      'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const link = (id: string, text: string) =>
      `<w:hyperlink r:id="${id}"><w:r><w:t>${text}</w:t></w:r></w:hyperlink>`;
    const external = (id: string, target: string) =>
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${target}" TargetMode="External"/>`;
    const bytes = await makeZip({
      "word/document.xml": `<w:document ${W}><w:body><w:p>${link("rId10", "evil")}${link("rId11", "web")}</w:p></w:body></w:document>`,
      "word/_rels/document.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${external("rId10", "javascript:alert(1)")}${external("rId11", "https://example.com/")}</Relationships>`,
      "_rels/.rels":
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      "[Content_Types].xml":
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    });

    await renderDocx(bytes, container, { tabStopSettleMs: 0 });

    const links = [...container.querySelectorAll("a")];
    const evil = links.find((a) => a.textContent === "evil");
    const web = links.find((a) => a.textContent === "web");
    expect(evil).toBeDefined();
    expect(evil?.hasAttribute("href")).toBe(false);
    expect(web?.getAttribute("href")).toBe("https://example.com/");
    expect(web?.target).toBe("_blank");
    expect(web?.rel).toBe("noopener noreferrer");
  });

  it("rejects OLE files as encrypted or legacy", async () => {
    await expect(renderDocx(makeOleHeader(), makeContainer())).rejects.toMatchObject({
      name: "DocxRenderError",
      code: "encrypted-or-legacy",
    });
  });

  it("rejects bytes that are not a docx", async () => {
    const notDocx = await makeZip({ "xl/workbook.xml": "<workbook/>" });

    await expect(renderDocx(new Uint8Array([1, 2, 3]), makeContainer())).rejects.toMatchObject({
      code: "not-docx",
    });
    await expect(renderDocx(notDocx, makeContainer())).rejects.toBeInstanceOf(DocxRenderError);
  });

  it("reports a docx with a broken document part as corrupt", async () => {
    const bytes = await makeZip({ "word/document.xml": "<w:document" });

    await expect(renderDocx(bytes, makeContainer())).rejects.toMatchObject({ code: "corrupt" });
  });

  it("rejects a class prefix that is not a CSS identifier", async () => {
    await expect(
      renderDocx(await makeMinimalDocx(), makeContainer(), { classNamePrefix: "a b" }),
    ).rejects.toBeInstanceOf(TypeError);
  });
});
