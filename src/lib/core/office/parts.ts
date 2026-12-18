import { resolvePartPath } from "../../xlsx/workbook";
import { parseXml, XmlDepthError, XmlSyntaxError, type XmlElement } from "../../xfdf/xml";
import { CoreError } from "../errors";
import type { OfficePackage } from "./zip";

/** A relationship of a part: its type (last segment of the type URI) and the resolved path. */
export interface Relationship {
  type: string;
  path: string;
}

/** Parts of one Office file and the XML depth limit, as the parsers read them. */
export class OfficeParts {
  constructor(
    private readonly pkg: OfficePackage,
    private readonly maxDepth: number,
  ) {}

  /**
   * Parses a part.
   *
   * @param path - Part path without leading slash.
   * @returns The root element, or null when the part is missing.
   * @throws {CoreError} `DAMAGED_FILE` for malformed XML, `LIMIT_EXCEEDED` for XML nested deeper
   *   than the limit.
   */
  xml(path: string): XmlElement | null {
    const text = this.pkg.text(path);
    return text === null ? null : this.parse(path, text);
  }

  /**
   * A part's text, unparsed.
   *
   * @param path - Part path without leading slash.
   * @returns The text, or null when the part is missing.
   */
  text(path: string): string | null {
    return this.pkg.text(path);
  }

  /**
   * Parses XML text of a part (or a piece of it) with the depth limit.
   *
   * @param path - Part path, for the error message.
   * @param text - XML text.
   * @returns The root element.
   * @throws {CoreError} As {@link xml}.
   */
  parse(path: string, text: string): XmlElement {
    try {
      return parseXml(text, { maxDepth: this.maxDepth });
    } catch (error) {
      if (error instanceof XmlDepthError) {
        throw new CoreError("LIMIT_EXCEEDED", `${path}: ${error.message}`);
      }
      // parseXml throws nothing but XmlSyntaxError.
      const message = (error as XmlSyntaxError).message;
      throw new CoreError("DAMAGED_FILE", `The Office file is damaged: ${path}: ${message}`);
    }
  }

  /**
   * Like {@link xml}, for a part the format cannot do without.
   *
   * @throws {CoreError} `DAMAGED_FILE` when the part is missing.
   */
  required(path: string): XmlElement {
    const root = this.xml(path);
    if (!root)
      throw new CoreError("DAMAGED_FILE", `The Office file is damaged: ${path} is missing`);
    return root;
  }

  /**
   * Reads the relationships of a part. External targets are left out.
   *
   * @param path - The part whose relationships are read, e.g. `word/document.xml`.
   * @returns Relationship id → relationship.
   */
  relationships(path: string): Map<string, Relationship> {
    const slash = path.lastIndexOf("/");
    const relsPath = `${path.slice(0, slash + 1)}_rels/${path.slice(slash + 1)}.rels`;
    const result = new Map<string, Relationship>();
    for (const element of children(this.xml(relsPath), "Relationship")) {
      const id = element.getAttribute("Id");
      const target = element.getAttribute("Target");
      if (!id || !target || element.getAttribute("TargetMode") === "External") continue;
      const type = element.getAttribute("Type") ?? "";
      result.set(id, {
        type: type.slice(type.lastIndexOf("/") + 1),
        path: resolvePartPath(path, target),
      });
    }
    return result;
  }
}

/**
 * Child elements with a local name.
 *
 * @param parent - Element, or null.
 * @param localName - Name without prefix.
 * @returns The matching children in document order.
 */
export function children(parent: XmlElement | null, localName: string): XmlElement[] {
  const result: XmlElement[] = [];
  if (!parent) return result;
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].localName === localName) result.push(parent.children[i]);
  }
  return result;
}

/**
 * The first child element with a local name.
 *
 * @param parent - Element, or null.
 * @param localName - Name without prefix.
 * @returns The child, or null.
 */
export function child(parent: XmlElement | null, localName: string): XmlElement | null {
  if (!parent) return null;
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].localName === localName) return parent.children[i];
  }
  return null;
}

/**
 * Follows a path of local names from an element.
 *
 * @param parent - Start element, or null.
 * @param names - Local names of the descendants, one per level.
 * @returns The element at the end, or null.
 */
export function path(parent: XmlElement | null, ...names: string[]): XmlElement | null {
  let current = parent;
  for (const name of names) current = child(current, name);
  return current;
}

/**
 * The branch of `mc:AlternateContent` a reader without extensions takes: the first `mc:Choice`,
 * as Office and the viewer's renderers do for the features they know, else `mc:Fallback`.
 *
 * @param element - The `AlternateContent` element.
 * @returns The chosen branch, or null.
 */
export function alternative(element: XmlElement): XmlElement | null {
  return child(element, "Choice") ?? child(element, "Fallback");
}

/**
 * Decodes the `_xHHHH_` escapes OOXML uses for characters XML cannot carry, without a regular
 * expression.
 *
 * @param text - Escaped text.
 * @returns The text with escapes replaced.
 */
export function decodeEscapes(text: string): string {
  let at = text.indexOf("_x");
  if (at < 0) return text;
  let out = "";
  let from = 0;
  while (at >= 0) {
    const hex = text.slice(at + 2, at + 6);
    if (text[at + 6] === "_" && hex.length === 4 && isHex(hex)) {
      out += text.slice(from, at) + String.fromCharCode(parseInt(hex, 16));
      from = at + 7;
      at = text.indexOf("_x", from);
    } else at = text.indexOf("_x", at + 1);
  }
  return out + text.slice(from);
}

function isHex(text: string): boolean {
  for (const char of text) {
    const code = char.charCodeAt(0);
    const lower = code | 0x20;
    if (!((code >= 0x30 && code <= 0x39) || (lower >= 0x61 && lower <= 0x66 && code >= 0x41))) {
      return false;
    }
  }
  return true;
}
