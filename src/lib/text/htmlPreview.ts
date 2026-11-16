const HTML_NS = "http://www.w3.org/1999/xhtml";
const SVG_NS = "http://www.w3.org/2000/svg";

/** Network boundary of the preview frame; the sandbox stops script, this stops loads. */
const CSP =
  "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-src 'none'";

/** Fixed head start: three metas and the base style. Constant markup, never file text. */
const PREFIX =
  '<meta charset="utf-8"><meta name="referrer" content="no-referrer">' +
  `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
  "<style>:root{color-scheme:light;background:#fff;color:#1a1a1a}</style>";

/** Number of head children {@link PREFIX} parses to. */
const PREFIX_LENGTH = 4;

/** Removed with their content, in any namespace; SMIL elements can re-add `href` (spec B3). */
const REMOVED_ELEMENTS = new Set(
  [
    "script",
    "noscript",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "base",
    "meta",
    "link",
    "portal",
    "template",
    "animate",
    "animateColor",
    "set",
    "animateMotion",
    "animateTransform",
    // No media in the preview: WebKit treats any media `src` holding an HLS playlist as a stream,
    // whatever its declared type.
    "video",
    "audio",
    "source",
    "track",
    // 300 nested <marquee> crash a Chrome tab (layout bug), and thousands keep Firefox busy;
    // removed, not unwrapped: unwrapping nested ones moves the whole subtree each time.
    "marquee",
    // Reference bombs: nested or repeated references multiply the paint cost (a 4 KB pattern chain
    // blocks Firefox for over a minute) and no limit on the file's size or depth sees it.
    // They also crash a Chromium tab: long filter chains, deep marker nesting.
    "filter",
    "pattern",
    "marker",
    "mask",
    "clippath",
    // Nested MathML layout is quadratic in Firefox (48 KB: 6.5 s under the depth limit).
    "math",
  ].map((name) => name.toLowerCase()),
);

/** Attributes that navigate or load; `xlink:href` has the local name `href`. */
const REMOVED_ATTRIBUTES = new Set([
  "href",
  "action",
  "formaction",
  "ping",
  "srcset",
  "srcdoc",
  "target",
  "background",
]);

/** Kept only with an embedded image. */
const DATA_IMAGE_ONLY_ATTRIBUTES = new Set(["src", "poster", "data"]);

/**
 * Limits of a previewable file. Parsing and cleaning cost grows much faster than the file size on
 * crafted markup (Chromium: a 0.3 MB file of misnested tags took 113 s), so the limits count
 * what drives the cost instead of measuring time. They shrink the worst case a lot; they do not
 * remove it (ADR 0017).
 * shortcut: counts instead of measuring time, raise the limits or move the work off the main
 * thread if real pages hit them.
 */
const MAX_LENGTH = 500_000;
/** `<` characters. */
const MAX_TAGS = 5000;
/** Elements after the first parse; the parser can build many more than the file has tags. */
const MAX_ELEMENTS = 2 * MAX_TAGS;
/** Attributes of one element; Chromium and WebKit take seconds per 50,000. */
const MAX_ATTRIBUTES = 256;
/** Table grid slots (rows x columns, spans included); the engines build all of them, rows or not. */
const MAX_TABLE_SLOTS = 100_000;
/** Nested tables: with a percentage height Firefox doubles its layout time per level. */
const MAX_TABLE_DEPTH = 10;
/** Characters in SVG `<text>`: positioned glyph lists are quadratic in Firefox (25 s for 100,000). */
const MAX_SVG_TEXT = 20_000;
/**
 * Formatting start tags that carry an attribute: the parser rebuilds every open one after each
 * paragraph, so n of them cost n times the number of paragraphs (Chromium: 40 take 0.8 s).
 */
const MAX_FORMATTING_TAGS = 40;
const FORMATTING_TAG = /<(?:b|big|code|em|font|i|nobr|s|small|strike|strong|tt|u)[\t\n\f\r /]/gi;
/**
 * Attributes in all tags of the file, counted before the parse: the parser copies the attributes
 * of an open `<a>` or formatting element after every paragraph, and merging attributes into
 * `<body>` costs quadratic time (Chromium: 38 to 49 s for 500 KB). 40 tags times 256 attributes.
 */
const MAX_TOTAL_ATTRIBUTES = 10_240;
/** Element nesting: boxes nested a few hundred deep crash a Chromium tab and slow MathML layout. */
const MAX_DEPTH = 128;
const MAX_ROUNDS = 3;

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

/** Embedded raster images only: an SVG image runs filters and nested layout the limits cannot see. */
const IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|gif|webp|avif|bmp)[;,]/;

/** Whether a URL attribute holds an embedded raster image the way the browser's URL parser reads it. */
function isImageDataUrl(value: string): boolean {
  // Not trim(): it also strips U+00A0, U+2028 and U+FEFF, which the URL parser keeps, so such a
  // value would pass as `data:` here and resolve as a relative URL in the frame.
  const url = value.replace(/[\t\n\r]/g, "");
  let start = 0;
  while (start < url.length && url.charCodeAt(start) <= 0x20) start++;
  return IMAGE_DATA_URL.test(url.slice(start).toLowerCase());
}

/** Whether the sanitiser drops this attribute. */
function isUnsafeAttribute(attr: Attr): boolean {
  const name = attr.localName.toLowerCase();
  if (name.startsWith("on") || REMOVED_ATTRIBUTES.has(name)) return true;
  return DATA_IMAGE_ONLY_ATTRIBUTES.has(name) && !isImageDataUrl(attr.value);
}

/** Removes, in place, everything that runs, loads or navigates; returns how much it removed. */
function clean(doc: Document): number {
  let removed = 0;
  for (const el of Array.from(doc.getElementsByTagName("*"))) {
    // Inside an element removed before.
    if (!el.isConnected) continue;
    const name = el.localName.toLowerCase();
    if (REMOVED_ELEMENTS.has(name)) {
      el.remove();
      removed++;
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      if (!isUnsafeAttribute(attr)) continue;
      el.removeAttributeNode(attr);
      removed++;
    }
    // Unwrapped rather than removed, so pages wrapped in a form still render.
    if (name === "form") {
      while (el.firstChild) el.before(el.firstChild);
      el.remove();
      removed++;
    }
  }
  return removed;
}

/**
 * Serialises a cleaned document as the frame's document: prefix, the HTML-namespace styles moved
 * as DOM nodes, then the body. The head's other content and `html`/`body` attributes are dropped.
 */
function serialise(doc: Document): string {
  const styles = Array.from(doc.querySelectorAll("style")).filter(
    (style) => style.namespaceURI === HTML_NS,
  );
  const body = doc.body ?? doc.createElement("body");
  for (const name of body.getAttributeNames()) body.removeAttribute(name);
  const html = doc.createElement("html");
  const head = html.appendChild(doc.createElement("head"));
  head.innerHTML = PREFIX;
  for (const style of styles) head.append(style);
  html.append(body);
  return `<!doctype html>${html.outerHTML}`;
}

/**
 * The most attributes the tags of a file can hold, over every state the HTML tokenizer could be in.
 * Comments, raw text and foreign content change where a tag really ends, so no single reading of
 * the quotes is safe to trust. This follows all of them at once: "outside a tag" is always possible
 * (so every `<` and a letter can start a tag) and inside a tag the quotes are followed exactly,
 * once per hypothesis. The answer is an upper bound, and exact for plain markup. Linear: ten states,
 * one pass. End tags are not counted; the parser ignores their attributes. Exported only so a
 * differential test against the parser can compare the number (an exception to the package rule).
 *
 * @param source - The file's HTML.
 * @returns The highest attribute count of any reading of `source`.
 */
export function countAttributes(source: string): number {
  // Counts per state, -1 when the state cannot be reached: outside a tag, tag name, before an
  // attribute name, in a name, after a name, before a value, double-quoted, single-quoted,
  // unquoted, after a quoted value.
  let out = 0;
  let tag = -1;
  let before = -1;
  let name = -1;
  let after = -1;
  let value = -1;
  let double = -1;
  let single = -1;
  let bare = -1;
  let closed = -1;
  const max = Math.max;
  /** A new attribute starts in a state that holds `count`. */
  const another = (count: number) => (count < 0 ? -1 : count + 1);
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    const letter = source.charCodeAt(i + 1) | 32;
    const start = c === 0x3c && letter >= 0x61 && letter <= 0x7a ? out : -1;
    const fresh = another(max(before, after, closed));
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d) {
      [before, after] = [max(tag, before, bare, closed), max(name, after)];
      tag = name = bare = closed = -1;
    } else if (c === 0x2f) {
      [before, bare] = [max(tag, before, name, after, closed), max(value, bare)];
      tag = name = after = value = closed = -1;
    } else if (c === 0x3e) {
      out = max(out, tag, before, name, after, value, bare, closed);
      tag = before = name = after = value = bare = closed = -1;
    } else if (c === 0x3d) {
      [name, value, bare] = [another(max(before, closed)), max(name, after), max(value, bare)];
      before = after = closed = -1;
    } else if (c === 0x22 || c === 0x27) {
      const quote = c === 0x22;
      [name, double, single, closed] = [
        max(name, fresh),
        quote ? value : double,
        quote ? single : value,
        quote ? double : single,
      ];
      before = after = value = -1;
    } else {
      [name, bare] = [max(name, fresh), max(bare, value)];
      before = after = value = closed = -1;
    }
    tag = max(tag, start);
  }
  return max(out, tag, before, name, after, value, double, single, bare, closed);
}

/**
 * Whether a file is simple enough to be previewed: length, `<` characters, formatting tags with
 * attributes and attributes in total stay under their limits (see {@link MAX_TAGS}). Linear in
 * the file size.
 *
 * @param source - The file's HTML.
 * @returns `false` when the preview would be refused as too complex.
 */
export function isHtmlPreviewable(source: string): boolean {
  if (source.length > MAX_LENGTH) return false;
  let tags = 0;
  for (let at = source.indexOf("<"); at >= 0; at = source.indexOf("<", at + 1)) {
    if (++tags > MAX_TAGS) return false;
  }
  // A global regex keeps its position between calls; start at the top and stop at the limit.
  FORMATTING_TAG.lastIndex = 0;
  for (let formatting = 0; FORMATTING_TAG.test(source);) {
    if (++formatting > MAX_FORMATTING_TAGS) return false;
  }
  return countAttributes(source) <= MAX_TOTAL_ATTRIBUTES;
}

/** A span attribute the way the parser clamps it; a missing or invalid value is 1. */
const span = (el: Element, name: string, max: number) =>
  Math.min(Math.max(parseInt(el.getAttribute(name) ?? "", 10) || 1, 1), max);

/** The most columns that rowspan cells of `window` consecutive rows can hold in one row. */
function carriedColumns(perRow: number[], window: number): number {
  let sum = 0;
  let best = 0;
  for (let i = 0; i < perRow.length; i++) {
    sum += perRow[i];
    if (i >= window) sum -= perRow[i - window];
    best = Math.max(best, sum);
  }
  return best;
}

/**
 * Whether tables or SVG text would make the frame's layout too slow: tables nested over
 * {@link MAX_TABLE_DEPTH} deep, a table grid over {@link MAX_TABLE_SLOTS}, or SVG text over
 * {@link MAX_SVG_TEXT} characters. The grid is bounded from above: all rows (and the longest
 * `rowspan`) times the larger of the `col` spans and the widest row plus the columns that rowspan
 * cells carry into it (cells of the last `rowspan` rows; `rowspan=0` cells count for every row).
 */
function hasHeavyLayout(doc: Document): boolean {
  const tables = new Map<
    Element,
    { depth: number; down: number; colSpans: number; always: number; perRow: number[] }
  >();
  const widths = new Map<Element, number>();
  const widest = new Map<Element, number>();
  let svgText = 0;
  for (const el of Array.from(doc.querySelectorAll("table, tr, td, th, col, colgroup, text"))) {
    const name = el.localName;
    if (name === "text") {
      if (el.namespaceURI === SVG_NS) svgText += el.textContent.length;
      if (svgText > MAX_SVG_TEXT) return true;
      continue;
    }
    if (name === "table") {
      const outer = el.parentElement?.closest("table");
      const depth = (outer ? (tables.get(outer)?.depth ?? 0) : 0) + 1;
      if (depth > MAX_TABLE_DEPTH) return true;
      tables.set(el, { depth, down: 1, colSpans: 0, always: 0, perRow: [] });
      continue;
    }
    const table = el.closest("table");
    const grid = table && tables.get(table);
    if (!grid) continue;
    if (name === "tr") grid.perRow.push(0);
    else if (name === "col" || name === "colgroup") grid.colSpans += span(el, "span", 1000);
    else {
      const cols = span(el, "colspan", 1000);
      const row = el.parentElement;
      if (row) widths.set(row, (widths.get(row) ?? 0) + cols);
      const down = span(el, "rowspan", 65_534);
      const last = grid.perRow.length - 1;
      // `rowspan=0` reaches the end of the row group; the clamp above reads it as 1.
      if (parseInt(el.getAttribute("rowspan") ?? "", 10) === 0) grid.always += cols;
      else if (down > 1 && last >= 0) grid.perRow[last] += cols;
      else if (down > 1) grid.always += cols;
      grid.down = Math.max(grid.down, down);
      if (row) widest.set(table, Math.max(widest.get(table) ?? 0, widths.get(row) ?? 0));
    }
  }
  for (const [table, grid] of tables) {
    const width = Math.max(
      grid.colSpans,
      (widest.get(table) ?? 0) + grid.always + carriedColumns(grid.perRow, grid.down),
    );
    if ((grid.perRow.length + grid.down) * width > MAX_TABLE_SLOTS) return true;
  }
  return false;
}

/**
 * Whether a parsed document is bigger than the preview accepts, see {@link MAX_ELEMENTS}, or
 * nested deeper than {@link MAX_DEPTH}, or too heavy to lay out ({@link hasHeavyLayout}). The
 * parser copies a formatting element with its attributes after every paragraph, so a 320 KB file
 * with one 300 KB attribute value would serialise to 1.5 GB and crash the tab. Without such copies
 * the attribute text cannot be longer than the file, so the total is capped at {@link MAX_LENGTH}.
 * Checked on every parse, also on the re-parse of the output: the frame parses with a doctype
 * (no quirks mode) and can copy elements the first parse did not.
 */
function isTooBig(doc: Document): boolean {
  const all = doc.getElementsByTagName("*");
  if (all.length > MAX_ELEMENTS) return true;
  let size = 0;
  const depth = new Map<Element, number>();
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    const parent = el.parentElement;
    const level = parent ? (depth.get(parent) ?? 0) + 1 : 1;
    if (level > MAX_DEPTH) return true;
    depth.set(el, level);
    const { attributes } = el;
    if (attributes.length > MAX_ATTRIBUTES) return true;
    for (let j = 0; j < attributes.length; j++) {
      size += attributes[j].name.length + attributes[j].value.length;
      if (size > MAX_LENGTH) return true;
    }
  }
  return hasHeavyLayout(doc);
}

/**
 * Builds the `srcdoc` of the sandboxed HTML preview: a standalone document with a fixed
 * charset, no-referrer and CSP prefix and the file's body with everything removed that runs
 * script, loads a resource or navigates. The output is re-parsed and cleaned until a round removes
 * nothing, so parser round trips (mXSS) cannot bring anything back; after three rounds the body
 * is emptied instead, as it is for a file over the limits ({@link isHtmlPreviewable}, elements, attributes, on the first parse and on every re-parse). Parses
 * the file up to four times; never throws.
 *
 * @param source - The file's HTML, untrusted.
 * @returns The preview document, for an `<iframe sandbox="">`.
 * @example
 * buildHtmlPreviewDocument('<p onclick="x()">Hi</p>');
 * // '<!doctype html><html><head><meta charset="utf-8">…</head><body><p>Hi</p></body></html>'
 */
export function buildHtmlPreviewDocument(source: string): string {
  if (!isHtmlPreviewable(source)) return serialise(parse(""));
  let doc = parse(source);
  if (isTooBig(doc)) return serialise(parse(""));
  clean(doc);
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const output = serialise(doc);
    // The returned string must be clean as the frame parses it, not only as built.
    doc = parse(output);
    for (const prefix of Array.from(doc.head.children).slice(0, PREFIX_LENGTH)) prefix.remove();
    if (isTooBig(doc)) return serialise(parse(""));
    if (clean(doc) === 0) return output;
  }
  return serialise(parse(""));
}
