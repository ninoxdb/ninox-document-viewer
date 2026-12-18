import type { XmlElement } from "../../xfdf/xml";
import { buildOutline } from "./outline";
import { alternative, child, children, path, type OfficeParts } from "./parts";
import type { OfficeContent, OfficeSection } from "./types";

/** A shape's text, and whether it is the slide title. */
interface ShapeText {
  text: string;
  title: boolean;
}

/** Text of a DrawingML text body: paragraphs on lines, `a:br` as line break, fields as shown. */
function textBody(body: XmlElement | null): string {
  return children(body, "p")
    .map((paragraph) => {
      let line = "";
      for (let i = 0; i < paragraph.children.length; i++) {
        const run = paragraph.children[i];
        if (run.localName === "r" || run.localName === "fld") {
          line += child(run, "t")?.textContent ?? "";
        } else if (run.localName === "br") line += "\n";
      }
      return line;
    })
    .join("\n")
    .trim();
}

/** Text of a DrawingML table: cells separated by tabs, rows by line breaks. */
function table(tbl: XmlElement): string {
  return children(tbl, "tr")
    .map((row) =>
      children(row, "tc")
        // Cells merged into another are not shown; the attributes are xsd:boolean ("1" or "true").
        .filter(
          (cell) => !isTrue(cell.getAttribute("hMerge")) && !isTrue(cell.getAttribute("vMerge")),
        )
        .map((cell) => textBody(child(cell, "txBody")).replace(/\n/g, " "))
        .join("\t"),
    )
    .join("\n")
    .trim();
}

function isTrue(value: string | null): boolean {
  return value === "1" || value === "true";
}

/** Whether a shape, group or frame is hidden (`cNvPr hidden`): the viewer does not draw it. */
function isHidden(element: XmlElement): boolean {
  for (let i = 0; i < element.children.length; i++) {
    const nonVisual = element.children[i];
    if (nonVisual.localName.startsWith("nv")) {
      return isTrue(child(nonVisual, "cNvPr")?.getAttribute("hidden") ?? null);
    }
  }
  return false;
}

function placeholderType(nonVisual: XmlElement | null): string | null {
  const placeholder = path(nonVisual, "nvPr", "ph");
  return placeholder ? (placeholder.getAttribute("type") ?? "body") : null;
}

/** Texts of the shapes of a shape tree in drawing order, groups and alternate content included. */
function shapes(tree: XmlElement | null): ShapeText[] {
  const result: ShapeText[] = [];
  if (!tree) return result;
  for (let i = 0; i < tree.children.length; i++) {
    const element = tree.children[i];
    if (isHidden(element)) continue;
    switch (element.localName) {
      case "sp": {
        const nonVisual = child(element, "nvSpPr");
        const type = placeholderType(nonVisual);
        const name = child(nonVisual, "cNvPr")?.getAttribute("name") ?? "";
        // Slide numbers, dates and footers of a placeholder show the layout's text, not this.
        if (type === "sldNum" || type === "dt" || type === "ftr" || type === "sldImg") break;
        const text = textBody(child(element, "txBody"));
        if (text) {
          result.push({
            text,
            title:
              type === "title" ||
              type === "ctrTitle" ||
              (type === null && name.toLowerCase().startsWith("title")),
          });
        }
        break;
      }
      case "grpSp":
        result.push(...shapes(element));
        break;
      case "graphicFrame": {
        const tbl = path(element, "graphic", "graphicData", "tbl");
        const text = tbl ? table(tbl) : "";
        if (text) result.push({ text, title: false });
        break;
      }
      case "AlternateContent": {
        const branch = alternative(element);
        if (branch) result.push(...shapes(branch));
        break;
      }
    }
  }
  return result;
}

/**
 * Reads the text of a PPTX file: per slide its title, the text of its shapes and tables in drawing
 * order, and its speaker notes; slide titles as outline.
 *
 * @param parts - The file's parts.
 * @returns One section per slide, in presentation order, and the outline.
 * @throws {CoreError} `DAMAGED_FILE`, `LIMIT_EXCEEDED`.
 */
export function readPptx(parts: OfficeParts): OfficeContent {
  const presentationPath = "ppt/presentation.xml";
  const presentation = parts.required(presentationPath);
  const relationships = parts.relationships(presentationPath);
  const sections: OfficeSection[] = [];
  for (const slideId of children(child(presentation, "sldIdLst"), "sldId")) {
    const target = relationships.get(slideId.getAttribute("r:id") ?? "");
    if (!target) continue;
    const slide = parts.xml(target.path);
    if (!slide) continue;
    const index = sections.length;
    const texts = shapes(path(slide, "cSld", "spTree"));
    const titleShape = texts.find((s) => s.title);
    const ordered = titleShape ? [titleShape, ...texts.filter((s) => s !== titleShape)] : texts;
    let text = ordered.map((s) => s.text).join("\n");

    const notesTarget = [...parts.relationships(target.path).values()].find(
      (r) => r.type === "notesSlide",
    );
    const notesRoot = notesTarget ? parts.xml(notesTarget.path) : null;
    const notes = shapes(path(notesRoot, "cSld", "spTree"))
      .map((s) => s.text)
      .join("\n");
    let notesStart: number | null = null;
    if (notes) {
      if (text) text += "\n\n";
      notesStart = text.length;
      text += notes;
    }
    const firstLine = (titleShape ?? texts[0])?.text.split("\n")[0].trim();
    sections.push({
      index,
      id: `slide-${index + 1}`,
      kind: "slide",
      title: firstLine || `Slide ${index + 1}`,
      text,
      notesStart,
      cells: [],
    });
  }
  const outline = buildOutline(
    sections.map((s) => ({ level: 1, title: s.title, section: s.index })),
  );
  return { sections, outline };
}
