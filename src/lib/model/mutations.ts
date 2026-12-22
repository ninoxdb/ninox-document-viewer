import type {
  Annotation,
  DocumentModel,
  FieldValue,
  FormWidget,
  PageRef,
  Reply,
  ReviewStatus,
  Rotation,
  UserAttachment,
  UserBookmark,
} from "./types";

/**
 * Adds annotations to the document.
 *
 * @param doc - Current document.
 * @param annotations - Annotations to add, drawn on top of existing ones.
 * @returns The updated document.
 */
export function addAnnotations(doc: DocumentModel, annotations: Annotation[]): DocumentModel {
  return { ...doc, annotations: [...doc.annotations, ...annotations] };
}

/**
 * Replaces an annotation by id.
 *
 * @param doc - Current document.
 * @param id - Annotation id.
 * @param update - Produces the new annotation from the old one.
 * @param now - Timestamp stored as modification date.
 * @returns The updated document, or the same object when the id is unknown.
 */
export function updateAnnotation(
  doc: DocumentModel,
  id: string,
  update: (a: Annotation) => Annotation,
  now: string,
): DocumentModel {
  const index = doc.annotations.findIndex((a) => a.id === id);
  if (index < 0) return doc;
  const annotations = [...doc.annotations];
  const before = annotations[index];
  const after: Annotation = { ...update(before), modifiedAt: now };
  // Edited text or style: the appearance is regenerated and the pass-through entries (e.g. /RC) no longer match.
  if (after.pdfExtras && editsTextOrStyle(before, after)) delete after.pdfExtras;
  // /RD is relative to /Rect: a move keeps it valid, a resize does not; /RC and /IT stay valid.
  if (after.pdfExtras?.RD && sizeChanged(before.rect, after.rect))
    after.pdfExtras = { ...after.pdfExtras, RD: undefined };
  annotations[index] = after;
  return { ...doc, annotations };
}

function sizeChanged(a: readonly number[], b: readonly number[]): boolean {
  return (
    Math.abs(a[2] - a[0] - (b[2] - b[0])) > 1e-6 || Math.abs(a[3] - a[1] - (b[3] - b[1])) > 1e-6
  );
}

/** Properties whose change keeps an annotation's `pdfExtras`: position, thread and lock. */
const KEEPS_PDF_EXTRAS = new Set([
  "pageId",
  "callout",
  "replaced",
  "rd",
  "rect",
  "quadPoints",
  "strokes",
  "start",
  "end",
  "vertices",
  "status",
  "replies",
  "locked",
  "modifiedAt",
]);

function editsTextOrStyle(before: Annotation, after: Annotation): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].some(
    (key) =>
      !KEEPS_PDF_EXTRAS.has(key) &&
      (before as unknown as Record<string, unknown>)[key] !==
        (after as unknown as Record<string, unknown>)[key],
  );
}

/**
 * Removes annotations by id. Locked annotations are kept.
 *
 * @param doc - Current document.
 * @param ids - Ids to remove.
 * @returns The updated document.
 */
export function deleteAnnotations(doc: DocumentModel, ids: readonly string[]): DocumentModel {
  const remove = new Set(ids);
  return { ...doc, annotations: doc.annotations.filter((a) => a.locked || !remove.has(a.id)) };
}

/**
 * Moves an annotation to the end of the list so it is drawn on top.
 *
 * @param doc - Current document.
 * @param id - Annotation id.
 * @returns The updated document.
 */
export function bringToFront(doc: DocumentModel, id: string): DocumentModel {
  const target = doc.annotations.find((a) => a.id === id);
  if (!target) return doc;
  return { ...doc, annotations: [...doc.annotations.filter((a) => a.id !== id), target] };
}

/**
 * Appends a reply to an annotation's comment thread.
 *
 * @param doc - Current document.
 * @param id - Annotation id.
 * @param reply - The reply.
 * @returns The updated document.
 */
export function addReply(doc: DocumentModel, id: string, reply: Reply): DocumentModel {
  return updateAnnotation(
    doc,
    id,
    (a) => ({ ...a, replies: [...a.replies, reply] }),
    reply.createdAt,
  );
}

/**
 * Sets the author of the given annotations and replies that have none (empty or only spaces).
 * Locked ones are included and modification dates stay: only the missing name is filled in.
 *
 * @param doc - Current document.
 * @param ids - Ids of the annotations and replies that may be named.
 * @param author - The name.
 * @returns The updated document, or the same object when there is nothing to name.
 */
export function nameBlankAuthors(
  doc: DocumentModel,
  ids: ReadonlySet<string>,
  author: string,
): DocumentModel {
  const blank = (item: Annotation | Reply) => ids.has(item.id) && item.author.trim() === "";
  const name = <T extends Annotation | Reply>(item: T): T =>
    blank(item) ? { ...item, author } : item;
  if (!doc.annotations.some((a) => blank(a) || a.replies.some(blank))) return doc;
  return {
    ...doc,
    annotations: doc.annotations.map((a) =>
      a.replies.some(blank) ? { ...name(a), replies: a.replies.map(name) } : name(a),
    ),
  };
}

