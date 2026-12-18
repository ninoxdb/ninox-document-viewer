/**
 * Linear scans over XML text that find elements by local name without building a tree, so a large
 * worksheet can be counted before it is parsed and then parsed one row at a time.
 */

function isNameEnd(char: string | undefined): boolean {
  return (
    char === undefined ||
    char === " " ||
    char === "\t" ||
    char === "\r" ||
    char === "\n" ||
    char === "/" ||
    char === ">"
  );
}

/**
 * The next start tag with a local name at or after `from`. End tags and processing instructions are
 * passed over; comments and CDATA sections are skipped whole, so markup inside them is not found.
 */
function nextStartTag(
  xml: string,
  from: number,
  name: string,
): { at: number; qualified: string } | null {
  for (let at = xml.indexOf("<", from); at >= 0; at = xml.indexOf("<", at + 1)) {
    const first = xml[at + 1];
    if (first === "!") {
      const close = xml.startsWith("<!--", at)
        ? xml.indexOf("-->", at + 4)
        : xml.startsWith("<![CDATA[", at)
          ? xml.indexOf("]]>", at + 9)
          : at;
      if (close < 0) return null;
      at = close;
      continue;
    }
    if (first === "/" || first === "?") continue;
    let end = at + 1;
    while (!isNameEnd(xml[end])) end++;
    const qualified = xml.slice(at + 1, end);
    if (qualified.slice(qualified.indexOf(":") + 1) === name) return { at, qualified };
  }
  return null;
}

/**
 * Counts the elements with a local name.
 *
 * @param xml - XML text.
 * @param name - Local name, e.g. `c` for worksheet cells.
 * @param stopAfter - Stop counting above this number.
 * @returns The count, at most `stopAfter + 1`.
 */
export function countElements(xml: string, name: string, stopAfter: number): number {
  let count = 0;
  for (let tag = nextStartTag(xml, 0, name); tag; tag = nextStartTag(xml, tag.at + 1, name)) {
    if (++count > stopAfter) break;
  }
  return count;
}

/**
 * The elements with a local name that do not nest (such as worksheet rows), as text slices.
 *
 * @param xml - XML text.
 * @param name - Local name, e.g. `row`.
 * @returns Each element's text from `<` to the end of its end tag, or to the end of the text when
 *   it is not closed, so that parsing the slice reports the damage.
 */
export function* elementSlices(xml: string, name: string): Generator<string> {
  for (let tag = nextStartTag(xml, 0, name); tag;) {
    const tagEnd = xml.indexOf(">", tag.at);
    let end: number;
    if (tagEnd < 0) end = xml.length;
    else if (xml[tagEnd - 1] === "/") end = tagEnd + 1;
    else {
      const close = xml.indexOf(`</${tag.qualified}`, tagEnd);
      const closeEnd = close < 0 ? -1 : xml.indexOf(">", close);
      end = closeEnd < 0 ? xml.length : closeEnd + 1;
    }
    yield xml.slice(tag.at, end);
    tag = nextStartTag(xml, end, name);
  }
}
