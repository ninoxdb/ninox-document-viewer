import { CoreError } from "./errors";

/**
 * Throws unless both `author` and `authorId` are non-empty strings. Internal: shared by the
 * `create` factories and the core's `mutations.addReply`, not part of the `./core` API.
 *
 * @param input - Object carrying the author fields.
 * @throws {CoreError} `AUTHOR_REQUIRED`.
 */
export function assertAuthor(input: { author?: unknown; authorId?: unknown }): void {
  if (typeof input.author !== "string" || input.author.trim() === "")
    throw new CoreError("AUTHOR_REQUIRED", "author is required");
  if (typeof input.authorId !== "string" || input.authorId.trim() === "")
    throw new CoreError("AUTHOR_REQUIRED", "authorId is required");
}
