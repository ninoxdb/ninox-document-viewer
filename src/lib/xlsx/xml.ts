import { XlsxRenderError } from "./errors";

// Helpers match elements by local name only: transitional and strict OOXML use different
// namespace URIs for the same elements.

/**
 * Parses an XML part and returns its root element.
 *
 * @param text - XML text.
 * @param path - Part path, used in the error message.
 * @returns The document element.
 * @throws {XlsxRenderError} `corrupt` if the text is not well-formed XML.
 */
export function parseXmlPart(text: string, path: string): Element {
  const document = new DOMParser().parseFromString(text, "application/xml");
  const root = document.documentElement;
  if (!root || document.getElementsByTagName("parsererror").length > 0) {
    throw new XlsxRenderError("corrupt", `${path} is not well-formed XML.`);
  }
  return root;
}

/**
 * Direct children of an element with a given local name.
 *
 * @param parent - Element to search, or `null`.
 * @param localName - Local name such as `row`.
 * @returns The matching children in document order.
 */
export function childrenNamed(parent: Element | null, localName: string): Element[] {
  if (!parent) return [];
  const result: Element[] = [];
  for (const child of parent.children) {
    if (child.localName === localName) result.push(child);
  }
  return result;
}

/**
 * First direct child of an element with a given local name.
 *
 * @param parent - Element to search, or `null`.
 * @param localName - Local name such as `sheetData`.
 * @returns The child, or `null`.
 */
export function childNamed(parent: Element | null, localName: string): Element | null {
  if (!parent) return null;
  for (const child of parent.children) {
    if (child.localName === localName) return child;
  }
  return null;
}

/**
 * Reads a numeric attribute.
 *
 * @param element - Element to read from, or `null`.
 * @param name - Attribute name.
 * @returns The value, or `undefined` if the attribute is missing or not a finite number.
 */
export function numberAttribute(element: Element | null, name: string): number | undefined {
  const text = element?.getAttribute(name);
  if (text === null || text === undefined || text.trim() === "") return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Reads an `xsd:boolean` attribute (`1`/`true`/`0`/`false`).
 *
 * @param element - Element to read from, or `null`.
 * @param name - Attribute name.
 * @param fallback - Value when the attribute is missing or invalid.
 * @returns The boolean value.
 */
export function booleanAttribute(element: Element | null, name: string, fallback: boolean) {
  const text = element?.getAttribute(name);
  if (text === "1" || text === "true") return true;
  if (text === "0" || text === "false") return false;
  return fallback;
}

/**
 * Reads a relationship id attribute (`r:id`) regardless of the relationships namespace.
 *
 * @param element - Element carrying the attribute.
 * @returns The id, or `null`.
 */
export function relationshipId(element: Element): string | null {
  for (const attribute of element.attributes) {
    if (attribute.localName === "id" && attribute.namespaceURI) return attribute.value;
  }
  return null;
}

/**
 * Decodes the `_xHHHH_` escapes OOXML uses for characters XML cannot carry (e.g. `_x000D_`).
 *
 * @param text - Escaped text.
 * @returns The text with escapes replaced.
 */
export function decodeOoxmlEscapes(text: string): string {
  return text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
}

/**
 * Plain text of a string item (`<si>` or `<is>`): its `<t>`, or the `<t>` of every rich text
 * run. Phonetic hints (`<rPh>`) are skipped.
 *
 * @param item - The string item element.
 * @returns The text.
 */
export function stringItemText(item: Element): string {
  const plain = childNamed(item, "t");
  if (plain) return decodeOoxmlEscapes(plain.textContent ?? "");
  return childrenNamed(item, "r")
    .map((run) => decodeOoxmlEscapes(childNamed(run, "t")?.textContent ?? ""))
    .join("");
}
