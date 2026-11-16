import {
  PDFDict,
  PDFDocument,
  PDFInvalidObject,
  PDFName,
  PDFRef,
  PDFStream,
  type PDFObject,
} from "@cantoo/pdf-lib";

/**
 * Parses a pdf.js annotation id.
 *
 * @param id - `"12R"` for object 12 generation 0, `"12R3"` for generation 3.
 * @returns Object and generation number, or `null` for other strings.
 */
export function parsePdfJsRef(
  id: string,
): { objectNumber: number; generationNumber: number } | null {
  const match = /^([1-9]\d*)R(\d*)$/.exec(id);
  if (!match) return null;
  return { objectNumber: Number(match[1]), generationNumber: match[2] ? Number(match[2]) : 0 };
}

function refKey(ref: PDFRef): string {
  return `${ref.objectNumber}R${ref.generationNumber === 0 ? "" : ref.generationNumber}`;
}

const XREF = PDFName.of("XRef");
const OBJECT_STREAM = PDFName.of("ObjStm");

function isEncryptionDictionary(object: PDFObject): boolean {
  if (!(object instanceof PDFDict)) return false;
  return ["Filter", "O", "U", "P"].every((key) => object.has(PDFName.of(key)));
}

/**
 * pdf-lib keeps the source's cross-reference and object streams as ordinary
 * objects (unparseable ones as `PDFInvalidObject`). Their contents are already
 * in the context, but they still point at the old `/Encrypt` dictionary and
 * hold stale object copies that pdf-lib would read back when loading the
 * output. The writer creates fresh ones, so all of them are dropped, together
 * with the encryption dictionary of a decrypted file.
 */
function removeStaleObjects(document: PDFDocument, decrypted: boolean): void {
  const { context } = document;
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const type = object instanceof PDFStream ? object.dict.lookup(PDFName.of("Type")) : undefined;
    const isStale =
      type === XREF ||
      type === OBJECT_STREAM ||
      (object instanceof PDFInvalidObject && /\/Type\s*\/XRef\b/.test(object.toString())) ||
      (decrypted && isEncryptionDictionary(object));
    if (isStale) context.delete(ref);
  }
}

function stripPageAnnotations(document: PDFDocument, ids: ReadonlySet<string>): void {
  for (const page of document.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const kept = annots
      .asArray()
      .filter((entry) => !(entry instanceof PDFRef && ids.has(refKey(entry))));
    if (kept.length === annots.size()) continue;
    // A fresh array: the original may be an indirect object shared between pages.
    page.node.set(PDFName.of("Annots"), document.context.obj(kept));
  }
}

/**
 * Builds the PDF the viewer renders with pdf.js: the source without the
 * annotations that were imported into the model (so they are not drawn twice)
 * and without encryption.
 *
 * Only page `/Annots` entries are removed. Annotation and field dictionaries stay
 * in the file, so the AcroForm field tree remains intact for stripped widgets.
 *
 * @param bytes - Source PDF.
 * @param password - Password of an encrypted source; `undefined` for unencrypted files.
 * @param idsToStrip - pdf.js ids (`"12R"`, `"12R3"`) of annotations and widgets to remove.
 * @returns PDF bytes. When there is nothing to strip and no password, `bytes` itself.
 * @throws When pdf-lib cannot parse the file or the password is wrong.
 * @example
 * const display = await createDisplayPdf(source.bytes, source.password, source.importedIds);
 */
export async function createDisplayPdf(
  bytes: Uint8Array,
  password: string | undefined,
  idsToStrip: string[],
): Promise<Uint8Array> {
  if (idsToStrip.length === 0 && password === undefined) return bytes;
  // "" opens files encrypted with an owner password only (D-3); it is ignored for unencrypted files.
  const document = await PDFDocument.load(bytes, {
    password: password ?? "",
    updateMetadata: false,
  });
  stripPageAnnotations(document, new Set(idsToStrip.filter((id) => parsePdfJsRef(id) !== null)));
  // pdf-lib clears isEncrypted once it decrypted (owner-only files open with "").
  removeStaleObjects(document, password !== undefined || document.context.isDecrypted);
  return document.save({ updateFieldAppearances: false });
}
