import {
  CLICK_BOX,
  createCallout,
  createCaret,
  createFreeText,
  createInk,
  createLine,
  createMark,
  createNote,
  createPoly,
  createShape,
  createStamp,
  createTextMarkup,
  createWidget,
  type CreationContext,
} from "../annotations/create";
import { createId } from "../model/id";
import type {
  CaretAnnotation,
  DocumentModel,
  FieldType,
  FormWidget,
  FreeTextAnnotation,
  HexColor,
  InkAnnotation,
  LineAnnotation,
  NoteAnnotation,
  NoteIcon,
  PageRef,
  PdfRect,
  Point,
  PolyAnnotation,
  Reply,
  ShapeAnnotation,
  StampAnnotation,
  TextMarkupAnnotation,
  UserBookmark,
} from "../model/types";
import { blankPageAt } from "../model/blankPage";
import {
  CUSTOM_STAMP_COLOR,
  presetStampFor,
  STAMP_INCLUDES_DATE,
  stampSubLabel,
  textStampSize,
} from "../stamps";
import { DEFAULT_TOOL_STYLES, type StyledTool, type ToolStyle } from "../tools";
import { assertAuthor } from "./authorship";

/**
 * Who creates something and when. `author` and `authorId` are required, so ownership rules and
 * "Clear all comments" keep working and hosts can mark what an agent wrote.
 */
export interface Authorship {
  /** Display name, e.g. "Review agent (for Jane Doe)". Not empty. */
  author: string;
  /** Stable id of the author in the host, e.g. the agent's or user's id. Not empty. */
  authorId: string;
  /** Creation time; default now. */
  now?: Date | string;
}

/** Common input of the annotation factories. */
export interface AnnotationInput extends Authorship {
  /** Id of the page (`DocumentModel.pages[i].id`). */
  pageId: string;
  /** Overrides of the viewer's default style for the tool. */
  style?: Partial<ToolStyle>;
  /** Comment text attached to the annotation. */
  contents?: string;
}

function timestamp(now: Date | string | undefined): string {
  if (now === undefined) return new Date().toISOString();
  return typeof now === "string" ? now : now.toISOString();
}

function authored(input: Authorship): Pick<CreationContext, "author" | "authorId" | "now"> {
  assertAuthor(input);
  return { author: input.author, authorId: input.authorId, now: timestamp(input.now) };
}

function context(input: AnnotationInput): CreationContext {
  return { pageId: input.pageId, ...authored(input) };
}

function style(tool: StyledTool, input: AnnotationInput): ToolStyle {
  return { ...DEFAULT_TOOL_STYLES[tool], ...input.style };
}

function withContents<T extends { contents: string }>(annotation: T, input: AnnotationInput): T {
  return input.contents === undefined ? annotation : { ...annotation, contents: input.contents };
}

/**
 * Text markup over text quads (see `CoreDocument.textQuads`).
 *
 * @param input - Page, author, the quads (TL, TR, BL, BR per quad) and the marked text.
 * @returns The new annotation.
 */
export function textMarkup(
  input: AnnotationInput & {
    type: TextMarkupAnnotation["type"];
    quadPoints: number[];
    text?: string;
  },
): TextMarkupAnnotation {
  return withContents(
    createTextMarkup(
      context(input),
      input.type,
      style(input.type, input),
      input.quadPoints,
      input.text ?? "",
    ),
    input,
  );
}

/**
 * Free-hand drawing (pen, marker or highlighter style).
 *
 * @param input - Page, author, strokes and the pen kind for the default style.
 * @returns The new annotation.
 */
export function ink(
  input: AnnotationInput & { strokes: Point[][]; pen?: "pen" | "marker" | "highlighter" },
): InkAnnotation {
  return withContents(
    createInk(context(input), style(input.pen ?? "pen", input), input.strokes),
    input,
  );
}

/**
 * Line, or arrow with `arrow: true`.
 *
 * @param input - Page, author, start and end point.
 * @returns The new annotation.
 */
