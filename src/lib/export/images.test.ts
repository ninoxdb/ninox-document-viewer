import { PDFDocument } from "@cantoo/pdf-lib";
import UPNG from "@cantoo/pdf-lib/upng";
import { describe, expect, it } from "vitest";
import { TINY_PNG, tinyJpeg } from "../../../tests/fixtures/export/builders";
import {
  decodeDataUrl,
  detectImageFormat,
  embedImage,
  flattenPngAlpha,
  isCmykJpeg,
} from "./images";

describe("detectImageFormat", () => {
  it("recognizes PNG and JPEG signatures", () => {
    expect(detectImageFormat(TINY_PNG)).toBe("png");
    expect(detectImageFormat(tinyJpeg(3))).toBe("jpeg");
    expect(detectImageFormat(Uint8Array.from([0x52, 0x49, 0x46, 0x46]))).toBeUndefined();
  });
});

describe("isCmykJpeg", () => {
  it("reads the component count from the frame header", () => {
    expect(isCmykJpeg(tinyJpeg(4))).toBe(true);
    expect(isCmykJpeg(tinyJpeg(3))).toBe(false);
  });

  it("returns false for data without a frame header", () => {
    expect(isCmykJpeg(Uint8Array.from([0xff, 0xd8, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
      false,
    );
    expect(isCmykJpeg(Uint8Array.from([0xff, 0xd8]))).toBe(false);
  });
});

describe("decodeDataUrl", () => {
  it("decodes base64 data URLs", () => {
    expect(Array.from(decodeDataUrl("data:image/png;base64,AQID") ?? [])).toEqual([1, 2, 3]);
  });

  it("rejects non-base64 and malformed URLs", () => {
    expect(decodeDataUrl("data:text/plain,hello")).toBeUndefined();
    expect(decodeDataUrl("data:image/png;base64,***")).toBeUndefined();
  });
});

describe("flattenPngAlpha", () => {
  it("composites transparent pixels onto white", () => {
    const flat = UPNG.decode(flattenPngAlpha(TINY_PNG).slice().buffer);
    const rgba = new Uint8Array(UPNG.toRGBA8(flat)[0]);
    expect(Array.from(rgba.slice(12, 16))).toEqual([255, 255, 127, 255]);
    expect(Array.from(rgba.slice(0, 4))).toEqual([255, 0, 0, 255]);
  });
});

describe("embedImage", () => {
  it("embeds PNG and JPEG and rejects other data", async () => {
    const doc = await PDFDocument.create();
    expect((await embedImage(doc, TINY_PNG, false))?.width).toBe(2);
    expect((await embedImage(doc, TINY_PNG, true))?.height).toBe(2);
    expect((await embedImage(doc, tinyJpeg(3), false))?.width).toBe(1);
    expect(await embedImage(doc, Uint8Array.from([1, 2, 3, 4]), false)).toBeUndefined();
  });
});
