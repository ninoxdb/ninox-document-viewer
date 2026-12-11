import {
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  type PDFDict,
  type PDFPage,
  type PDFRef,
} from "@cantoo/pdf-lib";
import { quadPointsBounds } from "../geometry";
import type {
  Annotation,
  CaretAnnotation,
  PdfRect,
  ReviewStatus,
  TextMarkupAnnotation,
} from "../model/types";
import type { OutputPage } from "./assemble";
import { buildAppearance, SUBTYPES } from "./appearance/build";
import { registerAppearance } from "./appearance/stream";
import { hexToRgb } from "./color";
import { ContentBuilder } from "./content";
import type { ExportContext } from "./exportContext";
import { AnnotFlag } from "./pdfObjects";

const REVIEW_STATE: Record<Exclude<ReviewStatus, "none">, string> = {
  accepted: "Accepted",
  rejected: "Rejected",
  cancelled: "Cancelled",
  completed: "Completed",
};

/** Flags of sticky notes: printable, and like Acrobat the icon keeps its size and orientation. */
const NOTE_FLAGS = AnnotFlag.Print | AnnotFlag.NoZoom | AnnotFlag.NoRotate;

/**
 * Writes every model annotation on an exported page as a PDF annotation with an appearance
 * stream, so other viewers show it exactly as the editor did.
 *
 * @param ctx - Export context.
 * @param withThreads - Also write replies and review status as `/IRT` text annotations, the way
 *   Acrobat stores comment threads. Off when the annotations are flattened afterwards.
 */
export async function writeAnnotations(ctx: ExportContext, withThreads: boolean): Promise<void> {
  let forcedOpaque = 0;
  const threadAppearance = lazyEmptyAppearance(ctx);
  const write = async (annotation: Annotation, target: OutputPage) => {
    const built = await buildAppearance(ctx, annotation);
    if (!built) {
      ctx.warn({
        code: "STAMP_IMAGE_UNSUPPORTED",
        message: `Stamp "${annotation.id}" was skipped: only PNG and JPEG images can be embedded.`,
        pageIndex: ctx.outputPages.indexOf(target),
      });
      return undefined;
    }
    const opacity = ctx.pdfaPart === 1 ? 1 : clampOpacity(annotation.opacity);
    if (opacity !== clampOpacity(annotation.opacity)) forcedOpaque++;

    // For free text, /Contents is the box text itself (PDF 32000 12.5.6.6); readers
    // and our importer take the text from there, not from the appearance stream.
    const dict = baseDict(
      ctx,
      annotation.type === "freetext" ? { ...annotation, contents: annotation.text } : annotation,
      built.rect,
      target.page.ref,
    );
    dict.set(PDFName.of("Subtype"), PDFName.of(SUBTYPES[annotation.type]));
    dict.set(PDFName.of("CA"), PDFNumber.of(opacity));
    dict.set(PDFName.of("AP"), ctx.doc.context.obj({ N: built.stream }));
    dict.set(PDFName.of("Subj"), PDFHexString.fromText(annotation.subject));
    dict.set(
      PDFName.of("F"),
      PDFNumber.of(
        (annotation.type === "note" ? NOTE_FLAGS : AnnotFlag.Print) |
          (annotation.locked ? AnnotFlag.Locked : 0),
      ),
    );
    // Acrobat reads a free text's /C as its background; a callout's line colour is in /DA (review r1).
    if (annotation.type !== "freetext" || (annotation.borderWidth > 0 && !annotation.callout)) {
      dict.set(PDFName.of("C"), ctx.doc.context.obj([...hexToRgb(annotation.color)]));
    }
    for (const [key, value] of built.entries) dict.set(PDFName.of(key), value);
    if (annotation.type === "stamp") {
      // Private key read back by importAnnotations so the stamp stays editable (EF6); others ignore it.
      // shortcut: duplicates the image data of image stamps (<= 512 KiB), upgrade: read it from the /AP XObject.
      const { appearance, isSignature, rotation, signingLine } = annotation;
      const payload = JSON.stringify({ v: 1, appearance, isSignature, rotation, signingLine });
      dict.set(PDFName.of("NdvStamp"), PDFHexString.fromText(payload));
    }
    writePdfExtras(ctx, dict, annotation);
    const ref = ctx.doc.context.register(dict);
    target.page.node.addAnnot(ref);
    return { ref, dict, rect: built.rect };
  };

  for (const annotation of ctx.model.annotations) {
    const target = ctx.pageById.get(annotation.pageId);
    // A flattened annotation keeps its original dictionary (D-6d).
    if (!target || annotation.flatten) continue;
    const written = await write(annotation, target);
    if (!written) continue;
    if (annotation.type === "caret" && annotation.replaced) {
      // AP3.4: the strike-out of a replace mark is a group child of its caret, which has the comment.
      // Assumption: Acrobat uses this direction; no Acrobat file was available to confirm it.
      const strike = await write(replacedStrikeOut(annotation, annotation.replaced), target);
      strike?.dict.set(PDFName.of("IRT"), written.ref);
      strike?.dict.set(PDFName.of("RT"), PDFName.of("Group"));
    }
    if (withThreads)
      writeThread(ctx, annotation, written.ref, written.rect, target.page, threadAppearance);
  }
  if (forcedOpaque > 0) {
    ctx.warn({
      code: "PDFA1_TRANSPARENCY",
      message: `PDF/A-1 does not allow transparency: ${forcedOpaque} annotation(s) were made opaque and highlights are drawn as outlines.`,
    });
  }
}

