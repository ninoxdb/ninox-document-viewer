/**
 * Escapes text for use in HTML element content and double-quoted attributes.
 *
 * @param text - Raw text.
 * @returns The text with `&`, `<`, `>` and `"` replaced by entities.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
