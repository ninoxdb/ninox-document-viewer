import type { OutlineNode } from "../pdfExtras";

/** A heading or title found in an Office document. */
export interface Heading {
  /** 1 for the top level. */
  level: number;
  title: string;
  /** Index of the section it is in. */
  section: number;
}

/**
 * Nests headings by level into an outline, as a PDF table of contents: each node's `pageIndex`
 * is the index of its section.
 *
 * @param headings - Headings in document order.
 * @returns The outline.
 */
export function buildOutline(headings: readonly Heading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const open: { level: number; node: OutlineNode }[] = [];
  for (const heading of headings) {
    const node: OutlineNode = {
      title: heading.title,
      pageIndex: heading.section,
      url: null,
      bold: false,
      italic: false,
      children: [],
    };
    while (open.length > 0 && open[open.length - 1].level >= heading.level) open.pop();
    (open.length > 0 ? open[open.length - 1].node.children : roots).push(node);
    open.push({ level: heading.level, node });
  }
  return roots;
}
