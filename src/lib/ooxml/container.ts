/**
 * What a byte buffer looks like from an Office Open XML viewer's point of view.
 *
 * - `match`: a ZIP archive containing the requested main part.
 * - `ole`: an OLE compound file (an encrypted OOXML file or a legacy binary `.doc`/`.ppt`/`.xls`).
 * - `zip`: a ZIP archive without the main part (e.g. another Office format, ODF).
 * - `unknown`: anything else.
 */
export type OoxmlContainerKind = "match" | "ole" | "zip" | "unknown";

const ZIP_LOCAL_HEADER = 0x04034b50;
const ZIP_CENTRAL_HEADER = 0x02014b50;
const ZIP_END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const EOCD_MIN_SIZE = 22;
const EOCD_MAX_COMMENT = 0xffff;
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function toBytes(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  return bytes.length >= prefix.length && prefix.every((value, i) => bytes[i] === value);
}

function nameMatchesAt(bytes: Uint8Array, offset: number, length: number, name: Uint8Array) {
  if (length !== name.length || offset + length > bytes.length) return false;
  for (let i = 0; i < length; i++) {
    if (bytes[offset + i] !== name[i]) return false;
  }
  return true;
}

function findEndOfCentralDirectory(view: DataView): number {
  const lowest = Math.max(0, view.byteLength - EOCD_MIN_SIZE - EOCD_MAX_COMMENT);
  for (let offset = view.byteLength - EOCD_MIN_SIZE; offset >= lowest; offset--) {
    if (view.getUint32(offset, true) === ZIP_END_OF_CENTRAL_DIRECTORY) return offset;
  }
  return -1;
}

/** Reads entry names from the central directory; `null` when it is missing or malformed. */
function centralDirectoryHas(bytes: Uint8Array, view: DataView, name: Uint8Array): boolean | null {
  const eocd = findEndOfCentralDirectory(view);
  if (eocd < 0) return null;
  const entryCount = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  for (let entry = 0; entry < entryCount; entry++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== ZIP_CENTRAL_HEADER) {
      return null;
    }
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    if (nameMatchesAt(bytes, offset + 46, nameLength, name)) return true;
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return false;
}

/** Fallback for archives whose central directory is unreadable (e.g. ZIP64 or truncated). */
function localHeadersHave(bytes: Uint8Array, view: DataView, name: Uint8Array): boolean {
  for (let offset = 0; offset + 30 <= bytes.length; offset++) {
    if (view.getUint32(offset, true) !== ZIP_LOCAL_HEADER) continue;
    if (nameMatchesAt(bytes, offset + 30, view.getUint16(offset + 26, true), name)) return true;
  }
  return false;
}

/**
 * Classifies a file by its container format without decompressing anything.
 *
 * @param bytes - The complete file contents.
 * @param mainPart - Entry name that identifies the format, e.g. `word/document.xml`.
 * @returns The detected {@link OoxmlContainerKind}.
 * @example
 * ```ts
 * if (classifyOoxmlContainer(bytes, "ppt/presentation.xml") === "match") renderSlides(bytes);
 * ```
 */
export function classifyOoxmlContainer(
  bytes: ArrayBuffer | Uint8Array,
  mainPart: string,
): OoxmlContainerKind {
  const data = toBytes(bytes);
  if (startsWith(data, OLE_MAGIC)) return "ole";
  if (data.length < 4) return "unknown";
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, true) !== ZIP_LOCAL_HEADER) return "unknown";
  const name = new TextEncoder().encode(mainPart);
  const hasPart = centralDirectoryHas(data, view, name) ?? localHeadersHave(data, view, name);
  return hasPart ? "match" : "zip";
}
