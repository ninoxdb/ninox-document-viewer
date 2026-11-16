import { describe, expect, it, vi } from "vitest";
import {
  buildForeignObjectSvg,
  bytesToDataUrl,
  escapeXmlAttribute,
  inlineCssUrls,
  parseFontFamilies,
  svgToDataUrl,
  type ForeignObjectSvgInput,
} from "./snapshot";

const baseInput: ForeignObjectSvgInput = {
  innerXhtml: '<section xmlns="http://www.w3.org/1999/xhtml">Hi</section>',
  wrapperClass: "nxdv-docx-wrapper",
  wrapperStyle: "font-size:16px",
  widthPx: 100.4,
  heightPx: 50,
  scale: 2,
  offsetTopPx: 30,
};

function parseSvg(svg: string): Document {
  return new DOMParser().parseFromString(svg, "image/svg+xml");
}

describe("escapeXmlAttribute", () => {
  it("escapes markup and quotes", () => {
    expect(escapeXmlAttribute(`a&b<c>"d"`)).toBe("a&amp;b&lt;c&gt;&quot;d&quot;");
  });
});

describe("buildForeignObjectSvg", () => {
  it("sizes the SVG to the scaled band", () => {
    const svg = parseSvg(buildForeignObjectSvg(baseInput)).documentElement;

    expect(svg.getAttribute("width")).toBe("201");
    expect(svg.getAttribute("height")).toBe("100");
    expect(svg.getAttribute("viewBox")).toBe("0 0 201 100");
  });

  it("produces well-formed XML containing the content", () => {
    const doc = parseSvg(buildForeignObjectSvg(baseInput));

    expect(doc.querySelector("parsererror")).toBeNull();
    expect(doc.querySelector("section")?.textContent).toBe("Hi");
  });

  it("scales and offsets the wrapper with a CSS transform", () => {
    const doc = parseSvg(buildForeignObjectSvg(baseInput));
    const wrapper = doc.querySelector("foreignObject > div");

    expect(wrapper?.getAttribute("class")).toBe("nxdv-docx-wrapper");
    expect(wrapper?.getAttribute("style")).toContain("transform:scale(2) translateY(-30px)");
    expect(wrapper?.getAttribute("style")).toContain("width:100.4px");
    expect(wrapper?.getAttribute("style")).toContain("font-size:16px");
    expect(wrapper?.hasAttribute("lang")).toBe(false);
  });

  it("escapes attribute values and sets lang when given", () => {
    const doc = parseSvg(
      buildForeignObjectSvg({
        ...baseInput,
        wrapperClass: 'a"b',
        wrapperStyle: `font-family:"Noto Sans"`,
        lang: "de",
      }),
    );
    const wrapper = doc.querySelector("foreignObject > div");

    expect(doc.querySelector("parsererror")).toBeNull();
    expect(wrapper?.getAttribute("class")).toBe('a"b');
    expect(wrapper?.getAttribute("style")).toContain('font-family:"Noto Sans"');
    expect(wrapper?.getAttribute("lang")).toBe("de");
  });

  it("never produces a zero-sized SVG", () => {
    const svg = parseSvg(
      buildForeignObjectSvg({ ...baseInput, widthPx: 0.1, heightPx: 0, wrapperStyle: "" }),
    ).documentElement;

    expect(svg.getAttribute("width")).toBe("1");
    expect(svg.getAttribute("height")).toBe("1");
  });
});

describe("svgToDataUrl", () => {
  it("percent-encodes the markup", () => {
    const url = svgToDataUrl('<svg a="#"/>');

    expect(url).toBe("data:image/svg+xml;charset=utf-8,%3Csvg%20a%3D%22%23%22%2F%3E");
    expect(decodeURIComponent(url.split(",")[1])).toBe('<svg a="#"/>');
  });
});

describe("parseFontFamilies", () => {
  it("splits, unquotes and lower-cases families", () => {
    expect(parseFontFamilies(`"Noto Sans", 'Times New Roman' , Arial,sans-serif`)).toEqual([
      "noto sans",
      "times new roman",
      "arial",
      "sans-serif",
    ]);
  });

  it("drops empty entries", () => {
    expect(parseFontFamilies(` , "",Arial`)).toEqual(["arial"]);
    expect(parseFontFamilies("")).toEqual([]);
  });
});

describe("inlineCssUrls", () => {
  it("replaces each distinct non-data URL once", async () => {
    const resolve = vi.fn(async (url: string) => `data:font/woff2;base64,${url.length}`);
    const css =
      `@font-face{src:url("a.woff2") format("woff2"), url('b.woff') format("woff")}` +
      `.x{background:url( a.woff2 )}.y{background:url(data:image/png;base64,AA)}`;

    const result = await inlineCssUrls(css, resolve);

    expect(resolve).toHaveBeenCalledTimes(2);
    expect(result).toBe(
      `@font-face{src:url("data:font/woff2;base64,7") format("woff2"), url("data:font/woff2;base64,6") format("woff")}` +
        `.x{background:url("data:font/woff2;base64,7")}.y{background:url(data:image/png;base64,AA)}`,
    );
  });

  it("keeps references to elements in the same document", async () => {
    const resolve = vi.fn(async (url: string) => url);
    const css = 'fill:url(#gradient-1);background-image:url("#pattern")';

    expect(await inlineCssUrls(css, resolve)).toBe(css);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("returns CSS without URLs unchanged", async () => {
    const resolve = vi.fn(async (url: string) => url);

    expect(await inlineCssUrls(".a{color:red}", resolve)).toBe(".a{color:red}");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("propagates resolver errors", async () => {
    await expect(
      inlineCssUrls(".a{background:url(x.png)}", async () => {
        throw new Error("offline");
      }),
    ).rejects.toThrow("offline");
  });
});

describe("bytesToDataUrl", () => {
  it("base64-encodes bytes with the MIME type", () => {
    expect(bytesToDataUrl(new TextEncoder().encode("hello"), "text/plain")).toBe(
      "data:text/plain;base64,aGVsbG8=",
    );
  });

  it("defaults the MIME type and handles empty input", () => {
    expect(bytesToDataUrl(new Uint8Array(), "")).toBe("data:application/octet-stream;base64,");
  });

  it("encodes inputs larger than one chunk", () => {
    const bytes = new Uint8Array(0x8000 * 2 + 3).map((_, i) => i % 256);

    const url = bytesToDataUrl(bytes, "application/octet-stream");

    expect(Buffer.from(url.split(",")[1], "base64")).toEqual(Buffer.from(bytes));
  });
});
