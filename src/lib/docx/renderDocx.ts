import { neutralizeLinks } from "../dom/neutralizeLinks";
import { exceedsZipLimits } from "../ooxml/zipLimits";
import { classifyDocx } from "./detect";
import { DocxRenderError, toDocxRenderError } from "./errors";
import { A4_PAGE_SIZE, parsePageSize } from "./pageGeometry";

/**
 * Default CSS class prefix; namespaced so docx-preview's generic rules cannot hit host markup.
 * The viewer chrome never uses it (its Office view classes are `nxdv-docx-*`).
 */
export const DEFAULT_DOCX_CLASS_PREFIX = "nxdv-word";

/** Attribute set on the `<style>` elements docx-preview emits, valued with the class prefix. */
export const DOCX_STYLE_ATTRIBUTE = "data-nxdv-docx-style";

/**
 * docx-preview recomputes tab stop widths in a 500 ms timer after rendering. Waiting slightly
 * longer means pages are final when {@link renderDocx} resolves.
 */
const DEFAULT_TAB_STOP_SETTLE_MS = 600;

const CSS_IDENTIFIER = /^[A-Za-z_][\w-]*$/;

/** Largest DOCX file {@link renderDocx} accepts, in bytes. */
export const DOCX_MAX_FILE_BYTES = 50 * 1024 * 1024;

/** Options for {@link renderDocx}. */
export interface RenderDocxOptions {
  /** CSS class prefix for all generated classes. Default {@link DEFAULT_DOCX_CLASS_PREFIX}. */
  classNamePrefix?: string;
  /** Element that receives the generated `<style>` elements. Default: the container. */
  styleContainer?: HTMLElement;
  /**
   * Break pages where Word last broke them (`w:lastRenderedPageBreak`), in addition to explicit
   * page and section breaks. Gives Word-like pagination for files saved by Word. Default `true`.
   */
  useRenderedPageBreaks?: boolean;
  /** Render tracked insertions/deletions. Default `false`. */
  renderChanges?: boolean;
  /** Render Word comments (experimental in docx-preview). Default `false`. */
  renderComments?: boolean;
  /** Milliseconds to wait for docx-preview's tab-stop pass when the document has tabs. */
  tabStopSettleMs?: number;
}

/** One rendered page. */
export interface DocxPage {
  /** The `<section>` docx-preview rendered for this page. */
  element: HTMLElement;
  /** Page width in points, as declared by the document (A4 if undeclared). */
  widthPt: number;
  /**
   * Page height in points, as declared by the document (A4 if undeclared). The element can be
   * taller when content overflows, because docx-preview does not paginate on its own.
   */
  heightPt: number;
}

/** Result of {@link renderDocx}. */
export interface DocxRenderResult {
  /** Rendered pages in document order. */
  pages: DocxPage[];
  /** The class prefix used, needed to style or query the output. */
  classNamePrefix: string;
}

