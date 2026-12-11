/**
 * Spec LC12 (live-check batch 1): for PDFs the Document information dialog appends rows the
 * viewer supplies (not the host): "Encrypted" with "No", "Yes – opened with a password" or
 * "Yes – opens without a password", and for encrypted files "Permissions" with one line per
 * pdf.js permission flag, each allowed / not allowed, the state exposed as text. Display only.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOwnerEncryptedPdf } from "../../../tests/fixtures/dataSafetyPdfs";
import { flush, makePdf, openDialog, renderViewer } from "../../test/renderViewer";
import { sampleDocumentInfo } from "../../test/versioning";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

/** When set, pdf.js reports these permissions for the opened file (pdf.js `PermissionFlag`). */
const permissions = vi.hoisted(() => ({ value: undefined as number[] | null | undefined }));
vi.mock("../../lib/pdf/pdfjs.browser", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/pdf/pdfjs.browser")>();
  return {
    ...actual,
    openPdf: async (...args: Parameters<typeof actual.openPdf>) => {
      const doc = await actual.openPdf(...args);
      if (permissions.value !== undefined) {
        const value = permissions.value;
        doc.getPermissions = () => Promise.resolve(value as never);
      }
      return doc;
    },
  };
});

/** pdf.js `PermissionFlag` values. */
const FLAG = {
  PRINT: 4,
  MODIFY_CONTENTS: 8,
  COPY: 16,
  MODIFY_ANNOTATIONS: 32,
  FILL_INTERACTIVE_FORMS: 256,
  COPY_FOR_ACCESSIBILITY: 512,
  ASSEMBLE: 1024,
  PRINT_HIGH_QUALITY: 2048,
} as const;

/**
 * Permission lines (spec LC12) and their flags. sign-record FI3 replaced the Printing line by the
 * "Printable" row (NinoxDocumentViewer.fileInfo.test.tsx).
 */
const LINES: Array<[string, number]> = [
  ["Copying text or graphics", FLAG.COPY],
  ["Changing the document", FLAG.MODIFY_CONTENTS],
  ["Inserting, rotating or deleting pages", FLAG.ASSEMBLE],
  ["Adding annotations or signatures", FLAG.MODIFY_ANNOTATIONS],
  ["Filling in form fields", FLAG.FILL_INTERACTIVE_FORMS],
  ["Text extraction for accessibility", FLAG.COPY_FOR_ACCESSIBILITY],
];
const LABELS = LINES.map(([label]) => label);

const INFO = "Document information";
const ENCRYPTED_PDF = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, "../../../tests/fixtures/documents/encrypted.pdf")),
);
/** Fixture-only password of `tests/fixtures/documents/encrypted.pdf`. */
const ENCRYPTED_FIXTURE_PASSWORD = "test";

const documentInfo: NinoxDocumentViewerProps["documentInfo"] = async () => sampleDocumentInfo();

afterEach(() => {
  permissions.value = undefined;
});

async function openPdf(bytes: Uint8Array, name = "doc.pdf") {
  const viewer = await renderViewer({ file: { bytes, name }, documentInfo });
  await flush(100);
  return viewer;
}

async function openWithPassword() {
  const viewer = await renderViewer({
    file: { bytes: ENCRYPTED_PDF, name: "secret.pdf" },
    documentInfo,
  });
  await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
  const input = openDialog().querySelector<HTMLInputElement>("input[type=password]")!;
  fireEvent.change(input, { target: { value: ENCRYPTED_FIXTURE_PASSWORD } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), { timeout: 8000 });
  await flush(100);
  return viewer;
}

async function openInfo(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole("button", { name: INFO }));
  const popover = await screen.findByRole("dialog", { name: INFO });
  // The host facts load first; the viewer rows come with or after them.
  await waitFor(() => expect(popover).toHaveTextContent("Report.pdf"));
  return popover;
}

/** The deepest element whose text contains `label`. */
function deepest(root: HTMLElement, label: string): HTMLElement | null {
  let found: HTMLElement | null = null;
  for (const el of root.querySelectorAll<HTMLElement>("*")) {
    if (el.textContent?.includes(label)) found = el;
  }
  return found;
}

/** Text and accessible labels of an element and its descendants (icons expose their state). */
function accessibleText(el: HTMLElement): string {
  const labels = [el, ...el.querySelectorAll<HTMLElement>("*")].flatMap((node) =>
    ["aria-label", "title", "alt"].map((a) => node.getAttribute(a) ?? ""),
  );
  return [el.textContent ?? "", ...labels].join(" ");
}

