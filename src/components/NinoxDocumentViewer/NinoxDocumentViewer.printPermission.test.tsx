/**
 * Spec sign-record PR1-PR4: the viewer respects a PDF's "no printing" permission (pdf.js flag
 * PRINT = 4; PRINT_HIGH_QUALITY = 2048 is ignored, D17).
 * - PR1: Print icon (title bar) and menu item stay visible but disabled with the tooltip
 *   "Printing is not allowed in this document"; Ctrl+P shows that text as a toast; the print
 *   itself (`controller.print`) refuses too.
 * - PR2: the viewer root gets `data-print-denied`; `@media print` hides the pages and shows the text.
 * - PR3: a PDF that allows only low-resolution printing counts as printable.
 * - PR4: PDF export / Save as of an encrypted PDF re-applies the source protection (equal
 *   permission flags, including low-resolution-only); the dialog's protection fields are disabled
 *   with "The document's protection is kept"; PDF/A and PDF 1.4 are disabled; PNG and JPEG are
 *   disabled while printing is denied.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { protectDocument } from "../../lib/export/protect";
import { openPdf } from "../../lib/pdf/pdfjs.browser";
import type { PdfPermissions } from "../../lib/model/types";
import {
  fakePlatform,
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";

const DENIED = "Printing is not allowed in this document";
const KEPT = "The document's protection is kept";
const OWNER = "owner-fixture-password";

const BIT = {
  PRINT: 4,
  MODIFY: 8,
  COPY: 16,
  ANNOTATE: 32,
  FILL: 256,
  ACCESSIBILITY: 512,
  ASSEMBLE: 1024,
  PRINT_HIGH: 2048,
} as const;
const ALL_BITS = Object.values(BIT);

const ALLOW_ALL: PdfPermissions = {
  printing: "highResolution",
  copying: true,
  modifying: true,
  annotating: true,
  fillingForms: true,
  contentAccessibility: true,
  documentAssembly: true,
};

/** An owner-password-only PDF (opens without a password) with these permissions. */
async function protectedPdf(permissions: Partial<PdfPermissions>): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]);
  protectDocument(
    doc,
    { userPassword: "", ownerPassword: OWNER, permissions: { ...ALLOW_ALL, ...permissions } },
    "1.7",
  );
  return doc.save();
}

/** The permission flags pdf.js reports when re-opening `bytes` (null = unrestricted). */
async function permissionsOf(bytes: Uint8Array): Promise<number[] | null> {
  const doc = await openPdf(bytes);
  try {
    const flags = await doc.getPermissions();
    const list = flags ? [...(flags as Iterable<number>)] : null;
    return list ? ALL_BITS.filter((bit) => list.includes(bit)) : null;
  } finally {
    await doc.cleanup?.();
  }
}

let windowPrint: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  windowPrint = vi.spyOn(window, "print").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

async function open(bytes: Uint8Array, props: { titleBar?: boolean } = {}) {
  const platform = fakePlatform();
  const viewer = await renderViewer({ file: { bytes, name: "doc.pdf" }, platform, ...props });
  await flush(100);
  return viewer;
}

const noPrinting = () => protectedPdf({ printing: "none" });

