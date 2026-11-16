import {
  decodePDFRawStream,
  PDFArray,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  type AFRelationship,
  type PDFContext,
  type PDFDict,
  type PDFDocument,
} from "@cantoo/pdf-lib";
import type { SourceRegistry } from "../model/types";
import type { ExportContext } from "./exportContext";
import { asArray, asDict } from "./pdfObjects";

const PDFAID_PART = /pdfaid:part(?:\s*=\s*["']|>)\s*(\d)/;

/**
 * Tells whether file bytes are a PDF that declares PDF/A-1 or PDF/A-2 conformance in its XMP.
 * PDF/A-2 only allows embedding such files. The declaration is trusted, not validated.
 *
 * @param bytes - File bytes.
 * @returns True for a PDF claiming PDF/A part 1 or 2.
 */
export function claimsPdfA12(bytes: Uint8Array): boolean {
  const text = new TextDecoder("latin1").decode(bytes);
  if (!text.startsWith("%PDF-")) return false;
  const part = PDFAID_PART.exec(text)?.[1];
  return part === "1" || part === "2";
}

/**
 * Embeds the user's attachments with description, MIME type and AFRelationship, following the
 * PDF/A rules: none in PDF/A-1, only PDF/A-1/2 files in PDF/A-2, anything in PDF/A-3.
 *
 * @param ctx - Export context.
 * @param sources - Registry holding the attachment bytes.
 */
export async function addUserAttachments(
  ctx: ExportContext,
  sources: SourceRegistry,
): Promise<void> {
  const { attachments } = ctx.model;
  if (attachments.length === 0) return;
  if (ctx.pdfaPart === 1) {
    ctx.warn({
      code: "PDFA_ATTACHMENTS_DROPPED",
      message: `PDF/A-1 does not allow attachments; ${attachments.length} attachment(s) were left out.`,
    });
    return;
  }
  for (const attachment of attachments) {
    const file = sources.get(attachment.sourceKey);
    if (!file) {
      ctx.warn({
        code: "ATTACHMENT_MISSING",
        message: `Attachment "${attachment.name}" has no data and was left out.`,
      });
      continue;
    }
    if (ctx.pdfaPart === 2 && !claimsPdfA12(file.bytes)) {
      ctx.warn({
        code: "PDFA_ATTACHMENTS_DROPPED",
        message: `PDF/A-2 only allows embedded PDF/A-1 or PDF/A-2 files; "${attachment.name}" was left out.`,
      });
      continue;
    }
    const created = new Date(attachment.createdAt);
    const date = Number.isNaN(created.getTime()) ? new Date() : created;
    await ctx.doc.attach(file.bytes, attachment.name, {
      mimeType: attachment.mimeType || file.mimeType || "application/octet-stream",
      description: attachment.description,
      creationDate: date,
      modificationDate: date,
      afRelationship: attachment.relationship as AFRelationship,
    });
  }
}

/**
 * Makes attachments that came with the source PDF fit the targeted PDF/A part.
 *
 * PDF/A-1 drops them all, PDF/A-2 keeps only embedded PDF/A-1/2 files, PDF/A-3 keeps everything
 * and adds what PDF/A-3 requires: `/AFRelationship`, an entry in the catalog `/AF`, a MIME type
 * and a modification date.
 *
 * @param ctx - Export context; does nothing for plain PDF output.
 */
export function conformExistingAttachments(ctx: ExportContext): void {
  if (ctx.pdfaPart === undefined) return;
  const { doc } = ctx;
  const { context } = doc;
  const names = asDict(context, doc.catalog.get(PDFName.of("Names")));
  const tree = names && asDict(context, names.get(PDFName.of("EmbeddedFiles")));
  if (!names || !tree) return;

  if (ctx.pdfaPart === 1 || tree.has(PDFName.of("Kids"))) {
    names.delete(PDFName.of("EmbeddedFiles"));
    ctx.warn({
      code: "PDFA_ATTACHMENTS_DROPPED",
      message:
        ctx.pdfaPart === 1
          ? "PDF/A-1 does not allow attachments; the document's attachments were removed."
          : "The document's attachment list could not be checked and was removed.",
    });
    return;
  }
  const entries = asArray(context, tree.get(PDFName.of("Names")));
  if (!entries) return;
  for (let i = entries.size() - 2; i >= 0; i -= 2) {
    const specRef = entries.get(i + 1);
    const spec = asDict(context, specRef);
    const stream = spec && embeddedStream(context, spec);
    if (!spec || !stream) {
      entries.remove(i + 1);
      entries.remove(i);
      continue;
    }
    if (ctx.pdfaPart === 2) {
      if (!claimsPdfA12(decodePDFRawStream(stream).decode())) {
        entries.remove(i + 1);
        entries.remove(i);
        ctx.warn({
          code: "PDFA_ATTACHMENTS_DROPPED",
          message:
            "PDF/A-2 only allows embedded PDF/A-1 or PDF/A-2 files; an attachment was removed.",
        });
      }
      continue;
    }
    conformForPdfA3(doc, spec, specRef, stream);
  }
}

function embeddedStream(context: PDFContext, spec: PDFDict): PDFRawStream | undefined {
  const ef = asDict(context, spec.get(PDFName.of("EF")));
  const stream = ef && context.lookup(ef.get(PDFName.of("F")));
  return stream instanceof PDFRawStream ? stream : undefined;
}

function conformForPdfA3(
  doc: PDFDocument,
  spec: PDFDict,
  specRef: unknown,
  stream: PDFRawStream,
): void {
  const { context } = doc;
  if (!spec.has(PDFName.of("AFRelationship"))) {
    spec.set(PDFName.of("AFRelationship"), PDFName.of("Unspecified"));
  }
  if (!stream.dict.has(PDFName.of("Subtype"))) {
    stream.dict.set(PDFName.of("Subtype"), PDFName.of("application/octet-stream"));
  }
  const params = asDict(context, stream.dict.get(PDFName.of("Params"))) ?? context.obj({});
  if (!params.has(PDFName.of("ModDate")))
    params.set(PDFName.of("ModDate"), PDFString.fromDate(new Date()));
  stream.dict.set(PDFName.of("Params"), params);
  if (!(specRef instanceof PDFRef)) return;
  let af = asArray(context, doc.catalog.get(PDFName.of("AF")));
  if (!af) {
    af = context.obj([]) as PDFArray;
    doc.catalog.set(PDFName.of("AF"), af);
  }
  if (af.indexOf(specRef) === undefined) af.push(specRef);
}
