/**
 * Hand-written PDFs and XFDF for spec AP2 (callout) and AP3 (insert/replace text),
 * shaped like Acrobat writes them (no Acrobat file is available): a `/FreeText /IT /FreeTextCallout`
 * with `/CL /LE /RD`, a lone `/Caret`, and a replace mark — a `/Caret` and a `/StrikeOut` linked by
 * `/IRT` + `/RT /Group`, in either direction. Every annotation has its own `/AP`, so the D-5
 * foreign check applies. Pages are 600 × 800.
 */
import { PDFDocument, PDFName, PDFString, type PDFDict, type PDFRef } from "@cantoo/pdf-lib";
import { markedAppearance } from "./dataSafetyPdfs";
import { xfdfDocument } from "./xfdf/xfdf";

/** pdf.js id of an indirect object. */
export function refId(ref: PDFRef): string {
  return ref.generationNumber === 0
    ? `${ref.objectNumber}R`
    : `${ref.objectNumber}R${ref.generationNumber}`;
}

type Put = (entries: Record<string, unknown>) => { ref: PDFRef; dict: PDFDict };

async function blank(pageCount: number): Promise<{ doc: PDFDocument; put: Put }> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) doc.addPage([600, 800]);
  const put: Put = (entries) => {
    const dict = doc.context.obj({ Type: "Annot", F: 4, ...entries }) as PDFDict;
    const ref = doc.context.register(dict);
    doc.getPage(0).node.addAnnot(ref);
    return { ref, dict };
  };
  return { doc, put };
}

/** Geometry and texts of {@link buildCalloutPdf} and {@link CALLOUT_XFDF}. */
export const CALLOUT = {
  nm: "acro-callout",
  rect: [100, 500, 300, 700],
  /** Tip, knee, end on the box edge. */
  cl: [110, 510, 150, 600, 180, 600],
  /** Left, top, right, bottom margins: inner box [180, 560, 300, 700]. */
  rd: [80, 0, 0, 60],
  text: "Look here",
  author: "Acrobat User",
} as const;

/**
 * One Acrobat-style callout on page 1.
 *
 * @param options.foreignDetail - Adds a cloudy border effect (`/BE /S /C`) the writer cannot draw.
 * @param options.knee - Writes the 6-number `/CL` with a knee (default) or the 4-number form.
 */
export async function buildCalloutPdf({
  foreignDetail = false,
  knee = true,
  rd = [...CALLOUT.rd],
}: { foreignDetail?: boolean; knee?: boolean; rd?: number[] } = {}): Promise<{
  bytes: Uint8Array;
  id: string;
}> {
  const { doc, put } = await blank(1);
  const cl = knee ? [...CALLOUT.cl] : [CALLOUT.cl[0], CALLOUT.cl[1], CALLOUT.cl[4], CALLOUT.cl[5]];
  const { ref } = put({
    Subtype: "FreeText",
    Rect: [...CALLOUT.rect],
    C: [0, 0, 0],
    BS: doc.context.obj({ W: 1 }),
    T: PDFString.of(CALLOUT.author),
    NM: PDFString.of(CALLOUT.nm),
    Contents: PDFString.of(CALLOUT.text),
    DA: PDFString.of("0 0 1 rg /Helv 12 Tf"),
    IT: PDFName.of("FreeTextCallout"),
    CL: cl,
    LE: PDFName.of("OpenArrow"),
    RD: rd,
    ...(foreignDetail ? { BE: doc.context.obj({ S: "C", I: 1 }) } : {}),
    AP: doc.context.obj({ N: markedAppearance(doc, "callout-ap", [200, 200]) }),
  });
  return { bytes: await doc.save({ useObjectStreams: false }), id: refId(ref) };
}

/** Geometry and texts of the caret fixtures. */
export const CARET = {
  caretNm: "acro-caret",
  strikeNm: "acro-strike",
  caretRect: [200, 398, 210, 414],
  /** The struck-out word, one quad (TL, TR, BL, BR). */
  quad: [100, 412, 200, 412, 100, 400, 200, 400],
  strikeRect: [100, 400, 200, 412],
  replacement: "better words",
  insertion: "inserted words",
  author: "Acrobat User",
} as const;

/** Which member is the `/IRT` parent of a replace mark. */
export type GroupParent = "caret" | "strikeout";

/**
 * One Acrobat-style replace mark on page 1: the parent carries the comment, the child points at it
 * with `/IRT` and `/RT /Group`.
 *
 * @param options.parent - The `/IRT` parent (default `caret`, the viewer's export direction).
 * @param options.foreign - A member that gets detail the writer cannot reproduce (`/BE` cloudy).
 * @returns The bytes and the pdf.js ids of both members.
 */
