import type { ExportWarning } from "../export";
import { sourceProtection } from "../export/protect";
import type { DocumentModel, PdfExportOptions, PdfProtection, SourceFile } from "../model/types";
import { isSignedPdf } from "../pdf/signatureInfo";
import { CoreError } from "./errors";
import { isBurnableStamp } from "./xfdf";

/** How the host save treats annotations: embedded, drawn into the pages, or stamps drawn. */
export type HostAnnotations = "include" | "flatten" | "burnStamps";

/**
 * Protection of a saved PDF, the same for the viewer's export dialog, its handle and the core:
 * an encrypted PDF keeps its own protection (sign-record PR4: the password it was opened with,
 * its permissions and a random owner password); any other document gets the given protection or
 * none. Without this the output would keep the source's encryption dictionary without valid keys
 * and open with no password.
 *
 * @param kind - Kind of the document model.
 * @param firstSource - First source of the document.
 * @param protection - Requested protection, or null. For an encrypted PDF only its own
 *   protection (same user password and permissions, empty owner password) or none.
 * @returns What to pass to `buildPdf` as `protection`.
 * @throws {CoreError} `PROTECTION_LOCKED` when an encrypted PDF is asked for a different
 *   protection, as the export dialog refuses it, instead of exporting with the old one.
 */
export function savedProtection(
  kind: DocumentModel["kind"] | undefined,
  firstSource: SourceFile | undefined,
  protection: PdfProtection | null | undefined,
): PdfProtection | null {
  if (kind !== "pdf" || !firstSource?.encrypted) return protection ?? null;
  const kept = sourceProtection(firstSource);
  if (protection && !sameProtection(protection, kept))
    throw new CoreError(
      "PROTECTION_LOCKED",
      "An encrypted PDF keeps its own password and permissions; export it without `protection`",
    );
  return kept;
}

function sameProtection(a: PdfProtection, b: PdfProtection): boolean {
  const keys = Object.keys(b.permissions) as (keyof PdfProtection["permissions"])[];
  return (
    a.userPassword === b.userPassword &&
    a.ownerPassword === b.ownerPassword &&
    Object.keys(a.permissions).length === keys.length &&
    keys.every((key) => a.permissions[key] === b.permissions[key])
  );
}

/**
 * Options and model for the PDF a host stores: every page, form fields unchanged, no protection
 * unless given, the source's Info title and author and the layer state it was opened with.
 * "burnStamps" (LC9) draws stamps and signatures into a PDF next to the other embedded
 * annotations; for an image only its stamps are drawn (its other annotations stay in its XFDF).
 *
 * @param model - Current document.
 * @param firstSource - First source of the document.
 * @param annotations - Embed, flatten or burn stamps.
 * @param protection - Encryption to apply ("Protect document…", sign-record P3), or null. An
 *   encrypted PDF keeps its own protection instead (see {@link savedProtection}).
 * @returns What to pass to `buildPdf`.
 */
export function hostPdfRequest(
  model: DocumentModel,
  firstSource: SourceFile | undefined,
  annotations: HostAnnotations,
  protection: PdfProtection | null,
): { options: PdfExportOptions; model: DocumentModel } {
  // An image's other annotations stay in its .xfdf, so only its stamps are drawn.
  const stampsOnly = model.kind === "image" && annotations === "burnStamps";
  return {
    options: {
      version: "1.7",
      pageIndices: model.pages.map((_, i) => i),
      annotations: stampsOnly ? "flatten" : annotations,
      flattenForms: false,
      protection: savedProtection(model.kind, firstSource, protection),
      // Empty: the source's Info title and author are kept.
      title: "",
      author: "",
    },
    // Every open starts without overrides: the file's own layer state. Every export re-derives
    // from the opened source, so stamps burned by an earlier save of this session are drawn once.
    model: {
      ...model,
      layerVisibility: {},
      ...(stampsOnly && { annotations: model.annotations.filter(isBurnableStamp) }),
    },
  };
}

/**
 * Rejects a host save that produced warnings.
 *
 * @param warnings - Warnings of `buildPdf`.
 * @throws {CoreError} `EXPORT_WARNINGS` when there is any.
 */
export function assertNoWarnings(warnings: readonly ExportWarning[]): void {
  if (warnings.length > 0)
    throw new CoreError(
      "EXPORT_WARNINGS",
      `Export warnings: ${warnings.map((w) => w.message).join("; ")}`,
      warnings,
    );
}

/** What {@link canEmbedAnnotations} checks. */
export interface EmbedInputs {
  model: DocumentModel;
  /** First source of the document. */
  source: SourceFile | undefined;
  /** Model ids of imported annotations with detail the writer cannot reproduce (D-5). */
  foreignIds: ReadonlySet<string> | undefined;
  /** Page count of the first source. */
  pageCount: number | undefined;
}

/**
 * Whether the annotations can be written into the opened PDF without losing anything: a PDF
 * without password and signed signatures, its pages unchanged, its annotation ids stable.
 *
 * @param inputs - Document, source and what the import found.
 * @returns True when an embedded save can replace the opened file.
 */
export async function canEmbedAnnotations({
  model,
  source,
  foreignIds,
  pageCount,
}: EmbedInputs): Promise<boolean> {
  if (model.kind !== "pdf" || source?.kind !== "pdf") return false;
  // Rewriting an encrypted file would drop its encryption (D-3).
  if (source.password !== undefined || source.encrypted || !source.stableIds) return false;
  // Rewriting an annotation with foreign detail would change how it looks (D-5).
  if (model.annotations.some((a) => !a.flatten && foreignIds?.has(a.id))) return false;
  const pagesAsOpened =
    model.pages.length === pageCount &&
    model.pages.every(
      (p, i) =>
        p.rotation === 0 &&
        p.source.kind === "pdf" &&
        p.source.sourceKey === source.key &&
        p.source.index === i,
    );
  if (!pagesAsOpened) return false;
  try {
    // Read here: a viewer's signature list is filled only after open resolved, and lists AcroForm fields only.
    return !(await isSignedPdf(source.bytes, source.password));
  } catch {
    return false;
  }
}
