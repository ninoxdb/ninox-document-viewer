// A mention ends at the end of the text or at a character that is neither a letter nor a digit.
const END = "(?![\\p{L}\\p{N}])";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a text mentions a user as `@<name>`, so `@Anna` does not match `@Anna Berg`.
 *
 * shortcut: mentions are matched by display name, so renamed users lose their mentions, upgrade
 * when comments store user ids for mentions.
 *
 * @param text - Comment or reply text.
 * @param name - Display name; an empty name never matches.
 * @returns True when the text contains the mention.
 * @example
 * mentionsName("Thanks @Anna Berg, done", "Anna Berg"); // true
 */
export function mentionsName(text: string, name: string): boolean {
  return name !== "" && new RegExp(`@${escape(name)}${END}`, "u").test(text);
}

/**
 * Splits a text at the mentions of the given names for highlighting.
 *
 * @param text - Comment or reply text.
 * @param names - Display names of the known users.
 * @returns Text parts; the parts at odd indices are mentions such as `@Anna Berg`.
 * @example
 * splitMentions("Hi @Ben, ok", ["Ben"]); // ["Hi ", "@Ben", ", ok"]
 */
export function splitMentions(text: string, names: readonly string[]): string[] {
  const known = names.filter((name) => name !== "").map(escape);
  if (known.length === 0) return [text];
  return text.split(new RegExp(`(@(?:${known.join("|")})${END})`, "u"));
}

/**
 * The `@query` being typed right before the caret, if any. The `@` must start the text or follow
 * whitespace, so e-mail addresses do not open the picker.
 *
 * @param text - Field value.
 * @param caret - Caret position in `text`.
 * @returns Position of the `@` and the text typed after it, or null.
 * @example
 * mentionQuery("Hi @ca", 6); // { start: 3, query: "ca" }
 */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const match = /(^|\s)@([^@\n]*)$/.exec(text.slice(0, caret));
  return match ? { start: match.index + match[1].length, query: match[2] } : null;
}
