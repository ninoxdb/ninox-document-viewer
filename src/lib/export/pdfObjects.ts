import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFObject,
} from "@cantoo/pdf-lib";

const PDFJS_ID = /^(\d+)R(\d*)$/;

/**
 * Converts a pdf.js object id to a pdf-lib reference.
 *
 * @param id - pdf.js id: `"12R"` is object 12 generation 0, `"12R3"` generation 3.
 * @returns The reference, or `undefined` for ids pdf.js generates for direct objects.
 * @example
 * parsePdfjsId("12R3"); // PDFRef 12 3 R
 */
export function parsePdfjsId(id: string): PDFRef | undefined {
  const match = PDFJS_ID.exec(id);
  if (!match) return undefined;
  return PDFRef.of(Number(match[1]), match[2] === "" ? 0 : Number(match[2]));
}

/**
 * Resolves an object to a dictionary, following references.
 *
 * @param context - Document context for reference lookups.
 * @param value - Object or reference.
 * @returns The dictionary (also the dictionary of a stream), or `undefined`.
 */
export function asDict(context: PDFContext, value: PDFObject | undefined): PDFDict | undefined {
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  if (resolved instanceof PDFDict) return resolved;
  if (resolved instanceof PDFStream) return resolved.dict;
  return undefined;
}

/**
 * Resolves an object to an array, following references.
 *
 * @param context - Document context for reference lookups.
 * @param value - Object or reference.
 * @returns The array, or `undefined`.
 */
export function asArray(context: PDFContext, value: PDFObject | undefined): PDFArray | undefined {
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  return resolved instanceof PDFArray ? resolved : undefined;
}

/**
 * Reads a name entry.
 *
 * @param context - Document context for reference lookups.
 * @param dict - Dictionary to read from.
 * @param key - Entry key without slash.
 * @returns The name without slash, or `undefined`.
 */
export function nameOf(context: PDFContext, dict: PDFDict, key: string): string | undefined {
  const value = dict.get(PDFName.of(key));
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  return resolved instanceof PDFName ? resolved.decodeText() : undefined;
}

/**
 * Reads a numeric entry.
 *
 * @param context - Document context for reference lookups.
 * @param dict - Dictionary to read from.
 * @param key - Entry key without slash.
 * @returns The number, or `undefined`.
 */
export function numberOf(context: PDFContext, dict: PDFDict, key: string): number | undefined {
  const value = dict.get(PDFName.of(key));
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  return resolved instanceof PDFNumber ? resolved.asNumber() : undefined;
}

/**
 * Reads a numeric array entry such as `/Rect` or `/BBox`.
 *
 * @param context - Document context for reference lookups.
 * @param dict - Dictionary to read from.
 * @param key - Entry key without slash.
 * @returns The numbers, or `undefined` when the entry is missing or not all-numeric.
 */
export function numbersOf(context: PDFContext, dict: PDFDict, key: string): number[] | undefined {
  const array = asArray(context, dict.get(PDFName.of(key)));
  if (!array) return undefined;
  const numbers: number[] = [];
  for (let i = 0; i < array.size(); i++) {
    const item = array.lookup(i);
    if (!(item instanceof PDFNumber)) return undefined;
    numbers.push(item.asNumber());
  }
  return numbers;
}

/**
 * Lists the references in an array; direct objects are skipped.
 *
 * @param array - Array to scan, e.g. `/Annots` or `/Kids`.
 * @returns References in array order.
 */
export function refsOf(array: PDFArray | undefined): PDFRef[] {
  if (!array) return [];
  const refs: PDFRef[] = [];
  for (let i = 0; i < array.size(); i++) {
    const item = array.get(i);
    if (item instanceof PDFRef) refs.push(item);
  }
  return refs;
}

/**
 * Removes every occurrence of a reference from an array.
 *
 * @param array - Array to modify.
 * @param ref - Reference to remove.
 * @returns True when something was removed.
 */
export function removeRef(array: PDFArray, ref: PDFRef): boolean {
  let removed = false;
  for (let i = array.size() - 1; i >= 0; i--) {
    if (array.get(i) === ref) {
      array.remove(i);
      removed = true;
    }
  }
  return removed;
}

/**
 * Returns a page's `/Annots` array, creating an empty direct one when missing.
 *
 * @param context - Document context.
 * @param page - Page dictionary.
 * @returns The annotations array.
 */
export function annotsOf(context: PDFContext, page: PDFDict): PDFArray {
  const existing = asArray(context, page.get(PDFName.of("Annots")));
  if (existing) return existing;
  const created = context.obj([]);
  page.set(PDFName.of("Annots"), created);
  return created;
}

/**
 * Reads the annotation flags (`/F`).
 *
 * @param context - Document context.
 * @param annot - Annotation dictionary.
 * @returns The flag bits, 0 when absent.
 */
export function annotFlags(context: PDFContext, annot: PDFDict): number {
  return numberOf(context, annot, "F") ?? 0;
}

/** Annotation flag bits from ISO 32000-1 table 165. */
export const AnnotFlag = {
  Invisible: 1,
  Hidden: 2,
  Print: 4,
  NoZoom: 8,
  NoRotate: 16,
  NoView: 32,
  ReadOnly: 64,
  Locked: 128,
  ToggleNoView: 256,
} as const;
