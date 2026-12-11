/**
 * Spec sign-record FI1-FI4 (file information) and SH5 (hash display in the version list):
 * - FI1: for a PDF the "Document information" button shows without host `documentInfo`; the
 *   dialog then shows name, type and size from the viewer plus the protection rows.
 * - FI2: row "Read-only": "Yes – no write access" (viewer `readOnly`), "Changes are saved
 *   separately – the PDF is protected or signed" (encrypted or signed PDF), otherwise "No".
 * - FI3: row "Printable": "Yes" / "No" from the PRINT flag (4) only, for every PDF; it replaces the
 *   Printing line of the permission list.
 * - FI4: row "SHA-256" with the first 12 hex characters and a copy button for the full hash when
 *   the host supplies it through `documentInfo` (assumed field `sha256`); no row without it.
 * - SH5: a version entry with a hash (assumed `VersionEntry.sha256`) shows the first 12 hex
 *   characters with a copy button; nothing without a hash.
 */
import { PDFDocument } from "@cantoo/pdf-lib";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildOwnerEncryptedPdf } from "../../../tests/fixtures/dataSafetyPdfs";
import { makePngBytes } from "../../../tests/fixtures/docx/factories";
import { buildSignedPdf } from "../../../tests/fixtures/signedPdf";
import { protectDocument } from "../../lib/export/protect";
import type { PdfPermissions } from "../../lib/model/types";
import { flush, makePdf, renderViewer } from "../../test/renderViewer";
import {
  T0,
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  sampleDocumentInfo,
  setViewerWidth,
  versionItem,
} from "../../test/versioning";
import type { DocumentInfo, NinoxDocumentViewerProps, VersionEntry } from "./NinoxDocumentViewer";

installViewerWidth();

const INFO = "Document information";
const HASH = "0123456789abcdef".repeat(4);
const SHORT = HASH.slice(0, 12);

const ALLOW_ALL: PdfPermissions = {
  printing: "highResolution",
  copying: true,
  modifying: true,
  annotating: true,
  fillingForms: true,
  contentAccessibility: true,
  documentAssembly: true,
};

async function protectedPdf(permissions: Partial<PdfPermissions>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  protectDocument(
    doc,
    {
      userPassword: "",
      ownerPassword: "owner-fixture",
      permissions: { ...ALLOW_ALL, ...permissions },
    },
    "1.7",
  );
  return doc.save();
}

