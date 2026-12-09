// @vitest-environment node
import { readFileSync } from "node:fs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import UTIF from "utif2";
import { describe, expect, it, vi } from "vitest";
import { renderThumbnail, ThumbnailTooLargeError, type Thumbnail } from "./renderThumbnail";

const sample = (name: string) => new Uint8Array(readFileSync(`samples/documents/${name}`));

/** A picture with a red left half and a blue right half. */
function picture(width: number, height: number, mime: "image/png" | "image/jpeg" | "image/gif") {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, width / 2, height);
  ctx.fillStyle = "#0000ff";
  ctx.fillRect(width / 2, 0, width / 2, height);
  return new Uint8Array(canvas.toBuffer(mime as "image/png"));
}

/** Colour of one pixel of a thumbnail as [r, g, b], and the share of non-white pixels via `ink`. */
async function pixels(thumbnail: Thumbnail) {
  const image = await loadImage(thumbnail.bytes);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] < 600) dark++;
  return {
    width: image.width,
    height: image.height,
    ink: dark / (data.length / 4),
    at: (x: number, y: number) => [
      ...data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3),
    ],
  };
}

/** A one-page PDF, 200 × 100 pt, with one line of black text in a standard font it does not embed. */
function textPdf(baseFont: string) {
  const content = "BT /F1 40 Tf 10 35 Td (Hamburg) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /${baseFont} >>`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

/**
 * A one-page PDF, 32 × 16 pt, filled by a stencil mask, as scanners write the text layer of a page.
 * The mask holds the fax data of `g4.tif`: as it is (CCITT G4), or in a JBIG2 stream as a generic
 * region in MMR coding.
 */
function maskPdf(filter: "JBIG2Decode" | "CCITTFaxDecode") {
  const tiff = new Uint8Array(readFileSync("tests/fixtures/tiff/g4.tif"));
  const [ifd] = UTIF.decode(tiff.buffer);
  const offset = (ifd!.t273 as number[])[0]!;
  const mmr = tiff.subarray(offset, offset + (ifd!.t279 as number[])[0]!);
  const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const segment = (number: number, type: number, data: number[]) => [
    ...u32(number),
    type,
    0, // refers to no other segment
    1, // page 1
    ...u32(data.length),
    ...data,
  ];
  const jbig2 = new Uint8Array([
    ...segment(0, 48, [...u32(32), ...u32(16), ...u32(0), ...u32(0), 0, 0, 0]), // page information
    // Immediate generic region over the whole page, flag 1: MMR coding.
    ...segment(1, 38, [...u32(32), ...u32(16), ...u32(0), ...u32(0), 0, 1, ...mmr]),
    ...segment(2, 49, []), // end of page
  ]);
  const [mask, params] =
    filter === "JBIG2Decode"
      ? [jbig2, ""]
      : [mmr, " /DecodeParms << /K -1 /Columns 32 /Rows 16 >>"];
  const content = "0 g q 32 0 0 16 0 0 cm /Im1 Do Q";
  const objects: (string | Uint8Array)[][] = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 32 16] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>",
    ],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    [
      `<< /Type /XObject /Subtype /Image /Width 32 /Height 16 /ImageMask true /Filter /${filter}${params} /Length ${mask.length} >>\nstream\n`,
      mask,
      "\nendstream",
    ],
  ];
  const parts: Uint8Array[] = [];
  let length = 0;
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? new TextEncoder().encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  add("%PDF-1.4\n");
  const offsets = objects.map((object, i) => {
    const start = length;
    add(`${i + 1} 0 obj\n`);
    object.forEach(add);
    add("\nendobj\n");
    return start;
  });
  const xref = length;
  add(
    `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`,
  );
  add(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const pdf = new Uint8Array(length);
  parts.reduce((at, part) => (pdf.set(part, at), at + part.length), 0);
  return pdf;
}

const isRed = ([r, g, b]: number[]) => r > 200 && g < 60 && b < 60;
const isBlue = ([r, g, b]: number[]) => r < 60 && g < 60 && b > 200;

