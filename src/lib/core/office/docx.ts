import type { XmlElement } from "../../xfdf/xml";
import type { OutlineNode } from "../pdfExtras";
import { alternative, child, children, type OfficeParts } from "./parts";
import { buildOutline, type Heading } from "./outline";
import type { OfficeContent, OfficeSection, OfficeSectionKind } from "./types";

const BREAK = { mark: "break" } as const;
const BLOCK = { mark: "block" } as const;
type Token =
  string | typeof BREAK | typeof BLOCK | { mark: "heading"; level: number; title: string };

/** Inline elements whose content is not shown: deleted text, field codes, properties. */
const SKIPPED = new Set([
  "pPr",
  "rPr",
  "tblPr",
  "trPr",
  "tcPr",
  "sectPr",
  "del",
  "moveFrom",
  "delText",
  "instrText",
  "delInstrText",
  "fldChar",
  "footnoteRef",
  "endnoteRef",
  "annotationRef",
  "commentReference",
  "bookmarkStart",
  "bookmarkEnd",
  "proofErr",
  "docPr",
  "cNvPr",
]);

interface Notes {
  /** Footnote or endnote id → number shown at the reference, in order of reference. */
  numbers: Map<string, number>;
}

/** Writes the text of WordprocessingML content as tokens. */
class Writer {
  readonly tokens: Token[] = [];

  constructor(
    private readonly headingLevel: (paragraph: XmlElement) => number | null,
    private readonly footnotes: Notes,
    private readonly endnotes: Notes,
  ) {}

  /** Block-level content: paragraphs, tables and the containers around them. */
  blocks(parent: XmlElement, topLevel: boolean): void {
    for (let i = 0; i < parent.children.length; i++) {
      const element = parent.children[i];
      switch (element.localName) {
        case "p":
          if (topLevel) this.tokens.push(BLOCK);
          this.paragraph(element);
          break;
        case "tbl":
          if (topLevel) this.tokens.push(BLOCK);
          this.table(element);
          break;
        case "sdt":
          this.blocks(child(element, "sdtContent") ?? element, topLevel);
          break;
        case "customXml":
        case "ins":
        case "moveTo":
          this.blocks(element, topLevel);
          break;
        case "AlternateContent": {
          const branch = alternative(element);
          if (branch) this.blocks(branch, topLevel);
          break;
        }
      }
    }
  }

  private paragraph(paragraph: XmlElement): void {
    const properties = child(paragraph, "pPr");
    if (isOn(child(properties, "pageBreakBefore"))) this.tokens.push(BREAK);
    const level = this.headingLevel(paragraph);
    const start = this.tokens.length;
    this.inline(paragraph);
    if (level !== null) {
      const title = this.tokens
        .slice(start)
        .filter((t): t is string => typeof t === "string")
        .join("")
        .trim();
      // After a page break at the paragraph's start, so the heading belongs to the new page.
      let at = start;
      while (this.tokens[at] === BREAK) at++;
      if (title) this.tokens.splice(at, 0, { mark: "heading", level, title });
    }
    this.tokens.push("\n");
    const section = child(properties, "sectPr");
    if (section && child(section, "type")?.getAttribute("w:val") !== "continuous") {
      this.tokens.push(BREAK);
    }
  }

  private table(table: XmlElement): void {
    for (const row of children(table, "tr")) {
      const cells = children(row, "tc");
      cells.forEach((cell, index) => {
        if (index > 0) this.tokens.push("\t");
        // A cell's paragraphs (and nested tables) on one line; page breaks inside are kept.
        const nested = new Writer(this.headingLevel, this.footnotes, this.endnotes);
        nested.blocks(cell, false);
        let pending = "";
        for (const token of nested.tokens) {
          if (typeof token === "string") pending += token;
          else if (token === BREAK) {
            this.tokens.push(flatten(pending), BREAK);
            pending = "";
          }
        }
        this.tokens.push(flatten(pending));
      });
      this.tokens.push("\n");
    }
  }

  /** Runs and the inline containers around them. */
  private inline(parent: XmlElement): void {
    for (let i = 0; i < parent.children.length; i++) {
      const element = parent.children[i];
      const name = element.localName;
      if (SKIPPED.has(name)) continue;
      switch (name) {
        case "t":
          this.tokens.push(element.textContent ?? "");
          break;
        case "tab":
          this.tokens.push("\t");
          break;
        case "br":
          this.tokens.push(element.getAttribute("w:type") === "page" ? BREAK : "\n");
          break;
        case "cr":
          this.tokens.push("\n");
          break;
        case "noBreakHyphen":
          this.tokens.push("-");
          break;
        case "lastRenderedPageBreak":
          // The viewer breaks pages where Word last did (renderDocx `useRenderedPageBreaks`).
          this.tokens.push(BREAK);
          break;
        case "footnoteReference":
        case "endnoteReference":
          this.noteMark(element, name === "footnoteReference" ? this.footnotes : this.endnotes);
          break;
        case "txbxContent": {
          this.tokens.push(" ");
          this.textBox(element);
          this.tokens.push(" ");
          break;
        }
        case "AlternateContent": {
          const branch = alternative(element);
          if (branch) this.inline(branch);
          break;
        }
        case "r":
          // Hidden text (`w:vanish`) is not shown in the viewer, so it is not read either.
          if (!isOn(child(child(element, "rPr"), "vanish"))) this.inline(element);
          break;
        default:
          this.inline(element);
      }
    }
  }

