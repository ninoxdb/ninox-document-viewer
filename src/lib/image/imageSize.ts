import type { ImageFormat } from "../fileType";

/** Pixel size of an image as stored in its header. */
export interface ImageSize {
  width: number;
  height: number;
}

/**
 * Reads the pixel size of an image from its header, without decoding it.
 *
 * Callers use it to refuse oversized images before a decoder allocates their pixels: a file of a
 * few kilobytes can declare billions of pixels.
 *
 * @param bytes - File contents.
 * @param format - Detected format.
 * @returns The size before any EXIF rotation (of page 1 for a TIFF), or null for HEIC and when the
 *   header is damaged or cut off. Null too for a TIFF whose directories cannot belong to a real
 *   file, see {@link readTiff}.
 */
export function readImageSize(bytes: Uint8Array, format: ImageFormat): ImageSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const size = read(view, format);
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch {
    // A DataView read past the end: the file is cut off.
    return null;
  }
}

function read(view: DataView, format: ImageFormat): ImageSize | null {
  switch (format) {
    case "png":
      return { width: view.getUint32(16), height: view.getUint32(20) };
    case "gif":
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    case "bmp":
      // A 12-byte OS/2 header stores 16-bit sizes; a negative height means top-down rows.
      return view.getUint32(14, true) === 12
        ? { width: view.getUint16(18, true), height: view.getUint16(20, true) }
        : { width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) };
    case "jpeg":
      return readJpeg(view);
    case "webp":
      return readWebp(view);
    case "avif":
      return readAvif(view);
    case "tiff":
      return readTiff(view);
    default:
      return null;
  }
}

function readJpeg(view: DataView): ImageSize | null {
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    if ((marker & 0xff00) !== 0xff00) return null;
    const type = marker & 0xff;
    // SOF0–SOF15 carry the size; C4 (Huffman tables), C8 (reserved) and CC (arithmetic) do not.
    if (type >= 0xc0 && type <= 0xcf && type !== 0xc4 && type !== 0xc8 && type !== 0xcc) {
      return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) };
    }
    offset += 2 + view.getUint16(offset + 2);
  }
  return null;
}

function readWebp(view: DataView): ImageSize | null {
  switch (view.getUint32(12)) {
    case 0x56503820: // "VP8 " lossy
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    case 0x5650384c: {
      // "VP8L" lossless: 14 bits width-1, then 14 bits height-1
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 0x56503858: // "VP8X" extended: 24-bit canvas width-1 and height-1
      return {
        width: (view.getUint32(24, true) & 0xffffff) + 1,
        height: (view.getUint32(27, true) & 0xffffff) + 1,
      };
    default:
      return null;
  }
}

function readAvif(view: DataView): ImageSize | null {
  // Every image item has an `ispe` property (flags, width, height); a tiled image and its tiles
  // each have one, so the largest is the full picture.
  let best: ImageSize | null = null;
  const end = Math.min(view.byteLength, 65_536) - 16;
  for (let i = 4; i <= end; i++) {
    if (view.getUint32(i) !== 0x69737065) continue;
    const size = { width: view.getUint32(i + 8), height: view.getUint32(i + 12) };
    if (!best || size.width * size.height > best.width * best.height) best = size;
  }
  return best;
}

// Bytes per value of the TIFF field types 0–13.
const TIFF_TYPE_SIZE = [1, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
// Tags whose values are the offsets of further directories: SubIFDs, EXIF, GPS, Fuji.
const TIFF_DIRECTORY_TAGS = [330, 34665, 34853, 61440];
// DNG private data: holds one more directory at a place this walk cannot find.
const TIFF_DNG_PRIVATE = 50740;

/**
 * Reads the size of page 1 of a TIFF and checks every directory (IFD) on the way.
 *
 * TIFF decoders loop over the value counts in the directories and follow their links without
 * checking them: a crafted file of 200 bytes makes one allocate a gigabyte, or run until the
 * process is out of memory. This walk refuses directories that link in a circle, tag values that
 * together are larger than the file, and DNG raw files.
 */
function readTiff(view: DataView): ImageSize | null {
  const little = view.getUint16(0) === 0x4949;
  const seen = new Set<number>();
  const queue = [view.getUint32(4, little)];
  // Values do not overlap in a real file, so together they are smaller than the file.
  let budget = view.byteLength * 2;
  let first: ImageSize | undefined;
  while (queue.length > 0) {
    const directory = queue.pop()!;
    if (seen.has(directory)) return null;
    seen.add(directory);
    const entries = view.getUint16(directory, little);
    const size = { width: 0, height: 0 };
    for (let i = 0; i < entries; i++) {
      const entry = directory + 2 + i * 12;
      const tag = view.getUint16(entry, little);
      const type = view.getUint16(entry + 2, little);
      const count = view.getUint32(entry + 4, little);
      budget -= count * (TIFF_TYPE_SIZE[type] ?? 1);
      if (budget < 0 || tag === TIFF_DNG_PRIVATE) return null;
      const value =
        type === 3 ? view.getUint16(entry + 8, little) : view.getUint32(entry + 8, little);
      if (tag === 256) size.width = value;
      if (tag === 257) size.height = value;
      if (TIFF_DIRECTORY_TAGS.includes(tag)) {
        // One offset is stored in the entry, several where the entry points.
        if (count === 1) queue.push(value);
        else for (let j = 0; j < count; j++) queue.push(view.getUint32(value + j * 4, little));
      }
    }
    first ??= size;
    const next = view.getUint32(directory + 2 + entries * 12, little);
    if (next !== 0) queue.push(next);
  }
  return first ?? null;
}