/**
 * Sets the review status of an annotation (e.g. mark as done).
 *
 * @param doc - Current document.
 * @param id - Annotation id.
 * @param status - New status.
 * @param now - Modification timestamp.
 * @returns The updated document.
 */
export function setStatus(
  doc: DocumentModel,
  id: string,
  status: ReviewStatus,
  now: string,
): DocumentModel {
  return updateAnnotation(doc, id, (a) => ({ ...a, status }), now);
}

/**
 * Removes all comments: sticky notes are deleted, other annotations lose their
 * comment text, replies and status but keep their markup.
 *
 * @param doc - Current document.
 * @param owned - Which annotations may be cleared (default all); the others stay unchanged.
 * @returns The updated document.
 */
export function clearComments(
  doc: DocumentModel,
  owned: (annotation: Annotation) => boolean = () => true,
): DocumentModel {
  return {
    ...doc,
    annotations: doc.annotations
      .filter((a) => (a.type !== "note" && a.type !== "caret") || !owned(a))
      .map((a) => (owned(a) ? { ...a, contents: "", replies: [], status: "none" as const } : a)),
  };
}

/**
 * Moves pages to a new position, keeping their relative order.
 *
 * @param doc - Current document.
 * @param pageIds - Pages to move.
 * @param targetIndex - Index in the current page list before which they are inserted.
 * @returns The updated document.
 */
export function movePages(
  doc: DocumentModel,
  pageIds: readonly string[],
  targetIndex: number,
): DocumentModel {
  const moving = new Set(pageIds);
  const moved = doc.pages.filter((p) => moving.has(p.id));
  if (moved.length === 0) return doc;
  const before = doc.pages.slice(0, targetIndex).filter((p) => !moving.has(p.id));
  const after = doc.pages.slice(targetIndex).filter((p) => !moving.has(p.id));
  return { ...doc, pages: [...before, ...moved, ...after] };
}

/**
 * Deletes pages together with their annotations, form widgets and bookmarks.
 * The last page can't be deleted.
 *
 * @param doc - Current document.
 * @param pageIds - Pages to delete.
 * @returns The updated document.
 */
export function deletePages(doc: DocumentModel, pageIds: readonly string[]): DocumentModel {
  const remove = new Set(pageIds);
  const pages = doc.pages.filter((p) => !remove.has(p.id));
  if (pages.length === 0 || pages.length === doc.pages.length) return doc;
  const fields = doc.fields.filter((w) => !remove.has(w.pageId));
  const names = new Set(fields.map((w) => w.name));
  const formValues = Object.fromEntries(
    Object.entries(doc.formValues).filter(
      ([name]) => names.has(name) || !doc.fields.some((w) => w.name === name),
    ),
  );
  return {
    ...doc,
    pages,
    annotations: doc.annotations.filter((a) => !remove.has(a.pageId)),
    fields,
    formValues,
    bookmarks: doc.bookmarks.filter((b) => !remove.has(b.pageId)),
  };
}

/**
 * Rotates pages clockwise.
 *
 * @param doc - Current document.
 * @param pageIds - Pages to rotate.
 * @param degrees - Multiple of 90; negative values rotate counter-clockwise.
 * @returns The updated document.
 */
export function rotatePages(
  doc: DocumentModel,
  pageIds: readonly string[],
  degrees: number,
): DocumentModel {
  const ids = new Set(pageIds);
  return {
    ...doc,
    pages: doc.pages.map((p) =>
      ids.has(p.id)
        ? { ...p, rotation: ((((p.rotation + degrees) % 360) + 360) % 360) as Rotation }
        : p,
    ),
  };
}

/** Content that comes with inserted pages. */
export interface InsertedContent {
  pages: PageRef[];
  annotations: Annotation[];
  fields: FormWidget[];
  formValues: Record<string, FieldValue>;
}

/**
 * Inserts pages, e.g. from another PDF or an image, with their annotations and fields.
 * Existing form values win over inserted ones with the same field name.
 *
 * @param doc - Current document.
 * @param index - Position to insert at, 0..pages.length.
 * @param content - Pages and their content.
 * @returns The updated document.
 */
export function insertPages(
  doc: DocumentModel,
  index: number,
  content: InsertedContent,
): DocumentModel {
  const at = Math.max(0, Math.min(index, doc.pages.length));
  return {
    ...doc,
    pages: [...doc.pages.slice(0, at), ...content.pages, ...doc.pages.slice(at)],
    annotations: [...doc.annotations, ...content.annotations],
    fields: [...doc.fields, ...content.fields],
    formValues: { ...content.formValues, ...doc.formValues },
  };
}

/**
 * Toggles a bookmark on a page.
 *
 * @param doc - Current document.
 * @param bookmark - Bookmark to add when the page has none.
 * @returns The updated document.
 */
