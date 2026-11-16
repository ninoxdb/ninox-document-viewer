import { createWidget, DEFAULT_BOX_FONT_SIZE, uniqueFieldName } from "../annotations/create";
import type { DocumentModel, FormWidget, PdfRect, Point } from "./types";

/** Box size and line step of check boxes and radio buttons, as multiples of the font size (FD4/FD5). */
const BOX_SCALE = 1.2;
const OPTION_STEP = 1.6;

/** Ways to align selected fields (spec-form-designer FD7). */
export type FieldAlignment = "left" | "centerH" | "right" | "top" | "centerV" | "bottom";

/**
 * Tells whether a widget type has a caption (check box, radio button).
 *
 * @param w - Widget.
 * @returns True for check boxes and radio buttons.
 */
export function takesCaption(w: Pick<FormWidget, "type">): boolean {
  return w.type === "checkbox" || w.type === "radio";
}

/**
 * Rectangle of a caption: right of the box, 0.3 × font size away, vertically centred.
 *
 * @param box - The box's rectangle.
 * @param fontSize - Caption font size.
 * @param text - Caption text, for the width.
 * @returns The caption rectangle.
 */
export function captionRect(box: PdfRect, fontSize: number, text: string): PdfRect {
  const left = box[2] + 0.3 * fontSize;
  const height = 1.4 * fontSize;
  // shortcut: width from an average glyph width of 0.6 em, upgrade to font metrics if captions clip.
  const width = Math.max(1, text.length) * 0.6 * fontSize + 0.4 * fontSize;
  const centre = (box[1] + box[3]) / 2;
  return [left, centre - height / 2, left + width, centre + height / 2];
}

function newCaption(doc: DocumentModel, box: FormWidget, text: string): FormWidget {
  const name = uniqueFieldName("Label", new Set(doc.fields.map((w) => w.name)));
  return {
    ...createWidget(box.pageId, "label", captionRect(box.rect, box.fontSize, text), name),
    text,
    fontSize: box.fontSize,
    captionOf: box.id,
  };
}

/**
 * Adds a box widget and, for a non-empty caption, its linked caption label.
 *
 * @param doc - Current document.
 * @param box - New check box or radio widget.
 * @param caption - Caption text; empty adds none.
 * @returns The updated document.
 */
export function addWithCaption(
  doc: DocumentModel,
  box: FormWidget,
  caption: string,
): DocumentModel {
  const next = { ...doc, fields: [...doc.fields, box] };
  return caption ? { ...next, fields: [...next.fields, newCaption(next, box, caption)] } : next;
}

/**
 * The selection units of widget ids: a caption stands for its box, each unit once.
 *
 * @param fields - All widgets.
 * @param ids - Selected widget ids.
 * @returns Unit ids in selection order.
 */
export function selectionUnits(fields: readonly FormWidget[], ids: readonly string[]): string[] {
  const byId = new Map(fields.map((w) => [w.id, w]));
  const units = ids.map((id) => {
    const owner = byId.get(id)?.captionOf;
    return owner !== undefined && byId.has(owner) ? owner : id;
  });
  return [...new Set(units)];
}

/**
 * Widget ids together with the captions of those widgets.
 *
 * @param fields - All widgets.
 * @param ids - Widget ids.
 * @returns `ids` plus their captions' ids.
 */
export function withCaptions(fields: readonly FormWidget[], ids: readonly string[]): string[] {
  const set = new Set(ids);
  const captions = fields.filter(
    (w) => w.captionOf !== undefined && set.has(w.captionOf) && !set.has(w.id),
  );
  return [...ids, ...captions.map((w) => w.id)];
}

const shift = (r: PdfRect, dx: number, dy: number): PdfRect => [
  r[0] + dx,
  r[1] + dy,
  r[2] + dx,
  r[3] + dy,
];

function mapFields(
  doc: DocumentModel,
  change: (w: FormWidget) => FormWidget | undefined,
): DocumentModel {
  return { ...doc, fields: doc.fields.map((w) => change(w) ?? w) };
}

/**
 * Moves widgets and their captions.
 *
 * @param doc - Current document.
 * @param ids - Widget ids (captions of these move along).
 * @param dx - Horizontal distance in PDF units.
 * @param dy - Vertical distance in PDF units (up is positive).
 * @returns The updated document.
 */