  private textBox(box: XmlElement): void {
    const nested = new Writer(this.headingLevel, this.footnotes, this.endnotes);
    nested.blocks(box, false);
    this.tokens.push(
      nested.tokens
        .filter((t): t is string => typeof t === "string")
        .join("")
        .trim()
        .replace(/\n/g, " "),
    );
  }

  private noteMark(reference: XmlElement, notes: Notes): void {
    if (isOn(reference, "w:customMarkFollows")) return;
    const id = reference.getAttribute("w:id") ?? "";
    let number = notes.numbers.get(id);
    if (number === undefined) {
      number = notes.numbers.size + 1;
      notes.numbers.set(id, number);
    }
    this.tokens.push(`[${number}]`);
  }
}

/** Text of a table cell on one line: tabs and line breaks become single spaces. */
function flatten(text: string): string {
  return text.trim().replace(/[\t\n]+/g, " ");
}

/** A toggle property such as `<w:b/>`: on unless `w:val` is false, 0 or off. */
function isOn(element: XmlElement | null, attribute = "w:val"): boolean {
  if (!element) return false;
  const value = element.getAttribute(attribute);
  if (value === null) return attribute === "w:val";
  return value !== "0" && value !== "false" && value !== "off";
}

/** Heading level of each paragraph style: its outline level, or the number in a "heading N" name. */
function styleLevels(styles: XmlElement | null): (styleId: string) => number | null {
  const byId = new Map<string, XmlElement>();
  for (const style of children(styles, "style")) {
    const id = style.getAttribute("w:styleId");
    if (id) byId.set(id, style);
  }
  const cache = new Map<string, number | null>();
  const levelOf = (id: string): number | null => {
    if (cache.has(id)) return cache.get(id)!;
    let level: number | null = null;
    const seen = new Set<string>();
    // Follows `basedOn` iteratively; a cycle ends the walk.
    for (let current = byId.get(id); current && level === null;) {
      const styleId = current.getAttribute("w:styleId") ?? "";
      if (seen.has(styleId)) break;
      seen.add(styleId);
      level =
        outlineLevel(child(current, "pPr")) ??
        headingNumber(child(current, "name")?.getAttribute("w:val") ?? "");
      const base = child(current, "basedOn")?.getAttribute("w:val");
      current = base ? byId.get(base) : undefined;
    }
    cache.set(id, level);
    return level;
  };
  return levelOf;
}

/** Level 1..9 of `w:outlineLvl` (0..8); 9 is body text. */
function outlineLevel(properties: XmlElement | null): number | null {
  const value = child(properties, "outlineLvl")?.getAttribute("w:val");
  if (value === undefined || value === null) return null;
  const level = Number(value);
  return Number.isInteger(level) && level >= 0 && level < 9 ? level + 1 : null;
}

/** The number of a built-in heading style name, `heading 1` to `heading 9`. */
function headingNumber(name: string): number | null {
  const lower = name.toLowerCase();
  if (!lower.startsWith("heading ") || lower.length !== 9) return null;
  const level = Number(lower[8]);
  return level >= 1 && level <= 9 ? level : null;
}

interface Draft {
  kind: OfficeSectionKind;
  title: string;
  text: string;
}

/** Splits the body's tokens into pages (when it has breaks) or blocks, with its headings. */
function bodySections(tokens: Token[]): { drafts: Draft[]; headings: Heading[] } {
  const paged = tokens.some((t) => t === BREAK);
  const drafts: Draft[] = [];
  const headings: Heading[] = [];
  let text = "";
  let pending: Heading[] = [];
  const close = () => {
    const trimmed = text.trim();
    text = "";
    if (!trimmed) return;
    const index = drafts.length;
    drafts.push({
      kind: paged ? "page" : "block",
      title: paged ? `Page ${index + 1}` : `Block ${index + 1}`,
      text: trimmed,
    });
    for (const heading of pending) headings.push({ ...heading, section: index });
    pending = [];
  };
  for (const token of tokens) {
    if (typeof token === "string") text += token;
    else if (token.mark === "heading") pending.push({ ...token, section: -1 });
    else if (paged ? token === BREAK : token === BLOCK) close();
  }
  close();
  return { drafts, headings };
}

function plainText(tokens: Token[]): string {
  return tokens
    .filter((t): t is string => typeof t === "string")
    .join("")
    .trim();
}

