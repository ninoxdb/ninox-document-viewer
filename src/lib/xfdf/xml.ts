/**
 * A small XML reader for XFDF, so that XFDF works without a DOM (Node.js, workers).
 *
 * It covers exactly what the XFDF reader uses: elements with attributes, text, CDATA sections,
 * comments, processing instructions and the five predefined entities plus character references.
 * Names keep their prefix; `localName` drops it, as the DOM does. Namespaces are not resolved.
 * A DOCTYPE without an internal subset is skipped; one with an internal subset is refused, so no
 * entity can be declared (no entity expansion attacks on uploaded files). Parsing is iterative and
 * nesting is limited to {@link MAX_DEPTH}, so deeply nested input fails with `XmlSyntaxError`.
 */

/**
 * The part of a DOM `Element` the XFDF reader uses. DOM elements satisfy it, so tests and
 * browser callers can still hand in elements from `DOMParser`.
 */
export interface XmlElement {
  /** Element name without its namespace prefix. */
  readonly localName: string;
  /** Child elements in document order. */
  readonly children: ArrayLike<XmlElement>;
  /** Text of all descendant text and CDATA nodes, in document order. */
  readonly textContent: string | null;
  /** Attribute value by its qualified name, or `null`. */
  getAttribute(name: string): string | null;
  /** Whether an attribute with this qualified name exists. */
  hasAttribute(name: string): boolean;
}

/** Thrown when the input is not well-formed XML (or uses a DOCTYPE internal subset). */
export class XmlSyntaxError extends Error {
  /**
   * @param message - What is wrong.
   * @param offset - Character offset in the input (after line-end normalization).
   */
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(`${message} at offset ${offset}`);
    this.name = "XmlSyntaxError";
  }
}

/** Thrown when elements are nested deeper than the reader accepts. */
export class XmlDepthError extends XmlSyntaxError {
  /**
   * @param maxDepth - The accepted depth.
   * @param offset - Character offset in the input.
   */
  constructor(
    readonly maxDepth: number,
    offset: number,
  ) {
    super(`Elements nested deeper than ${maxDepth}`, offset);
    this.name = "XmlDepthError";
  }
}

class Node implements XmlElement {
  readonly localName: string;
  readonly children: Node[] = [];
  /** Text and child elements in document order. */
  readonly content: (string | Node)[] = [];

  constructor(
    readonly name: string,
    private readonly attributes: ReadonlyMap<string, string>,
  ) {
    this.localName = name.slice(name.indexOf(":") + 1);
  }

  get textContent(): string {
    // Iterative, so deeply nested input cannot exhaust the call stack.
    let text = "";
    const pending: (string | Node)[] = [...this.content].reverse();
    while (pending.length > 0) {
      const part = pending.pop()!;
      if (typeof part === "string") text += part;
      else for (let k = part.content.length - 1; k >= 0; k--) pending.push(part.content[k]);
    }
    return text;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
}

/** Characters XML 1.0 forbids anywhere in a document. */
const INVALID_CHAR = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/u;
const NAME = /[A-Za-z_:À-￿][\w.\-:·-￿]*/y;
const SPACE = /[ \t\n]*/y;
/**
 * Deepest element nesting accepted. XFDF nests a few levels (fields of fields); a limit keeps
 * crafted input from exhausting the call stack of recursive readers such as the field walk.
 */
export const MAX_DEPTH = 1000;
const PREDEFINED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/**
 * Parses an XML document.
 *
 * @param xml - Document text.
 * @param options - `maxDepth`: deepest nesting accepted, at most (and by default) {@link MAX_DEPTH}.
 * @returns The root element.
 * @throws {XmlSyntaxError} When the text is not well-formed XML; {@link XmlDepthError} when it is
 *   nested deeper than `maxDepth`.
 * @example
 * parseXml('<xfdf><annots /></xfdf>').children[0].localName; // "annots"
 */
export function parseXml(xml: string, options: { maxDepth?: number } = {}): XmlElement {
  return new Reader(xml, Math.min(options.maxDepth ?? MAX_DEPTH, MAX_DEPTH)).document();
}

class Reader {
  private readonly text: string;
  private pos = 0;

  constructor(
    xml: string,
    private readonly maxDepth: number,
  ) {
    // XML parsers report CR LF and lone CR as LF (XML 1.0 §2.11).
    this.text = xml.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const bad = INVALID_CHAR.exec(this.text);
    if (bad) this.fail("Invalid character", bad.index);
  }

  document(): Node {
    this.misc(true);
    if (!this.text.startsWith("<", this.pos)) this.fail("Root element expected");
    const root = this.element();
    this.misc(false);
    if (this.pos < this.text.length) this.fail("Content after the root element");
    return root;
  }

  /** Skips whitespace, comments, processing instructions and (before the root) a DOCTYPE. */
  private misc(prolog: boolean): void {
    for (;;) {
      this.space();
      if (this.text.startsWith("<!--", this.pos)) this.comment();
      else if (this.text.startsWith("<?", this.pos)) this.instruction();
      else if (prolog && this.text.startsWith("<!DOCTYPE", this.pos)) this.doctype();
      else return;
    }
  }

