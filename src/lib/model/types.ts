/**
 * Shared document model.
 *
 * Every coordinate is in PDF user space of the *unrotated* page: y grows
 * upwards, 1 unit = 1/72 inch. This is the same space XFDF and the PDF file
 * use, so import and export need no transformation. The page's visible area is
 * `[originX, originY, originX + width, originY + height]` (usually origin 0,0).
 * For images, one pixel is one unit.
 */

/** A point in PDF user space. */
export interface Point {
  x: number;
  y: number;
}

/** Normalized rectangle `[x1, y1, x2, y2]` with `x1 <= x2` and `y1 <= y2`. */
export type PdfRect = readonly [number, number, number, number];

/** Extra rotation applied by the user on top of the page's own `/Rotate`. */
export type Rotation = 0 | 90 | 180 | 270;

/** Colour as `#RRGGBB`. */
export type HexColor = string;

/** Review state of an annotation. `completed` is shown as "done" in the UI. */
export type ReviewStatus = "none" | "accepted" | "rejected" | "cancelled" | "completed";

/** A reply in an annotation's comment thread. */
export interface Reply {
  id: string;
  author: string;
  /** Host user id of the author (e.g. the host's user id); decides ownership together with `author`. */
  authorId?: string;
  contents: string;
  createdAt: string;
}

/** Line ending styles, named as in the PDF specification (`/LE`). */
export type LineEnding =
  | "None"
  | "Square"
  | "Circle"
  | "Diamond"
  | "OpenArrow"
  | "ClosedArrow"
  | "Butt"
  | "ROpenArrow"
  | "RClosedArrow"
  | "Slash";

/** Font families available for text annotations and form fields. */
export type FontFamily = "Helvetica" | "Times" | "Courier";

/** Font settings for free text annotations and form fields. */
export interface FontStyle {
  family: FontFamily;
  size: number;
  bold: boolean;
  italic: boolean;
}

/** Icons for sticky notes, named as in the PDF specification (`/Name`). */
export type NoteIcon =
  "Comment" | "Note" | "Help" | "Insert" | "Key" | "NewParagraph" | "Paragraph";

interface AnnotationBase {
  /** Stable unique id. Maps to XFDF `name` and PDF `/NM`. */
  id: string;
  pageId: string;
  rect: PdfRect;
  /** Main colour: stroke for shapes, markup colour for text markup, border for free text. */
  color: HexColor;
  /** 0..1, maps to PDF `/CA`. */
  opacity: number;
  author: string;
  /** Host user id of the author (e.g. the host's user id); decides ownership together with `author`. */
  authorId?: string;
  subject: string;
  /** Comment text attached to the annotation. */
  contents: string;
  createdAt: string;
  modifiedAt: string;
  status: ReviewStatus;
  replies: Reply[];
  /** Locked annotations cannot be moved, resized or deleted in the UI. */
  locked: boolean;
  /**
   * pdf.js id (`"12R"`) of the annotation this one was imported from. The export
   * removes the original and writes this model annotation in its place.
   */
  sourceId?: string;
  /**
   * Entries of the imported PDF annotation the model does not represent (`/RC`, `/IT`, `/RD`),
   * written back verbatim on export. Opaque to everything but the importer and the writer;
   * `updateAnnotation` drops it when the text or style changes. Not stored in XFDF.
   */
  pdfExtras?: PdfExtras;
  /**
   * Imported annotation with detail the writer cannot reproduce that the user chose to flatten
   * (structural save, D-6d): the export keeps its original dictionary, draws its original
   * appearance into the page and removes it with its thread. Set together with `locked`.
   */
  flatten?: boolean;
}

/** Pass-through entries of an imported annotation, see {@link AnnotationBase.pdfExtras}. */
export interface PdfExtras {
  /** `/RC` rich text. */
  RC?: string;
  /** `/IT` intent name, e.g. `FreeTextTypeWriter`. */
  IT?: string;
  /** `/RD` rectangle differences. */
  RD?: number[];
}

/** Text markup: highlight, underline, strike-out, squiggly. */
export interface TextMarkupAnnotation extends AnnotationBase {
  type: "highlight" | "underline" | "strikeout" | "squiggly";
  /**
   * Flat list of quadrilaterals, 8 numbers each, in the order Acrobat and XFDF
   * use: top-left, top-right, bottom-left, bottom-right.
   */
  quadPoints: number[];
  /** The marked text, if known. */
  text?: string;
}

/** Free-hand drawing. */
export interface InkAnnotation extends AnnotationBase {
  type: "ink";
  strokes: Point[][];
  strokeWidth: number;
}

/** Straight line, optionally with arrow heads. */
export interface LineAnnotation extends AnnotationBase {
  type: "line";
  start: Point;
  end: Point;
  strokeWidth: number;
  lineStart: LineEnding;
  lineEnd: LineEnding;
  /** Dash pattern; empty means solid. */
  dash: number[];
  fillColor: HexColor | null;
}

/** Rectangle (`square`) or ellipse (`circle`) inscribed in `rect`. */
export interface ShapeAnnotation extends AnnotationBase {
  type: "square" | "circle";
  strokeWidth: number;
  fillColor: HexColor | null;
  dash: number[];
}