/** Text of each footnote or endnote, in reference order, then the unreferenced ones. */
function noteText(
  root: XmlElement | null,
  noteName: string,
  notes: Notes,
  write: () => Writer,
): string {
  const lines: [number, string][] = [];
  for (const note of children(root, noteName)) {
    const type = note.getAttribute("w:type");
    if (type === "separator" || type === "continuationSeparator" || type === "continuationNotice")
      continue;
    const id = note.getAttribute("w:id") ?? "";
    let number = notes.numbers.get(id);
    if (number === undefined) {
      number = notes.numbers.size + 1;
      notes.numbers.set(id, number);
    }
    const writer = write();
    writer.blocks(note, false);
    const text = plainText(writer.tokens);
    if (text) lines.push([number, `[${number}] ${text}`]);
  }
  return lines
    .sort((a, b) => a[0] - b[0])
    .map(([, line]) => line)
    .join("\n");
}

const HEADER_TITLES: Record<string, string> = {
  default: "",
  first: " (first page)",
  even: " (even pages)",
};

/**
 * Reads the text of a DOCX file: the body per page (or per block without page breaks), headers,
 * footers, footnotes and endnotes, and the headings as outline.
 *
 * @param parts - The file's parts.
 * @returns Sections in reading order (headers, body, footnotes, endnotes, footers) and outline.
 * @throws {CoreError} `DAMAGED_FILE`, `LIMIT_EXCEEDED`.
 */
export function readDocx(parts: OfficeParts): OfficeContent {
  const documentPath = "word/document.xml";
  const document = parts.required(documentPath);
  const relationships = parts.relationships(documentPath);
  const partOf = (type: string) => [...relationships.values()].find((r) => r.type === type)?.path;
  const stylesPath = partOf("styles");
  const levelOfStyle = styleLevels(stylesPath ? parts.xml(stylesPath) : null);
  const headingLevel = (paragraph: XmlElement) => {
    const properties = child(paragraph, "pPr");
    const styleId = child(properties, "pStyle")?.getAttribute("w:val");
    return outlineLevel(properties) ?? (styleId ? levelOfStyle(styleId) : null);
  };
  const footnotes: Notes = { numbers: new Map() };
  const endnotes: Notes = { numbers: new Map() };
  const write = () => new Writer(headingLevel, footnotes, endnotes);

  const body = write();
  const bodyElement = child(document, "body");
  if (bodyElement) body.blocks(bodyElement, true);
  const { drafts, headings } = bodySections(body.tokens);

  // Headers and footers in the order the sections reference them, each part once.
  const before: Draft[] = [];
  const after: Draft[] = [];
  const seen = new Set<string>();
  for (const properties of findAll(bodyElement, "sectPr")) {
    for (let i = 0; i < properties.children.length; i++) {
      const reference = properties.children[i];
      const isHeader = reference.localName === "headerReference";
      if (!isHeader && reference.localName !== "footerReference") continue;
      const target = relationships.get(reference.getAttribute("r:id") ?? "");
      if (!target || seen.has(target.path)) continue;
      seen.add(target.path);
      const writer = write();
      const root = parts.xml(target.path);
      if (root) writer.blocks(root, false);
      const text = plainText(writer.tokens);
      if (!text) continue;
      const kind = isHeader ? "header" : "footer";
      const suffix = HEADER_TITLES[reference.getAttribute("w:type") ?? "default"] ?? "";
      (isHeader ? before : after).push({
        kind,
        title: `${isHeader ? "Header" : "Footer"}${suffix}`,
        text,
      });
    }
  }

  const notes: Draft[] = [];
  const footnotesPath = partOf("footnotes");
  const footnoteText = footnotesPath
    ? noteText(parts.xml(footnotesPath), "footnote", footnotes, write)
    : "";
  if (footnoteText) notes.push({ kind: "footnotes", title: "Footnotes", text: footnoteText });
  const endnotesPath = partOf("endnotes");
  const endnoteText = endnotesPath
    ? noteText(parts.xml(endnotesPath), "endnote", endnotes, write)
    : "";
  if (endnoteText) notes.push({ kind: "endnotes", title: "Endnotes", text: endnoteText });

  const all = [...before, ...drafts, ...notes, ...after];
  const counts = new Map<string, number>();
  const sections: OfficeSection[] = all.map((draft, index) => {
    const count = (counts.get(draft.kind) ?? 0) + 1;
    counts.set(draft.kind, count);
    return {
      index,
      id: `${draft.kind}-${count}`,
      kind: draft.kind,
      title: draft.title,
      text: draft.text,
      notesStart: null,
      cells: [],
    };
  });
  const outline: OutlineNode[] = buildOutline(
    headings.map((h) => ({ ...h, section: h.section + before.length })),
  );
  return { sections, outline };
}

/** Every descendant with a local name, in document order (iterative). */
function findAll(root: XmlElement | null, localName: string): XmlElement[] {
  const found: XmlElement[] = [];
  const stack: XmlElement[] = root ? [root] : [];
  while (stack.length > 0) {
    const element = stack.pop()!;
    if (element.localName === localName) found.push(element);
    for (let i = element.children.length - 1; i >= 0; i--) stack.push(element.children[i]);
  }
  return found;
}
