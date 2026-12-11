/**
 * Spec V16: with `documentInfo` an info button "Document information" sits in the ribbon head
 * (PDF, image) and in the Office, DXF and text format bars; it opens a popover with the file and
 * version facts. Without the prop there is no button.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildDxf } from "../../../tests/fixtures/dxf";
import { loadSampleDocx, makePngBytes } from "../../../tests/fixtures/docx/factories";
import { flush, makePdf, renderViewer } from "../../test/renderViewer";
import { sampleDocumentInfo } from "../../test/versioning";
import type { DocumentInfo, NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const INFO = "Document information";

const FILES: Record<string, () => Promise<NonNullable<NinoxDocumentViewerProps["file"]>>> = {
  pdf: async () => ({ bytes: await makePdf(), name: "Report.pdf" }),
  image: async () => ({ bytes: makePngBytes(), name: "Scan.png" }),
  docx: async () => ({ bytes: loadSampleDocx(), name: "Letter.docx" }),
  dxf: async () => ({ bytes: new TextEncoder().encode(buildDxf()), name: "Plan.dxf" }),
  text: async () => ({ bytes: new TextEncoder().encode("plain notes\n"), name: "Notes.txt" }),
};

async function open(kind: keyof typeof FILES, props: Partial<NinoxDocumentViewerProps> = {}) {
  const viewer = await renderViewer({ file: await FILES[kind](), ...props });
  await flush(50);
  return viewer;
}

async function openPopover(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole("button", { name: INFO }));
  return screen.findByRole("dialog", { name: INFO });
}

describe("NinoxDocumentViewer document information (V16)", { timeout: 30000 }, () => {
  it.each(Object.keys(FILES))(
    "shows the info button when documentInfo is given (%s)",
    async (kind) => {
      await open(kind, { documentInfo: async () => sampleDocumentInfo() });

      expect(screen.getByRole("button", { name: INFO })).toBeInTheDocument();
    },
  );

  // sign-record FI1: a PDF shows the button without documentInfo too (NinoxDocumentViewer.fileInfo.test.tsx).
  it.each(Object.keys(FILES).filter((kind) => kind !== "pdf"))(
    "shows no info button without documentInfo (%s)",
    async (kind) => {
      const viewer = await open(kind);

      // The document opened, so its head or format bar is shown.
      expect(viewer.store.getState().status).toBe("ready");
      expect(screen.queryByRole("button", { name: INFO })).not.toBeInTheDocument();
    },
  );

  it("asks the host for the information and shows name, type, size and version", async () => {
    const documentInfo = vi.fn(async () => sampleDocumentInfo());
    await open("pdf", { documentInfo });

    const popover = await openPopover();

    expect(documentInfo).toHaveBeenCalled();
    await waitFor(() => expect(popover).toHaveTextContent("Report.pdf"));
    expect(popover).toHaveTextContent("PDF");
    expect(popover).toHaveTextContent(/2(\.0)?\s?(KB|kB|KiB)/);
    expect(within(popover).getByText(/\b4\b/)).toBeInTheDocument();
  });

  it("shows who created, last modified and versioned the document", async () => {
    await open("pdf", { documentInfo: async () => sampleDocumentInfo() });

    const popover = await openPopover();

    await waitFor(() => expect(popover).toHaveTextContent("Ben Kurz"));
    expect(popover).toHaveTextContent("Anna Berg");
    expect(popover).toHaveTextContent("Clara Diaz");
    expect(popover).toHaveTextContent("2026");
  });

  it("shows 'Unknown' when the creator is not known", async () => {
    const info: DocumentInfo = sampleDocumentInfo({ createdBy: undefined, createdAt: undefined });
    await open("pdf", { documentInfo: async () => info });

    const popover = await openPopover();

    await waitFor(() => expect(popover).toHaveTextContent("Unknown"));
  });

  it("works in the Office format bar too", async () => {
    await open("docx", {
      documentInfo: async () => sampleDocumentInfo({ name: "Letter.docx", type: "DOCX" }),
    });

    const popover = await openPopover();

    await waitFor(() => expect(popover).toHaveTextContent("Letter.docx"));
  });
});