describe("renderThumbnail", () => {
  it("renders page 1 of a PDF as a JPEG with the longest side at maxSize", async () => {
    const thumbnail = await renderThumbnail(sample("text.pdf"), { maxSize: 256 });
    expect(thumbnail?.mimeType).toBe("image/jpeg");
    expect([...thumbnail!.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(Math.max(thumbnail!.width, thumbnail!.height)).toBe(256);
    const image = await pixels(thumbnail!);
    expect([image.width, image.height]).toEqual([thumbnail!.width, thumbnail!.height]);
    // The page has text on a white background: some ink, mostly paper.
    expect(image.ink).toBeGreaterThan(0.005);
    expect(image.ink).toBeLessThan(0.5);
  });

  it.each(["Helvetica", "Times-Roman", "Courier", "Symbol", "ZapfDingbats"])(
    "draws text in the standard font %s, which the PDF does not embed, without fonts of the machine",
    async (font) => {
      // Stands for a machine without fonts: fillText is the only call that draws with them. pdf.js
      // loads the same copy of the canvas library here, so the spy reaches its canvas.
      const context = Object.getPrototypeOf(createCanvas(1, 1).getContext("2d")) as {
        fillText(): void;
      };
      const fillText = vi.spyOn(context, "fillText").mockImplementation(() => {});
      try {
        const image = await pixels((await renderThumbnail(textPdf(font), { maxSize: 200 }))!);
        expect(image.ink).toBeGreaterThan(0.03);
        expect(fillText).not.toHaveBeenCalled();
      } finally {
        fillText.mockRestore();
      }
    },
  );

  it.each(["JBIG2Decode", "CCITTFaxDecode"] as const)(
    "draws a stencil mask in %s, the text layer of many scanned PDFs",
    async (filter) => {
      const image = await pixels((await renderThumbnail(maskPdf(filter), { maxSize: 64 }))!);
      // The stencil paints where the mask is 0, the white half of the fax image.
      expect(image.at(8, 16).every((channel) => channel > 215)).toBe(true);
      expect(image.at(56, 16).every((channel) => channel < 40)).toBe(true);
    },
  );

  it("uses 1024 pixels by default", async () => {
    const thumbnail = await renderThumbnail(sample("annotated.pdf"));
    expect(Math.max(thumbnail!.width, thumbnail!.height)).toBe(1024);
  });

  it("returns null for a PDF that needs a password", async () => {
    expect(await renderThumbnail(sample("encrypted.pdf"))).toBeNull();
  });

  it("rejects a damaged PDF", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7\nthis is not a PDF");
    await expect(renderThumbnail(bytes)).rejects.toThrow();
  });

  it("does not change the caller's bytes", async () => {
    const bytes = sample("text.pdf");
    const copy = bytes.slice();
    await renderThumbnail(bytes, { maxSize: 64 });
    expect(bytes).toEqual(copy);
  });

  it.each(["image/png", "image/jpeg", "image/gif"] as const)("shrinks a %s image", async (mime) => {
    const thumbnail = await renderThumbnail(picture(400, 200, mime), { maxSize: 100 });
    expect([thumbnail!.width, thumbnail!.height]).toEqual([100, 50]);
    const image = await pixels(thumbnail!);
    expect(isRed(image.at(10, 25))).toBe(true);
    expect(isBlue(image.at(90, 25))).toBe(true);
  });

  it("never enlarges an image", async () => {
    const thumbnail = await renderThumbnail(picture(40, 20, "image/png"), { maxSize: 1024 });
    expect([thumbnail!.width, thumbnail!.height]).toEqual([40, 20]);
  });

  it("puts transparent pixels on white", async () => {
    const canvas = createCanvas(20, 20);
    const thumbnail = await renderThumbnail(new Uint8Array(canvas.toBuffer("image/png")));
    const image = await pixels(thumbnail!);
    expect(image.at(10, 10).every((channel) => channel > 250)).toBe(true);
  });

  it("turns a JPEG upright by its EXIF orientation", async () => {
    const jpeg = picture(40, 20, "image/jpeg");
    // APP1 "Exif" with one IFD entry: orientation (0x0112) = 6, rotate 90° clockwise to show.
    // prettier-ignore
    const exif = [
      0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01,
      0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00,
    ];
    const rotated = new Uint8Array([...jpeg.subarray(0, 2), ...exif, ...jpeg.subarray(2)]);
    const thumbnail = await renderThumbnail(rotated);
    expect([thumbnail!.width, thumbnail!.height]).toEqual([20, 40]);
    const image = await pixels(thumbnail!);
    expect(isRed(image.at(10, 4))).toBe(true);
    expect(isBlue(image.at(10, 35))).toBe(true);
  });

  it("refuses an image above maxPixels before decoding it", async () => {
    // A valid small PNG whose header claims 60 000 × 60 000 pixels: decoding it would need 14 GB.
    const bomb = picture(40, 20, "image/png");
    const view = new DataView(bomb.buffer);
    view.setUint32(16, 60_000);
    view.setUint32(20, 60_000);
    const error = await renderThumbnail(bomb).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ThumbnailTooLargeError);
    expect(error).toMatchObject({ pixels: 3_600_000_000, maxPixels: 100_000_000 });
    await expect(renderThumbnail(picture(40, 20, "image/png"), { maxPixels: 799 })).rejects.toThrow(
      ThumbnailTooLargeError,
    );
    expect(await renderThumbnail(picture(40, 20, "image/png"), { maxPixels: 800 })).not.toBeNull();
  });

  it("rejects a damaged image", async () => {
    const png = picture(40, 20, "image/png");
    await expect(renderThumbnail(png.subarray(0, 40))).rejects.toThrow();
  });

  describe("TIFF", () => {
    const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/tiff/${name}`));

    it.each(["lzw.tif", "palette.tif", "jpeg.tif", "tiled.tif"])(
      "renders %s (red left, blue right)",
      async (name) => {
        const thumbnail = await renderThumbnail(fixture(name));
        expect([thumbnail!.width, thumbnail!.height]).toEqual([32, 16]);
        const image = await pixels(thumbnail!);
        expect(isRed(image.at(4, 8))).toBe(true);
        expect(isBlue(image.at(27, 8))).toBe(true);
      },
    );

    it("renders a fax-compressed scan (black left, white right)", async () => {
      const image = await pixels((await renderThumbnail(fixture("g4.tif")))!);
      expect(image.at(4, 8).every((channel) => channel < 40)).toBe(true);
      expect(image.at(27, 8).every((channel) => channel > 215)).toBe(true);
    });

    it("shrinks a TIFF and puts its transparent pixels on white", async () => {
      const rgba = new Uint8Array(400 * 200 * 4);
      for (let i = 0; i < rgba.length; i += 4)
        rgba.set((i / 4) % 400 < 200 ? [255, 0, 0, 255] : [0, 0, 0, 0], i);
      const thumbnail = await renderThumbnail(new Uint8Array(UTIF.encodeImage(rgba, 400, 200)), {
        maxSize: 100,
      });
      expect([thumbnail!.width, thumbnail!.height]).toEqual([100, 50]);
      const image = await pixels(thumbnail!);
      expect(isRed(image.at(10, 25))).toBe(true);
      expect(image.at(90, 25).every((channel) => channel > 250)).toBe(true);
    });

    it("reads a TIFF that is a view into a larger buffer, and leaves it unchanged", async () => {
      const file = fixture("lzw.tif");
      const pool = new Uint8Array(file.length + 200);
      pool.set(file, 100);
      const view = pool.subarray(100, 100 + file.length);
      expect((await renderThumbnail(view))!.width).toBe(32);
      expect(view).toEqual(file);
    });

    it("returns null for a CMYK TIFF", async () => {
      expect(await renderThumbnail(fixture("cmyk.tif"))).toBeNull();
    });

    /** A copy of a fixture with the value of one tag of page 1 replaced. */
    function withTag(name: string, tag: number, value: number): Uint8Array {
      const file = fixture(name);
      const view = new DataView(file.buffer);
      const directory = view.getUint32(4, true);
      for (let i = 0; i < view.getUint16(directory, true); i++) {
        const entry = directory + 2 + i * 12;
        if (view.getUint16(entry, true) === tag) view.setUint16(entry + 8, value, true);
      }
      return file;
    }

    it("counts deep pixels against maxPixels", async () => {
      // 32 × 16 pixels of one bit fit into 512 pixels.
      expect(await renderThumbnail(fixture("palette.tif"), { maxPixels: 512 })).not.toBeNull();
      // The same page claiming 64 bits per sample (tag 258) needs twice the memory of RGBA.
      const error = await renderThumbnail(withTag("palette.tif", 258, 64), {
        maxPixels: 512,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ThumbnailTooLargeError);
      expect(error).toMatchObject({ pixels: 1024, maxPixels: 512 });
    });

    it("rejects a TIFF the decoder cannot read, with an Error", async () => {
      // Compression (tag 259) 6 is old-style JPEG, whose tables this file does not have.
      const error = await renderThumbnail(withTag("palette.tif", 259, 6)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("TIFF decoding failed");
      expect((error as Error).cause).toBeDefined();
    });
  });

  it("returns null for files without a thumbnail", async () => {
    const tiff = new Uint8Array(16);
    tiff.set([0x49, 0x49, 0x2a, 0x00]);
    expect(await renderThumbnail(tiff)).toBeNull();
    expect(await renderThumbnail(new TextEncoder().encode("plain text"))).toBeNull();
    expect(await renderThumbnail(sample("newsletter.docx"))).toBeNull();
    expect(await renderThumbnail(new Uint8Array(0))).toBeNull();
    // A PNG signature with nothing behind it: the size cannot be read.
    const stub = new Uint8Array(12);
    stub.set([0x89, 0x50, 0x4e, 0x47]);
    expect(await renderThumbnail(stub)).toBeNull();
  });
});
