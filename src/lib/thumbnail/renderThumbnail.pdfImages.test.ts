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
const imagePdf = (...streams: Stream[]) => pagePdf("q 100 0 0 100 0 0 cm /Im0 Do Q", "", streams);

/** A one-page PDF, 100 × 100 pt, with the streams as objects 5 and up, the first named Im0. */
function pagePdf(drawing: string, names: string, streams: Stream[]) {
  const content = new TextEncoder().encode(drawing);
  const objects: (string | Stream)[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R ${names} >> >> >>`,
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

  it("keeps the rows of a large image that is wide and flat", async () => {
    // 800 × 30 pixels: the upper 15 rows red, the lower 15 blue.
    const samples = new Uint8Array(800 * 30 * 3);
    for (let i = 0; i < 800 * 30; i++) samples[i * 3 + (i < 800 * 15 ? 0 : 2)] = 255;
    const at = await thumbnailPixels(imagePdf({ dict: image(800, 30, rgb), data: samples }));
    expect(isRed(at(50, 10))).toBe(true);
    expect(isRed(at(50, 40))).toBe(true);
    expect(isBlue(at(50, 60))).toBe(true);
    expect(isBlue(at(50, 90))).toBe(true);
    expect(widths()).toEqual([100]);
  });

  it("does not tint the edge of a soft mask with the colour of transparent pixels", async () => {
    // Red, opaque up to column 198, in the middle of a block of four; blue and transparent from
    // there on.
    const samples = new Uint8Array(400 * 400 * 3);
    const mask = new Uint8Array(400 * 400);
    for (let i = 0; i < mask.length; i++) {
      const opaque = i % 400 < 198;
      samples[i * 3 + (opaque ? 0 : 2)] = 255;
      mask[i] = opaque ? 255 : 0;
    }
    const at = await thumbnailPixels(
      imagePdf(
        { dict: image(400, 400, `${rgb} /SMask 6 0 R`), data: samples },
        { dict: image(400, 400, "/ColorSpace /DeviceGray /BitsPerComponent 8"), data: mask },
      ),
    );
    // Half red over white is pink. With blue mixed in, red would fall and blue pass green.
    const [r, g, b] = at(49, 50);
    expect(r).toBeGreaterThan(245);
    expect(b - g).toBeLessThan(10);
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

  /** A stencil mask of 400 pixels width that paints its left half. */
  const stencil = (height: number): Stream => {
    const bits = new Uint8Array(50 * height);
    for (let i = 0; i < bits.length; i++) bits[i] = i % 50 < 25 ? 0 : 0xff;
    return { dict: image(400, height, "/ImageMask true /BitsPerComponent 1"), data: bits };
  };
  // Twelve strips of 8 pt height, one above the other.
  const strips = (name: (i: number) => string) =>
    Array.from({ length: 12 }, (_, i) => `q 100 0 0 8 0 ${i * 8} cm /${name(i)} Do Q`).join(" ");

  it.each([
    ["a large stencil mask", "1 0 0 rg q 100 0 0 96 0 0 cm /Im0 Do Q", [stencil(400)]],
    // pdf.js draws a run of ten or more masks that it has met before with one operator: here
    // the second run, in red over the first in white.
    [
      "a run of large stencil masks",
      `1 1 1 rg ${strips((i) => `Im${i}`)} 1 0 0 rg ${strips((i) => `Im${i}`)}`,
      Array.from({ length: 12 }, () => stencil(40)),
    ],
    // And ten or more times the same mask with another operator.
    ["a large stencil mask drawn repeatedly", `1 0 0 rg ${strips(() => "Im0")}`, [stencil(40)]],
  ])("draws %s from a smaller copy", async (_name, drawing, streams) => {
    const names = streams.map((_, i) => (i ? `/Im${i} ${5 + i} 0 R` : "")).join(" ");
    const at = await thumbnailPixels(pagePdf(drawing, names, streams));
    for (const y of [10, 50, 90]) {
      expect(isRed(at(10, y))).toBe(true);
      expect(isRed(at(45, y))).toBe(true);
      expect(isWhite(at(55, y))).toBe(true);
      expect(isWhite(at(90, y))).toBe(true);
    }
    expect(widths()).toEqual([100]);
  });

  it("draws an image at its full size when making it smaller fails", async () => {
    // The sums of one row of the smaller copy, 100 pixels of four values, are the only array of
    // this type and length that the rendering asks for.
    const Real = Float64Array;
    let failed = 0;
    vi.stubGlobal(
      "Float64Array",
      class extends Real {
        constructor(length: number) {
          if (length === 400) {
            failed++;
            throw new RangeError("out of memory");
          }
          super(length);
        }
      },
    );
    try {
      const at = await thumbnailPixels(
        imagePdf({ dict: image(400, 400, rgb), data: redBlue(400, 400) }),
      );
      expect(failed).toBe(1);
      expect(isRed(at(10, 50))).toBe(true);
      expect(isBlue(at(90, 50))).toBe(true);
      expect(widths()).toEqual([400]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("draws a stencil mask at its full size when its smaller bitmap cannot be made", async () => {
    // The first image data of the rendering is the one for the bitmap.
    const createImageData = vi
      .spyOn(context as unknown as { createImageData(): void }, "createImageData")
      .mockImplementationOnce(() => {
        throw new Error("no memory for the bitmap");
      });
    try {
      const at = await thumbnailPixels(
        pagePdf("1 0 0 rg q 100 0 0 100 0 0 cm /Im0 Do Q", "", [stencil(400)]),
      );
      expect(createImageData.mock.results[0].type).toBe("throw");
      expect(isRed(at(10, 50))).toBe(true);
      expect(isWhite(at(90, 50))).toBe(true);
      expect(widths()).toEqual([400]);
    } finally {
      createImageData.mockRestore();
    }
  });
});
