/**
 * NinoxDocumentViewerMergeXfdf viewer gates (spec-mergexfdf MX6, MX6b): `hostXfdfImported()` is false whenever merging the host
 * XFDF into the PDF could duplicate or lose an annotation, and true for legacy-viewer XFDF the viewer reads fully.
 */
import { PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { customData, xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import {
  addCommentViaUi,
  makePdf,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";

type Put = (entries: Record<string, unknown>) => { ref: PDFRef; dict: PDFDict };

/** A one-page PDF (from `base`) with the annotations `build` adds to page 0. */
async function pdfWith(
  build: (put: Put, doc: PDFDocument) => void,
  base?: Uint8Array,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(base ?? (await makePdf()));
  const page = doc.getPage(0);
  build((entries) => {
    const dict = doc.context.obj({ Type: "Annot", F: 4, ...entries });
    const ref = doc.context.register(dict);
    page.node.addAnnot(ref);
    return { ref, dict };
  }, doc);
  return doc.save({ useObjectStreams: false });
}

/** An embedded stamp (the PDF importer leaves stamps to pdf.js); `name` becomes its `/NM`. */
const stampPdf = (name?: string) =>
  pdfWith((put) =>
    put({
      Subtype: "Stamp",
      Rect: [300, 300, 400, 350],
      Name: "Approved",
      ...(name ? { NM: PDFString.of(name) } : {}),
    }),
  );

/** An imported square without `/NM`, with a popup and a reply without `/NM`: all get fallback ids. */
const unnamedThread: Parameters<typeof pdfWith>[0] = (put) => {
  const square = put({
    Subtype: "Square",
    Rect: [50, 600, 150, 700],
    C: [1, 0, 0],
    T: PDFString.of("Embedded Author"),
    Contents: PDFString.of("Parent"),
  });
  const popup = put({
    Subtype: "Popup",
    Rect: [200, 600, 300, 700],
    Parent: square.ref,
    Open: false,
  });
  square.dict.set(PDFName.of("Popup"), popup.ref);
  put({
    Subtype: "Text",
    Rect: [50, 600, 70, 620],
    IRT: square.ref,
    T: PDFString.of("Replier"),
    Contents: PDFString.of("Reply"),
    Name: "Comment",
  });
};

/** A link without `/NM`. */
const unnamedLink: Parameters<typeof pdfWith>[0] = (put, doc) =>
  put({
    Subtype: "Link",
    Rect: [50, 50, 200, 70],
    Border: [0, 0, 0],
    A: doc.context.obj({ S: "URI", URI: PDFString.of("https://example.test") }),
  });

/** A PDF with an embedded square "emb-1" and a text field "Customer". */
async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await makePdf(1, [{ name: "emb-1" }]));
  doc
    .getForm()
    .createTextField("Customer")
    .addToPage(doc.getPage(0), { x: 50, y: 50, width: 200, height: 30 });
  return doc.save({ useObjectStreams: false });
}

const SQUARE_XFDF = xfdfDocument(
  '<square page="0" rect="100,100,200,200" color="#FF0000" name="host-square" title="Stored" />',
);
const STAMP_XFDF = xfdfDocument(
  '<stamp page="0" rect="300,300,400,350" name="s" title="Stored" icon="Approved" />',
);
const DELETE_S_XFDF = xfdfDocument("", '<delete><id page="0">s</id></delete>');

/**
 * XFDF in the shape the previous commercial viewer stored (`exportAnnotations` with default links/widgets): fields,
 * a square with trn-custom-data and its popup, a widget copy of the PDF's field, a deletion.
 */
const legacyViewerXfdf = ({ widgetField = "Customer", extra = "" } = {}) =>
  '<?xml version="1.0" encoding="UTF-8" ?><xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">' +
  '<pdf-info version="2" import-version="4" />' +
  '<fields><field name="Customer"><value>ACME</value></field></fields>' +
  "<annots>" +
  '<square page="0" rect="300,500,400,600" color="#E44234" flags="print" name="ap-square" title="Reviewer" ' +
  "date=\"D:20261018173216+02'00'\" creationdate=\"D:20261018173216+02'00'\">" +
  `${customData({ "trn-annot-preview": "" })}</square>` +
  '<popup page="0" rect="400,500,500,600" flags="print,nozoom,norotate" open="no" name="ap-popup" />' +
  `<widget page="0" rect="50,50,250,80" flags="print" name="ap-widget" field="${widgetField}" />` +
  extra +
  "</annots>" +
  '<delete><id page="0">emb-1</id></delete>' +
  "</xfdf>";

const LINK_ELEMENT =
  '<link page="0" rect="50,100,200,120" flags="print" name="ap-link">' +
  '<OnActivation><Action Trigger="U"><URI Name="https://example.test" /></Action></OnActivation></link>';

const open = (bytes: Uint8Array, xfdf?: string) =>
  renderViewer({ file: { bytes, name: "doc.pdf" }, xfdf });

const ids = (viewer: RenderedViewer) => (viewer.doc()?.annotations ?? []).map((a) => a.id).sort();

describe(
  "NinoxDocumentViewer hostXfdfImported for NinoxDocumentViewerMergeXfdf",
  { timeout: 30000 },
  () => {
    describe("MX6: XFDF colliding with embedded annotations the importer skipped", () => {
      it("control: the stamp XFDF alone imports cleanly", async () => {
        const viewer = await open(await makePdf(), STAMP_XFDF);

        expect(ids(viewer)).toEqual(["s"]);
        expect(viewer.handle.hostXfdfImported()).toBe(true);
      });

      it("is false for an XFDF stamp named like an embedded stamp's /NM", async () => {
        const viewer = await open(await stampPdf("s"), STAMP_XFDF);

        expect(viewer.handle.hostXfdfImported()).toBe(false);
      });

      it("is false for an XFDF <delete> of an embedded stamp's /NM", async () => {
        const viewer = await open(await stampPdf("s"), DELETE_S_XFDF);

        expect(viewer.handle.hostXfdfImported()).toBe(false);
      });

      it("is false when annotations on two pages share a /NM, so one gets a fresh id the XFDF cannot name", async () => {
        const doc = await PDFDocument.load(await makePdf(2));
        for (const index of [0, 1]) {
          const square = doc.context.obj({
            Type: "Annot",
            F: 4,
            Subtype: "Square",
            Rect: [50, 400, 150, 500],
            C: [1, 0, 0],
            NM: PDFString.of("dup"),
          });
          doc.getPage(index).node.addAnnot(doc.context.register(square));
        }
        const viewer = await open(
          await doc.save({ useObjectStreams: false }),
          xfdfDocument(
            '<square page="0" rect="50,400,150,500" color="#FF0000" name="dup" title="Stored" />',
          ),
        );

        expect(viewer.handle.hostXfdfImported()).toBe(false);
      });

      it("is false for an XFDF with two annotations of the same name", async () => {
        const viewer = await open(
          await makePdf(),
          xfdfDocument(
            '<square page="0" rect="100,100,200,200" color="#FF0000" name="twice" title="Stored" />' +
              '<square page="0" rect="300,300,400,400" color="#00FF00" name="twice" title="Stored" />',
          ),
        );

        expect(viewer.handle.hostXfdfImported()).toBe(false);
      });

      it("is false when the PDF has a stamp without /NM", async () => {
        const viewer = await open(await stampPdf(), SQUARE_XFDF);

        expect(viewer.handle.hostXfdfImported()).toBe(false);
      });

      it("is true when the PDF's only annotation without /NM is a link", async () => {
        const viewer = await open(await pdfWith(unnamedLink), SQUARE_XFDF);

        expect(viewer.handle.hostXfdfImported()).toBe(true);
      });

      describe("imported annotation without /NM, with a popup and a reply without /NM", () => {
        /** Fallback ids of the square and its reply, read from a plain open. */
        async function fallbackIds(bytes: Uint8Array) {
          const viewer = await open(bytes);
          const [square] = viewer.doc()!.annotations;
          const result = { square: square.id, reply: square.replies[0]?.id };
          // Fixture check: both were imported under `<pageIndex>:<pdfjsId>`.
          expect(viewer.doc()!.annotations).toHaveLength(1);
          expect(result.square).toMatch(/^0:\d+R$/);
          expect(result.reply).toMatch(/^0:\d+R$/);
          viewer.unmount();
          return result;
        }

        it("is false when the XFDF does not name its fallback id", async () => {
          const bytes = await pdfWith(unnamedThread);
          await fallbackIds(bytes);
          const viewer = await open(bytes, SQUARE_XFDF);

          expect(viewer.handle.hostXfdfImported()).toBe(false);
        });

        it("is true when the XFDF names the annotation and the reply", async () => {
          const bytes = await pdfWith(unnamedThread);
          const { square, reply } = await fallbackIds(bytes);
          const xfdf = xfdfDocument(
            `<square page="0" rect="50,600,150,700" color="#0000FF" name="${square}" title="Embedded Author" />` +
              `<text page="0" rect="50,600,70,620" name="${reply}" inreplyto="${square}" title="Replier">` +
              "<contents>Reply</contents></text>",
          );
          const viewer = await open(bytes, xfdf);

          expect(viewer.handle.hostXfdfImported()).toBe(true);
        });
      });

      it("B3 regression: an XFDF the viewer exported for its own PDF still passes", async () => {
        const bytes = await pdfWith(
          (put, doc) => {
            unnamedThread(put, doc);
            unnamedLink(put, doc);
          },
          await makePdf(1, [{ name: "n1", rect: [300, 300, 400, 400] }]),
        );
        const first = await open(bytes);
        await addCommentViaUi();
        const savedXfdf = first.handle.exportXfdf();
        const viewerOutput = await first.handle.exportAnnotatedPdf();
        first.unmount();

        const original = await open(bytes, savedXfdf);
        expect(original.handle.hostXfdfImported()).toBe(true);
        original.unmount();

        const merged = await open(viewerOutput, savedXfdf);
        expect(merged.handle.isViewerOutput()).toBe(true);
        expect(merged.handle.hostXfdfImported()).toBe(true);
      });

      it("merges modify a, add b, delete c into exactly {a (modified), b}", async () => {
        const bytes = await makePdf(1, [{ name: "a" }, { name: "c" }]);
        const xfdf = xfdfDocument(
          '<square page="0" rect="60,610,160,710" color="#0000FF" name="a" title="Stored" />' +
            '<circle page="0" rect="300,300,400,400" color="#00FF00" name="b" title="Stored" />',
          '<delete><id page="0">c</id></delete>',
        );
        const viewer = await open(bytes, xfdf);
        expect(viewer.handle.hostXfdfImported()).toBe(true);

        const merged = await viewer.handle.exportAnnotatedPdf();
        viewer.unmount();
        const reopened = await open(merged);

        expect(ids(reopened)).toEqual(["a", "b"]);
        const a = reopened.doc()!.annotations.find((annotation) => annotation.id === "a")!;
        expect(a.color).toBe("#0000FF");
      });
    });

    describe("MX6b: legacy-viewer XFDF", () => {
      it("is true with a widget of an existing field, popup, trn-custom-data, fields and delete", async () => {
        const viewer = await open(await formPdf(), legacyViewerXfdf());

        expect(ids(viewer)).toEqual(["ap-square"]);
        expect(viewer.handle.hostXfdfImported()).toBe(true);
      });

      it("is false when it also has a <link>", async () => {
        const viewer = await open(await formPdf(), legacyViewerXfdf({ extra: LINK_ELEMENT }));

        expect(viewer.handle.hostXfdfImported()).toBe(false);
      });

      it("is false for a widget of a field the PDF does not have", async () => {
        const viewer = await open(await formPdf(), legacyViewerXfdf({ widgetField: "Unknown" }));

        expect(viewer.handle.hostXfdfImported()).toBe(false);
      });
    });
  },
);
