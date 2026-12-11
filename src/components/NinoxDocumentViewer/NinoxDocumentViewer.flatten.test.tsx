/**
 * spec-edit-flatten-upload EF11-EF13: "Flatten annotations…" in the burger menu (pdf and image,
 * only with the host's `onFlatten` and not read-only), its disabled states with a reason, the
 * confirm text with and without versioning, and the bytes handed to `onFlatten`: produced from
 * the current model, without annotations.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildForeignAnnotationPdf } from "../../../tests/fixtures/dataSafetyPdfs";
import { makeJpegBytes, makePngBytes } from "../../../tests/fixtures/docx/factories";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { makeSquare } from "../../../tests/fixtures/factories";
import { buildSignedPdf } from "../../../tests/fixtures/signedPdf";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { addAnnotations, deletePages } from "../../lib/model/mutations";
import {
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import { fakeVersioningHost } from "../../test/versioning";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const FLATTEN = /^flatten annotations/i;
const QUESTION =
  "Flatten all annotations? They become part of the page and can no longer be edited.";

const SQUARE_XFDF = xfdfDocument(
  '<square page="0" rect="100,100,200,200" color="#FF0000" name="host-square" title="Stored" />',
);

const ENCRYPTED_PDF = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, "../../../tests/fixtures/documents/encrypted.pdf")),
);
/** Fixture-only password of `tests/fixtures/documents/encrypted.pdf`. */
const ENCRYPTED_FIXTURE_PASSWORD = "test";

/** Minimal GIF / WebP headers; the jsdom image decoder stub accepts any bytes. */
const GIF = new Uint8Array([...new TextEncoder().encode("GIF89a"), 2, 0, 2, 0, 0, 0, 0, 0, 0, 0]);
const WEBP = new Uint8Array([
  ...new TextEncoder().encode("RIFF"),
  20,
  0,
  0,
  0,
  ...new TextEncoder().encode("WEBPVP8 "),
  0,
  0,
  0,
  0,
]);

type FlattenProps = NinoxDocumentViewerProps & { onFlatten?: (bytes: Uint8Array) => Promise<void> };

const onFlattenMock = () => vi.fn(async (_bytes: Uint8Array) => undefined);

async function open(
  file: NonNullable<NinoxDocumentViewerProps["file"]>,
  props: Partial<FlattenProps> = {},
): Promise<RenderedViewer> {
  const viewer = await renderViewer({ file, ...(props as NinoxDocumentViewerProps) });
  await flush(100);
  return viewer;
}

const pdf = async (pages = 1) => ({ bytes: await makePdf(pages), name: "doc.pdf" });
const png = () => ({ bytes: makePngBytes(), name: "scan.png" });

/** Adds an unsaved square to page 0 through the store. */
function addSquare(viewer: RenderedViewer, id = "added-square") {
  act(() =>
    viewer.store
      .getState()
      .commit((d) =>
        addAnnotations(d, [
          makeSquare({ id, pageId: d.pages[0].id, rect: [50, 50, 300, 300], fillColor: "#0000FF" }),
        ]),
      ),
  );
}

/** Opens the burger menu and returns the Flatten entry, or null when there is none. */
function flattenItem(): HTMLElement | null {
  openMainMenu();
  return (
    screen.queryAllByRole("menuitem").find((el) => FLATTEN.test(el.textContent?.trim() ?? "")) ??
    null
  );
}