const isDisabled = (el: HTMLElement) =>
  (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";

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

function printMenuItem(): HTMLElement | undefined {
  openMainMenu();
  return screen.queryAllByRole("menuitem").find((el) => el.textContent?.trim() === "Print");
}

const printIcon = () =>
  document.querySelector<HTMLElement>(".ndv-titlebar button[aria-label='Print']") ??
  screen.queryAllByRole("button", { name: "Print" })[0] ??
  null;

const root = () => document.querySelector<HTMLElement>(".ndv")!;

describe("print permission (PR1-PR3)", { timeout: 30000 }, () => {
  it("PR1: shows the Print icon disabled with the reason instead of hiding it", async () => {
    await open(await noPrinting(), { titleBar: true });

    const icon = printIcon();
    expect(icon, "Print icon").not.toBeNull();
    expect(isDisabled(icon!)).toBe(true);
    expect(reasonOf(icon!)).toBe(DENIED);
  });

  it("PR1: shows the Print menu item disabled with the reason", async () => {
    await open(await noPrinting());

    const item = printMenuItem();
    expect(item, "Print menu item").toBeDefined();
    expect(isDisabled(item!)).toBe(true);
    expect(reasonOf(item!)).toBe(DENIED);
  });

  it("PR1: Ctrl+P shows the reason as a toast and prints nothing", async () => {
    const viewer = await open(await noPrinting());

    press("p", { ctrlKey: true });
    await flush(100);

    // The print-only notice (PR2) carries the same text, so look inside the toast area.
    await waitFor(() =>
      expect(document.querySelector(".ndv-toasts")?.textContent).toContain(DENIED),
    );
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(viewer.platform.print).not.toHaveBeenCalled();
    expect(windowPrint).not.toHaveBeenCalled();
  });

  it("PR1: the print itself refuses even when the print dialog is reached", async () => {
    const viewer = await open(await noPrinting());
    act(() => viewer.store.getState().openDialog("print"));
    await flush();
    const dialog = document.querySelector<HTMLElement>("dialog[open]");
    if (dialog) {
      const buttons = [...dialog.querySelectorAll("button")].filter(
        (b) => b.textContent?.trim() === "Print",
      );
      if (buttons.length > 0) fireEvent.click(buttons[buttons.length - 1]);
    }
    await flush(300);

    expect(viewer.platform.print).not.toHaveBeenCalled();
    expect(windowPrint).not.toHaveBeenCalled();
  });

  it("PR1 guard: a PDF that allows printing keeps Print enabled", async () => {
    await open(await protectedPdf({}), { titleBar: true });

    const icon = printIcon();
    expect(icon).not.toBeNull();
    expect(isDisabled(icon!)).toBe(false);
    expect(root()).not.toHaveAttribute("data-print-denied");
  });

  it("PR2: marks the viewer root with data-print-denied and renders the text for print", async () => {
    await open(await noPrinting());

    expect(root()).toHaveAttribute("data-print-denied");
    // The print-only text is in the document (not only in a tooltip).
    const holders = [...root().querySelectorAll<HTMLElement>("*")].filter(
      (el) => el.childElementCount === 0 && el.textContent?.trim() === DENIED,
    );
    expect(holders.length).toBeGreaterThan(0);
  });

  it("PR2: @media print hides the pages for data-print-denied", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../styles/viewer.css"), "utf8");

    const printBlocks = [...css.matchAll(/@media print\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]);
    expect(printBlocks.some((block) => block.includes("data-print-denied"))).toBe(true);
  });

  it("PR3: a PDF that allows only low-resolution printing is printable", async () => {
    await open(await protectedPdf({ printing: "lowResolution" }), { titleBar: true });

    const icon = printIcon();
    expect(icon).not.toBeNull();
    expect(isDisabled(icon!)).toBe(false);
    expect(root()).not.toHaveAttribute("data-print-denied");
  });
});

// ------------------------------------------------------------------ PR4 export

async function exportPdf(viewer: RenderedViewer): Promise<Uint8Array> {
  act(() => viewer.store.getState().openDialog("export"));
  const dialog = openDialog();
  fireEvent.click(dialog.querySelector<HTMLButtonElement>(".ndv-button-primary")!);
  await waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalled(), { timeout: 15000 });
  return viewer.platform.saveFile.mock.calls[0][0] as Uint8Array;
}

function exportDialog(viewer: RenderedViewer): HTMLElement {
  act(() => viewer.store.getState().openDialog("export"));
  return openDialog();
}

