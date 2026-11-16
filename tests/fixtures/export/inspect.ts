import {
  decodePDFRawStream,
  PDFCheckBox,
  PDFDocument as PDFDocumentClass,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  PDFArray,
  PDFDict,
  PDFName,
  PDFRawStream,
  PDFStream,
  type PDFDocument,
  type PDFRef,
} from "@cantoo/pdf-lib";

/**
 * Lists the annotation dictionaries of a page.
 *
 * @param doc - Loaded document.
 * @param pageIndex - Zero-based page index.
 * @returns Annotation dictionaries in `/Annots` order.
 */
export function annotDicts(doc: PDFDocument, pageIndex: number): PDFDict[] {
  const annots = doc.getPage(pageIndex).node.Annots();
  if (!annots) return [];
  return annots.asArray().map((ref) => doc.context.lookup(ref, PDFDict));
}

/**
 * Reads the `/Subtype` of an annotation.
 *
 * @param dict - Annotation dictionary.
 * @returns The subtype without slash.
 */
export function subtypeOf(dict: PDFDict): string | undefined {
  return dict.lookupMaybe(PDFName.of("Subtype"), PDFName)?.decodeText();
}

/**
 * Reads an array entry.
 *
 * @param dict - Dictionary.
 * @param key - Entry key.
 * @returns The array or `undefined`.
 */
export function arrayOf(dict: PDFDict, key: string): PDFArray | undefined {
  return dict.lookupMaybe(PDFName.of(key), PDFArray);
}

/**
 * Lists the resource names of a page's XObjects.
 *
 * @param doc - Loaded document.
 * @param pageIndex - Zero-based page index.
 * @returns XObject names without slash.
 */
export function xobjectNames(doc: PDFDocument, pageIndex: number): string[] {
  const resources = doc.getPage(pageIndex).node.Resources();
  const xobjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  return xobjects?.keys().map((key) => key.decodeText()) ?? [];
}

/**
 * Decodes a content or appearance stream to text.
 *
 * @param doc - Document owning the stream.
 * @param ref - Stream reference.
 * @returns The decoded operators.
 */
export function streamText(doc: PDFDocument, ref: PDFRef): string {
  const stream = doc.context.lookup(ref);
  if (!(stream instanceof PDFRawStream)) throw new Error("not a raw stream");
  return new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
}

/**
 * Returns the dictionary of a stream.
 *
 * @param doc - Document owning the stream.
 * @param ref - Stream reference.
 * @returns The stream dictionary.
 */
export function streamDict(doc: PDFDocument, ref: PDFRef): PDFDict {
  return doc.context.lookup(ref, PDFStream).dict;
}

/**
 * Reads all form values with pdf-lib.
 *
 * @param bytes - PDF bytes.
 * @returns Values by field name: text, checked flag or selected options.
 */
export async function formValuesOf(bytes: Uint8Array): Promise<Record<string, unknown>> {
  const doc = await PDFDocumentClass.load(bytes);
  const values: Record<string, unknown> = {};
  for (const field of doc.getForm().getFields()) {
    const name = field.getName();
    if (field instanceof PDFTextField) values[name] = field.getText() ?? "";
    else if (field instanceof PDFCheckBox) values[name] = field.isChecked();
    else if (field instanceof PDFRadioGroup) values[name] = field.getSelected() ?? null;
    else if (field instanceof PDFOptionList || field instanceof PDFDropdown)
      values[name] = field.getSelected();
    else values[name] = undefined;
  }
  return values;
}
