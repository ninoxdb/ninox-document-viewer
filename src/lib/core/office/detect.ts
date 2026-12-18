import { classifyOoxmlContainer } from "../../ooxml/container";
import type { OfficeFormat } from "./types";

const MAIN_PARTS: [OfficeFormat, string][] = [
  ["docx", "word/document.xml"],
  ["pptx", "ppt/presentation.xml"],
  ["xlsx", "xl/workbook.xml"],
];

/**
 * Detects an Office file by its content, as the viewer does: a ZIP archive with the format's main
 * part. Nothing is decompressed.
 *
 * @param bytes - File contents.
 * @returns The format, or null for anything else (including encrypted and legacy Office files).
 */
export function detectOffice(bytes: Uint8Array): OfficeFormat | null {
  for (const [format, mainPart] of MAIN_PARTS) {
    const kind = classifyOoxmlContainer(bytes, mainPart);
    if (kind === "match") return format;
    if (kind !== "zip") return null;
  }
  return null;
}
