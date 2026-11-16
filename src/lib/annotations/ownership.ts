/** Who is looking at the document, as the host identifies the user. */
export interface ViewerIdentity {
  /** Display name; `""` counts as no name. */
  author?: string;
  /** Stable user id, e.g. the host's user id. */
  authorId?: string;
}

/**
 * Whether the viewer wrote an annotation or reply. It describes authorship only ("clear my
 * comments", the delete-pages count of other users' annotations); editing rights are `canEdit`.
 * Ids are compared when both sides have one; otherwise the author names are compared. A viewer
 * without id and name (standalone use) owns everything.
 *
 * shortcut: without ids two users with the same name count as one author, upgrade when every
 * stored annotation carries an author id.
 *
 * @param item - Annotation or reply with its author name and optional author id.
 * @param viewer - Identity of the current user.
 * @returns True when the viewer owns the item.
 * @example
 * isOwnedBy({ author: "Anna", authorId: "u1" }, { authorId: "u1" }); // true
 */
export function isOwnedBy(
  item: { author: string; authorId?: string },
  viewer: ViewerIdentity,
): boolean {
  if (!viewer.authorId && !viewer.author) return true;
  if (item.authorId && viewer.authorId) return item.authorId === viewer.authorId;
  return !!viewer.author && item.author === viewer.author;
}

/**
 * Whether a user who may write the document may move, resize, restyle, edit or delete an
 * annotation: every writer may, whoever wrote it, unless it is locked. Read-only viewers are
 * blocked by the store (`commit`), not here.
 *
 * @param annotation - The annotation.
 * @param _viewer - Identity of the current user (no longer decides; kept for the callers).
 * @returns True when the annotation can be changed.
 */
export function canEdit(
  annotation: { locked: boolean; author: string; authorId?: string },
  _viewer?: ViewerIdentity,
): boolean {
  return !annotation.locked;
}
