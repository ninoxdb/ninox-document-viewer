import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import JSZip from "jszip";

const SAMPLE_DOCX = resolve(import.meta.dirname, "../documents/sample.docx");
const FIXED_DATE = new Date("2026-01-01T00:00:00Z");

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** Reads the synthetic three-page fixture produced by `scripts/make-docx-fixture.ts`. */
export function loadSampleDocx(): Uint8Array {
  return new Uint8Array(readFileSync(SAMPLE_DOCX));
}

/** Builds an in-memory ZIP archive from path → text entries. */
export async function makeZip(entries: Record<string, string>): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(entries)) {
    zip.file(path, content, { date: FIXED_DATE, createFolders: false });
  }
  return zip.generateAsync({ type: "uint8array", compression: "STORE" });
}

/** Wraps paragraph text into minimal `<w:p>` markup. */
export function docxParagraph(text: string): string {
  return `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

/**
 * Builds the smallest DOCX docx-preview renders: content types, package relationships and a
 * document part with the given body XML and a Letter-sized section.
 */
export async function makeMinimalDocx(
  bodyXml: string = docxParagraph("Synthetic text"),
): Promise<Uint8Array> {
  return makeZip({
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W_NS}"><w:body>${bodyXml}` +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
  });
}

/** First bytes of an OLE compound file (encrypted DOCX / legacy .doc), padded to 512 bytes. */
export function makeOleHeader(): Uint8Array {
  const bytes = new Uint8Array(512);
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  return bytes;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeAndData = new Uint8Array([...new TextEncoder().encode(type), ...data]);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(typeAndData, 4);
  view.setUint32(8 + data.length, crc32(typeAndData));
  return out;
}

/** A solid grey RGB PNG of the given size. */
export function makePngBytes(width = 2, height = 2): Uint8Array {
  const rowLength = 1 + width * 3;
  const raw = new Uint8Array(rowLength * height).fill(128);
  for (let y = 0; y < height; y++) raw[y * rowLength] = 0;
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2], 8);
  return new Uint8Array([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...pngChunk("IHDR", header),
    ...pngChunk("IDAT", new Uint8Array(deflateSync(raw))),
    ...pngChunk("IEND", new Uint8Array()),
  ]);
}

/** A valid 1×1 JPEG. */
export function makeJpegBytes(): Uint8Array {
  return new Uint8Array(
    Buffer.from(
      "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
      "base64",
    ),
  );
}
