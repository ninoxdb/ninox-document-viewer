// @vitest-environment node
import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { openWithPdfjs } from "../../../tests/fixtures/export/pdfjs";
import type { PdfProtection } from "../model/types";
import { encryptionAlgorithmFor, protectDocument } from "./protect";

const PERMISSIONS: PdfProtection["permissions"] = {
  printing: "none",
  copying: false,
  modifying: false,
  annotating: false,
  fillingForms: false,
  contentAccessibility: true,
  documentAssembly: false,
};

async function protectedBytes(protection: PdfProtection, version: "1.4" | "1.6" | "2.0") {
  const doc = await PDFDocument.create();
  doc.addPage();
  protectDocument(doc, protection, version);
  return doc.save();
}

describe("encryptionAlgorithmFor", () => {
  it("picks RC4 up to 1.5, AES-128 for 1.6 and AES-256 above", () => {
    expect(encryptionAlgorithmFor("1.4")).toBe("RC4-128");
    expect(encryptionAlgorithmFor("1.5")).toBe("RC4-128");
    expect(encryptionAlgorithmFor("1.6")).toBe("AES-128");
    expect(encryptionAlgorithmFor("1.7")).toBe("AES-256");
    expect(encryptionAlgorithmFor("2.0")).toBe("AES-256");
  });
});

describe("protectDocument", () => {
  it("requires the user password to open the file", async () => {
    const bytes = await protectedBytes(
      { userPassword: "user-pw", ownerPassword: "owner-pw", permissions: PERMISSIONS },
      "1.6",
    );
    await expect(openWithPdfjs(bytes)).rejects.toThrow();
    expect((await openWithPdfjs(bytes, "user-pw")).numPages).toBe(1);
    expect((await openWithPdfjs(bytes, "owner-pw")).numPages).toBe(1);
  });

  it("writes the permissions", async () => {
    const bytes = await protectedBytes(
      {
        userPassword: "",
        ownerPassword: "owner-pw",
        permissions: { ...PERMISSIONS, printing: "highResolution", copying: true },
      },
      "2.0",
    );
    const doc = await openWithPdfjs(bytes);
    const permissions = await doc.getPermissions();
    expect(permissions).toContain(4); // print
    expect(permissions).toContain(16); // copy
    expect(permissions).not.toContain(8); // modify contents
  });

  it("replaces an empty owner password by a random one", async () => {
    const bytes = await protectedBytes(
      { userPassword: "", ownerPassword: "", permissions: PERMISSIONS },
      "1.4",
    );
    const doc = await openWithPdfjs(bytes);
    expect(await doc.getPermissions()).not.toContain(4);
    await expect(openWithPdfjs(bytes, "")).resolves.toBeDefined();
  });
});