let writeText: ReturnType<typeof vi.fn>;
beforeEach(() => {
  writeText = vi.fn(async (_text: string) => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});
afterEach(() => {
  delete (navigator as { clipboard?: unknown }).clipboard;
});

async function open(
  bytes: Uint8Array,
  props: Partial<NinoxDocumentViewerProps> = {},
  name = "Report.pdf",
) {
  const viewer = await renderViewer({ file: { bytes, name }, ...props });
  await flush(100);
  return viewer;
}

async function openInfo(): Promise<HTMLElement> {
  const button = screen.queryByRole("button", { name: INFO });
  expect(button, "Document information button").not.toBeNull();
  fireEvent.click(button!);
  return screen.findByRole("dialog", { name: INFO });
}

/** Value of a row: the `<dd>` after its `<dt>`, or the rest of the row's text. */
function rowValue(popover: HTMLElement, label: string): string | null {
  const dt = [...popover.querySelectorAll("dt")].find((el) => el.textContent?.trim() === label);
  if (dt) return dt.nextElementSibling?.textContent?.trim() ?? null;
  const cell = [...popover.querySelectorAll<HTMLElement>("*")].find(
    (el) => el.childElementCount === 0 && el.textContent?.trim() === label,
  );
  return cell?.parentElement?.textContent?.replace(label, "").trim() ?? null;
}

/** The element holding a row's value, to look for its copy button. */
function rowElement(popover: HTMLElement, label: string): HTMLElement | null {
  const dt = [...popover.querySelectorAll("dt")].find((el) => el.textContent?.trim() === label);
  if (dt) return dt.nextElementSibling as HTMLElement | null;
  const cell = [...popover.querySelectorAll<HTMLElement>("*")].find(
    (el) => el.childElementCount === 0 && el.textContent?.trim() === label,
  );
  return cell?.parentElement ?? null;
}

/** Host facts, so the FI2-FI4 rows are checked independently of FI1. */
const host = { documentInfo: async () => sampleDocumentInfo() };

const copyButton = (el: HTMLElement) =>
  within(el)
    .queryAllByRole("button")
    .find((b) => /copy/i.test(`${b.getAttribute("aria-label") ?? ""} ${b.textContent ?? ""}`));

describe("file information (FI1-FI4)", { timeout: 30000 }, () => {
  it("FI1: shows the info button for a PDF without host documentInfo", async () => {
    await open(await makePdf());

    expect(screen.getByRole("button", { name: INFO })).toBeInTheDocument();
  });

  it("FI1: shows name, type and size from the viewer plus the protection rows", async () => {
    await open(await makePdf(), {}, "Contract.pdf");

    const popover = await openInfo();

    await waitFor(() => expect(popover).toHaveTextContent("Contract.pdf"));
    expect(popover).toHaveTextContent("PDF");
    expect(popover).toHaveTextContent(/\d+(\.\d+)?\s?(B|bytes|KB|kB|KiB)/);
    await waitFor(() => expect(rowValue(popover, "Encrypted")).toBe("No"));
  });

  it("FI1 guard: an image without documentInfo still has no info button", async () => {
    await open(makePngBytes(), {}, "Scan.png");

    expect(screen.queryByRole("button", { name: INFO })).toBeNull();
  });

  it("FI2: Read-only 'No' for a writable plain PDF", async () => {
    await open(await makePdf(), host);

    const popover = await openInfo();

    await waitFor(() => expect(rowValue(popover, "Read-only")).toBe("No"));
  });

  it("FI2: Read-only 'Yes – no write access' when the viewer is read-only", async () => {
    await open(await makePdf(), { ...host, readOnly: true });

    const popover = await openInfo();

    await waitFor(() => expect(rowValue(popover, "Read-only")).toBe("Yes – no write access"));
  });

  it.each([
    ["protected", () => buildOwnerEncryptedPdf()],
    ["signed", () => buildSignedPdf()],
  ])("FI2: Read-only says changes are saved separately for a %s PDF", async (_label, build) => {
    await open(await build(), host);

    const popover = await openInfo();

    await waitFor(() =>
      expect(rowValue(popover, "Read-only")).toBe(
        "Changes are saved separately – the PDF is protected or signed",
      ),
    );
  });

  it.each([
    ["an unprotected PDF", () => makePdf(), "Yes"],
    ["a PDF that allows printing", () => protectedPdf({}), "Yes"],
    [
      "a PDF that allows only low-resolution printing",
      () => protectedPdf({ printing: "lowResolution" }),
      "Yes",
    ],
    ["a PDF that does not allow printing", () => protectedPdf({ printing: "none" }), "No"],
  ])("FI3: Printable for %s", async (_label, build, expected) => {
    await open(await build(), host);

    const popover = await openInfo();

    await waitFor(() => expect(rowValue(popover, "Printable")).toBe(expected));
  });

  it("FI3: the permission list has no Printing line any more", async () => {
    await open(await protectedPdf({ printing: "none" }), host);

    const popover = await openInfo();

    await waitFor(() => expect(popover).toHaveTextContent("Permissions"));
    expect(popover).not.toHaveTextContent("Printing");
  });

  it("FI4: shows the host's SHA-256 short form with a copy button for the full hash", async () => {
    const documentInfo = async () => ({ ...sampleDocumentInfo(), sha256: HASH }) as DocumentInfo;
    await open(await makePdf(), { documentInfo });

    const popover = await openInfo();

    await waitFor(() => expect(rowValue(popover, "SHA-256")).toContain(SHORT));
    expect(popover).not.toHaveTextContent(HASH);
    const copy = copyButton(rowElement(popover, "SHA-256")!);
    expect(copy, "copy button").toBeDefined();
    fireEvent.click(copy!);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(HASH));
  });

  it("FI4: shows no SHA-256 row without a hash from the host", async () => {
    await open(await makePdf(), { documentInfo: async () => sampleDocumentInfo() });

    const popover = await openInfo();

    await waitFor(() => expect(popover).toHaveTextContent("Report.pdf"));
    expect(popover).not.toHaveTextContent("SHA-256");
  });
});

describe("hash in the version list (SH5)", { timeout: 30000 }, () => {
  beforeEach(async () => {
    await setViewerWidth(1280);
  });

  function entries(): VersionEntry[] {
    return [
      { n: 3, current: true, byName: "Anna Berg", at: T0 + 2000, sha256: HASH } as VersionEntry,
      {
        n: 2,
        current: false,
        byName: "Anna Berg",
        at: T0 + 1000,
        sha256: HASH.replace(/0/g, "f"),
      } as VersionEntry,
      { n: 1, current: false, byName: "Anna Berg", at: T0 },
    ];
  }

  async function row(n: number) {
    await renderViewer({
      file: { bytes: await makePdf(2), name: "Report.pdf" },
      versioning: fakeVersioningHost({ entries: entries() }),
    });
    await flush();
    const panel = await openVersionsTab();
    return waitFor(() => versionItem(panel, n));
  }

  it("shows the first 12 hex characters of the hash with a copy button for the full hash", async () => {
    const item = await row(3);

    expect(item).toHaveTextContent(SHORT);
    expect(item).not.toHaveTextContent(HASH);
    const copy = copyButton(item);
    expect(copy, "copy button").toBeDefined();
    fireEvent.click(copy!);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(HASH));
  });

  it("shows the hash of an archived version", async () => {
    const item = await row(2);

    expect(item).toHaveTextContent(HASH.replace(/0/g, "f").slice(0, 12));
  });

  it("shows nothing for a version without a hash", async () => {
    const item = await row(1);

    expect(item.textContent).not.toMatch(/[0-9a-f]{12}/);
    expect(copyButton(item)).toBeUndefined();
  });
});