/** Closed polygon or open polyline. */
export interface PolyAnnotation extends AnnotationBase {
  type: "polygon" | "polyline";
  vertices: Point[];
  strokeWidth: number;
  fillColor: HexColor | null;
  dash: number[];
}

/** Text box placed on the page. `color` is the border colour. */
export interface FreeTextAnnotation extends AnnotationBase {
  type: "freetext";
  text: string;
  font: FontStyle;
  textColor: HexColor;
  align: "left" | "center" | "right";
  fillColor: HexColor | null;
  borderWidth: number;
  /** Makes the text box a callout (`/IT /FreeTextCallout`); `rect` is then the text box itself. */
  callout?: Callout;
}

/**
 * Leader line of a callout (PDF `/CL`, `/LE`, `/RD`). The annotation's outer rectangle (PDF
 * `/Rect`) is the text box grown by `rd`.
 */
export interface Callout {
  /** Arrow tip, the point annotated. */
  tip: Point;
  /** Optional bend between tip and box. */
  knee?: Point;
  /** Where the leader line meets the box. */
  end: Point;
  /** Line ending drawn at the tip. */
  lineEnd: LineEnding;
  /** Left, top, right and bottom distances from the outer rectangle to the text box (`/RD`). */
  rd: number[];
}

/** Sticky note (PDF `/Text` annotation). */
export interface NoteAnnotation extends AnnotationBase {
  type: "note";
  icon: NoteIcon;
}

/**
 * Insert text (caret, PDF `/Caret`): the comment holds the text to insert. With `replaced` it is a
 * replace mark: the strike-out over the replaced text is written as a grouped `/StrikeOut`.
 */
export interface CaretAnnotation extends AnnotationBase {
  type: "caret";
  /** `/Sy`: `P` draws a paragraph sign. */
  symbol: "None" | "P";
  /** Left, top, right and bottom distances from `rect` to the caret glyph (`/RD`). */
  rd: number[];
  /** Quads of the struck-out text (TL, TR, BL, BR), for Replace text. */
  replaced?: { quadPoints: number[] };
}

/** What a stamp shows. Ink paths are normalized to the unit square, y down. */
export type StampAppearance =
  | { kind: "text"; label: string; subLabel?: string; color: HexColor }
  | { kind: "image"; dataUrl: string }
  | { kind: "ink"; strokes: Point[][]; color: HexColor; strokeWidth: number; aspectRatio: number };

/** Rubber stamp, also used for placed handwritten signatures. */
export interface StampAnnotation extends AnnotationBase {
  type: "stamp";
  appearance: StampAppearance;
  /** True when this stamp is a placed signature. */
  isSignature: boolean;
  /** Clockwise rotation of the stamp content in degrees. */
  rotation: number;
  /**
   * Signing line drawn at the bottom of a signature's box (`Signed with NinoxDocumentViewer | name [id] | time`).
   * Read-only; never copied by paste.
   */
  signingLine?: string;
}

/** Any annotation the viewer can create, edit and export. */
export type Annotation =
  | TextMarkupAnnotation
  | InkAnnotation
  | LineAnnotation
  | ShapeAnnotation
  | PolyAnnotation
  | FreeTextAnnotation
  | NoteAnnotation
  | CaretAnnotation
  | StampAnnotation;

/** Discriminator values of {@link Annotation}. */
export type AnnotationType = Annotation["type"];

/**
 * Form field kinds. A `label` is fixed text (a read-only text field in the PDF); its text lives on
 * the widget, never in `formValues`.
 */
export type FieldType =
  "text" | "checkbox" | "radio" | "listbox" | "combobox" | "signature" | "label";

/**
 * A form field widget on a page. Several widgets can share one `name`
 * (radio groups, repeated fields); their value lives in `DocumentModel.formValues`.
 */
export interface FormWidget {
  id: string;
  pageId: string;
  rect: PdfRect;
  name: string;
  type: FieldType;
  /** Choices for list and combo boxes. */
  options: string[];
  /** On-state value of a checkbox or radio widget. */
  exportValue: string;
  multiSelect: boolean;
  multiline: boolean;
  /** Combo box accepts values not in `options`. */
  editable: boolean;
  required: boolean;
  readOnly: boolean;
  maxLength: number | null;
  fontSize: number;
  textColor: HexColor;
  backgroundColor: HexColor | null;
  borderColor: HexColor | null;
  tooltip: string;
  /** Text of a `label` widget. */
  text?: string;
  /** Id of the check box or radio widget a `label` is the caption of; moves and deletes with it. */
  captionOf?: string;
  /** pdf.js id of the widget this was imported from; absent for new fields. */
  sourceId?: string;
}

/**
 * Field value by type: text and combobox → string, checkbox → boolean,
 * radio → selected export value (or `""`), listbox → selected options.
 */
export type FieldValue = string | boolean | string[];

/** Where a page comes from. */
export type PageSource =
  | { kind: "pdf"; sourceKey: string; index: number }
  | { kind: "image"; sourceKey: string }
  | { kind: "blank" };

