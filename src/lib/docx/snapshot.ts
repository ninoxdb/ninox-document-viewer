/** Input for {@link buildForeignObjectSvg}. */
export interface ForeignObjectSvgInput {
  /** Serialized XHTML placed inside the wrapper (styles and the cloned page). */
  innerXhtml: string;
  /** Class attribute of the wrapper, so docx-preview's `.prefix-wrapper` rules still match. */
  wrapperClass: string;
  /** Extra inline CSS for the wrapper (inherited font settings and the like). */
  wrapperStyle: string;
  /** Band width at scale 1, in CSS pixels. */
  widthPx: number;
  /** Band height at scale 1, in CSS pixels. */
  heightPx: number;
  /** Device pixels per CSS pixel. */
  scale: number;
  /** Distance from the top of the page to the top of the band, in CSS pixels. */
  offsetTopPx: number;
  /** Language of the content (drives hyphenation); omitted when empty. */
  lang?: string;
}

/**
 * Escapes a string for use inside a double-quoted XML attribute.
 *
 * @param value - Raw attribute value.
 * @returns The escaped value.
 */
export function escapeXmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Builds an SVG document that shows one horizontal band of a page via `<foreignObject>`.
 *
 * The scale is applied with a CSS transform inside the foreignObject, so the HTML lays out at
 * its CSS size (identical line breaks to the live view) and paints at the output resolution,
 * instead of depending on how each engine resamples a viewBox-scaled foreignObject.
 *
 * @param input - Content, size and band position.
 * @returns SVG markup sized `round(width × scale)` × `round(height × scale)` pixels.
 */
export function buildForeignObjectSvg(input: ForeignObjectSvgInput): string {
  const { scale } = input;
  const width = Math.max(1, Math.round(input.widthPx * scale));
  const height = Math.max(1, Math.round(input.heightPx * scale));
  const style = [
    "display:block",
    "margin:0",
    "padding:0",
    "background:transparent",
    `width:${input.widthPx}px`,
    "transform-origin:0 0",
    `transform:scale(${scale}) translateY(${-input.offsetTopPx}px)`,
    input.wrapperStyle,
  ]
    .filter(Boolean)
    .join(";");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" class="${escapeXmlAttribute(input.wrapperClass)}" ` +
    (input.lang ? `lang="${escapeXmlAttribute(input.lang)}" ` : "") +
    `style="${escapeXmlAttribute(style)}">${input.innerXhtml}</div>` +
    `</foreignObject></svg>`
  );
}

/**
 * Encodes SVG markup as a data URL. Data URLs (unlike blob URLs) keep the canvas untainted in
 * every engine when the image is drawn.
 *
 * @param svg - SVG markup.
 * @returns A `data:image/svg+xml` URL.
 */
export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Splits a CSS `font-family` value into normalised family names.
 *
 * @param value - A computed or declared `font-family`, e.g. `'"Noto Sans", Arial, sans-serif'`.
 * @returns Lower-case names without quotes, in order, empty entries removed.
 */
export function parseFontFamilies(value: string): string[] {
  const families: string[] = [];
  for (const match of value.matchAll(/\s*(?:"([^"]*)"|'([^']*)'|([^,]+))/g)) {
    const name = (match[1] ?? match[2] ?? match[3]).trim().toLowerCase();
    if (name) families.push(name);
  }
  return families;
}

const CSS_URL_PATTERN = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/g;

function urlOf(match: RegExpMatchArray | string[]): string {
  return match[1] ?? match[2] ?? match[3];
}

/**
 * Replaces every `url(...)` in a stylesheet that points at another resource with the result of
 * `resolve`, so the CSS works inside an SVG image (which cannot load external resources).
 * `data:` URLs and same-document references such as `url(#gradient)` are kept.
 *
 * @param cssText - Stylesheet text.
 * @param resolve - Maps a URL to a replacement (normally a data URL). Called once per URL.
 * @returns The rewritten stylesheet.
 * @throws Whatever `resolve` throws.
 */
export async function inlineCssUrls(
  cssText: string,
  resolve: (url: string) => Promise<string>,
): Promise<string> {
  const urls = new Set<string>();
  for (const match of cssText.matchAll(CSS_URL_PATTERN)) {
    const url = urlOf(match);
    if (!url.startsWith("data:") && !url.startsWith("#")) urls.add(url);
  }
  const replacements = new Map<string, string>();
  for (const url of urls) replacements.set(url, await resolve(url));
  return cssText.replace(CSS_URL_PATTERN, (whole: string, ...groups: string[]) => {
    const replacement = replacements.get(urlOf([whole, ...groups]));
    return replacement === undefined ? whole : `url("${replacement}")`;
  });
}

/**
 * Encodes bytes as a base64 data URL.
 *
 * @param bytes - Resource contents.
 * @param mimeType - MIME type for the URL; empty becomes `application/octet-stream`.
 * @returns A `data:` URL.
 */
export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mimeType || "application/octet-stream"};base64,${btoa(binary)}`;
}