export function moveWidgets(
  doc: DocumentModel,
  ids: readonly string[],
  dx: number,
  dy: number,
): DocumentModel {
  const moved = new Set(withCaptions(doc.fields, ids));
  return mapFields(doc, (w) =>
    moved.has(w.id) ? { ...w, rect: shift(w.rect, dx, dy) } : undefined,
  );
}

/**
 * Resizes a widget to `rect`. A check box or radio button stays a square of the longer side (at
 * least 8), keeping its top-left corner; a radio resize applies to every button of the group.
 * Captions of resized boxes move next to them; other widgets take `rect` as it is.
 *
 * @param doc - Current document.
 * @param id - Widget id.
 * @param rect - Requested rectangle.
 * @returns The updated document.
 */
export function resizeWidget(doc: DocumentModel, id: string, rect: PdfRect): DocumentModel {
  const w = doc.fields.find((f) => f.id === id);
  if (!w) return doc;
  if (!takesCaption(w)) return mapFields(doc, (f) => (f.id === id ? { ...f, rect } : undefined));
  const side = Math.max(8, rect[2] - rect[0], rect[3] - rect[1]);
  const boxes = new Map(
    doc.fields
      .filter((f) => f.id === id || (w.type === "radio" && f.type === "radio" && f.name === w.name))
      .map((f): [string, PdfRect] => [
        f.id,
        [f.rect[0], f.rect[3] - side, f.rect[0] + side, f.rect[3]],
      ]),
  );
  return mapFields(doc, (f) => {
    const box = boxes.get(f.id);
    if (box) return { ...f, rect: box };
    const owner = f.captionOf === undefined ? undefined : boxes.get(f.captionOf);
    return owner ? { ...f, rect: captionRect(owner, f.fontSize, f.text ?? "") } : undefined;
  });
}

/**
 * Sets a widget's font size. A check box or radio button becomes a square of 1.2 × the size,
 * keeping its top-left corner, and its caption takes the size and moves along (FD4).
 *
 * @param doc - Current document.
 * @param id - Widget id.
 * @param fontSize - New size; 0 means auto for text and choice fields.
 * @returns The updated document.
 */
export function setFontSize(doc: DocumentModel, id: string, fontSize: number): DocumentModel {
  const box = doc.fields.find((w) => w.id === id);
  if (!box) return doc;
  if (!takesCaption(box) || !(fontSize > 0)) {
    return mapFields(doc, (w) => (w.id === id ? { ...w, fontSize } : undefined));
  }
  const side = BOX_SCALE * fontSize;
  const rect: PdfRect = [box.rect[0], box.rect[3] - side, box.rect[0] + side, box.rect[3]];
  return mapFields(doc, (w) => {
    if (w.id === id) return { ...w, fontSize, rect };
    if (w.captionOf !== id) return undefined;
    return { ...w, fontSize, rect: captionRect(rect, fontSize, w.text ?? "") };
  });
}

/**
 * Sets, changes or (with an empty text) removes the caption of a check box or radio button.
 *
 * @param doc - Current document.
 * @param id - Box widget id.
 * @param text - Caption text.
 * @returns The updated document.
 */
export function setCaption(doc: DocumentModel, id: string, text: string): DocumentModel {
  const box = doc.fields.find((w) => w.id === id);
  if (!box) return doc;
  const caption = doc.fields.find((w) => w.captionOf === id);
  if (!text) return { ...doc, fields: doc.fields.filter((w) => w.captionOf !== id) };
  if (!caption) return { ...doc, fields: [...doc.fields, newCaption(doc, box, text)] };
  const [left, bottom, , top] = caption.rect;
  const width = captionRect(box.rect, caption.fontSize, text);
  const rect: PdfRect = [left, bottom, left + width[2] - width[0], top];
  return mapFields(doc, (w) => (w.id === caption.id ? { ...w, text, rect } : undefined));
}

/**
 * Renames the export value of a check box or radio button. A selected radio option stays
 * selected; a value another button of the group already has is rejected (FD5).
 *
 * @param doc - Current document.
 * @param id - Widget id.
 * @param value - New export value.
 * @returns The updated document, or `null` when the value is taken in the group.
 */
