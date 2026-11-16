/**
 * Builds a synthetic two-page PDF with digital signature fields. The signature
 * values carry metadata only; there is no real cryptographic signature.
 */
import { PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";

/** Password used to encrypt the fixture; has no use outside the tests. */
export const SIGNED_PDF_PASSWORD = "fixture-only-password";

/** Signature metadata written into the signed field's `/V` dictionary. */
export const SIGNATURE_VALUE = {
  name: "Example Signer",
  date: "D:20260115093000+01'00'",
  dateIso: "2026-01-15T08:30:00.000Z",
  reason: "Approval of synthetic document",
  location: "Testtown",
  subFilter: "adbe.pkcs7.detached",
} as const;

/**
 * Two pages with these AcroForm fields, in order:
 * - `approval`: signed, field and widget merged, on page 0; `/Reason` is a hex string.
 * - `comment`: a text field, not a signature.
 * - `witness`: unsigned `/Sig` field whose widget is a kid on page 1.
 * - `orphan`: signed with an empty-ish `/V` (non-string `/Name`, no `/SubFilter`), not on any page.
 *
 * Page 0 also lists a direct (non-reference) annotation dictionary in `/Annots`.
 *
 * @param password - When set, the file is encrypted with this user password.
 * @returns The PDF bytes.
 */
export async function buildSignedPdf(password?: string): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const { context } = document;
  const first = document.addPage([600, 800]);
  const second = document.addPage([600, 800]);
  const form = document.getForm();

  const signedValue = context.obj({
    Type: "Sig",
    Filter: "Adobe.PPKLite",
    SubFilter: SIGNATURE_VALUE.subFilter,
    Name: PDFString.of(SIGNATURE_VALUE.name),
    M: PDFString.of(SIGNATURE_VALUE.date),
    Reason: PDFHexString.fromText(SIGNATURE_VALUE.reason),
    Location: PDFString.of(SIGNATURE_VALUE.location),
  });
  const approval = context.register(
    context.obj({
      Type: "Annot",
      Subtype: "Widget",
      FT: "Sig",
      T: PDFString.of("approval"),
      Rect: [50, 50, 250, 100],
      F: 4,
      P: first.ref,
      // Direct, not indirect: pdf-lib's writer leaves strings in uncompressed
      // `/Type /Sig` objects unencrypted while its parser decrypts them on load.
      V: signedValue,
    }),
  );
  first.node.addAnnot(approval);
  form.acroForm.addField(approval);

  const comment = form.createTextField("comment");
  comment.addToPage(first, { x: 50, y: 700, width: 200, height: 20 });

  const witnessDict = context.obj({ FT: "Sig", T: PDFString.of("witness") });
  const witness = context.register(witnessDict);
  const witnessWidget = context.register(
    context.obj({
      Type: "Annot",
      Subtype: "Widget",
      Rect: [50, 50, 250, 100],
      F: 4,
      P: second.ref,
      Parent: witness,
    }),
  );
  witnessDict.set(PDFName.of("Kids"), context.obj([witnessWidget]));
  second.node.addAnnot(witnessWidget);
  form.acroForm.addField(witness);

  const orphan = context.register(
    context.obj({
      FT: "Sig",
      T: PDFString.of("orphan"),
      Rect: [0, 0, 0, 0],
      V: context.obj({ Type: "Sig", Name: 42 }),
    }),
  );
  form.acroForm.addField(orphan);

  first.node.addAnnot(
    context.register(context.obj({ Type: "Annot", Subtype: "Square", Rect: [300, 300, 350, 350] })),
  );
  const annots = first.node.Annots();
  annots?.push(context.obj({ Type: "Annot", Subtype: "Circle", Rect: [400, 400, 450, 450] }));

  if (password !== undefined) {
    document.encrypt({ userPassword: password, ownerPassword: `${password}-owner` });
  }
  return document.save();
}