export function toggleBookmark(doc: DocumentModel, bookmark: UserBookmark): DocumentModel {
  const exists = doc.bookmarks.some((b) => b.pageId === bookmark.pageId);
  return {
    ...doc,
    bookmarks: exists
      ? doc.bookmarks.filter((b) => b.pageId !== bookmark.pageId)
      : [...doc.bookmarks, bookmark],
  };
}

/**
 * Renames a bookmark.
 *
 * @param doc - Current document.
 * @param id - Bookmark id.
 * @param title - New title.
 * @returns The updated document.
 */
export function renameBookmark(doc: DocumentModel, id: string, title: string): DocumentModel {
  return {
    ...doc,
    bookmarks: doc.bookmarks.map((b) => (b.id === id ? { ...b, title } : b)),
  };
}

/**
 * Removes a bookmark.
 *
 * @param doc - Current document.
 * @param id - Bookmark id.
 * @returns The updated document.
 */
export function removeBookmark(doc: DocumentModel, id: string): DocumentModel {
  return { ...doc, bookmarks: doc.bookmarks.filter((b) => b.id !== id) };
}

/**
 * Adds a form field widget.
 *
 * @param doc - Current document.
 * @param widget - The widget.
 * @returns The updated document.
 */
export function addWidget(doc: DocumentModel, widget: FormWidget): DocumentModel {
  return { ...doc, fields: [...doc.fields, widget] };
}

/**
 * Changes a form field widget. Renaming moves the stored value along.
 *
 * @param doc - Current document.
 * @param id - Widget id.
 * @param patch - Properties to change.
 * @returns The updated document.
 */
export function updateWidget(
  doc: DocumentModel,
  id: string,
  patch: Partial<Omit<FormWidget, "id">>,
): DocumentModel {
  const old = doc.fields.find((w) => w.id === id);
  if (!old) return doc;
  const fields = doc.fields.map((w) => (w.id === id ? { ...w, ...patch } : w));
  let formValues = doc.formValues;
  if (patch.name !== undefined && patch.name !== old.name && old.name in doc.formValues) {
    const stillUsed = fields.some((w) => w.name === old.name);
    formValues = { ...doc.formValues };
    if (!(patch.name in formValues)) formValues[patch.name] = doc.formValues[old.name];
    if (!stillUsed) delete formValues[old.name];
  }
  return { ...doc, fields, formValues };
}

/**
 * Removes form field widgets and their captions; values of fields without remaining widgets are
 * dropped.
 *
 * @param doc - Current document.
 * @param ids - Widget ids.
 * @returns The updated document.
 */
export function deleteWidgets(doc: DocumentModel, ids: readonly string[]): DocumentModel {
  const remove = new Set(ids);
  // Captions go with their box (spec-form-designer FD4).
  const fields = doc.fields.filter(
    (w) => !remove.has(w.id) && (w.captionOf === undefined || !remove.has(w.captionOf)),
  );
  const names = new Set(fields.map((w) => w.name));
  // A removed radio option that was the group's value leaves the group without one (FD5).
  const cleared = new Set(
    doc.fields
      .filter((w) => remove.has(w.id) && w.type === "radio")
      .filter((w) => doc.formValues[w.name] === w.exportValue)
      .map((w) => w.name),
  );
  const formValues = Object.fromEntries(
    Object.entries(doc.formValues)
      .filter(([name]) => names.has(name))
      .map(([name, value]) => [name, cleared.has(name) ? "" : value]),
  );
  return { ...doc, fields, formValues };
}

/**
 * Sets the value of a form field.
 *
 * @param doc - Current document.
 * @param name - Field name.
 * @param value - New value.
 * @returns The updated document.
 */
export function setFormValue(doc: DocumentModel, name: string, value: FieldValue): DocumentModel {
  return { ...doc, formValues: { ...doc.formValues, [name]: value } };
}

/**
 * Adds a user attachment.
 *
 * @param doc - Current document.
 * @param attachment - Attachment metadata; bytes live in the source registry.
 * @returns The updated document.
 */
export function addAttachment(doc: DocumentModel, attachment: UserAttachment): DocumentModel {
  return { ...doc, attachments: [...doc.attachments, attachment] };
}

/**
 * Removes a user attachment.
 *
 * @param doc - Current document.
 * @param id - Attachment id.
 * @returns The updated document.
 */
export function removeAttachment(doc: DocumentModel, id: string): DocumentModel {
  return { ...doc, attachments: doc.attachments.filter((a) => a.id !== id) };
}

/**
 * Shows or hides layers of a PDF source.
 *
 * @param doc - Current document.
 * @param sourceKey - Source the layers belong to.
 * @param changes - New visibility by pdf.js group id.
 * @returns The updated document.
 */
export function setLayerVisibility(
  doc: DocumentModel,
  sourceKey: string,
  changes: Readonly<Record<string, boolean>>,
): DocumentModel {
  return {
    ...doc,
    layerVisibility: {
      ...doc.layerVisibility,
      [sourceKey]: { ...doc.layerVisibility[sourceKey], ...changes },
    },
  };
}
