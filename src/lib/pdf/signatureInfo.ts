import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
} from "@cantoo/pdf-lib";
import { parsePdfDate } from "../model/pdfDate";

/** Metadata of a digital signature field. The signature itself is not verified. */
export interface SignatureInfo {
  fieldName: string;
  /** Zero-based page index of the field's first widget, or -1 if it is not on a page. */
  pageIndex: number;
  signed: boolean;
  signerName: string;
  date: string | null;
  reason: string;
  location: string;
  /** e.g. `adbe.pkcs7.detached` or `ETSI.CAdES.detached`. */
  subFilter: string;
}

function text(dict: PDFDict, key: string): string {
  const value = dict.lookup(PDFName.of(key));
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "";
}

function loadPdf(bytes: Uint8Array, password?: string): Promise<PDFDocument> {
  return PDFDocument.load(bytes, {
    // "" opens files encrypted with an owner password only (D-3).
    password: password ?? "",
    updateMetadata: false,
  });
}

/** `key` of a field or widget dict, or of the nearest `/Parent` that has it (inheritable field entry). */
function inherited(dict: PDFDict, key: string) {
  // The depth limit guards against `/Parent` cycles in broken files.
  for (let node: PDFDict | undefined = dict, depth = 0; node && depth < 32; depth++) {
    const value = node.lookup(PDFName.of(key));
    if (value !== undefined) return value;
    node = node.lookupMaybe(PDFName.of("Parent"), PDFDict);
  }
  return undefined;
}

/**
 * Whether writing into the PDF would break a signature: a signature field with a value, in the
 * AcroForm or only as a page widget, or document permissions (catalog `/Perms`, e.g. certification).
 *
 * @throws When the file can't be parsed or the password is wrong.
 */
export async function isSignedPdf(bytes: Uint8Array, password?: string): Promise<boolean> {
  const doc = await loadPdf(bytes, password);
  if (doc.catalog.has(PDFName.of("Perms"))) return true;
  const dicts = [
    ...doc
      .getForm()
      .getFields()
      .map((field) => field.acroField.dict),
    ...doc
      .getPages()
      .flatMap((page) => page.node.Annots()?.asArray() ?? [])
      .map((annot) => doc.context.lookup(annot)),
  ];
  return dicts.some((dict) => {
    if (!(dict instanceof PDFDict)) return false;
    const type = inherited(dict, "FT");
    return (
      type instanceof PDFName && type.asString() === "/Sig" && inherited(dict, "V") !== undefined
    );
  });
}

/**
 * Lists the digital signature fields of a PDF with the metadata stored in their value.
 *
 * @param bytes - PDF file contents.
 * @param password - Password for encrypted files.
 * @returns One entry per signature field, in field order.
 * @throws When the file can't be parsed or the password is wrong.
 */
export async function readSignatureInfo(
  bytes: Uint8Array,
  password?: string,
): Promise<SignatureInfo[]> {
  const doc = await loadPdf(bytes, password);
  const pageOfWidget = new Map<PDFRef, number>();
  doc.getPages().forEach((page, index) => {
    const annots = page.node.Annots();
    for (const ref of annots?.asArray() ?? [])
      if (ref instanceof PDFRef) pageOfWidget.set(ref, index);
  });
  const result: SignatureInfo[] = [];
  for (const field of doc.getForm().getFields()) {
    const dict = field.acroField.dict;
    const type = field.acroField.getInheritableAttribute(PDFName.of("FT"));
    if (!(type instanceof PDFName) || type.asString() !== "/Sig") continue;
    const value = dict.lookupMaybe(PDFName.of("V"), PDFDict);
    const kids = dict.lookupMaybe(PDFName.of("Kids"), PDFArray);
    const refs = kids ? kids.asArray() : [field.ref];
    const pageIndex = refs
      .map((r) => (r instanceof PDFRef ? pageOfWidget.get(r) : undefined))
      .find((i) => i !== undefined);
    const subFilter =
      value?.lookupMaybe(PDFName.of("SubFilter"), PDFName)?.asString().slice(1) ?? "";
    result.push({
      fieldName: field.getName(),
      pageIndex: pageIndex ?? -1,
      signed: value !== undefined,
      signerName: value ? text(value, "Name") : "",
      date: value ? parsePdfDate(text(value, "M")) : null,
      reason: value ? text(value, "Reason") : "",
      location: value ? text(value, "Location") : "",
      subFilter,
    });
  }
  return result;
}