describe("export of a protected PDF (PR4)", { timeout: 30000 }, () => {
  it.each([
    ["printing denied", { printing: "none", copying: false } as Partial<PdfPermissions>],
    [
      "low-resolution printing only",
      { printing: "lowResolution", modifying: false } as Partial<PdfPermissions>,
    ],
    [
      "high-resolution printing",
      { annotating: false, documentAssembly: false } as Partial<PdfPermissions>,
    ],
  ])("keeps the source's permission flags (%s)", async (_label, permissions) => {
    const source = await protectedPdf(permissions);
    const viewer = await open(source);

    const out = await exportPdf(viewer);

    const expected = await permissionsOf(source);
    expect(expected).not.toBeNull();
    expect(await permissionsOf(out)).toEqual(expected);
  });

  it("writes lowResolution for a low-resolution-only source (flag 4 without 2048)", async () => {
    const viewer = await open(await protectedPdf({ printing: "lowResolution" }));

    const flags = await permissionsOf(await exportPdf(viewer));

    expect(flags).not.toBeNull();
    expect(flags).toContain(BIT.PRINT);
    expect(flags).not.toContain(BIT.PRINT_HIGH);
  });

  // Parity T3-01: the handle writes what the export dialog writes, a file that opens.
  it("handle.exportPdf keeps the source's protection, as the dialog does", async () => {
    const source = await protectedPdf({ printing: "none", copying: false });
    const viewer = await open(source);

    const dialogFlags = await permissionsOf(await exportPdf(viewer));
    const handleOut = await viewer.handle.exportPdf();
    const flattened = await viewer.handle.exportPdf({ annotations: "flatten" });

    for (const out of [handleOut, flattened]) {
      expect(await permissionsOf(out)).toEqual(dialogFlags);
      expect((await PDFDocument.load(out, { password: "" })).getPageCount()).toBe(1);
    }
    // R10-02: a different protection is refused, not silently replaced.
    await expect(
      viewer.handle.exportPdf({
        protection: {
          userPassword: "new-fixture-password",
          ownerPassword: "",
          permissions: ALLOW_ALL,
        },
      }),
    ).rejects.toMatchObject({ code: "PROTECTION_LOCKED" });
  });

  it("exports an unprotected PDF unprotected (guard)", async () => {
    const viewer = await open(await makePdf());

    expect(await permissionsOf(await exportPdf(viewer))).toBeNull();
  });

  it("disables the protection fields with 'The document's protection is kept'", async () => {
    const viewer = await open(await protectedPdf({}));

    const dialog = exportDialog(viewer);

    expect(dialog).toHaveTextContent(KEPT);
    const protect = within(dialog).getByRole("checkbox", { name: /protect/i });
    expect(protect).toBeDisabled();
  });

  it("disables PDF/A and PDF 1.4 for an encrypted source", async () => {
    const viewer = await open(await protectedPdf({}));

    const dialog = exportDialog(viewer);

    const options = [...dialog.querySelectorAll<HTMLOptionElement>("option")];
    const blocked = options.filter((o) => o.value.startsWith("PDF/A") || o.value === "1.4");
    expect(blocked.length).toBeGreaterThan(0);
    for (const option of blocked) expect(option.disabled, option.value).toBe(true);
    expect(options.find((o) => o.value === "1.7")?.disabled).toBe(false);
  });

  it("disables PNG and JPEG while printing is denied", async () => {
    const viewer = await open(await noPrinting());

    const dialog = exportDialog(viewer);

    expect(within(dialog).getByRole("radio", { name: "PNG" })).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: "JPEG" })).toBeDisabled();
    expect(within(dialog).getByRole("radio", { name: "PDF" })).toBeEnabled();
  });

  it("keeps PNG and JPEG for a protected PDF that allows printing (guard)", async () => {
    const viewer = await open(await protectedPdf({}));

    const dialog = exportDialog(viewer);

    expect(within(dialog).getByRole("radio", { name: "PNG" })).toBeEnabled();
  });
});