  /**
   * Reads an element and everything inside it. Iterative with an explicit stack of open elements,
   * so nesting depth is bounded by memory, not by the call stack.
   */
  private element(): Node {
    const root = this.startTag();
    if (root.closed) return root.node;
    const open: Node[] = [root.node];
    while (open.length > 0) {
      const node = open[open.length - 1];
      const lt = this.text.indexOf("<", this.pos);
      if (lt < 0) this.fail(`Element <${node.name}> is not closed`, this.text.length);
      if (lt > this.pos) node.content.push(this.decode(this.text.slice(this.pos, lt), this.pos));
      this.pos = lt;
      if (this.text.startsWith("</", this.pos)) {
        this.pos += 2;
        const start = this.pos;
        if (this.name() !== node.name)
          this.fail(`Closing tag does not match <${node.name}>`, start);
        this.space();
        this.expect(">");
        open.pop();
      } else if (this.text.startsWith("<!--", this.pos)) this.comment();
      else if (this.text.startsWith("<![CDATA[", this.pos)) {
        const end = this.text.indexOf("]]>", this.pos);
        if (end < 0) this.fail("CDATA section is not closed");
        node.content.push(this.text.slice(this.pos + 9, end));
        this.pos = end + 3;
      } else if (this.text.startsWith("<?", this.pos)) this.instruction();
      else {
        const child = this.startTag();
        node.children.push(child.node);
        node.content.push(child.node);
        if (!child.closed) {
          if (open.length >= this.maxDepth) throw new XmlDepthError(this.maxDepth, this.pos);
          open.push(child.node);
        }
      }
    }
    return root.node;
  }

  /** Reads a start tag or an empty-element tag; `closed` is true for the latter. */
  private startTag(): { node: Node; closed: boolean } {
    this.pos++; // "<"
    const name = this.name();
    const attributes = new Map<string, string>();
    for (;;) {
      const before = this.pos;
      this.space();
      if (this.text.startsWith("/>", this.pos)) {
        this.pos += 2;
        return { node: new Node(name, attributes), closed: true };
      }
      if (this.text[this.pos] === ">") {
        this.pos++;
        return { node: new Node(name, attributes), closed: false };
      }
      if (this.pos === before) this.fail("Whitespace expected");
      const key = this.name();
      this.space();
      this.expect("=");
      this.space();
      if (attributes.has(key)) this.fail(`Duplicate attribute "${key}"`);
      attributes.set(key, this.attributeValue());
    }
  }

  private attributeValue(): string {
    const quote = this.text[this.pos];
    if (quote !== '"' && quote !== "'") this.fail("Quoted attribute value expected");
    const end = this.text.indexOf(quote, this.pos + 1);
    if (end < 0) this.fail("Attribute value is not closed");
    const raw = this.text.slice(this.pos + 1, end);
    const lt = raw.indexOf("<");
    if (lt >= 0) this.fail('"<" in attribute value', this.pos + 1 + lt);
    // Literal whitespace characters become spaces (XML 1.0 §3.3.3); references stay as written.
    const value = this.decode(raw.replace(/[\t\n]/g, " "), this.pos + 1);
    this.pos = end + 1;
    return value;
  }

  /** Replaces entity and character references. */
  private decode(raw: string, offset: number): string {
    if (!raw.includes("&")) return raw;
    return raw.replace(/&([^;&<]*);?/g, (match, body: string, index: number) => {
      const at = offset + index;
      if (!match.endsWith(";")) this.fail("Unterminated reference", at);
      if (body in PREDEFINED) return PREDEFINED[body];
      const code = /^#x[0-9a-fA-F]+$/.test(body)
        ? parseInt(body.slice(2), 16)
        : /^#[0-9]+$/.test(body)
          ? parseInt(body.slice(1), 10)
          : null;
      if (code === null) this.fail(`Unknown entity "&${body};"`, at);
      const char = code <= 0x10ffff ? String.fromCodePoint(code) : "\0";
      if (INVALID_CHAR.test(char)) this.fail(`Invalid character reference "&${body};"`, at);
      return char;
    });
  }

  private comment(): void {
    const end = this.text.indexOf("-->", this.pos + 4);
    if (end < 0) this.fail("Comment is not closed");
    this.pos = end + 3;
  }

  private instruction(): void {
    const end = this.text.indexOf("?>", this.pos + 2);
    if (end < 0) this.fail("Processing instruction is not closed");
    this.pos = end + 2;
  }

  private doctype(): void {
    const end = this.text.indexOf(">", this.pos);
    const bracket = this.text.indexOf("[", this.pos);
    if (bracket >= 0 && (end < 0 || bracket < end))
      this.fail("DOCTYPE with an internal subset is not supported");
    if (end < 0) this.fail("DOCTYPE is not closed");
    this.pos = end + 1;
  }

  private name(): string {
    NAME.lastIndex = this.pos;
    const match = NAME.exec(this.text);
    if (!match) this.fail("Name expected");
    this.pos += match[0].length;
    return match[0];
  }

  private space(): void {
    SPACE.lastIndex = this.pos;
    this.pos += SPACE.exec(this.text)![0].length;
  }

  private expect(char: string): void {
    if (this.text[this.pos] !== char) this.fail(`"${char}" expected`);
    this.pos++;
  }

  private fail(message: string, offset = this.pos): never {
    throw new XmlSyntaxError(message, offset);
  }
}