/** The line of one permission: the largest ancestor that names no other permission. */
function permissionLine(popover: HTMLElement, label: string): HTMLElement | null {
  let line = deepest(popover, label);
  if (!line) return null;
  const others = LABELS.filter((l) => l !== label && !l.includes(label) && !label.includes(l));
  while (
    line.parentElement &&
    line.parentElement !== popover &&
    !others.some((other) => line!.parentElement!.textContent?.includes(other))
  ) {
    line = line.parentElement;
  }
  return line;
}

function permissionState(popover: HTMLElement, label: string): "allowed" | "not allowed" | null {
  const line = permissionLine(popover, label);
  if (!line) return null;
  let text = accessibleText(line);
  // A flat <dt>/<dd> list has no wrapper per line: the state then sits in the next sibling.
  if (!/allowed/i.test(text) && line.nextElementSibling instanceof HTMLElement) {
    text += " " + accessibleText(line.nextElementSibling);
  }
  if (/not allowed/i.test(text)) return "not allowed";
  return /\ballowed\b/i.test(text) ? "allowed" : null;
}

/** Value of the "Encrypted" row (the `<dd>` next to its `<dt>`, or the rest of its line). */
function encryptedValue(popover: HTMLElement): string | null {
  const dt = [...popover.querySelectorAll("dt")].find(
    (el) => el.textContent?.trim() === "Encrypted",
  );
  if (dt) return dt.nextElementSibling?.textContent?.trim() ?? null;
  const line = deepest(popover, "Encrypted");
  return line?.parentElement?.textContent?.replace("Encrypted", "").trim() ?? null;
}

describe("NinoxDocumentViewer document information: protection (LC12)", { timeout: 30000 }, () => {
  it("shows Encrypted 'No' and no permissions for an unencrypted PDF", async () => {
    await openPdf(await makePdf());

    const popover = await openInfo();

    await waitFor(() => expect(encryptedValue(popover)).toBe("No"));
    expect(popover).not.toHaveTextContent("Permissions");
    expect(popover).not.toHaveTextContent("Printing");
  });

  it("shows 'Yes – opened with a password' and every permission line for a user-password PDF", async () => {
    await openWithPassword();

    const popover = await openInfo();

    await waitFor(() => expect(encryptedValue(popover)).toBe("Yes – opened with a password"));
    expect(popover).toHaveTextContent("Permissions");
    // encrypted.pdf grants everything.
    for (const label of LABELS) expect(permissionState(popover, label), label).toBe("allowed");
  });

  it("shows 'Yes – opens without a password' for an owner-password-only PDF", async () => {
    await openPdf(await buildOwnerEncryptedPdf(), "owner-only.pdf");

    const popover = await openInfo();

    await waitFor(() => expect(encryptedValue(popover)).toBe("Yes – opens without a password"));
    expect(popover).toHaveTextContent("Permissions");
  });

  it.each(LINES)(
    "maps '%s' to its pdf.js flag (allowed only when the flag is set)",
    async (label, flag) => {
      permissions.value = [flag];
      await openPdf(await buildOwnerEncryptedPdf(), "owner-only.pdf");

      const popover = await openInfo();

      await waitFor(() => expect(permissionState(popover, label)).toBe("allowed"));
      for (const other of LABELS.filter((l) => l !== label)) {
        expect(permissionState(popover, other), other).toBe("not allowed");
      }
    },
  );

  it("shows every line as not allowed when pdf.js allows nothing", async () => {
    permissions.value = [];
    await openPdf(await buildOwnerEncryptedPdf(), "owner-only.pdf");

    const popover = await openInfo();

    await waitFor(() =>
      expect(permissionState(popover, "Copying text or graphics")).toBe("not allowed"),
    );
    for (const label of LABELS) expect(permissionState(popover, label), label).toBe("not allowed");
  });

  it("adds no protection rows for an image", async () => {
    const { makePngBytes } = await import("../../../tests/fixtures/docx/factories");
    const viewer = await renderViewer({
      file: { bytes: makePngBytes(), name: "scan.png" },
      documentInfo,
    });
    await flush(100);
    expect(viewer.store.getState().mode).toBe("image");

    const popover = await openInfo();

    expect(popover).not.toHaveTextContent("Encrypted");
    expect(popover).not.toHaveTextContent("Permissions");
  });
});
