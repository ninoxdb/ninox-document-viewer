import {
  decodePDFRawStream,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFDict,
  type PDFObject,
} from "@cantoo/pdf-lib";
import type { OutputPage } from "./assemble";
import type { PdfaPart } from "./exportContext";
import { normalAppearance } from "./flatten";
import { asArray, asDict, nameOf, numberOf, refsOf } from "./pdfObjects";
import type { ExportWarning } from "./types";

/** Problems found on one page. */
interface PageFindings {
  fonts: Set<string>;
  /** PDF/A-1: subset fonts without `/CIDSet` or `/CharSet`. */
  subsets: Set<string>;
  cmyk: boolean;
  transparency: boolean;
}

const MAX_DEPTH = 12;
// Four operands followed by the CMYK colour operator.
const CMYK_OPERATOR = /(?:^|\s)(?:[-+]?(?:\d+\.?\d*|\.\d+)\s+){4}[kK](?=\s|$)/;

/**
 * Looks for PDF/A problems in content that came from the source files and is copied unchanged:
 * fonts without embedded program, DeviceCMYK colour next to the sRGB output intent and, for
 * PDF/A-1, transparency. Nothing is changed; each finding becomes a warning so the user knows
 * the file will not validate.
 *
 * @param outputPages - Output pages.
 * @param part - Targeted PDF/A part.
 * @returns Warnings, at most three per page.
 */
export function scanSourceContent(
  outputPages: readonly OutputPage[],
  part: 1 | 2 | 3,
): ExportWarning[] {
  const warnings: ExportWarning[] = [];
  outputPages.forEach(({ page }, pageIndex) => {
    const { context } = page.doc;
    const findings: PageFindings = {
      fonts: new Set(),
      subsets: new Set(),
      cmyk: false,
      transparency: false,
    };
    const visited = new Set<PDFObject>();
    const group = asDict(context, page.node.get(PDFName.of("Group")));
    if (part === 1 && group && nameOf(context, group, "S") === "Transparency") {
      findings.transparency = true;
    }
    scanResources(context, page.node.get(PDFName.of("Resources")), findings, part, visited, 0);
    scanContents(context, page.node.get(PDFName.of("Contents")), findings);
    for (const ref of refsOf(asArray(context, page.node.get(PDFName.of("Annots"))))) {
      const annot = asDict(context, ref);
      const appearance = annot && normalAppearance(context, annot);
      if (appearance) scanForm(context, appearance, findings, part, visited, 0);
    }
    warnings.push(...toWarnings(findings, pageIndex));
  });
  return warnings;
}

function toWarnings(findings: PageFindings, pageIndex: number): ExportWarning[] {
  const warnings: ExportWarning[] = [];
  if (findings.fonts.size > 0) {
    warnings.push({
      code: "PDFA_SOURCE_FONT_NOT_EMBEDDED",
      message: `Fonts used by the source page are not embedded: ${[...findings.fonts].join(", ")}`,
      pageIndex,
    });
  }
  if (findings.subsets.size > 0) {
    warnings.push({
      code: "PDFA_SOURCE_FONT_SUBSET",
      message: `Font subsets of the source page lack the glyph list PDF/A-1 requires: ${[...findings.subsets].join(", ")}`,
      pageIndex,
    });
  }
  if (findings.cmyk) {
    warnings.push({
      code: "PDFA_SOURCE_CMYK",
      message:
        "The source page uses DeviceCMYK colour, which conflicts with the sRGB output intent.",
      pageIndex,
    });
  }
  if (findings.transparency) {
    warnings.push({
      code: "PDFA_SOURCE_TRANSPARENCY",
      message: "The source page uses transparency, which PDF/A-1 does not allow.",
      pageIndex,
    });
  }
  return warnings;
}

function scanResources(
  context: PDFContext,
  value: PDFObject | undefined,
  findings: PageFindings,
  part: PdfaPart,
  visited: Set<PDFObject>,
  depth: number,
): void {
  const resources = asDict(context, value);
  if (!resources || visited.has(resources) || depth > MAX_DEPTH) return;
  visited.add(resources);
  const fonts = asDict(context, resources.get(PDFName.of("Font")));
  for (const [, ref] of fonts?.entries() ?? []) {
    const font = asDict(context, ref);
    if (font) checkFont(context, font, findings, part);
  }
  const colorSpaces = asDict(context, resources.get(PDFName.of("ColorSpace")));
  for (const [, space] of colorSpaces?.entries() ?? []) {
    if (mentionsDeviceCmyk(context, space)) findings.cmyk = true;
  }
  if (part === 1) {
    const states = asDict(context, resources.get(PDFName.of("ExtGState")));
    for (const [, ref] of states?.entries() ?? []) {
      const state = asDict(context, ref);
      if (state && isTransparentState(context, state)) findings.transparency = true;
    }
  }
  const xobjects = asDict(context, resources.get(PDFName.of("XObject")));
  for (const [, ref] of xobjects?.entries() ?? []) {
    scanXObject(context, ref, findings, part, visited, depth);
  }
}

