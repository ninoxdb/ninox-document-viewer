// @vitest-environment node
import { deflateSync } from "node:zlib";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderThumbnail } from "./renderThumbnail";

interface Stream {
  dict: string;
  data: Uint8Array;
}

/** A one-page PDF, 100 × 100 pt, that draws the first stream as an image over the whole page. */
function imagePdf(...streams: Stream[]) {
  const content = new TextEncoder().encode("q 100 0 0 100 0 0 cm /Im0 Do Q");
  const objects: (string | Stream)[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>",
    { dict: "", data: content },
    ...streams,
  ];
  const parts: Buffer[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    parts.push(Buffer.from(part as string));
    length += parts.at(-1)!.length;
  };
  push("%PDF-1.4\n");
  const offsets = objects.map((object, i) => {
    const offset = length;
    push(`${i + 1} 0 obj\n`);
    if (typeof object === "string") push(object);
    else {
      push(`<< ${object.dict} /Length ${object.data.length} >>\nstream\n`);
      push(object.data);
      push("\nendstream");
    }
    push("\nendobj\n");
    return offset;
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  push(offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join(""));
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(parts));
}

const image = (width: number, height: number, rest: string) =>
  `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} ${rest}`;

/** RGB samples of a picture with a red left half and a blue right half. */
function redBlue(width: number, height: number) {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) rgb[i * 3 + ((i % width) * 2 < width ? 0 : 2)] = 255;
  return rgb;
}

/** Pixel reader for the 100 × 100 thumbnail of a PDF. */
async function thumbnailPixels(pdf: Uint8Array) {
  const thumbnail = await renderThumbnail(pdf, { maxSize: 100 });
  const decoded = await loadImage(thumbnail!.bytes);
  const ctx = createCanvas(100, 100).getContext("2d");
  ctx.drawImage(decoded, 0, 0);
  return (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data.subarray(0, 3)];
}

const isRed = ([r, g, b]: number[]) => r > 200 && g < 60 && b < 60;
const isBlue = ([r, g, b]: number[]) => r < 60 && g < 60 && b > 200;
const isBlack = ([r, g, b]: number[]) => r + g + b < 60;
const isWhite = ([r, g, b]: number[]) => r + g + b > 700;

describe("renderThumbnail with images in a PDF page", () => {
  // pdf.js loads the same copy of the canvas library here. It copies every image it draws to a
  // canvas with putImageData, in strips as wide as the image.
  const context = Object.getPrototypeOf(createCanvas(1, 1).getContext("2d")) as {
    putImageData(data: { width: number }): void;
  };
  const putImageData = vi.spyOn(context, "putImageData");
  const widths = () => [...new Set(putImageData.mock.calls.map(([data]) => data.width))];
  afterEach(() => putImageData.mockClear());

  const rgb = "/ColorSpace /DeviceRGB /BitsPerComponent 8";
  const jpeg = () => {
    const canvas = createCanvas(400, 400);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ff0000";
    ctx.fillRect(0, 0, 200, 400);
    ctx.fillStyle = "#0000ff";
    ctx.fillRect(200, 0, 200, 400);
    return new Uint8Array(canvas.toBuffer("image/jpeg"));
  };

  it.each([
    ["uncompressed", { dict: image(400, 400, rgb), data: redBlue(400, 400) }],
    [
      "Flate",
      {
        dict: image(400, 400, `${rgb} /Filter /FlateDecode`),
        data: new Uint8Array(deflateSync(redBlue(400, 400))),
      },
    ],
    ["JPEG", { dict: image(400, 400, `${rgb} /Filter /DCTDecode`), data: jpeg() }],
    // Sides that are not a multiple of the factor.
    ["odd-sized", { dict: image(403, 401, rgb), data: redBlue(403, 401) }],
  ])("draws a large %s image from a smaller copy", async (_name, stream) => {
    const at = await thumbnailPixels(imagePdf(stream));
    expect(isRed(at(10, 10))).toBe(true);
    expect(isRed(at(45, 90))).toBe(true);
    expect(isBlue(at(55, 10))).toBe(true);
    expect(isBlue(at(90, 90))).toBe(true);
    // A quarter of 400 pixels: the image was made smaller before pdf.js drew it.
    expect(widths()).toEqual([100]);
  });

  it("draws a large scan of 1 bit per pixel from a smaller copy", async () => {
    // 403 × 400 pixels in rows of 51 bytes: the upper half black (0), the lower half white (1).
    const bits = new Uint8Array(51 * 400).fill(0xff, 51 * 200);
    const at = await thumbnailPixels(
      imagePdf({
        dict: image(403, 400, "/ColorSpace /DeviceGray /BitsPerComponent 1"),
        data: bits,
      }),
    );
    expect(isBlack(at(5, 10))).toBe(true);
    expect(isBlack(at(95, 45))).toBe(true);
    expect(isWhite(at(5, 55))).toBe(true);
    expect(isWhite(at(95, 90))).toBe(true);
    expect(widths()).toEqual([100]);
  });

  it("keeps the transparency of a large image with a soft mask", async () => {
    // The mask is opaque over the red half and transparent over the blue half.
    const mask = new Uint8Array(400 * 400);
    for (let i = 0; i < mask.length; i++) mask[i] = i % 400 < 200 ? 255 : 0;
    const at = await thumbnailPixels(
      imagePdf(
        { dict: image(400, 400, `${rgb} /SMask 6 0 R`), data: redBlue(400, 400) },
        { dict: image(400, 400, "/ColorSpace /DeviceGray /BitsPerComponent 8"), data: mask },
      ),
    );
    expect(isRed(at(10, 50))).toBe(true);
    expect(isRed(at(48, 50))).toBe(true);
    expect(isWhite(at(52, 50))).toBe(true);
    expect(isWhite(at(90, 50))).toBe(true);
    expect(widths()).toEqual([100]);
  });

  it("leaves an image below twice the thumbnail size as it is", async () => {
    const at = await thumbnailPixels(
      imagePdf({ dict: image(150, 150, rgb), data: redBlue(150, 150) }),
    );
    expect(isRed(at(10, 50))).toBe(true);
    expect(isBlue(at(90, 50))).toBe(true);
    expect(widths()).toEqual([150]);
  });
});
