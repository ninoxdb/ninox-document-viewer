/**
 * The model changes of the viewer, as pure functions `(model, …) => model`. The viewer's undo
 * history records exactly these; the core leaves history to the caller.
 *
 * Four of them are guarded here (owner decision, ADR 0018): `addAnnotations`, `insertPages` and
 * `updateAnnotation` refuse to create a handwritten signature or a signing line or to change one,
 * and `addReply` requires `author` and `authorId`. Signatures already in a document stay readable,
 * movable, resizable and deletable.
 */
import type { Annotation, DocumentModel, Reply } from "../model/types";
import * as model from "../model/mutations";
import { CoreError } from "./errors";
import { assertAuthor } from "./factories";

export {
  addAttachment,
  addWidget,
  bringToFront,
  clearComments,
  deleteAnnotations,
  deletePages,
  deleteWidgets,
  movePages,
  removeAttachment,
  removeBookmark,
  renameBookmark,
  rotatePages,
  setFormValue,
  setLayerVisibility,
  setStatus,
  toggleBookmark,
  updateWidget,
  type InsertedContent,
} from "../model/mutations";
export {
  addRadioGroup,
  addRadioOption,
  addWithCaption,
  alignWidgets,
  moveWidgets,
  renameExportValue,
  resizeWidget,
  setCaption,
  setFontSize,
  type FieldAlignment,
} from "../model/formDesign";
export { resizeAnnotation, translateAnnotation } from "../annotations/ops";

/** The signature parts of an annotation: whether it is a signature, and its signing line. */
function signatureOf(a: Annotation | undefined): string {
  if (a?.type !== "stamp") return JSON.stringify([false, null]);
  return JSON.stringify([a.isSignature === true, a.signingLine ?? null]);
}

function refuseSignature(): never {
  throw new CoreError(
    "SIGNATURE_NOT_ALLOWED",
    "Handwritten signatures and signing lines can only be added by a user in the viewer",
  );
}

function assertNoNewSignatures(annotations: readonly Annotation[]): void {
  if (annotations.some((a) => signatureOf(a) !== signatureOf(undefined))) refuseSignature();
}

/**
 * Adds annotations at the end of the stacking order.
 *
 * @param doc - Current document.
 * @param annotations - New annotations, e.g. from the `create` factories.
 * @returns The updated document.
 * @throws {CoreError} `SIGNATURE_NOT_ALLOWED` for a stamp with `isSignature` or a `signingLine`.
 */
export function addAnnotations(doc: DocumentModel, annotations: Annotation[]): DocumentModel {
  assertNoNewSignatures(annotations);
  return model.addAnnotations(doc, annotations);
}

/**
 * Inserts pages with their annotations, fields and values (e.g. from `create.blankPage`).
 * `insertFile` reads another file with its existing signatures; this function takes new content.
 *
 * @param doc - Current document.
 * @param index - Page index to insert at.
 * @param content - Pages and their content.
 * @returns The updated document.
 * @throws {CoreError} `SIGNATURE_NOT_ALLOWED` when the content holds a signature or signing line.
 */
export function insertPages(
  doc: DocumentModel,
  index: number,
  content: model.InsertedContent,
): DocumentModel {
  assertNoNewSignatures(content.annotations);
  return model.insertPages(doc, index, content);
}

/**
 * Replaces an annotation by id. Moving, resizing, restyling or deleting an existing signature is
 * allowed; turning an annotation into a signature, removing the signature flag, or adding or
 * changing a signing line is not.
 *
 * @param doc - Current document.
 * @param id - Annotation id.
 * @param update - Produces the new annotation from the old one.
 * @param now - Timestamp stored as modification date.
 * @returns The updated document, or the same object when the id is unknown.
 * @throws {CoreError} `SIGNATURE_NOT_ALLOWED` when the update changes the signature parts.
 */
export function updateAnnotation(
  doc: DocumentModel,
  id: string,
  update: (a: Annotation) => Annotation,
  now: string,
): DocumentModel {
  return model.updateAnnotation(
    doc,
    id,
    (before) => {
      const after = update(before);
      if (signatureOf(after) !== signatureOf(before)) refuseSignature();
      return after;
    },
    now,
  );
}

/**
 * Appends a reply to an annotation's comment thread, e.g. from `create.reply`.
 *
 * @param doc - Current document.
 * @param id - Annotation id.
 * @param reply - The reply; `author` and `authorId` must be non-empty.
 * @returns The updated document.
 * @throws {CoreError} `AUTHOR_REQUIRED` without author or author id.
 */
export function addReply(doc: DocumentModel, id: string, reply: Reply): DocumentModel {
  assertAuthor(reply);
  return model.addReply(doc, id, reply);
}
