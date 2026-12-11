/**
 * AC10 (viewer part): with `platform.printPdf`, printing hands a PDF to the host instead of the
 * browser print; without it the browser print path is used.
 */
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSampleDocx, makePngBytes } from "../../../tests/fixtures/docx/factories";
import {
  fakePlatform,
  flush,
  makePdf,
  openDialog,
  press,
  renderViewer,
} from "../../test/renderViewer";

const PDF_HEADER = "%PDF-";

const iframePrint = vi.fn();
let windowPrint: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  iframePrint.mockClear();
  windowPrint = vi.spyOn(window, "print").mockImplementation(() => undefined);
  // Office documents print from a hidden iframe; catch its print() before jsdom rejects it.
  const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow")!;
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function (
    this: HTMLIFrameElement,
  ) {
    const win = original.get!.call(this) as Window | null;
    if (win) win.print = iframePrint;
    return win;
  });
});
afterEach(() => vi.restoreAllMocks());

function startsWithPdfHeader(bytes: Uint8Array): boolean {
  return new TextDecoder().decode(bytes.slice(0, PDF_HEADER.length)) === PDF_HEADER;
}

/** Waits until a DOCX has been laid out into pages (its "Annotate as PDF" action is enabled). */
async function docxPagesReady(): Promise<void> {
  await vi.waitFor(
    () => expect(screen.getByRole("button", { name: "Annotate as PDF" })).toBeEnabled(),
    { timeout: 10000 },
  );
}

/** Ctrl+P, then confirm the print dialog when the mode shows one (PDF and images). */
async function print(): Promise<void> {
  press("p", { ctrlKey: true });
  await flush();
  const dialog = document.querySelector<HTMLElement>("dialog[open]");
  if (dialog) {
    const confirm = [...openDialog().querySelectorAll("button")].filter(
      (b) => b.textContent?.trim() === "Print",
    );
    fireEvent.click(confirm[confirm.length - 1]);
  }
}

const nothingToWaitFor = async () => undefined;
const documents = [
  {
    kind: "PDF",
    file: async () => ({ bytes: await makePdf(), name: "doc.pdf" }),
    ready: nothingToWaitFor,
  },
  {
    kind: "image",
    file: async () => ({ bytes: makePngBytes(), name: "photo.png" }),
    ready: nothingToWaitFor,
  },
  {
    kind: "DOCX",
    file: async () => ({ bytes: loadSampleDocx(), name: "letter.docx" }),
    ready: docxPagesReady,
  },
];

describe("NinoxDocumentViewer print", { timeout: 30000 }, () => {
  it.each(documents)("hands a PDF of the $kind to platform.printPdf", async (doc) => {
    const printPdf = vi.fn(async (_bytes: Uint8Array, _name: string) => undefined);
    const platform = { ...fakePlatform(), printPdf };
    await renderViewer({ file: await doc.file(), platform });
    await doc.ready();

    await print();
    // Wait for whichever print path runs, then check it was the host's.
    await vi.waitFor(
      () =>
        expect(
          printPdf.mock.calls.length +
            platform.print.mock.calls.length +
            iframePrint.mock.calls.length,
        ).toBeGreaterThan(0),
      { timeout: 15000 },
    );
    await flush(100);

    expect(printPdf).toHaveBeenCalledTimes(1);

    const [bytes, name] = printPdf.mock.calls[0];
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(startsWithPdfHeader(bytes)).toBe(true);
    expect(typeof name).toBe("string");
    expect(platform.print).not.toHaveBeenCalled();
    expect(windowPrint).not.toHaveBeenCalled();
    expect(iframePrint).not.toHaveBeenCalled();
  });

  it("uses the platform's page-image print for a PDF without printPdf", async () => {
    const platform = fakePlatform();
    await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, platform });

    await print();

    await vi.waitFor(() => expect(platform.print).toHaveBeenCalledTimes(1), { timeout: 15000 });
  });

  it("prints a DOCX through the browser without printPdf", async () => {
    await renderViewer({
      file: { bytes: loadSampleDocx(), name: "letter.docx" },
      platform: fakePlatform(),
    });
    await docxPagesReady();

    await print();

    await vi.waitFor(() => expect(iframePrint).toHaveBeenCalledTimes(1), { timeout: 15000 });
  });
});