export function renameExportValue(
  doc: DocumentModel,
  id: string,
  value: string,
): DocumentModel | null {
  const w = doc.fields.find((f) => f.id === id);
  if (!w || w.exportValue === value) return doc;
  if (
    w.type === "radio" &&
    doc.fields.some((f) => f.id !== id && f.name === w.name && f.exportValue === value)
  ) {
    return null;
  }
  const next = mapFields(doc, (f) => (f.id === id ? { ...f, exportValue: value } : undefined));
  if (w.type !== "radio" || doc.formValues[w.name] !== w.exportValue) return next;
  return { ...next, formValues: { ...next.formValues, [w.name]: value } };
}

function uniqueValue(value: string, taken: ReadonlySet<string>): string {
  if (!taken.has(value)) return value;
  for (let i = 2; ; i++) if (!taken.has(`${value} ${i}`)) return `${value} ${i}`;
}

function radioOption(
  doc: DocumentModel,
  pageId: string,
  top: Point,
  name: string,
  value: string,
  fontSize: number,
): DocumentModel {
  const side = BOX_SCALE * fontSize;
  const rect: PdfRect = [top.x, top.y - side, top.x + side, top.y];
  const box = { ...createWidget(pageId, "radio", rect, name, value), fontSize };
  return addWithCaption(doc, box, value);
}

/**
 * Creates a radio group from option lines: one button per non-empty line, below each other from
 * `at`, each with its line as export value (duplicates numbered) and caption (FD5).
 *
 * @param doc - Current document.
 * @param pageId - Page to place it on.
 * @param at - Top-left corner of the first button.
 * @param lines - Option texts.
 * @returns The updated document, unchanged when no line has text.
 */
export function addRadioGroup(
  doc: DocumentModel,
  pageId: string,
  at: Point,
  lines: readonly string[],
): DocumentModel {
  const name = uniqueFieldName("Radio Group", new Set(doc.fields.map((w) => w.name)));
  const taken = new Set<string>();
  let next = doc;
  for (const line of lines.map((l) => l.trim()).filter(Boolean)) {
    const value = uniqueValue(line, taken);
    taken.add(value);
    const y = at.y - (taken.size - 1) * OPTION_STEP * DEFAULT_BOX_FONT_SIZE;
    next = radioOption(next, pageId, { x: at.x, y }, name, value, DEFAULT_BOX_FONT_SIZE);
  }
  return next;
}

/**
 * Adds an option below the last button of a radio group, with a free export value and a caption.
 *
 * @param doc - Current document.
 * @param id - Id of any button of the group.
 * @returns The updated document.
 */
export function addRadioOption(doc: DocumentModel, id: string): DocumentModel {
  const w = doc.fields.find((f) => f.id === id);
  if (!w) return doc;
  const group = doc.fields.filter((f) => f.type === "radio" && f.name === w.name);
  const last = group[group.length - 1];
  const value = uniqueFieldName("Option", new Set(group.map((f) => f.exportValue)));
  const top = { x: last.rect[0], y: last.rect[3] - OPTION_STEP * last.fontSize };
  return radioOption(doc, last.pageId, top, last.name, value, last.fontSize);
}

/**
 * Aligns selected units (a box with its caption counts once) on the bounding box of their boxes;
 * captions follow their box (FD7).
 *
 * @param doc - Current document.
 * @param ids - Selected widget ids.
 * @param how - Edge or centre to align on.
 * @returns The updated document.
 */
export function alignWidgets(
  doc: DocumentModel,
  ids: readonly string[],
  how: FieldAlignment,
): DocumentModel {
  const boxes = selectionUnits(doc.fields, ids)
    .map((id) => doc.fields.find((w) => w.id === id))
    .filter((w): w is FormWidget => w !== undefined);
  const left = Math.min(...boxes.map((w) => w.rect[0]));
  const bottom = Math.min(...boxes.map((w) => w.rect[1]));
  const right = Math.max(...boxes.map((w) => w.rect[2]));
  const top = Math.max(...boxes.map((w) => w.rect[3]));
  let next = doc;
  for (const {
    id,
    rect: [x1, y1, x2, y2],
  } of boxes) {
    const delta: Record<FieldAlignment, [number, number]> = {
      left: [left - x1, 0],
      centerH: [(left + right) / 2 - (x1 + x2) / 2, 0],
      right: [right - x2, 0],
      top: [0, top - y2],
      centerV: [0, (bottom + top) / 2 - (y1 + y2) / 2],
      bottom: [0, bottom - y1],
    };
    next = moveWidgets(next, [id], ...delta[how]);
  }
  return next;
}