/** A page in the current document, in display order. */
export interface PageRef {
  id: string;
  source: PageSource;
  /** Unrotated view box size in user units. */
  width: number;
  height: number;
  /** Lower-left corner of the view box; absent means 0. */
  originX?: number;
  originY?: number;
  /** Rotation stored in the source page (`/Rotate`). */
  baseRotation: Rotation;
  /** Additional rotation applied by the user. */
  rotation: Rotation;
}

/** A bookmark the user put on a page. Written as outline item on export. */
export interface UserBookmark {
  id: string;
  pageId: string;
  title: string;
  createdAt: string;
}

/** AFRelationship values from PDF/A-3. */
export type AttachmentRelationship =
  "Source" | "Data" | "Alternative" | "Supplement" | "Unspecified";

/** A file the user attached to the document. Bytes live in the source registry. */
export interface UserAttachment {
  id: string;
  name: string;
  mimeType: string;
  description: string;
  relationship: AttachmentRelationship;
  /** Key in the source registry holding the bytes. */
  sourceKey: string;
  createdAt: string;
}

/** Kind of document loaded into the viewer. */
export type DocumentKind = "pdf" | "image";

/** Editable state of an open document. Pure data, serializable. */
export interface DocumentModel {
  kind: DocumentKind;
  /** File name shown in the title bar. */
  name: string;
  pages: PageRef[];
  annotations: Annotation[];
  fields: FormWidget[];
  formValues: Record<string, FieldValue>;
  bookmarks: UserBookmark[];
  attachments: UserAttachment[];
  /**
   * Layer visibility the user changed, by source key and pdf.js group id. Layers without an
   * entry keep the state the file opens with.
   */
  layerVisibility: Record<string, Record<string, boolean>>;
}

/** Binary inputs referenced by `PageSource.sourceKey` and `UserAttachment.sourceKey`. */
export interface SourceFile {
  key: string;
  kind: "pdf" | "image" | "file";
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  /** Password needed to open an encrypted PDF. */
  password?: string;
  /**
   * pdf.js ids of annotations and widgets that were imported into the model.
   * The export strips them from the source before writing the model back.
   */
  importedIds: string[];
  /** PDF Info `Producer` of the opened file. */
  producer?: string;
  /** Whether `/NM` ids were read; without them imported annotation ids change on every open. */
  stableIds?: boolean;
  /**
   * `/NM` of page annotations that were not imported (stamps, links, …; widgets excluded). An XFDF
   * naming one of them would be written next to it with the same `/NM`.
   */
  skippedNames?: string[];
  /** Model ids of imported annotations and replies without `/NM` (fallback ids). */
  unnamedIds?: string[];
  /** A page annotation without `/NM` other than a widget, popup or link was not imported. */
  unnamedSkipped?: boolean;
  /**
   * Encrypted, also with an owner password only (opens without a prompt). Rewriting it would drop
   * the encryption, so annotations are not embedded and structural save is off (D-3).
   */
  encrypted?: boolean;
  /** pdf.js `getPermissions()` of an encrypted PDF: the allowed `PermissionFlag`s, null for no restriction (LC12). */
  permissions?: number[] | null;
  /** Ids of stamps already drawn into the pages (`/NdvBurned`, LC9); stored annotations with them are dropped. */
  burned?: ReadonlySet<string>;
  /**
   * Form values as read from the file at open. The export writes only values that differ, so an
   * unchanged field keeps its original appearance (D-4).
   */
  openedFormValues?: Record<string, FieldValue>;
  /**
   * Widgets as read from the file at open. The export writes the properties of an imported widget
   * that differ from its opened state (spec-form-designer FD0).
   */
  openedFields?: FormWidget[];
}

/** Lookup for binary sources. */
export type SourceRegistry = ReadonlyMap<string, SourceFile>;

/** PDF output flavours offered in the export dialog. */
export type PdfVersion =
  "1.4" | "1.5" | "1.6" | "1.7" | "2.0" | "PDF/A-1b" | "PDF/A-2b" | "PDF/A-3b";

/** Permissions written when protecting a PDF. */
export interface PdfPermissions {
  printing: "none" | "lowResolution" | "highResolution";
  copying: boolean;
  modifying: boolean;
  annotating: boolean;
  fillingForms: boolean;
  contentAccessibility: boolean;
  documentAssembly: boolean;
}

/** Password protection settings. */
export interface PdfProtection {
  userPassword: string;
  ownerPassword: string;
  permissions: PdfPermissions;
}

/**
 * How annotations end up in the output. `burnStamps` draws stamps and signatures into the page
 * and embeds every other annotation, like `include` (LC9).
 */
export type AnnotationOutput = "include" | "exclude" | "flatten" | "burnStamps";

/** Options for building an output PDF from the model. */
export interface PdfExportOptions {
  version: PdfVersion;
  /** Zero-based page indices into `DocumentModel.pages`, in output order. */
  pageIndices: number[];
  annotations: AnnotationOutput;
  flattenForms: boolean;
  protection: PdfProtection | null;
  /** Title written into the document info and XMP metadata. */
  title: string;
  author: string;
}
