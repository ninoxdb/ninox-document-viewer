/**
 * Creates a unique id for model objects.
 *
 * @returns An RFC 4122 v4 UUID.
 */
export function createId(): string {
  return crypto.randomUUID();
}