function isDisabled(el: HTMLElement): boolean {
  return (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";
}

/** The reason shown for a disabled entry (tooltip, title or accessible description). */
function reasonOf(el: HTMLElement): string {
  const describedBy = el.getAttribute("aria-describedby");
  const described = describedBy
    ? describedBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
    : "";
  return (
    el.getAttribute("data-tooltip") ??
    el.getAttribute("title") ??
    el.getAttribute("aria-description") ??
    described
  ).trim();
}

function expectDisabledWithReason(reason?: string) {
  const item = flattenItem();
  expect(item).not.toBeNull();
  expect(isDisabled(item!)).toBe(true);
  if (reason) expect(reasonOf(item!)).toBe(reason);
  else expect(reasonOf(item!)).not.toBe("");
}

function expectEnabled() {
  const item = flattenItem();
  expect(item).not.toBeNull();
  expect(isDisabled(item!)).toBe(false);
}

/** Clicks Flatten, returns the confirm text and answers it (dialog or window.confirm). */
async function chooseFlatten(ok: boolean): Promise<string> {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(ok);
  const item = flattenItem();
  expect(item, "Flatten annotations… entry in the main menu").not.toBeNull();
  fireEvent.click(item!);
  await flush();
  if (confirm.mock.calls.length > 0) return String(confirm.mock.calls[0][0]);
  const dialog = openDialog();
  const text = dialog.textContent ?? "";
  const buttons = within(dialog).getAllByRole("button");
  const cancel = buttons.find((b) => /^cancel$/i.test(b.textContent?.trim() ?? ""));
  const confirmButton = buttons.find(
    (b) => b !== cancel && /^(ok|flatten)/i.test(b.textContent?.trim() ?? ""),
  );
  fireEvent.click((ok ? confirmButton : cancel)!);
  await flush();
  return text;
}

afterEach(() => vi.restoreAllMocks());

describe("NinoxDocumentViewer Flatten annotations (EF11-EF13)", { timeout: 30000 }, () => {
  describe("EF11 menu entry", () => {
    it.each([
      ["pdf", pdf],
      ["image", async () => png()],
    ])("is offered and enabled for %s with onFlatten and annotations", async (_mode, file) => {
      const viewer = await open(await file(), { onFlatten: onFlattenMock() });
      addSquare(viewer);

      expectEnabled();
    });

    it("is not offered without onFlatten", async () => {
      const viewer = await open(await pdf());
      addSquare(viewer);

      expect(flattenItem()).toBeNull();
    });

    it("is not offered read-only", async () => {
      await open(await pdf(), { onFlatten: onFlattenMock(), xfdf: SQUARE_XFDF, readOnly: true });

      expect(flattenItem()).toBeNull();
    });

    it("is not offered for a text document", async () => {
      await open(
        { bytes: new TextEncoder().encode("hello"), name: "notes.txt" },
        { onFlatten: onFlattenMock() },
      );

      expect(flattenItem()).toBeNull();
    });

    it("is disabled with a reason when the document has no annotations", async () => {
      await open(await pdf(), { onFlatten: onFlattenMock() });

      expectDisabledWithReason();
    });

    it("is disabled with a reason when the host .xfdf did not import cleanly", async () => {
      await open(await pdf(), {
        onFlatten: onFlattenMock(),
        xfdf: SQUARE_XFDF.replace(/<xfdf\b/, "<notxfdf").replace(/<\/xfdf>/, "</notxfdf>"),
      });

      expectDisabledWithReason();
    });

    it("is disabled with a reason for a signed PDF", async () => {
      const viewer = await open(
        { bytes: await buildSignedPdf(), name: "signed.pdf" },
        { onFlatten: onFlattenMock() },
      );
      addSquare(viewer);

      expectDisabledWithReason();
    });

    it("is disabled with a reason for a PDF with foreign annotation detail", async () => {
      const viewer = await open(
        { bytes: await buildForeignAnnotationPdf(), name: "foreign.pdf" },
        { onFlatten: onFlattenMock() },
      );
      expect(viewer.doc()!.annotations.length).toBeGreaterThan(0);

      expectDisabledWithReason();
    });

    // spec-live-check-1 LC10(a): a protected PDF no longer blocks the item; it opens the protection dialog.
    it("is enabled for a PDF opened with a password (LC10a)", async () => {
      const viewer = await renderViewer({
        file: { bytes: ENCRYPTED_PDF, name: "secret.pdf" },
        ...({ onFlatten: onFlattenMock() } as NinoxDocumentViewerProps),
      });
      await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
      const input = openDialog().querySelector<HTMLInputElement>("input[type=password]")!;
      fireEvent.change(input, { target: { value: ENCRYPTED_FIXTURE_PASSWORD } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), {
        timeout: 8000,
      });
      await flush(100);
      addSquare(viewer);

      expectEnabled();
    });

    it("stays enabled after a page was deleted (the pages-unchanged gate does not apply)", async () => {
      const viewer = await open(await pdf(2), { onFlatten: onFlattenMock(), structuralSave: true });
      addSquare(viewer);
      act(() => viewer.store.getState().commit((d) => deletePages(d, [d.pages[1].id])));
      await flush(100);

      expectEnabled();
    });

    it.each([
      ["GIF", GIF, "anim.gif"],
      ["WebP", WEBP, "photo.webp"],
    ])(
      "is disabled for a %s image with 'This image format cannot be flattened'",
      async (_f, bytes, name) => {
        const viewer = await open({ bytes, name }, { onFlatten: onFlattenMock() });
        expect(viewer.store.getState().mode).toBe("image");
        addSquare(viewer);

        expectDisabledWithReason("This image format cannot be flattened");
      },
    );

    it("is disabled with a reason for an image larger than 40 megapixels", async () => {
      vi.mocked(createImageBitmap).mockResolvedValueOnce({
        width: 8000,
        height: 6000,
        close: () => undefined,
      } as unknown as ImageBitmap);
      const viewer = await open(png(), { onFlatten: onFlattenMock() });
      expect(viewer.doc()!.pages[0].width * viewer.doc()!.pages[0].height).toBeGreaterThan(40e6);
      addSquare(viewer);

      expectDisabledWithReason();
    });
  });

  describe("EF12 confirm", () => {
    it("asks the question and says it cannot be undone without versioning", async () => {
      const viewer = await open(await pdf(), { onFlatten: onFlattenMock() });
      addSquare(viewer);

      const text = await chooseFlatten(false);

      expect(text).toContain(QUESTION);
      expect(text).toContain("This cannot be undone.");
    });

    it("says which version keeps the current state with versioning", async () => {
      // sampleVersions: current state is 4; like Restore (V7) it is kept as version 4.
      const viewer = await open(await pdf(), {
        onFlatten: onFlattenMock(),
        versioning: fakeVersioningHost(),
      });
      addSquare(viewer);

      const text = await chooseFlatten(false);

      expect(text).toContain(QUESTION);
      expect(text).toContain("The current state is kept as version 4.");
      expect(text).not.toContain("This cannot be undone.");
    });

    it("writes nothing when cancelled", async () => {
      const onFlatten = onFlattenMock();
      const viewer = await open(await pdf(), { onFlatten });
      addSquare(viewer);
      const before = viewer.doc();

      await chooseFlatten(false);
      await flush(100);

      expect(onFlatten).not.toHaveBeenCalled();
      expect(viewer.platform.saveFile).not.toHaveBeenCalled();
      expect(viewer.doc()).toBe(before);
    });
  });

  describe("EF13 flattened bytes", () => {
    it("hands a PDF without annotations, built from the current model, to onFlatten", async () => {
      const source = await makePdf(2);
      const onFlatten = onFlattenMock();
      const viewer = await open({ bytes: source, name: "doc.pdf" }, { onFlatten });
      addSquare(viewer); // unsaved edit

      await chooseFlatten(true);
      await waitFor(() => expect(onFlatten).toHaveBeenCalledTimes(1));

      const out = await PDFDocument.load(onFlatten.mock.calls[0][0], { updateMetadata: false });
      const original = await PDFDocument.load(source);
      expect(out.getPageCount()).toBe(2);
      expect(annotDicts(out, 0).filter((d) => subtypeOf(d) !== "Widget")).toEqual([]);
      expect(out.isEncrypted).toBe(false);
      expect(contentLength(out, 0)).toBeGreaterThan(contentLength(original, 0));
      expect(viewer.platform.saveFile).not.toHaveBeenCalled();
    });

    it.each([
      ["PNG", png, [0x89, 0x50, 0x4e, 0x47]],
      ["JPEG", () => ({ bytes: makeJpegBytes(), name: "photo.jpg" }), [0xff, 0xd8, 0xff]],
    ])("hands %s bytes of the same format to onFlatten for an image", async (_f, file, magic) => {
      const onFlatten = onFlattenMock();
      const viewer = await open(file(), { onFlatten });
      addSquare(viewer);

      await chooseFlatten(true);
      await waitFor(() => expect(onFlatten).toHaveBeenCalledTimes(1));

      const bytes = onFlatten.mock.calls[0][0];
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect([...bytes.slice(0, magic.length)]).toEqual(magic);
      expect(viewer.platform.saveFile).not.toHaveBeenCalled();
    });

    it("shows an error and calls no handler when the export warns", async () => {
      const onFlatten = onFlattenMock();
      const viewer = await open(await pdf(), { onFlatten, structuralSave: true });
      addSquare(viewer);
      act(() =>
        viewer.store.getState().commit((d) => ({
          ...d,
          attachments: [
            {
              id: "att-1",
              name: "missing.txt",
              mimeType: "text/plain",
              description: "",
              relationship: "Unspecified",
              sourceKey: "no-such-source",
              createdAt: new Date(0).toISOString(),
            },
          ],
        })),
      );

      await chooseFlatten(true);

      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(onFlatten).not.toHaveBeenCalled();
    });
  });
});

/** Total decoded length of the page's content streams (flattening draws into them). */
function contentLength(doc: PDFDocument, pageIndex: number): number {
  const contents = doc.getPage(pageIndex).node.lookup(PDFName.of("Contents"));
  const streams =
    contents && "asArray" in contents
      ? (contents as unknown as { asArray(): unknown[] })
          .asArray()
          .map((r) => doc.context.lookup(r as never))
      : [contents];
  return streams.reduce<number>(
    (sum, s) => sum + (s instanceof PDFRawStream ? s.getContentsSize() : 0),
    0,
  );
}
