import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  SIGNATURE_VALUE,
  SIGNED_PDF_PASSWORD,
  buildSignedPdf,
} from "../../../tests/fixtures/signedPdf";
import { readSignatureInfo } from "./signatureInfo";

describe("readSignatureInfo", () => {
  it("returns the metadata of a signed field on its page", async () => {
    const bytes = await buildSignedPdf();

    const [approval] = await readSignatureInfo(bytes);

    expect(approval).toEqual({
      fieldName: "approval",
      pageIndex: 0,
      signed: true,
      signerName: SIGNATURE_VALUE.name,
      date: SIGNATURE_VALUE.dateIso,
      reason: SIGNATURE_VALUE.reason,
      location: SIGNATURE_VALUE.location,
      subFilter: SIGNATURE_VALUE.subFilter,
    });
  });

  it("lists only signature fields, in field order", async () => {
    const bytes = await buildSignedPdf();

    const fields = await readSignatureInfo(bytes);

    expect(fields.map((field) => field.fieldName)).toEqual(["approval", "witness", "orphan"]);
  });

  it("reports an unsigned field on the page of its kid widget with empty metadata", async () => {
    const bytes = await buildSignedPdf();

    const fields = await readSignatureInfo(bytes);

    expect(fields.find((field) => field.fieldName === "witness")).toEqual({
      fieldName: "witness",
      pageIndex: 1,
      signed: false,
      signerName: "",
      date: null,
      reason: "",
      location: "",
      subFilter: "",
    });
  });

  it("uses -1 and empty strings for a signed field without page or text metadata", async () => {
    const bytes = await buildSignedPdf();

    const fields = await readSignatureInfo(bytes);

    expect(fields.find((field) => field.fieldName === "orphan")).toEqual({
      fieldName: "orphan",
      pageIndex: -1,
      signed: true,
      signerName: "",
      date: null,
      reason: "",
      location: "",
      subFilter: "",
    });
  });

  it("returns an empty list for a PDF without form fields", async () => {
    const document = await PDFDocument.create();
    document.addPage();
    const bytes = await document.save();

    const fields = await readSignatureInfo(bytes);

    expect(fields).toEqual([]);
  });

  it("decrypts an encrypted file with the right password", async () => {
    const bytes = await buildSignedPdf(SIGNED_PDF_PASSWORD);

    const [approval] = await readSignatureInfo(bytes, SIGNED_PDF_PASSWORD);

    expect(approval).toMatchObject({
      fieldName: "approval",
      signerName: SIGNATURE_VALUE.name,
      reason: SIGNATURE_VALUE.reason,
      date: SIGNATURE_VALUE.dateIso,
    });
  });

  it("rejects an encrypted file with a wrong password", async () => {
    const bytes = await buildSignedPdf(SIGNED_PDF_PASSWORD);

    const result = readSignatureInfo(bytes, "wrong-password");

    await expect(result).rejects.toThrow();
  });

  it("rejects bytes that are not a PDF", async () => {
    const bytes = new TextEncoder().encode("not a pdf");

    const result = readSignatureInfo(bytes);

    await expect(result).rejects.toThrow();
  });
});
