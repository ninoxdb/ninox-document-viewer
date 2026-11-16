import type { EncryptionAlgorithm, PDFDocument } from "@cantoo/pdf-lib";
import type { PdfProtection, PdfVersion, SourceFile } from "../model/types";

/**
 * Picks the strongest cipher a PDF version supports: RC4 128-bit up to PDF 1.5, AES-128 for
 * PDF 1.6, AES-256 from PDF 1.7 on.
 *
 * @param version - Target PDF version (PDF/A versions never reach this, they cannot be encrypted).
 * @returns pdf-lib algorithm name.
 */
export function encryptionAlgorithmFor(version: PdfVersion): EncryptionAlgorithm {
  switch (version) {
    case "1.4":
    case "1.5":
      return "RC4-128";
    case "1.6":
      return "AES-128";
    default:
      return "AES-256";
  }
}

/**
 * Generates an owner password nobody knows. Without one, anyone could open the file with the
 * empty owner password and lift the restrictions the user chose.
 */
function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Encrypts the document with passwords and permissions.
 *
 * @param doc - Output document, right before saving.
 * @param protection - Passwords and permissions. An empty owner password is replaced by a random
 *   one so the permissions cannot be bypassed.
 * @param version - Target PDF version, decides the cipher.
 */
export function protectDocument(
  doc: PDFDocument,
  protection: PdfProtection,
  version: PdfVersion,
): void {
  const algorithm = encryptionAlgorithmFor(version);
  const { permissions } = protection;
  doc.encrypt({
    userPassword: protection.userPassword,
    ownerPassword: protection.ownerPassword === "" ? randomPassword() : protection.ownerPassword,
    algorithm,
    allowWeakCryptography: algorithm === "RC4-128",
    permissions: {
      printing: permissions.printing === "none" ? false : permissions.printing,
      copying: permissions.copying,
      modifying: permissions.modifying,
      annotating: permissions.annotating,
      fillingForms: permissions.fillingForms,
      contentAccessibility: permissions.contentAccessibility,
      documentAssembly: permissions.documentAssembly,
    },
  });
}

/**
 * The protection of an encrypted source, to re-apply when it is exported (sign-record PR4): its
 * pdf.js permission flags exactly (low-resolution-only printing stays so), the password it was
 * opened with and a random owner password.
 *
 * @param source - Encrypted PDF source.
 * @returns Protection for `buildPdf`.
 */
export function sourceProtection(
  source: Pick<SourceFile, "password" | "permissions">,
): PdfProtection {
  // pdf.js reports null when the file restricts nothing.
  const allowed = (flag: number) => !source.permissions || source.permissions.includes(flag);
  return {
    userPassword: source.password ?? "",
    ownerPassword: "",
    permissions: {
      printing: !allowed(4) ? "none" : !allowed(2048) ? "lowResolution" : "highResolution",
      copying: allowed(16),
      modifying: allowed(8),
      annotating: allowed(32),
      fillingForms: allowed(256),
      contentAccessibility: allowed(512),
      documentAssembly: allowed(1024),
    },
  };
}
