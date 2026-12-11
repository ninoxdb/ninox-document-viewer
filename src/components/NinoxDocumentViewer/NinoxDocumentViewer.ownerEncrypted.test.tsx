/**
 * spec-hardening D-3: a PDF encrypted with an owner password only opens without a prompt, with its
 * annotations, their extras (`/NM`, `/Subj`) and its signature info; it counts as encrypted, so
 * annotations are not embedded (no rewrite would keep the encryption) and structural save is off.
 */
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildOwnerEncryptedPdf, SQUARE_NM } from "../../../tests/fixtures/dataSafetyPdfs";
import { flush, renderViewer } from "../../test/renderViewer";

/** When set, pdf.js fails to report the permissions of the opened file. */
const permissionsFail = vi.hoisted(() => ({ on: false }));
vi.mock("../../lib/pdf/pdfjs.browser", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/pdf/pdfjs.browser")>();
  return {
    ...actual,
    openPdf: async (...args: Parameters<typeof actual.openPdf>) => {
      const doc = await actual.openPdf(...args);
      if (permissionsFail.on) doc.getPermissions = () => Promise.reject(new Error("pdf.js"));
      return doc;
    },
  };
});

/** Tooltip of a disabled structural control in an encrypted PDF (wording chosen with the tests). */
const ENCRYPTED_REASON = "Page changes cannot be saved for encrypted PDFs.";

const open = async (signed = false, structuralSave = false) => {
  const viewer = await renderViewer({
    file: { bytes: await buildOwnerEncryptedPdf({ signed }), name: "owner-only.pdf" },
    // Declared loosely so the test runs before the prop exists on the type.
    ...({ structuralSave } as object),
  });
  await flush(100);
  return viewer;
};

describe("NinoxDocumentViewer with an owner-password-only PDF (D-3)", { timeout: 30000 }, () => {
  it("opens without a password prompt", async () => {
    const viewer = await open();

    expect(viewer.store.getState().password).toBeNull();
    expect(viewer.store.getState().status).toBe("ready");
    expect(viewer.doc()?.pages).toHaveLength(2);
  });

  it("imports the annotation with its /NM id and /Subj", async () => {
    const viewer = await open();

    const square = viewer.doc()?.annotations.find((a) => a.type === "square");
    expect(square?.id).toBe(SQUARE_NM);
    expect(square?.subject).toBe("Fixture subject");
  });

  it("reads the signature info", async () => {
    const viewer = await open(true);

    await waitFor(() =>
      expect(viewer.store.getState().signatureFields).toEqual([
        expect.objectContaining({ fieldName: "approval", signed: true }),
      ]),
    );
  });

  it("is not embeddable although its annotation ids are stable (encryption would be lost)", async () => {
    const viewer = await open();

    expect(viewer.doc()?.annotations.map((a) => a.id)).toEqual([SQUARE_NM]);
    expect(await viewer.handle.canEmbedAnnotations()).toBe(false);
  });

  it("still counts as encrypted when pdf.js cannot report the permissions", async () => {
    permissionsFail.on = true;
    try {
      const viewer = await open();
      expect(await viewer.handle.canEmbedAnnotations()).toBe(false);
    } finally {
      permissionsFail.on = false;
    }
  });

  it("shows the structural controls disabled with the encryption tooltip", async () => {
    await open(false, true);

    const button = await screen.findByRole("button", { name: "Delete page" });
    expect(button).toBeDisabled();
    expect(tooltipOf(button)).toBe(ENCRYPTED_REASON);
  });
});

/** The tooltip shown for a control: its own `data-tooltip` or that of a wrapper. */
function tooltipOf(element: HTMLElement): string | null {
  return element.closest("[data-tooltip]")?.getAttribute("data-tooltip") ?? null;
}
