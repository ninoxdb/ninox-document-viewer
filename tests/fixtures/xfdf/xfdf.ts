/** Helpers to build synthetic XFDF snippets for tests. */

export const XFDF_NAMESPACE = "http://ns.adobe.com/xfdf/";

/**
 * Wraps annotation elements and optional sections in an XFDF document as stored by the host.
 *
 * @param annots - Markup placed inside `<annots>`.
 * @param sections - Extra markup placed after `<annots>` (e.g. `<fields>`, `<delete>`).
 */
export function xfdfDocument(annots: string, sections = ""): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" ?><xfdf xmlns="${XFDF_NAMESPACE}" xml:space="preserve">` +
    `<pdf-info version="2" import-version="4" />` +
    `<annots>${annots}</annots>${sections}</xfdf>`
  );
}

/**
 * Parses one annotation element the way the XFDF parser sees it.
 *
 * @param xml - A single element, e.g. `<square page="0" rect="0,0,1,1" />`.
 */
export function xfdfElement(xml: string): Element {
  const document = new DOMParser().parseFromString(
    `<xfdf xmlns="${XFDF_NAMESPACE}"><annots>${xml}</annots></xfdf>`,
    "application/xml",
  );
  const element = document.getElementsByTagNameNS(XFDF_NAMESPACE, "annots")[0]?.firstElementChild;
  if (!element) throw new Error(`Invalid test XFDF element: ${xml}`);
  return element;
}

/** Escapes a JSON value for a `trn-custom-data bytes` attribute. */
export function customData(data: Record<string, unknown>): string {
  const json = JSON.stringify(data)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
  return `<trn-custom-data bytes="${json}"/>`;
}
