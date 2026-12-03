// Peak memory of renderThumbnail for PDF pages with large images. Every case runs in a process
// of its own with a 512 MB JavaScript heap, so each number is the peak of one rendering.
//
//   npm run build:lib && node scripts/thumbnail-memory.ts [path/to/thumbnail.js] [output-folder]
//
// With a folder, each thumbnail is also written there, to compare two builds.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { createCanvas } from "@napi-rs/canvas";

const [, script, entry = "dist/lib/thumbnail.js", outDir] = process.argv;

if (process.env.THUMBNAIL_MEMORY_FILE) {
  // Child: renders one file and reports the peak resident memory of this process.
  const { renderThumbnail } = (await import(pathToFileURL(resolve(entry)).href)) as {
    renderThumbnail(bytes: Uint8Array): Promise<{ bytes: Uint8Array } | null>;
  };
  const file = process.env.THUMBNAIL_MEMORY_FILE;
  const thumbnail = await renderThumbnail(new Uint8Array(readFileSync(file)));
  if (outDir) writeFileSync(join(outDir, `${basename(file, ".pdf")}.jpg`), thumbnail!.bytes);
  console.log(Math.round(process.resourceUsage().maxRSS / 1024));
} else {
  interface Stream {
    dict: string;
    data: Uint8Array;
  }
  type Rect = [x: number, y: number, width: number, height: number];

  /** A page of 600 × 800 pt with a line of text and the images, each in its rectangle. */
  const pagePdf = (images: Stream[], rects: Rect[]) => {
    const content =
      "BT /F1 24 Tf 40 740 Td (Hello thumbnail) Tj ET\n" +
      rects.map(([x, y, w, h], i) => `q ${w} 0 0 ${h} ${x} ${y} cm /Im${i} Do Q`).join("\n");
    const names = images.map((_, i) => `/Im${i} ${6 + i} 0 R`).join(" ");
    const objects: (string | Stream)[] = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /XObject << ${names} >> >> >>`,
      { dict: "", data: new TextEncoder().encode(content) },
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      ...images,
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
    return Buffer.concat(parts);
  };

  const dict = (size: number, filter: string) =>
    `/Type /XObject /Subtype /Image /Width ${size} /Height ${size} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${filter}`;

  /** A colour gradient with a black square in the middle, as JPEG. */
  const jpeg = (size: number): Stream => {
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, size, size);
    gradient.addColorStop(0, "#ff0000");
    gradient.addColorStop(0.5, "#00ff00");
    gradient.addColorStop(1, "#0000ff");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#000000";
    ctx.fillRect(size * 0.4, size * 0.4, size * 0.2, size * 0.2);
    return { dict: dict(size, "DCTDecode"), data: canvas.toBuffer("image/jpeg", 60) };
  };

  /** The same kind of picture as raw RGB samples, compressed with Flate. */
  const flate = (size: number): Stream => {
    const rgb = Buffer.alloc(size * size * 3);
    for (let y = 0, p = 0; y < size; y++) {
      for (let x = 0; x < size; x++, p += 3) {
        if (Math.abs(x - size / 2) < size / 10 && Math.abs(y - size / 2) < size / 10) continue;
        rgb[p] = (x * 255) / size;
        rgb[p + 1] = (y * 255) / size;
        rgb[p + 2] = 128;
      }
    }
    return { dict: dict(size, "FlateDecode"), data: deflateSync(rgb, { level: 1 }) };
  };

  /** A stencil mask of 1 bit per pixel with horizontal bars, as a scan in black and white has. */
  const stencil = (width: number, height: number): Stream => {
    const stride = (width + 7) >> 3;
    const bits = Buffer.alloc(stride * height, 0xff);
    for (let y = 0; y < height; y += 40) bits.fill(0, y * stride, (y + 12) * stride);
    return {
      dict: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ImageMask true /BitsPerComponent 1 /Filter /FlateDecode`,
      data: deflateSync(bits, { level: 1 }),
    };
  };

  const quarters: Rect[] = [
    [50, 100, 240, 240],
    [310, 100, 240, 240],
    [50, 400, 240, 240],
    [310, 400, 240, 240],
  ];
  const cases: [name: string, pdf: () => Buffer][] = [
    ["text only", () => pagePdf([], [])],
    ["JPEG 1200 x 1200, half the page", () => pagePdf([jpeg(1200)], [[50, 100, 500, 500]])],
    ["JPEG 5000 x 5000 as a small logo", () => pagePdf([jpeg(5000)], [[400, 700, 150, 60]])],
    ["Flate 3400 x 3400", () => pagePdf([flate(3400)], [[50, 100, 500, 500]])],
    [
      "four Flate 3400 x 3400",
      () =>
        pagePdf(
          [1, 2, 3, 4].map(() => flate(3400)),
          quarters,
        ),
    ],
    [
      "stencil mask 5000 x 7000, full page",
      () => pagePdf([stencil(5000, 7000)], [[0, 0, 600, 800]]),
    ],
  ];

  const dir = mkdtempSync(join(tmpdir(), "thumbnail-memory-"));
  try {
    console.log(`${entry}, Node ${process.version}, ${process.platform} ${process.arch}`);
    cases.forEach(([name, pdf], i) => {
      const file = join(dir, `case${i}.pdf`);
      writeFileSync(file, pdf());
      const child = spawnSync(
        process.execPath,
        ["--max-old-space-size=512", script, entry, ...(outDir ? [outDir] : [])],
        { env: { ...process.env, THUMBNAIL_MEMORY_FILE: file }, encoding: "utf8" },
      );
      const peak = child.status === 0 ? `${child.stdout.trim()} MB` : `failed: ${child.stderr}`;
      console.log(`${name.padEnd(34)} ${peak}`);
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
}