function toUint8Array(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

function assertRenderable(bytes: Uint8Array): void {
  const kind = classifyDocx(bytes);
  if (kind === "ole") {
    throw new DocxRenderError(
      "encrypted-or-legacy",
      "The file is password-protected or a legacy .doc file; only unencrypted .docx is supported.",
    );
  }
  if (kind !== "docx") {
    throw new DocxRenderError("not-docx", "The file is not a Word (.docx) document.");
  }
  // shortcut: checks declared sizes only; docx-preview inflates with its own JSZip, so the real
  // inflated bytes cannot be capped. Upgrade if parsing moves to fflate like the XLSX reader.
  if (bytes.byteLength > DOCX_MAX_FILE_BYTES || exceedsZipLimits(bytes)) {
    throw new DocxRenderError("too-large", "The document is too large to open in the browser.");
  }
}

function toPage(element: HTMLElement): DocxPage {
  const size = parsePageSize(element.style.width, element.style.minHeight) ?? A4_PAGE_SIZE;
  return { element, ...size };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Markup that runs or loads foreign content; docx-preview only emits it for altChunk parts. */
const ACTIVE_CONTENT = "iframe, frame, object, embed, script";

// Removes data: URLs, then looks for anything left that could load a resource.
const DATA_URL = /url\(\s*(["']?)data:[^"')]*\1\s*\)/gi;
const EXTERNAL_REFERENCE = /url\(|image(?:-set)?\(|src\(|cross-fade\(|element\(/i;

/**
 * A selector is scoped when its first compound carries a class starting with the prefix and
 * every sibling combinator leads to such a class again. Arguments (`:has()`, `:is()`, ...) and
 * attribute values cannot scope a rule, so they are ignored.
 */
function isScopedSelector(selectorText: string, prefix: string): boolean {
  let flat = selectorText;
  for (let previous = ""; previous !== flat;) {
    previous = flat;
    flat = flat.replace(/\([^()]*\)|\[[^[\]]*\]/g, "");
  }
  const scope = `.${prefix}`;
  return flat.split(",").every((selector) =>
    selector
      .trim()
      .split(/\s*[+~]\s*/)
      .every((part) => part.split(/[\s>]+/)[0].includes(scope)),
  );
}

const CSS_STRINGS = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g;

function scopedRules(rules: CSSRuleList, prefix: string): string[] {
  const kept: string[] = [];
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      const inner = scopedRules(rule.cssRules, prefix);
      if (inner.length > 0) kept.push(`@media ${rule.media.mediaText} {\n${inner.join("\n")}\n}`);
      continue;
    }
    // Escapes outside strings (e.g. `--e:\75rl(…)` used via var()) could hide a `url(` from the check;
    // escapes inside strings stay strings (list markers use `content: "1.\9"`).
    if (
      rule.cssText.replace(CSS_STRINGS, '""').includes("\\") ||
      EXTERNAL_REFERENCE.test(rule.cssText.replace(DATA_URL, ""))
    )
      continue;
    if (rule instanceof CSSFontFaceRule) kept.push(rule.cssText);
    else if (
      rule instanceof CSSStyleRule &&
      // Nested rules (`& + x`, `:root:has(&)`) could reach outside the pages.
      !(rule as CSSStyleRule & { cssRules?: CSSRuleList }).cssRules?.length &&
      // Escapes (`.x\(, body, x\)`) would hide selectors from the bracket stripping below.
      !rule.selectorText.includes("\\") &&
      isScopedSelector(rule.selectorText, prefix)
    ) {
      kept.push(rule.cssText);
    }
  }
  return kept;
}

/**
 * docx-preview writes document-controlled names (fonts, styles) into its CSS unescaped. The CSS
 * is parsed into a constructable sheet (which ignores `@import`) and rebuilt from the rules that
 * only reach the rendered pages, without external references.
 *
 * shortcut: jsdom's CSSOM parses differently from browsers (e.g. drops `@font-face` `src`), so
 * unit tests cover the filter and the browser specs the real parser. Upgrade if jsdom catches up.
 */
function scopeDocxCss(css: string, prefix: string): string {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    return scopedRules(sheet.cssRules, prefix).join("\n");
  } catch (cause) {
    throw new DocxRenderError("corrupt", "The document's styles could not be read.", { cause });
  }
}

/**
 * Inline styles (VML shapes, images) are copied from the document unchecked; drops those that
 * would load anything but a `data:` URL. Escapes could hide a `url(` from the check.
 */
function dropExternalInlineStyles(container: HTMLElement): void {
  for (const element of container.querySelectorAll("[style]")) {
    const value = element.getAttribute("style") ?? "";
    if (value.includes("\\") || EXTERNAL_REFERENCE.test(value.replace(DATA_URL, "")))
      element.removeAttribute("style");
  }
  // VML colours become SVG presentation attributes, which are CSS-parsed (`url(…)` paints load).
  for (const element of container.querySelectorAll("svg [fill], svg [stroke]")) {
    for (const name of ["fill", "stroke"]) {
      const value = element.getAttribute(name);
      if (value !== null && !PLAIN_COLOR.test(value.trim())) element.removeAttribute(name);
    }
  }
}

const PLAIN_COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d\s,.%]*\))$/i;

/**
 * Renders a DOCX file into `container` as HTML, one `<section>` per page, entirely in the browser.
 *
 * The container's previous content is replaced. Keep the container attached to the document:
 * tab stops are measured from layout, and {@link docxPagesToPdf} needs laid-out pages. Images and
 * embedded fonts are inlined as data URLs so the pages can be snapshotted for PDF export.
 *
 * @param bytes - The DOCX file contents.
 * @param container - Element to render into.
 * @param options - Rendering options.
 * @returns The rendered pages with their page sizes.
 * @throws {DocxRenderError} `encrypted-or-legacy`, `not-docx`, `too-large` or `corrupt`.
 * @throws {TypeError} If `classNamePrefix` is not a CSS identifier.
 * @example
 * ```ts
 * const { pages } = await renderDocx(await file.arrayBuffer(), viewerElement);
 * const pdf = await docxPagesToPdf(pages.map((p) => p.element), { scale: 2, title: file.name });
 * ```
 */
export async function renderDocx(
  bytes: ArrayBuffer | Uint8Array,
  container: HTMLElement,
  options: RenderDocxOptions = {},
): Promise<DocxRenderResult> {
  const data = toUint8Array(bytes);
  assertRenderable(data);
  const classNamePrefix = options.classNamePrefix ?? DEFAULT_DOCX_CLASS_PREFIX;
  if (!CSS_IDENTIFIER.test(classNamePrefix)) {
    throw new TypeError(`classNamePrefix must be a CSS identifier, got "${classNamePrefix}"`);
  }
  const styleContainer = options.styleContainer ?? container;
  // Detached, so the raw generated CSS is never parsed by the host document.
  const rawStyles = container.ownerDocument.createElement("div");

  try {
    // Loaded on demand: docx-preview and its JSZip dependency are only needed for Word files.
    const { renderAsync } = await import("docx-preview");
    await renderAsync(data, container, rawStyles, {
      className: classNamePrefix,
      inWrapper: true,
      hideWrapperOnPrint: true,
      breakPages: true,
      ignoreLastRenderedPageBreak: !(options.useRenderedPageBreaks ?? true),
      experimental: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      renderChanges: options.renderChanges ?? false,
      renderComments: options.renderComments ?? false,
      useBase64URL: true,
      // altChunk parts become unsandboxed `<iframe srcdoc>` that run on insertion.
      renderAltChunks: false,
    });
  } catch (cause) {
    throw toDocxRenderError(cause);
  }

  for (const element of container.querySelectorAll(ACTIVE_CONTENT)) element.remove();
  const style = container.ownerDocument.createElement("style");
  style.setAttribute(DOCX_STYLE_ATTRIBUTE, classNamePrefix);
  style.textContent = scopeDocxCss(
    Array.from(rawStyles.querySelectorAll("style"), (raw) => raw.textContent).join("\n"),
    classNamePrefix,
  );
  for (const stale of styleContainer.querySelectorAll(
    `:scope > style[${DOCX_STYLE_ATTRIBUTE}="${classNamePrefix}"]`,
  )) {
    stale.remove();
  }
  styleContainer.prepend(style);
  dropExternalInlineStyles(container);
  neutralizeLinks(container);
  // Web fonts used by the document only start loading once layout runs (WebKit resolves
  // `fonts.ready` immediately otherwise), so force layout, then wait for final geometry.
  container.getBoundingClientRect();
  await container.ownerDocument.fonts?.ready;
  if (container.querySelector(`.${classNamePrefix}-tab-stop`)) {
    await delay(options.tabStopSettleMs ?? DEFAULT_TAB_STOP_SETTLE_MS);
  }

  const sections = container.querySelectorAll<HTMLElement>(
    `:scope > .${classNamePrefix}-wrapper > section.${classNamePrefix}`,
  );
  return { pages: Array.from(sections, toPage), classNamePrefix };
}