function scanXObject(
  context: PDFContext,
  ref: PDFObject,
  findings: PageFindings,
  part: PdfaPart,
  visited: Set<PDFObject>,
  depth: number,
): void {
  const stream = ref instanceof PDFRef ? context.lookup(ref) : ref;
  if (!(stream instanceof PDFStream) || visited.has(stream)) return;
  const subtype = nameOf(context, stream.dict, "Subtype");
  if (subtype === "Image") {
    visited.add(stream);
    if (mentionsDeviceCmyk(context, stream.dict.get(PDFName.of("ColorSpace"))))
      findings.cmyk = true;
    if (part === 1 && stream.dict.has(PDFName.of("SMask"))) findings.transparency = true;
  } else if (subtype === "Form") {
    scanForm(context, stream, findings, part, visited, depth + 1);
  }
}

function scanForm(
  context: PDFContext,
  value: PDFObject,
  findings: PageFindings,
  part: PdfaPart,
  visited: Set<PDFObject>,
  depth: number,
): void {
  const stream = value instanceof PDFRef ? context.lookup(value) : value;
  if (!(stream instanceof PDFStream) || visited.has(stream) || depth > MAX_DEPTH) return;
  visited.add(stream);
  if (part === 1 && asDict(context, stream.dict.get(PDFName.of("Group"))))
    findings.transparency = true;
  scanStream(stream, findings);
  scanResources(
    context,
    stream.dict.get(PDFName.of("Resources")),
    findings,
    part,
    visited,
    depth + 1,
  );
}

function scanContents(
  context: PDFContext,
  value: PDFObject | undefined,
  findings: PageFindings,
): void {
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  const list = asArray(context, resolved);
  const streams = list ? Array.from({ length: list.size() }, (_, i) => list.lookup(i)) : [resolved];
  for (const stream of streams) {
    if (stream instanceof PDFStream) scanStream(stream, findings);
  }
}

function scanStream(stream: PDFStream, findings: PageFindings): void {
  if (findings.cmyk) return;
  try {
    const bytes =
      stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : stream.getContents();
    const text = new TextDecoder("latin1").decode(bytes);
    if (CMYK_OPERATOR.test(text) || text.includes("/DeviceCMYK")) findings.cmyk = true;
  } catch {
    // Streams with filters pdf-lib cannot decode (e.g. JBIG2 in forms) are not scanned.
  }
}

function checkFont(
  context: PDFContext,
  font: PDFDict,
  findings: PageFindings,
  part: PdfaPart,
): void {
  const subtype = nameOf(context, font, "Subtype");
  if (subtype === "Type3") return;
  const name = nameOf(context, font, "BaseFont") ?? "unnamed font";
  const descendant =
    subtype === "Type0"
      ? asDict(context, asArray(context, font.get(PDFName.of("DescendantFonts")))?.get(0))
      : font;
  const descriptor = descendant && asDict(context, descendant.get(PDFName.of("FontDescriptor")));
  const embedded = ["FontFile", "FontFile2", "FontFile3"].some((key) =>
    descriptor?.has(PDFName.of(key)),
  );
  if (!embedded) {
    findings.fonts.add(name);
  } else if (part === 1 && /^[A-Z]{6}\+/.test(name)) {
    // ISO 19005-1 6.3.5: subsets must list their glyphs (CIDSet for CID fonts, CharSet for Type 1).
    const listKey = subtype === "Type0" ? "CIDSet" : subtype === "Type1" ? "CharSet" : undefined;
    if (listKey && !descriptor?.has(PDFName.of(listKey))) findings.subsets.add(name);
  }
}

function mentionsDeviceCmyk(context: PDFContext, value: PDFObject | undefined): boolean {
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  if (resolved instanceof PDFName) return resolved === PDFName.of("DeviceCMYK");
  const list = asArray(context, resolved);
  if (!list) return false;
  // Indexed and alternate colour spaces nest their base space in the array.
  return Array.from({ length: list.size() }, (_, i) => list.get(i)).some(
    (item) =>
      item === PDFName.of("DeviceCMYK") ||
      (item instanceof PDFRef && mentionsDeviceCmyk(context, item)),
  );
}

function isTransparentState(context: PDFContext, state: PDFDict): boolean {
  const ca = numberOf(context, state, "CA") ?? 1;
  const fillAlpha = numberOf(context, state, "ca") ?? 1;
  const blend = nameOf(context, state, "BM");
  const softMask = state.get(PDFName.of("SMask"));
  return (
    ca < 1 ||
    fillAlpha < 1 ||
    (blend !== undefined && blend !== "Normal" && blend !== "Compatible") ||
    (softMask !== undefined && softMask !== PDFName.of("None"))
  );
}