export function line(
  input: AnnotationInput & { start: Point; end: Point; arrow?: boolean },
): LineAnnotation {
  const arrow = !!input.arrow;
  return withContents(
    createLine(
      context(input),
      style(arrow ? "arrow" : "line", input),
      input.start,
      input.end,
      arrow,
    ),
    input,
  );
}

/**
 * Rectangle (`square`) or ellipse (`circle`).
 *
 * @param input - Page, author, type and bounding rectangle.
 * @returns The new annotation.
 */
export function shape(
  input: AnnotationInput & { type: ShapeAnnotation["type"]; rect: PdfRect },
): ShapeAnnotation {
  return withContents(
    createShape(context(input), input.type, style(input.type, input), input.rect),
    input,
  );
}

/**
 * Polygon (closed) or polyline (open).
 *
 * @param input - Page, author, type and at least two vertices.
 * @returns The new annotation.
 */
export function poly(
  input: AnnotationInput & { type: PolyAnnotation["type"]; vertices: Point[] },
): PolyAnnotation {
  return withContents(
    createPoly(context(input), input.type, style(input.type, input), input.vertices),
    input,
  );
}

/**
 * Text box.
 *
 * @param input - Page, author, box rectangle and text.
 * @returns The new annotation.
 */
export function freeText(
  input: AnnotationInput & { rect: PdfRect; text: string },
): FreeTextAnnotation {
  return withContents(
    createFreeText(context(input), style("freetext", input), input.rect, input.text),
    input,
  );
}

/**
 * Callout: a text box with a leader line to `tip`.
 *
 * @param input - Page, author, the point annotated, where the box goes (default up right) and text.
 * @returns The new annotation.
 */
export function callout(
  input: AnnotationInput & { tip: Point; at?: Point; text?: string },
): FreeTextAnnotation {
  const created = createCallout(
    context(input),
    style("callout", input),
    input.tip,
    input.at ?? null,
  );
  return withContents({ ...created, text: input.text ?? "" }, input);
}

/**
 * Insert-text caret, or a replace mark when `replaced` quads are given.
 *
 * @param input - Page, author, caret position (x, line bottom and top), optional quads of the
 *   replaced text and the text to insert as `contents`.
 * @returns The new annotation.
 */
export function caret(
  input: AnnotationInput & { x: number; bottom: number; top: number; replaced?: number[] },
): CaretAnnotation {
  const tool = input.replaced ? "replaceText" : "insertText";
  return withContents(
    createCaret(
      context(input),
      style(tool, input),
      input.x,
      input.bottom,
      input.top,
      input.replaced,
    ),
    input,
  );
}

/**
 * Sticky note.
 *
 * @param input - Page, author, top-left corner of the icon, comment text and icon.
 * @returns The new annotation.
 */
export function note(
  input: AnnotationInput & { at: Point; contents: string; icon?: NoteIcon },
): NoteAnnotation {
  const created = createNote(context(input), style("note", input), input.at, input.contents);
  return input.icon ? { ...created, icon: input.icon } : created;
}

/**
 * Text stamp such as APPROVED, with the viewer's stamp dialog defaults: a built-in stamp's label
 * in any UI language (`GENEHMIGT`, `APPROVED`) gets its colour, any other label the dialog's
 * custom-stamp colour; the second line is "author, date" in the date format of `locale` (default:
 * the language of the built-in label, else `en-US`) and the local time zone; the size follows.
 *
 * @param input - Page, author, centre, label; `subLabel` replaces the second line, `null` leaves
 *   it out; `color` and `locale` override the defaults.
 * @returns The new stamp. Never a signature.
 */
export function textStamp(
  input: AnnotationInput & {
    center: Point;
    label: string;
    subLabel?: string | null;
    color?: HexColor;
    locale?: string;
  },
): StampAnnotation {
  const preset = presetStampFor(input.label);
  const created = context(input);
  const subLabel =
    input.subLabel === null
      ? undefined
      : (input.subLabel ??
        (STAMP_INCLUDES_DATE
          ? stampSubLabel(
              created.author,
              new Date(created.now),
              input.locale ?? preset?.locale ?? "en-US",
            )
          : undefined));
  const appearance = {
    kind: "text" as const,
    label: input.label,
    ...(subLabel ? { subLabel } : {}),
    color: input.color ?? preset?.preset.color ?? CUSTOM_STAMP_COLOR,
  };
  const { width, height } = textStampSize(appearance.label, appearance.subLabel);
  return withContents(createStamp(created, appearance, input.center, width, height, false), input);
}

