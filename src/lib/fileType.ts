import { isLikelyText } from "./text/decode";
import { textLanguageFor } from "./text/languages";

/** File kinds the viewer can open. */
export type FileKind =
  "pdf" | "image" | "docx" | "pptx" | "xlsx" | "dxf" | "dwg" | "xfdf" | "text" | "unknown";

/** Image formats recognised by their signature. */
export type ImageFormat = "png" | "jpeg" | "gif" | "bmp" | "webp" | "heic" | "avif" | "tiff";

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

/**
 * Recognises an image format from the first bytes of a file.
 *
 * @param bytes - File contents (at least the first 16 bytes).
 * @returns The format, or null when it is not a known image.
 */
export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (ascii(bytes, 0, 4) === "GIF8") return "gif";
  if (ascii(bytes, 0, 2) === "BM") return "bmp";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  if (ascii(bytes, 0, 4) === "II*\0" || ascii(bytes, 0, 4) === "MM\0*") return "tiff";
  if (ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    if (brand === "avif" || brand === "avis") return "avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) {
      return "heic";
    }
  }
  return null;
}

const BINARY_DXF = "AutoCAD Binary DXF\r\n\x1a\0";
// Group code 0 followed by SECTION, optionally after a 999 comment line. Whitespace before a line
// break excludes "\n" so adjacent quantifiers cannot overlap (polynomial backtracking, CodeQL js/polynomial-redos).
const ASCII_DXF = /^\s*(?:999[ \t]*\r?\n[^\n]*\n\s*)?0[ \t]*\r?\n\s*SECTION[ \t]*\r?\n/;
// DWG files start with their version: AC1012 … AC1032, or AC1.40 … AC2.10 for releases before R13.
const DWG_VERSION = /^AC(?:10\d\d|[12]\.\d0)$/;

/**
 * Determines what kind of document a file is, by content first and name second.
 *
 * @param bytes - File contents.
 * @param name - File name, used for ZIP-based formats, DXF, XFDF and text formats.
 * @returns The file kind. DWG is recognised by its version header so the viewer can explain that it
 *   is not supported; DXF by its binary sentinel, its first group codes or the `.dxf` extension. Files with a known text extension are `text`; other files are `text`
 *   when their content is UTF-8 or UTF-16 without binary bytes.
 */
export function detectFileKind(bytes: Uint8Array, name: string): FileKind {
  const head = ascii(bytes, 0, Math.min(bytes.length, 1024));
  if (head.includes("%PDF-")) return "pdf";
  if (detectImageFormat(bytes)) return "image";
  const lower = name.toLowerCase();
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip && lower.endsWith(".docx")) return "docx";
  if (isZip && lower.endsWith(".pptx")) return "pptx";
  if (isZip && lower.endsWith(".xlsx")) return "xlsx";
  if (DWG_VERSION.test(ascii(bytes, 0, Math.min(bytes.length, 6)))) return "dwg";
  if (head.startsWith(BINARY_DXF) || ASCII_DXF.test(head) || lower.endsWith(".dxf")) return "dxf";
  if (lower.endsWith(".xfdf") || /<xfdf[\s>]/.test(head)) return "xfdf";
  if (textLanguageFor(name) || isLikelyText(bytes)) return "text";
  return "unknown";
}

/**
 * MIME type for an image format.
 *
 * @param format - Image format.
 * @returns The MIME type.
 */
export function imageMimeType(format: ImageFormat): string {
  return format === "jpeg" ? "image/jpeg" : `image/${format}`;
}

/**
 * Replaces the extension of a file name.
 *
 * @param name - Original name, with or without extension.
 * @param extension - New extension without dot.
 * @returns e.g. `report.png` for (`report.pdf`, `png`).
 */
export function withExtension(name: string, extension: string): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name || "document";
  return `${stem}.${extension}`;
}
