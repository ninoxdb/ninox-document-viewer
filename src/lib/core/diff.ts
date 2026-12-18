import type {
  Annotation,
  DocumentModel,
  FieldValue,
  FormWidget,
  PageRef,
  Reply,
  UserAttachment,
  UserBookmark,
} from "../model/types";

/** An item present in both states with different properties. */
export interface Changed<T> {
  before: T;
  after: T;
  /** Names of the properties that differ. */
  keys: string[];
}

/** Added, removed and changed items of one kind, matched by id. */
export interface ListDiff<T> {
  added: T[];
  removed: T[];
  changed: Changed<T>[];
}

/** A reply with the annotation it belongs to. */
export interface ThreadReply {
  annotationId: string;
  reply: Reply;
}

/** What changed between two states of a document. */
export interface ModelDiff {
  /**
   * Annotations by id; a change of replies alone does not count here (see `replies`).
   * `reordered`: the stacking order of annotations kept in both states differs (`bringToFront`).
   */
  annotations: ListDiff<Annotation> & { reordered: boolean };
  /** Replies of annotations present in both states. */
  replies: ListDiff<ThreadReply>;
  /** Field values that differ, by field name; `undefined` when absent. */
  formValues: Array<{
    name: string;
    before: FieldValue | undefined;
    after: FieldValue | undefined;
  }>;
  /** Form field widgets (form design). */
  fields: ListDiff<FormWidget>;
  /** Pages by id; `changed` holds pages whose rotation or size differ. */
  pages: ListDiff<PageRef> & { reordered: boolean };
  bookmarks: ListDiff<UserBookmark>;
  attachments: ListDiff<UserAttachment>;
  /**
   * Layer visibility set in the model (`setLayerVisibility`), by source key and layer id;
   * `undefined` means the state the file opens with.
   */
  layers: Array<{
    sourceKey: string;
    layerId: string;
    before: boolean | undefined;
    after: boolean | undefined;
  }>;
  /**
   * Pages, attachments or form fields differ (by value): saving needs the PDF rewritten, which the
   * viewer gates behind `structuralSave` and its confirmations (signatures, foreign annotations).
   */
  structural: boolean;
  /** Nothing differs. */
  empty: boolean;
}

/**
 * Deep equality by value: key order does not matter and a property set to `undefined` equals a
 * missing one (as in XFDF and JSON round trips). The model is plain JSON data.
 */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    return a.length === other.length && a.every((item, i) => same(item, other[i]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] !== undefined);
  const kx = keys(x);
  return kx.length === keys(y).length && kx.every((k) => y[k] !== undefined && same(x[k], y[k]));
}

function changedKeys(before: object, after: object, ignore: ReadonlySet<string>): string[] {
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => !ignore.has(key) && !same(a[key], b[key]))
    .sort();
}

function diffList<T>(
  before: readonly T[],
  after: readonly T[],
  id: (item: T) => string,
  ignore: ReadonlySet<string> = new Set(),
): ListDiff<T> {
  const old = new Map(before.map((item) => [id(item), item]));
  const now = new Map(after.map((item) => [id(item), item]));
  const changed: Changed<T>[] = [];
  for (const [key, item] of now) {
    const previous = old.get(key);
    if (previous === undefined || previous === item) continue;
    const keys = changedKeys(previous as object, item as object, ignore);
    if (keys.length > 0) changed.push({ before: previous, after: item, keys });
  }
  return {
    added: after.filter((item) => !old.has(id(item))),
    removed: before.filter((item) => !now.has(id(item))),
    changed,
  };
}

/** Whether the items present in both lists appear in a different order. */
function reordered(before: readonly { id: string }[], after: readonly { id: string }[]): boolean {
  const kept = (list: readonly { id: string }[], other: readonly { id: string }[]) => {
    const ids = new Set(other.map((item) => item.id));
    return list.filter((item) => ids.has(item.id)).map((item) => item.id);
  };
  return !same(kept(before, after), kept(after, before));
}

function layerChanges(
  before: DocumentModel["layerVisibility"],
  after: DocumentModel["layerVisibility"],
): ModelDiff["layers"] {
  const changes: ModelDiff["layers"] = [];
  for (const sourceKey of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const a = before[sourceKey] ?? {};
    const b = after[sourceKey] ?? {};
    for (const layerId of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (a[layerId] !== b[layerId])
        changes.push({ sourceKey, layerId, before: a[layerId], after: b[layerId] });
    }
  }
  return changes;
}

const isEmpty = (d: ListDiff<unknown>) =>
  d.added.length === 0 && d.removed.length === 0 && d.changed.length === 0;

/**
 * Compares two states of a document, e.g. the state an agent started from and the one it produced,
 * so a host can show or log what changed.
 *
 * @param before - Earlier state.
 * @param after - Later state.
 * @returns Added, removed and changed annotations (and their stacking order), replies, field
 *   values, form fields, pages (and their order), bookmarks, attachments and layer visibility.
 * @example
 * const changes = diff(doc.model, model);
 * if (changes.structural) await confirmWithUser();
 */
export function diff(before: DocumentModel, after: DocumentModel): ModelDiff {
  const annotations = {
    ...diffList(before.annotations, after.annotations, (a) => a.id, new Set(["replies"])),
    reordered: reordered(before.annotations, after.annotations),
  };
  const kept = new Map(before.annotations.map((a) => [a.id, a]));
  const thread = (list: readonly Annotation[]) =>
    list
      .filter((a) => kept.has(a.id) && after.annotations.some((b) => b.id === a.id))
      .flatMap((a) => a.replies.map((reply) => ({ annotationId: a.id, reply })));
  const replies = diffList(
    thread(before.annotations),
    thread(after.annotations),
    (r) => `${r.annotationId}\n${r.reply.id}`,
  );
  const formValues = [
    ...new Set([...Object.keys(before.formValues), ...Object.keys(after.formValues)]),
  ]
    .filter((name) => !same(before.formValues[name], after.formValues[name]))
    .sort()
    .map((name) => ({ name, before: before.formValues[name], after: after.formValues[name] }));
  const pages = {
    ...diffList(before.pages, after.pages, (p) => p.id),
    reordered: reordered(before.pages, after.pages),
  };
  const fields = diffList(before.fields, after.fields, (w) => w.id);
  const bookmarks = diffList(before.bookmarks, after.bookmarks, (b) => b.id);
  const attachments = diffList(before.attachments, after.attachments, (a) => a.id);
  const layers = layerChanges(before.layerVisibility, after.layerVisibility);
  const empty =
    [annotations, replies, fields, pages, bookmarks, attachments].every(isEmpty) &&
    !pages.reordered &&
    !annotations.reordered &&
    formValues.length === 0 &&
    layers.length === 0;
  return {
    annotations,
    replies,
    formValues,
    fields,
    pages,
    bookmarks,
    attachments,
    layers,
    structural: !isEmpty(pages) || pages.reordered || !isEmpty(fields) || !isEmpty(attachments),
    empty,
  };
}
