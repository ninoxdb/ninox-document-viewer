// @vitest-environment node
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { keepingDefaultAppearance } from "./fieldAppearance";

describe("keepingDefaultAppearance", () => {
  async function textField(multiline: boolean, da: string | undefined) {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const field = doc.getForm().createTextField("t");
    if (multiline) field.enableMultiline();
    field.addToPage(page, { x: 0, y: 0, width: 100, height: 40 });
    if (da === undefined) field.acroField.dict.delete(PDFName.of("DA"));
    else field.acroField.setDefaultAppearance(da);
    return field;
  }

  it("restores /DA of the field and its widgets after the update", async () => {
    const field = await textField(false, "/Helv 0 Tf 0 g");
    const widget = field.acroField.getWidgets()[0];
    widget.setDefaultAppearance("/Helv 9 Tf");
    keepingDefaultAppearance(field, () => {
      field.acroField.setDefaultAppearance("/Other 30 Tf");
      widget.setDefaultAppearance("/Other 30 Tf");
    });
    expect(field.acroField.getDefaultAppearance()).toBe("/Helv 0 Tf 0 g");
    expect(widget.getDefaultAppearance()).toBe("/Helv 9 Tf");
  });

  it("removes /DA entries the update added", async () => {
    const field = await textField(false, undefined);
    keepingDefaultAppearance(field, () => field.acroField.setDefaultAppearance("/X 1 Tf"));
    expect(field.acroField.getDefaultAppearance()).toBeUndefined();
  });

  it("draws auto-sized multi-line fields at 12 pt", async () => {
    const field = await textField(true, "/Helv 0 Tf 0 g");
    let seen: string | undefined;
    keepingDefaultAppearance(field, () => (seen = field.acroField.getDefaultAppearance()));
    expect(seen).toBe("/Helv 12 Tf 0 g");
    expect(field.acroField.getDefaultAppearance()).toBe("/Helv 0 Tf 0 g");
  });

  it("keeps fixed sizes of multi-line fields", async () => {
    const field = await textField(true, "/Helv 9 Tf");
    let seen: string | undefined;
    keepingDefaultAppearance(field, () => (seen = field.acroField.getDefaultAppearance()));
    expect(seen).toBe("/Helv 9 Tf");
  });

  it("restores /DA when the update fails", async () => {
    const field = await textField(true, "/Helv 0 Tf");
    expect(() =>
      keepingDefaultAppearance(field, () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(field.acroField.getDefaultAppearance()).toBe("/Helv 0 Tf");
  });
});
