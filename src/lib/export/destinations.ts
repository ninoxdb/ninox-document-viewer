import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFContext,
  type PDFDocument,
  type PDFObject,
} from "@cantoo/pdf-lib";
import { asArray, asDict, nameOf } from "./pdfObjects";

/** Where a destination is stored: `holder[key]`. */
export interface DestinationSlot {
  holder: PDFDict;
  key: "Dest" | "D";
}

/**
 * Finds the destination of a link annotation or outline item: `/Dest`, or `/D` of a `GoTo`
 * action in `/A`.
 *
 * @param context - Document context.
 * @param dict - Link annotation or outline item.
 * @returns The slot holding the destination, or `undefined`.
 */
export function destinationSlot(context: PDFContext, dict: PDFDict): DestinationSlot | undefined {
  if (dict.has(PDFName.of("Dest"))) return { holder: dict, key: "Dest" };
  const action = asDict(context, dict.get(PDFName.of("A")));
  if (action && nameOf(context, action, "S") === "GoTo" && action.has(PDFName.of("D"))) {
    return { holder: action, key: "D" };
  }
  return undefined;
}

/**
 * Resolves a destination to its explicit array form `[page /Type ...]`, following named
 * destinations through the catalog `/Dests` dictionary and the `/Names /Dests` name tree.
 *
 * @param doc - Document that owns the destination.
 * @param value - Destination value: array, name or string.
 * @returns The explicit destination array, or `undefined` when it cannot be resolved.
 */
export function resolveDestination(
  doc: PDFDocument,
  value: PDFObject | undefined,
): PDFArray | undefined {
  const { context } = doc;
  const resolved = value instanceof PDFRef ? context.lookup(value) : value;
  if (resolved instanceof PDFArray) return resolved;
  let target: PDFObject | undefined;
  if (resolved instanceof PDFName) {
    const dests = asDict(context, doc.catalog.get(PDFName.of("Dests")));
    target = dests?.get(resolved);
  } else if (resolved instanceof PDFString || resolved instanceof PDFHexString) {
    const names = asDict(context, doc.catalog.get(PDFName.of("Names")));
    const tree = names && asDict(context, names.get(PDFName.of("Dests")));
    target = tree && lookupNameTree(context, tree, resolved.decodeText(), 0);
  }
  const array = asArray(context, target);
  if (array) return array;
  const wrapped = asDict(context, target);
  return wrapped && asArray(context, wrapped.get(PDFName.of("D")));
}

const MAX_TREE_DEPTH = 32;

function lookupNameTree(
  context: PDFContext,
  node: PDFDict,
  key: string,
  depth: number,
): PDFObject | undefined {
  if (depth > MAX_TREE_DEPTH) return undefined;
  const names = asArray(context, node.get(PDFName.of("Names")));
  if (names) {
    for (let i = 0; i + 1 < names.size(); i += 2) {
      const name = names.lookup(i);
      if (
        (name instanceof PDFString || name instanceof PDFHexString) &&
        name.decodeText() === key
      ) {
        return names.get(i + 1);
      }
    }
  }
  const kids = asArray(context, node.get(PDFName.of("Kids")));
  for (let i = 0; i < (kids?.size() ?? 0); i++) {
    const kid = asDict(context, kids?.get(i));
    const found = kid && lookupNameTree(context, kid, key, depth + 1);
    if (found) return found;
  }
  return undefined;
}

/**
 * Returns the page reference a destination points to.
 *
 * @param doc - Document that owns the destination.
 * @param value - Destination value.
 * @returns The page reference, or `undefined` for remote, numeric or unresolvable destinations.
 */
export function destinationPage(
  doc: PDFDocument,
  value: PDFObject | undefined,
): PDFRef | undefined {
  const array = resolveDestination(doc, value);
  const first = array?.get(0);
  return first instanceof PDFRef ? first : undefined;
}
