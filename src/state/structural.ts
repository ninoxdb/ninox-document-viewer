import { isOwnedBy, type ViewerIdentity } from "../lib/annotations/ownership";
import type { DocumentModel } from "../lib/model/types";

/**
 * Whether structural changes (pages, attachments, form fields) are gated (spec-hardening D-6):
 * `"on"` the host saves them (`structuralSave` prop), `"off"` a host file that cannot save them,
 * `"none"` standalone use without the prop (no gate).
 */
export type StructuralSaveMode = "none" | "off" | "on";

/** Why structural changes are refused; also selects the tooltip of the disabled controls. */
export type StructuralBlock =
  "off" | "loading" | "notPdf" | "encrypted" | "tooLarge" | "unreadable" | "unknownIds";

/** Gate inputs computed once at open (and extended by inserted PDFs). */
export interface StructuralInputs {
  /** Document as opened; pages, attachments or fields that differ from it are a structural change. */
  opened: DocumentModel;
  notPdf: boolean;
  encrypted: boolean;
  /** Larger than {@link STRUCTURAL_MAX_BYTES}. */
  tooLarge: boolean;
  /** Has a signed signature field; `null` until read. */
  signed: boolean | null;
  /** The user accepted that the signatures become invalid (applied once per session). */
  signedConfirmed: boolean;
  /** Model ids of annotations with detail the writer cannot reproduce (D-5). */
  foreignIds: ReadonlySet<string>;
  /** Keys of PDF sources with an imported id that is not an object reference (the export would warn). */
  unknownSources: ReadonlySet<string>;
  /** Keys of PDF sources pdf-lib could not read (the export could not rewrite them). */
  unreadableSources: ReadonlySet<string>;
}

/** A confirm a structural change waits for (D-6 c–e). */
export type StructuralConfirm =
  | { kind: "signed" | "foreign" }
  /** Cancel only. */
  | { kind: "uncleanXfdf" | "unreadable" | "unknownIds" }
  | { kind: "deletePages"; pages: number[]; count: number; others: number };

/** Files above this size are not rewritten (same limit as embedding annotations on the web). */
export const STRUCTURAL_MAX_BYTES = 50 * 1024 * 1024;

const samePages = (a: DocumentModel, b: DocumentModel) =>
  a.pages.length === b.pages.length && a.pages.every((page, i) => page === b.pages[i]);

/**
 * Whether `next` differs from `base` in pages, attachments or form fields.
 *
 * @param base - Document before.
 * @param next - Document after.
 * @returns True for a structural difference.
 */
export function changesStructure(base: DocumentModel, next: DocumentModel): boolean {
  return (
    !samePages(base, next) || base.attachments !== next.attachments || base.fields !== next.fields
  );
}

/**
 * Why structural changes are refused right now, or null when they are allowed.
 *
 * @param mode - Structural save mode.
 * @param inputs - Gate inputs of the open document.
 * @param hostXfdfClean - Result of the host `.xfdf` import; `null` while it is pending.
 * @param doc - Current document.
 * @returns The reason, or null.
 */
export function structuralBlock(
  mode: StructuralSaveMode,
  inputs: StructuralInputs | null,
  hostXfdfClean: boolean | null,
  doc: DocumentModel | null,
): StructuralBlock | null {
  if (mode === "none") return null;
  if (mode === "off") return "off";
  if (!inputs || !doc) return "loading";
  if (inputs.notPdf) return "notPdf";
  if (inputs.encrypted) return "encrypted";
  if (inputs.tooLarge) return "tooLarge";
  if (fromSources(inputs.unreadableSources, doc)) return "unreadable";
  if (fromSources(inputs.unknownSources, doc)) return "unknownIds";
  if (inputs.signed === null || hostXfdfClean === null) return "loading";
  return null;
}

function fromSources(keys: ReadonlySet<string>, doc: DocumentModel): boolean {
  return doc.pages.some((p) => p.source.kind === "pdf" && keys.has(p.source.sourceKey));
}

/**
 * The next confirm a structural change from `base` to `next` needs, or null when it may apply.
 * Cancel-only cases come first, then the signature warning, foreign annotations and deleted
 * annotations.
 *
 * @param inputs - Gate inputs.
 * @param hostXfdfClean - Whether the host `.xfdf` imported cleanly.
 * @param identity - Current user, to count other users' annotations.
 * @param base - Document before the change.
 * @param next - Document after the change.
 * @param answered - Confirms already accepted for this change.
 * @returns The confirm, or null.
 */
export function structuralConfirm(
  inputs: StructuralInputs,
  hostXfdfClean: boolean,
  identity: ViewerIdentity,
  base: DocumentModel,
  next: DocumentModel,
  answered: ReadonlySet<StructuralConfirm["kind"]>,
): StructuralConfirm | null {
  if (!hostXfdfClean) return { kind: "uncleanXfdf" };
  if (fromSources(inputs.unreadableSources, next)) return { kind: "unreadable" };
  if (fromSources(inputs.unknownSources, next)) return { kind: "unknownIds" };
  if (inputs.signed && !inputs.signedConfirmed && !answered.has("signed"))
    return { kind: "signed" };
  if (
    !answered.has("foreign") &&
    next.annotations.some((a) => !a.flatten && inputs.foreignIds.has(a.id))
  )
    return { kind: "foreign" };
  if (answered.has("deletePages")) return null;
  const kept = new Set(next.pages.map((p) => p.id));
  const doomed = base.annotations.filter((a) => !kept.has(a.pageId));
  if (doomed.length === 0) return null;
  const doomedPages = new Set(doomed.map((a) => a.pageId));
  return {
    kind: "deletePages",
    pages: base.pages.flatMap((p, i) => (doomedPages.has(p.id) ? [i + 1] : [])),
    count: doomed.length,
    others: doomed.filter((a) => !isOwnedBy(a, identity)).length,
  };
}

/**
 * Marks the foreign annotations of `doc` to be flattened with their original appearance (D-6d);
 * they are locked for the rest of the session.
 *
 * @param doc - Document.
 * @param foreignIds - Model ids of foreign annotations.
 * @returns The document with those annotations marked.
 */
export function markFlattened(doc: DocumentModel, foreignIds: ReadonlySet<string>): DocumentModel {
  return {
    ...doc,
    annotations: doc.annotations.map((a) =>
      foreignIds.has(a.id) ? { ...a, flatten: true, locked: true } : a,
    ),
  };
}