/** The strike-out of a replace mark, with the stable id `${id}-s` (AP3.4). */
function replacedStrikeOut(
  caret: CaretAnnotation,
  { quadPoints }: { quadPoints: number[] },
): TextMarkupAnnotation {
  return {
    ...caret,
    pdfExtras: undefined,
    id: `${caret.id}-s`,
    type: "strikeout",
    rect: quadPointsBounds(quadPoints),
    quadPoints,
    contents: "",
    replies: [],
    status: "none",
  };
}

/** Writes an imported annotation's pass-through entries back verbatim (D-5). */
function writePdfExtras(ctx: ExportContext, dict: PDFDict, { pdfExtras }: Annotation): void {
  if (pdfExtras?.RC !== undefined) dict.set(PDFName.of("RC"), PDFHexString.fromText(pdfExtras.RC));
  if (pdfExtras?.IT !== undefined) dict.set(PDFName.of("IT"), PDFName.of(pdfExtras.IT));
  if (pdfExtras?.RD !== undefined) dict.set(PDFName.of("RD"), ctx.doc.context.obj(pdfExtras.RD));
}

function clampOpacity(opacity: number): number {
  return Number.isFinite(opacity) ? Math.min(Math.max(opacity, 0), 1) : 1;
}

/**
 * Entries every written annotation shares: identity, author, dates, comment and page. The author
 * id goes into the private key `/NdvAuthorId`, which other PDF tools ignore.
 */
function baseDict(
  ctx: ExportContext,
  item: {
    id: string;
    author: string;
    authorId?: string;
    contents: string;
    createdAt: string;
    modifiedAt?: string;
  },
  rect: PdfRect,
  pageRef: PDFRef,
): PDFDict {
  const dict = ctx.doc.context.obj({
    Type: "Annot",
    Rect: [...rect],
    P: pageRef,
  });
  dict.set(PDFName.of("NM"), PDFHexString.fromText(item.id));
  dict.set(PDFName.of("T"), PDFHexString.fromText(item.author));
  if (item.authorId) dict.set(PDFName.of("NdvAuthorId"), PDFHexString.fromText(item.authorId));
  dict.set(PDFName.of("Contents"), PDFHexString.fromText(item.contents));
  setDate(dict, "CreationDate", item.createdAt);
  setDate(dict, "M", item.modifiedAt ?? item.createdAt);
  return dict;
}

function setDate(dict: PDFDict, key: string, iso: string): void {
  const date = new Date(iso);
  if (!Number.isNaN(date.getTime())) dict.set(PDFName.of(key), PDFString.fromDate(date));
}

/**
 * Writes the review status and replies of an annotation as `/Text` annotations pointing at it
 * with `/IRT`. Acrobat lists them as the comment thread. They get an empty appearance so no
 * viewer paints them on the page, while still carrying the Print flag PDF/A requires.
 */
function writeThread(
  ctx: ExportContext,
  annotation: Annotation,
  parent: PDFRef,
  rect: PdfRect,
  page: PDFPage,
  appearance: () => PDFRef,
): void {
  const add = (dict: PDFDict) => {
    dict.set(PDFName.of("Subtype"), PDFName.of("Text"));
    dict.set(PDFName.of("IRT"), parent);
    dict.set(PDFName.of("F"), PDFNumber.of(NOTE_FLAGS));
    dict.set(PDFName.of("Name"), PDFName.of("Comment"));
    dict.set(PDFName.of("AP"), ctx.doc.context.obj({ N: appearance() }));
    page.node.addAnnot(ctx.doc.context.register(dict));
  };

  if (annotation.status !== "none") {
    const state = REVIEW_STATE[annotation.status];
    const dict = baseDict(
      ctx,
      {
        id: `${annotation.id}-status`,
        author: annotation.author,
        contents: `${state} set by ${annotation.author}`,
        createdAt: annotation.modifiedAt,
      },
      rect,
      page.ref,
    );
    dict.set(PDFName.of("StateModel"), PDFHexString.fromText("Review"));
    dict.set(PDFName.of("State"), PDFHexString.fromText(state));
    add(dict);
  }
  for (const reply of annotation.replies) {
    const dict = baseDict(ctx, reply, rect, page.ref);
    dict.set(PDFName.of("RT"), PDFName.of("R"));
    add(dict);
  }
}

function lazyEmptyAppearance(ctx: ExportContext): () => PDFRef {
  let ref: PDFRef | undefined;
  return () => {
    ref ??= registerAppearance(ctx.doc, [0, 0, 1, 1], new ContentBuilder());
    return ref;
  };
}