export async function buildReplacePdf({
  parent = "caret",
  foreign,
}: { parent?: GroupParent; foreign?: GroupParent } = {}): Promise<{
  bytes: Uint8Array;
  caretId: string;
  strikeId: string;
}> {
  const { doc, put } = await blank(1);
  const cloud = (member: GroupParent) =>
    foreign === member ? { BE: doc.context.obj({ S: "C", I: 1 }) } : {};
  const caret = put({
    Subtype: "Caret",
    Rect: [...CARET.caretRect],
    C: [0.114, 0.306, 0.847],
    T: PDFString.of(CARET.author),
    NM: PDFString.of(CARET.caretNm),
    Contents: PDFString.of(parent === "caret" ? CARET.replacement : ""),
    Sy: PDFName.of("None"),
    RD: [0, 0, 0, 0],
    ...cloud("caret"),
    AP: doc.context.obj({ N: markedAppearance(doc, "caret-ap", [10, 16]) }),
  });
  const strike = put({
    Subtype: "StrikeOut",
    Rect: [...CARET.strikeRect],
    C: [0.114, 0.306, 0.847],
    T: PDFString.of(CARET.author),
    NM: PDFString.of(CARET.strikeNm),
    Contents: PDFString.of(parent === "strikeout" ? CARET.replacement : ""),
    QuadPoints: [...CARET.quad],
    ...cloud("strikeout"),
    AP: doc.context.obj({ N: markedAppearance(doc, "strike-ap", [100, 12]) }),
  });
  const [child, parentRef] = parent === "caret" ? [strike, caret.ref] : [caret, strike.ref];
  child.dict.set(PDFName.of("IRT"), parentRef);
  child.dict.set(PDFName.of("RT"), PDFName.of("Group"));
  return {
    bytes: await doc.save({ useObjectStreams: false }),
    caretId: refId(caret.ref),
    strikeId: refId(strike.ref),
  };
}

/** One Acrobat-style insert caret (`/Sy /P`) on page 1 with a reply. */
export async function buildInsertCaretPdf(): Promise<{ bytes: Uint8Array; id: string }> {
  const { doc, put } = await blank(1);
  const caret = put({
    Subtype: "Caret",
    Rect: [...CARET.caretRect],
    C: [0.114, 0.306, 0.847],
    T: PDFString.of(CARET.author),
    NM: PDFString.of(CARET.caretNm),
    Contents: PDFString.of(CARET.insertion),
    Sy: PDFName.of("P"),
    RD: [1, 1, 1, 1],
    AP: doc.context.obj({ N: markedAppearance(doc, "caret-ap", [10, 16]) }),
  });
  put({
    Subtype: "Text",
    Rect: [...CARET.caretRect],
    IRT: caret.ref,
    RT: PDFName.of("R"),
    T: PDFString.of("Replier"),
    NM: PDFString.of("caret-reply"),
    Contents: PDFString.of("Agreed"),
    Name: PDFName.of("Comment"),
  });
  return { bytes: await doc.save({ useObjectStreams: false }), id: refId(caret.ref) };
}

const COMMON =
  'page="0" title="Acrobat User" date="D:20260102030405Z" creationdate="D:20260101000000Z" flags="print"';

/** XFDF of the callout in {@link buildCalloutPdf}, as Acrobat writes it. */
export const CALLOUT_XFDF = xfdfDocument(
  `<freetext ${COMMON} name="x-callout" rect="${CALLOUT.rect.join(",")}" color="#000000" width="1" ` +
    `intent="FreeTextCallout" callout="${CALLOUT.cl.join(",")}" head="OpenArrow" fringe="${CALLOUT.rd.join(",")}">` +
    `<contents>${CALLOUT.text}</contents>` +
    `<defaultappearance>0 0 1 rg /Helv 12 Tf</defaultappearance></freetext>`,
);

/** XFDF of a lone insert caret with a reply. */
export const INSERT_CARET_XFDF = xfdfDocument(
  `<caret ${COMMON} name="x-caret" rect="${CARET.caretRect.join(",")}" color="#1D4ED8" symbol="P" fringe="1,1,1,1">` +
    `<contents>${CARET.insertion}</contents></caret>` +
    `<text ${COMMON} name="x-caret-reply" rect="${CARET.caretRect.join(",")}" inreplyto="x-caret" icon="Comment">` +
    `<contents>Agreed</contents></text>`,
);

/**
 * XFDF of a replace mark: the parent carries the comment, the child has `inreplyto` and
 * `replyType="group"`.
 */
export function replaceXfdf(parent: GroupParent = "caret"): string {
  const caretAttrs = `${COMMON} name="x-caret" rect="${CARET.caretRect.join(",")}" color="#1D4ED8" symbol="None" fringe="0,0,0,0"`;
  const strikeAttrs = `${COMMON} name="x-strike" rect="${CARET.strikeRect.join(",")}" color="#1D4ED8" coords="${CARET.quad.join(",")}"`;
  const caret =
    parent === "caret"
      ? `<caret ${caretAttrs}><contents>${CARET.replacement}</contents></caret>`
      : `<caret ${caretAttrs} inreplyto="x-strike" replyType="group"/>`;
  const strike =
    parent === "strikeout"
      ? `<strikeout ${strikeAttrs}><contents>${CARET.replacement}</contents></strikeout>`
      : `<strikeout ${strikeAttrs} inreplyto="x-caret" replyType="group"/>`;
  return xfdfDocument(caret + strike);
}
