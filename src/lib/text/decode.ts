/** A decoded text file plus what is needed to write it back with the same layout. */
export interface DecodedText {
  /** Content with every line ending normalised to `\n` (as a `<textarea>` reports it). */
  text: string;
  /** The file started with a byte order mark. */
  bom: boolean;
  /** Line ending to write back: the file's dominant style (tie: the first line ending's style). */
  lineEnding: "\n" | "\r\n";
  /** Source encoding; only UTF-8 files are editable (LT12). */
  encoding: "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
}

/** Binary files almost always contain a NUL byte early; text files never do. */
const NUL_SCAN_LENGTH = 8192;
const UTF8_BOM = [0xef, 0xbb, 0xbf];

function utf16Encoding(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  return null;
}

function decodeUtf8Strict(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not valid UTF-8; the caller decides on a fallback.
    return null;
  }
}

/**
 * Checks whether a file of unknown type is text: UTF-16 with a byte order mark, or valid UTF-8
 * without NUL bytes near the start.
 *
 * @param bytes - The complete file contents.
 * @returns `true` for text; `false` for binary data and empty files.
 */
export function isLikelyText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  if (utf16Encoding(bytes)) return true;
  if (bytes.subarray(0, NUL_SCAN_LENGTH).includes(0)) return false;
  return decodeUtf8Strict(bytes) !== null;
}

/**
 * Decodes a text file. UTF-16 is recognised by its byte order mark; anything that is not valid
 * UTF-8 is read as Windows-1252, the usual encoding of older Western European text files.
 *
 * @param bytes - The complete file contents.
 * @returns The text with normalised line endings, and how to write it back.
 * @example
 * ```ts
 * decodeText(new TextEncoder().encode("a\r\nb")); // { text: "a\nb", bom: false, lineEnding: "\r\n", encoding: "utf-8" }
 * ```
 */
export function decodeText(bytes: Uint8Array): DecodedText {
  const utf16 = utf16Encoding(bytes);
  const bom = utf16 !== null || UTF8_BOM.every((value, i) => bytes[i] === value);
  // TextDecoder drops a matching byte order mark by itself.
  const utf8 = utf16 ? null : decodeUtf8Strict(bytes);
  const raw = utf16
    ? new TextDecoder(utf16).decode(bytes)
    : (utf8 ?? new TextDecoder("windows-1252").decode(bytes));
  return {
    text: raw.replace(/\r\n?/g, "\n"),
    bom,
    lineEnding: dominantLineEnding(raw),
    encoding: utf16 ?? (utf8 === null ? "windows-1252" : "utf-8"),
  };
}

function dominantLineEnding(raw: string): DecodedText["lineEnding"] {
  const crlf = raw.split("\r\n").length - 1;
  const lf = raw.split("\n").length - 1 - crlf;
  if (crlf !== lf) return crlf > lf ? "\r\n" : "\n";
  const first = raw.indexOf("\n");
  return first > 0 && raw[first - 1] === "\r" ? "\r\n" : "\n";
}

/**
 * Encodes edited text as UTF-8 with the original file's line endings and byte order mark.
 * Files read as UTF-16 or Windows-1252 are written as UTF-8.
 *
 * @param text - Text with `\n` line endings.
 * @param layout - Byte order mark and line ending of the original file.
 * @returns The file contents.
 */
export function encodeText(
  text: string,
  layout: Pick<DecodedText, "bom" | "lineEnding">,
): Uint8Array {
  const body = new TextEncoder().encode(
    layout.lineEnding === "\r\n" ? text.replace(/\n/g, "\r\n") : text,
  );
  if (!layout.bom) return body;
  const bytes = new Uint8Array(UTF8_BOM.length + body.length);
  bytes.set(UTF8_BOM);
  bytes.set(body, UTF8_BOM.length);
  return bytes;
}
