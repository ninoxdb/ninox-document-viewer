import { addAnnotations, setFormValue } from "../model/mutations";
import type { Annotation, DocumentModel, SourceFile } from "../model/types";
import { parseXfdf, type XfdfImport } from "../xfdf/parseXfdf";
import { serializeXfdf } from "../xfdf/serializeXfdf";
import { refuseSignature, signatureOf } from "./signatures";

/** LC9/C3: stamps and signatures burned into an image; one with a comment thread stays an annotation. */
export const isBurnableStamp = (a: Annotation) => a.type === "stamp" && a.replies.length === 0;

/**
 * Reads XFDF against a document: annotations of stamps the PDF already shows drawn (LC9, `burned`)
 * are dropped, so a half-failed save or an old client does not show them twice.
 *
 * @param model - Document the XFDF belongs to.
 * @param xml - XFDF text.
 * @param burned - Ids of stamps drawn into the first source (`SourceFile.burned`).
 * @returns The parsed XFDF.
 * @throws {XfdfParseError} When `xml` is empty or not well-formed.
 */
export function readXfdf(
  model: DocumentModel,
  xml: string,
  burned: ReadonlySet<string> | undefined,
): XfdfImport {
  const result = parseXfdf(xml, model.pages, model.fields);
  if (burned) result.annotations = result.annotations.filter((a) => !burned.has(a.id));
  return result;
}

/** Options for {@link mergeXfdf}. */
export interface MergeXfdfOptions {
  /**
   * Accept handwritten signatures and signing lines that the document does not have yet. Only for
   * data the host stores for a user (its sidecar XFDF, a file the user opened in the viewer);
   * without it such XFDF is refused (owner decision: agents cannot create signatures, ADR 0018).
   */
  allowNewSignatures?: boolean;
}

/**
 * Merges parsed XFDF into a document: an annotation with the same name replaces the existing one
 * (XFDF modify semantics), `<delete>` names are removed, field values are set.
 *
 * @param model - Current document.
 * @param imported - Result of {@link readXfdf}.
 * @param options - `allowNewSignatures` for host-stored data.
 * @returns The new document.
 * @throws {CoreError} `SIGNATURE_NOT_ALLOWED` without `allowNewSignatures` when an annotation's
 *   signature flag or signing line differs from the annotation of the same name in `model`: a new
 *   signature or line, or an existing signature re-sent without them. Signatures the document has
 *   can be re-applied unchanged and removed with `<delete>`.
 */
export function mergeXfdf(
  model: DocumentModel,
  imported: XfdfImport,
  options: MergeXfdfOptions = {},
): DocumentModel {
  if (!options.allowNewSignatures) {
    const existing = new Map(model.annotations.map((a) => [a.id, a]));
    for (const a of imported.annotations) {
      // New or changed signature parts, including a signature re-sent without its flag or line.
      if (signatureOf(a) !== signatureOf(existing.get(a.id))) refuseSignature();
    }
  }
  const deleted = new Set(imported.deletedIds);
  const incoming = new Map(imported.annotations.map((a) => [a.id, a]));
  let next: DocumentModel = {
    ...model,
    annotations: model.annotations.filter((a) => !incoming.has(a.id) && !deleted.has(a.id)),
  };
  next = addAnnotations(next, imported.annotations);
  for (const [name, value] of Object.entries(imported.formValues))
    next = setFormValue(next, name, value);
  return next;
}

/**
 * Whether writing `xfdf` into the source PDF could duplicate an annotation: it names (or deletes) one
 * the importer skipped, so both would end up with the same `/NM`, or the PDF has annotations without
 * `/NM` the XFDF may hold an unrecognisable copy of.
 *
 * @param xfdf - Parsed XFDF.
 * @param source - First source of the document.
 * @returns True when embedding the annotations into that PDF is unsafe.
 */
export function xfdfMayDuplicate(xfdf: XfdfImport, source: SourceFile | undefined): boolean {
  if (!source) return false;
  const named = new Set([
    ...xfdf.annotations.flatMap((a) => [a.id, ...a.replies.map((r) => r.id)]),
    ...xfdf.deletedIds,
  ]);
  return (
    !!source.unnamedSkipped ||
    !!source.skippedNames?.some((name) => named.has(name)) ||
    !!source.unnamedIds?.some((id) => !named.has(id))
  );
}

/**
 * Serializes a document's annotations and field values as XFDF, with a `<delete>` for every
 * annotation loaded from the PDF that is no longer in the document.
 *
 * @param model - Current document.
 * @param sourcedIds - Model ids of the annotations loaded from the opened PDFs.
 * @param withoutStamps - Leaves out stamps and signatures (they were burned into an image, LC9).
 * @returns XFDF text.
 */
export function writeXfdf(
  model: DocumentModel,
  sourcedIds: Iterable<string>,
  withoutStamps = false,
): string {
  const present = new Set(model.annotations.map((a) => a.id));
  const deleted = [...sourcedIds].filter((id) => !present.has(id));
  const annotations = withoutStamps
    ? model.annotations.filter((a) => !isBurnableStamp(a))
    : model.annotations;
  return serializeXfdf({ ...model, annotations }, deleted);
}
