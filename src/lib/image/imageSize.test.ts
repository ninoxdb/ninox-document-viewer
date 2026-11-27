// @vitest-environment node
import { readFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { readImageSize } from "./imageSize";

/** A 40 × 20 picture encoded by the canvas. */
function encoded(mime: "image/png" | "image/jpeg" | "image/webp" | "image/avif" | "image/gif") {
  const canvas = createCanvas(40, 20);
  canvas.getContext("2d").fillRect(0, 0, 40, 20);
  return new Uint8Array(canvas.toBuffer(mime as "image/png"));
}

function bmp(headerSize: number, width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(64);
  const view = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d]);
  view.setUint32(14, headerSize, true);
  if (headerSize === 12) {
    view.setUint16(18, width, true);
    view.setUint16(20, height, true);
  } else {
    view.setInt32(18, width, true);
    view.setInt32(22, height, true);
  }
  return bytes;
}

function webp(chunk: string, body: number[]): Uint8Array {
  const bytes = new Uint8Array(40);
  bytes.set([...("RIFF\0\0\0\0WEBP" + chunk)].map((c) => c.charCodeAt(0)));
  bytes.set(body, 20);
  return bytes;
}

describe("readImageSize", () => {
  it.each([
    ["png", "image/png"],
    ["jpeg", "image/jpeg"],
    ["webp", "image/webp"],
    ["avif", "image/avif"],
    ["gif", "image/gif"],
  ] as const)("reads the size of a %s file", (format, mime) => {
    expect(readImageSize(encoded(mime), format)).toEqual({ width: 40, height: 20 });
  });

  it("reads BMP headers: Windows, top-down (negative height) and OS/2", () => {
    expect(readImageSize(bmp(40, 7, 5), "bmp")).toEqual({ width: 7, height: 5 });
    expect(readImageSize(bmp(40, 7, -5), "bmp")).toEqual({ width: 7, height: 5 });
    expect(readImageSize(bmp(12, 7, 5), "bmp")).toEqual({ width: 7, height: 5 });
  });

  it("reads the three WebP layouts", () => {
    // VP8: frame tag (3), start code (3), then 14-bit width and height.
    expect(readImageSize(webp("VP8 ", [0, 0, 0, 0, 0, 0, 40, 0, 20, 0]), "webp")).toEqual({
      width: 40,
      height: 20,
    });
    // VP8L: signature byte, then width-1 in bits 0–13 and height-1 in bits 14–27.
    const bits = 39 | (19 << 14);
    expect(
      readImageSize(
        webp("VP8L", [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, bits >> 24]),
        "webp",
      ),
    ).toEqual({ width: 40, height: 20 });
    // VP8X: flags (4), then 24-bit width-1 and height-1.
    expect(readImageSize(webp("VP8X", [0, 0, 0, 0, 39, 0, 0, 19, 0, 0]), "webp")).toEqual({
      width: 40,
      height: 20,
    });
    expect(readImageSize(webp("ABCD", []), "webp")).toBeNull();
  });

  it("takes the largest ispe box of an AVIF file (the tiled image, not a tile)", () => {
    const bytes = new Uint8Array(80);
    const view = new DataView(bytes.buffer);
    for (const [at, width, height] of [
      [8, 10, 10],
      [40, 300, 200],
    ]) {
      view.setUint32(at, 0x69737065);
      view.setUint32(at + 8, width);
      view.setUint32(at + 12, height);
    }
    expect(readImageSize(bytes, "avif")).toEqual({ width: 300, height: 200 });
    expect(readImageSize(new Uint8Array(80), "avif")).toBeNull();
  });

  it("returns null for HEIC, which it does not read", () => {
    expect(readImageSize(encoded("image/png"), "heic")).toBeNull();
  });

  describe("TIFF", () => {
    const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/tiff/${name}`));

    /** A little-endian TIFF from directories of [tag, type, count, value] entries, chained in order. */
    function tiff(...directories: number[][][]): Uint8Array {
      const starts: number[] = [];
      let length = 8;
      for (const entries of directories) {
        starts.push(length);
        length += 2 + entries.length * 12 + 4;
      }
      const bytes = new Uint8Array(length + 64);
      const view = new DataView(bytes.buffer);
      bytes.set([0x49, 0x49, 0x2a, 0x00]);
      view.setUint32(4, 8, true);
      directories.forEach((entries, d) => {
        view.setUint16(starts[d], entries.length, true);
        entries.forEach(([tag, type, count, value], i) => {
          const at = starts[d] + 2 + i * 12;
          view.setUint16(at, tag, true);
          view.setUint16(at + 2, type, true);
          view.setUint32(at + 4, count, true);
          view.setUint32(at + 8, value, true);
        });
        view.setUint32(starts[d] + 2 + entries.length * 12, starts[d + 1] ?? 0, true);
      });
      return bytes;
    }
    const WIDTH = [256, 4, 1, 300];
    const HEIGHT = [257, 3, 1, 200];

    it.each(["lzw.tif", "palette.tif", "jpeg.tif", "g4.tif", "cmyk.tif", "tiled.tif"])(
      "reads %s",
      (name) => {
        expect(readImageSize(fixture(name), "tiff")).toEqual({ width: 32, height: 16 });
      },
    );

    it("reads page 1 of several, with long and short sizes and big-endian files", () => {
      expect(
        readImageSize(
          tiff(
            [WIDTH, HEIGHT],
            [
              [256, 4, 1, 9],
              [257, 4, 1, 9],
            ],
          ),
          "tiff",
        ),
      ).toEqual({
        width: 300,
        height: 200,
      });
      const big = new Uint8Array(40);
      const view = new DataView(big.buffer);
      big.set([0x4d, 0x4d, 0x00, 0x2a]);
      view.setUint32(4, 8);
      view.setUint16(8, 2);
      view.setUint16(10, 256);
      view.setUint16(12, 3);
      view.setUint32(14, 1);
      view.setUint16(18, 300);
      view.setUint16(22, 257);
      view.setUint16(24, 4);
      view.setUint32(26, 1);
      view.setUint32(30, 200);
      expect(readImageSize(big, "tiff")).toEqual({ width: 300, height: 200 });
    });

    it("follows the directories that tags point to", () => {
      // EXIF (34665) stores one offset in the entry; SubIFDs (330) with two offsets point at a
      // list. The zero bytes behind the directory are empty directories.
      const file = tiff([WIDTH, HEIGHT, [34665, 4, 1, 70], [330, 4, 2, 100]]);
      new DataView(file.buffer).setUint32(100, 80, true);
      new DataView(file.buffer).setUint32(104, 90, true);
      expect(readImageSize(file, "tiff")).toEqual({ width: 300, height: 200 });
      // The same directory named twice is a circle.
      new DataView(file.buffer).setUint32(104, 80, true);
      expect(readImageSize(file, "tiff")).toBeNull();
    });

    it("refuses directories that link in a circle", () => {
      const file = tiff([WIDTH, HEIGHT], []);
      // The second directory names the first as the next one.
      new DataView(file.buffer).setUint32(8 + 2 + 2 * 12 + 4 + 2, 8, true);
      expect(readImageSize(file, "tiff")).toBeNull();
      // A directory that names itself as its own sub-directory.
      expect(readImageSize(tiff([WIDTH, HEIGHT, [330, 4, 1, 8]]), "tiff")).toBeNull();
    });

    it("refuses tag values larger than the file, which a decoder would loop over", () => {
      expect(readImageSize(tiff([WIDTH, HEIGHT, [273, 3, 4_000_000_000, 8]]), "tiff")).toBeNull();
      // An unknown field type counts one byte per value.
      expect(readImageSize(tiff([WIDTH, HEIGHT, [273, 99, 4_000_000_000, 8]]), "tiff")).toBeNull();
    });

    it("refuses DNG raw files and files without a page size", () => {
      expect(readImageSize(tiff([WIDTH, HEIGHT, [50740, 1, 4, 0]]), "tiff")).toBeNull();
      expect(readImageSize(tiff([WIDTH]), "tiff")).toBeNull();
      expect(readImageSize(tiff([WIDTH, HEIGHT]).subarray(0, 20), "tiff")).toBeNull();
    });
  });

  it("returns null for cut-off or damaged headers", () => {
    expect(readImageSize(encoded("image/png").subarray(0, 18), "png")).toBeNull();
    expect(readImageSize(encoded("image/jpeg").subarray(0, 20), "jpeg")).toBeNull();
    // Not a marker where one must be.
    expect(readImageSize(new Uint8Array([0xff, 0xd8, 0x00, 0x00, 0x00, 0x00]), "jpeg")).toBeNull();
    // A zero size is not an image.
    expect(readImageSize(bmp(40, 0, 5), "bmp")).toBeNull();
  });

  it("reads a size far beyond what a decoder should allocate", () => {
    const bytes = encoded("image/png");
    new DataView(bytes.buffer).setUint32(16, 60_000);
    new DataView(bytes.buffer).setUint32(20, 60_000);
    expect(readImageSize(bytes, "png")).toEqual({ width: 60_000, height: 60_000 });
  });
});
