import { ExportError } from "./types";

const WOFF_SIGNATURE = 0x774f4646; // "wOFF"
const WOFF2_SIGNATURE = 0x774f4632; // "wOF2"
const WOFF_HEADER_SIZE = 44;
const WOFF_TABLE_ENTRY_SIZE = 20;
const SFNT_HEADER_SIZE = 12;
const SFNT_TABLE_ENTRY_SIZE = 16;

interface WoffTable {
  tag: number;
  offset: number;
  compLength: number;
  origLength: number;
  checksum: number;
}

/**
 * Converts a font file to a plain sfnt (TrueType/OpenType) program.
 *
 * PDF can only embed sfnt data (`/FontFile2`, `/FontFile3`). fontkit happily parses WOFF, but
 * pdf-lib then writes the WOFF container bytes verbatim into the PDF, which no viewer can read
 * and which fails PDF/A validation. WOFF 1.0 is just zlib-compressed sfnt tables, so it is
 * unpacked here; sfnt input is returned unchanged.
 *
 * @param bytes - TrueType, OpenType or WOFF 1.0 font file.
 * @returns The sfnt font program.
 * @throws {ExportError} `FONT_FORMAT` for WOFF2 (needs Brotli and glyph table reconstruction) or a
 *   truncated WOFF file.
 * @example
 * const ttf = await toSfnt(await provider.load("Helvetica", false, false));
 */
export async function toSfnt(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.byteLength < 4) throw new ExportError("FONT_FORMAT", "Font file is empty.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = view.getUint32(0);
  if (signature === WOFF2_SIGNATURE) {
    throw new ExportError("FONT_FORMAT", "WOFF2 fonts cannot be embedded; provide WOFF or TTF.");
  }
  if (signature !== WOFF_SIGNATURE) return bytes;
  if (bytes.byteLength < WOFF_HEADER_SIZE) {
    throw new ExportError("FONT_FORMAT", "WOFF font is truncated.");
  }
  const tables = readWoffTables(view);
  const tableData = await Promise.all(tables.map((table) => readTableData(bytes, table)));
  return writeSfnt(view.getUint32(4), tables, tableData);
}

function readWoffTables(view: DataView): WoffTable[] {
  const numTables = view.getUint16(12);
  const end = WOFF_HEADER_SIZE + numTables * WOFF_TABLE_ENTRY_SIZE;
  if (view.byteLength < end) throw new ExportError("FONT_FORMAT", "WOFF font is truncated.");
  const tables: WoffTable[] = [];
  for (let i = 0; i < numTables; i++) {
    const at = WOFF_HEADER_SIZE + i * WOFF_TABLE_ENTRY_SIZE;
    tables.push({
      tag: view.getUint32(at),
      offset: view.getUint32(at + 4),
      compLength: view.getUint32(at + 8),
      origLength: view.getUint32(at + 12),
      checksum: view.getUint32(at + 16),
    });
  }
  return tables;
}

async function readTableData(bytes: Uint8Array, table: WoffTable): Promise<Uint8Array> {
  if (table.offset + table.compLength > bytes.byteLength) {
    throw new ExportError("FONT_FORMAT", "WOFF font is truncated.");
  }
  const raw = bytes.subarray(table.offset, table.offset + table.compLength);
  // WOFF stores a table uncompressed whenever compression would not make it smaller.
  if (table.compLength === table.origLength) return raw;
  const inflated = await inflate(raw);
  if (inflated.byteLength !== table.origLength) {
    throw new ExportError("FONT_FORMAT", "WOFF table has an unexpected length.");
  }
  return inflated;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function writeSfnt(flavor: number, tables: WoffTable[], data: Uint8Array[]): Uint8Array {
  const numTables = tables.length;
  const headerSize = SFNT_HEADER_SIZE + numTables * SFNT_TABLE_ENTRY_SIZE;
  const total = data.reduce((sum, table) => sum + pad4(table.byteLength), headerSize);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);

  // Binary search hints required by the sfnt offset table.
  const entrySelector = Math.floor(Math.log2(Math.max(numTables, 1)));
  const searchRange = 2 ** entrySelector * 16;
  view.setUint32(0, flavor);
  view.setUint16(4, numTables);
  view.setUint16(6, searchRange);
  view.setUint16(8, entrySelector);
  view.setUint16(10, numTables * 16 - searchRange);

  let offset = headerSize;
  tables.forEach((table, i) => {
    const at = SFNT_HEADER_SIZE + i * SFNT_TABLE_ENTRY_SIZE;
    view.setUint32(at, table.tag);
    view.setUint32(at + 4, table.checksum);
    view.setUint32(at + 8, offset);
    view.setUint32(at + 12, table.origLength);
    out.set(data[i], offset);
    offset += pad4(data[i].byteLength);
  });
  return out;
}

function pad4(length: number): number {
  return (length + 3) & ~3;
}