/**
 * Image stamp.
 *
 * @param input - Page, author, centre, a PNG or JPEG data URL and the size in PDF units.
 * @returns The new stamp. Never a signature.
 */
export function imageStamp(
  input: AnnotationInput & { center: Point; dataUrl: string; width: number; height: number },
): StampAnnotation {
  return withContents(
    createStamp(
      context(input),
      { kind: "image", dataUrl: input.dataUrl },
      input.center,
      input.width,
      input.height,
      false,
    ),
    input,
  );
}

/**
 * Fill & Sign check or cross mark.
 *
 * @param input - Page, author, mark kind and centre.
 * @returns The new stamp.
 */
export function mark(
  input: AnnotationInput & { kind: "check" | "cross"; center: Point },
): StampAnnotation {
  return withContents(
    createMark(context(input), input.kind, style(input.kind, input), input.center),
    input,
  );
}

/**
 * Fill & Sign date: a text box with the date, top-left corner at `at`.
 *
 * @param input - Page, author, position, and the text (default: today as day, month, four-digit
 *   year in `locale`, default `en-US`).
 * @returns The new annotation.
 */
export function date(
  input: AnnotationInput & { at: Point; text?: string; locale?: string },
): FreeTextAnnotation {
  const ctx = context(input);
  const text =
    input.text ??
    new Intl.DateTimeFormat(input.locale ?? "en-US", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(ctx.now));
  const { height } = CLICK_BOX;
  const { x, y } = input.at;
  return withContents(
    createFreeText(ctx, style("date", input), [x, y - height, x + 100, y], text),
    input,
  );
}

/**
 * A reply for an annotation's comment thread (`mutations.addReply`). Mentions are written as
 * `@Name` in the text, as in the viewer.
 *
 * @param input - Author and text.
 * @returns The reply.
 */
export function reply(input: Authorship & { contents: string }): Reply {
  const { author, authorId, now } = authored(input);
  return { id: createId(), author, authorId, contents: input.contents, createdAt: now };
}

/**
 * A form field widget, including a signature *field* for a user to sign later.
 *
 * @param input - Page, field type, rectangle, unique name and on-value of check boxes and radios.
 * @returns The widget (`mutations.addWidget`, or `mutations.addWithCaption` for a captioned box).
 */
export function widget(input: {
  pageId: string;
  type: FieldType;
  rect: PdfRect;
  name: string;
  exportValue?: string;
}): FormWidget {
  return createWidget(input.pageId, input.type, input.rect, input.name, input.exportValue);
}

/**
 * A bookmark on a page (`mutations.toggleBookmark`).
 *
 * @param input - Page and title.
 * @returns The bookmark.
 */
export function bookmark(input: {
  pageId: string;
  title: string;
  now?: Date | string;
}): UserBookmark {
  return {
    id: createId(),
    pageId: input.pageId,
    title: input.title,
    createdAt: timestamp(input.now),
  };
}

/**
 * An empty page (`mutations.insertPages`), sized as the viewer's "Insert blank page" does: like
 * the page before `index` in `model` (the first page when inserting at the front), A4 portrait
 * when there is no such page or no `model` is given. `width` and `height` override the size.
 *
 * @param input - The document and the insert position (default: the end), or a size in PDF points.
 * @returns The page.
 * @example
 * model = mutations.insertPages(model, 1, { pages: [create.blankPage({ model, index: 1 })], ... });
 */
export function blankPage(
  input: { model?: DocumentModel; index?: number; width?: number; height?: number } = {},
): PageRef {
  const pages = input.model?.pages ?? [];
  const page = blankPageAt(pages, input.index ?? pages.length);
  return { ...page, width: input.width ?? page.width, height: input.height ?? page.height };
}
