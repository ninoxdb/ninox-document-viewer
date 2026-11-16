// @vitest-environment node
import { PDFDocument } from "@cantoo/pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import { buildFormPdf } from "../../../tests/fixtures/export/builders";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import type { FieldValue } from "../model/types";
import { FontRegistry } from "./fontRegistry";
import { applyFormValues } from "./formValues";
import type { ExportWarning } from "./types";

async function apply(values: Record<string, FieldValue>, prepare?: (doc: PDFDocument) => void) {
  const doc = await PDFDocument.load((await buildFormPdf()).bytes);
  doc.registerFontkit(fontkit);
  prepare?.(doc);
  const warnings: ExportWarning[] = [];
  const fonts = new FontRegistry(doc, nodeFontProvider(), (w) => warnings.push(w));
  const font = await fonts.get("Helvetica", false, false);
  applyFormValues(doc.getForm(), values, fonts, font, (w) => warnings.push(w));
  return { form: doc.getForm(), warnings };
}

describe("applyFormValues", () => {
  it("sets text, check box, radio, list and dropdown values", async () => {
    const { form, warnings } = await apply({
      name: "Ada",
      terms: true,
      plan: "basic",
      colors: ["green"],
      country: "AT",
    });
    expect(form.getTextField("name").getText()).toBe("Ada");
    expect(form.getCheckBox("terms").isChecked()).toBe(true);
    expect(form.getRadioGroup("plan").getSelected()).toBe("basic");
    expect(form.getOptionList("colors").getSelected()).toEqual(["green"]);
    expect(form.getDropdown("country").getSelected()).toEqual(["AT"]);
    expect(warnings).toEqual([]);
  });

  it("coerces values to what each field accepts", async () => {
    const { form } = await apply({
      name: ["a", "b"],
      terms: "Off",
      plan: "",
      colors: "red",
      country: "",
    });
    expect(form.getTextField("name").getText()).toBe("a, b");
    expect(form.getCheckBox("terms").isChecked()).toBe(false);
    expect(form.getRadioGroup("plan").getSelected()).toBeUndefined();
    expect(form.getOptionList("colors").getSelected()).toEqual(["red"]);
    expect(form.getDropdown("country").getSelected()).toEqual([]);
  });

  it("clears text for empty values and maps booleans", async () => {
    const { form } = await apply({ name: true, terms: ["x"] });
    expect(form.getTextField("name").getText()).toBe("Yes");
    expect(form.getCheckBox("terms").isChecked()).toBe(true);
    const cleared = await apply({ name: false, terms: [] });
    expect(cleared.form.getTextField("name").getText()).toBeUndefined();
    expect(cleared.form.getCheckBox("terms").isChecked()).toBe(false);
  });

  it("cuts text at the maximum length", async () => {
    const { form, warnings } = await apply({ name: "abcdef" }, (doc) =>
      doc.getForm().getTextField("name").setMaxLength(3),
    );
    expect(form.getTextField("name").getText()).toBe("abc");
    expect(warnings.map((w) => w.code)).toEqual(["FIELD_VALUE"]);
  });

  it("warns about options that do not exist", async () => {
    const { form, warnings } = await apply({
      plan: "gold",
      colors: ["red", "pink"],
      country: "FR",
    });
    expect(form.getOptionList("colors").getSelected()).toEqual(["red"]);
    expect(warnings.map((w) => w.code)).toEqual(["FIELD_VALUE", "FIELD_VALUE", "FIELD_VALUE"]);
  });

  it("keeps only the first option of single-select lists and clears empty selections", async () => {
    const single = await apply({ colors: ["red", "blue"] }, (doc) =>
      doc.getForm().getOptionList("colors").disableMultiselect(),
    );
    expect(single.form.getOptionList("colors").getSelected()).toEqual(["red"]);
    const none = await apply({ colors: [] });
    expect(none.form.getOptionList("colors").getSelected()).toEqual([]);
  });

  it("accepts free values for editable dropdowns", async () => {
    const { form } = await apply({ country: "FR" }, (doc) =>
      doc.getForm().getDropdown("country").enableEditing(),
    );
    expect(form.getDropdown("country").getSelected()).toEqual(["FR"]);
  });

  it("reports glyphs the field font cannot show", async () => {
    const { warnings } = await apply({ name: "中文", country: "日" }, (doc) =>
      doc.getForm().getDropdown("country").enableEditing(),
    );
    expect(warnings.map((w) => w.code)).toEqual(["FONT_MISSING_GLYPHS", "FONT_MISSING_GLYPHS"]);
  });

  it("turns field errors into warnings", async () => {
    const { warnings } = await apply({ name: "x" }, (doc) => {
      const field = doc.getForm().getTextField("name");
      field.setText = () => {
        throw new Error("broken");
      };
      field.getMaxLength = () => undefined;
      const original = doc.getForm().getFields;
      doc.getForm().getFields = () =>
        original.call(doc.getForm()).map((f) => (f.getName() === "name" ? field : f));
    });
    expect(warnings).toMatchObject([
      { code: "FIELD_VALUE", message: expect.stringContaining("broken") },
    ]);
  });

  it("ignores fields without a model value", async () => {
    const { form } = await apply({});
    expect(form.getTextField("name").getText()).toBeUndefined();
  });
});
