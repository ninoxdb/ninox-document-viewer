// @vitest-environment node
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { makeTestContext } from "../../../tests/fixtures/export/context";
import { makeWidget } from "../../../tests/fixtures/factories";
import type { FormWidget } from "../model/types";
import { createFields, defaultAppearance, FIELD_FONT_RESOURCE } from "./formCreate";

async function create(fields: FormWidget[]) {
  const { ctx, warnings } = await makeTestContext();
  ctx.model.fields = fields;
  const font = await ctx.fonts.get("Helvetica", false, false);
  const form = ctx.doc.getForm();
  createFields(ctx, form, font);
  return { ctx, form, warnings };
}

describe("defaultAppearance", () => {
  it("names the field font, size and colour", () => {
    expect(defaultAppearance({ fontSize: 10, textColor: "#FF0000" })).toBe(
      `/${FIELD_FONT_RESOURCE} 10 Tf 1 0 0 rg`,
    );
    expect(defaultAppearance({ fontSize: -3, textColor: "#000000" })).toBe(
      `/${FIELD_FONT_RESOURCE} 0 Tf 0 0 0 rg`,
    );
  });
});

describe("createFields", () => {
  it("creates text fields with their flags and puts the font into /DR", async () => {
    const { form, ctx } = await create([
      makeWidget({
        pageId: "page-1",
        name: "a.b",
        required: true,
        readOnly: true,
        multiline: true,
        maxLength: 5,
        tooltip: "Tip",
      }),
    ]);
    const field = form.getTextField("a.b");
    expect(field.isRequired()).toBe(true);
    expect(field.isReadOnly()).toBe(true);
    expect(field.isMultiline()).toBe(true);
    expect(field.getMaxLength()).toBe(5);
    expect(field.acroField.getWidgets()[0].dict.has(PDFName.of("TU"))).toBe(true);
    const dr = form.acroForm.dict
      .lookup(PDFName.of("DR"), PDFDict)
      .lookup(PDFName.of("Font"), PDFDict);
    expect(dr.get(PDFName.of(FIELD_FONT_RESOURCE))).toBe(
      (await ctx.fonts.get("Helvetica", false, false)).font.ref,
    );
  });

  it("names the on state of check boxes after the export value", async () => {
    const { form } = await create([
      makeWidget({ pageId: "page-1", name: "c1", type: "checkbox", exportValue: "Agree" }),
      makeWidget({ pageId: "page-1", name: "c2", type: "checkbox", exportValue: "" }),
    ]);
    const states = (name: string) =>
      form.getCheckBox(name).acroField.getWidgets()[0].getAppearances()?.normal as PDFDict;
    expect(states("c1").keys().map(String).sort()).toEqual(["/Agree", "/Off"]);
    expect(states("c2").keys().map(String).sort()).toEqual(["/Off", "/Yes"]);
  });

  it("groups radio widgets by name and names empty export values", async () => {
    const { form } = await create([
      makeWidget({ pageId: "page-1", name: "r", type: "radio", exportValue: "x" }),
      makeWidget({ pageId: "page-1", name: "r", type: "radio", exportValue: " " }),
    ]);
    expect(form.getRadioGroup("r").getOptions()).toEqual(["x", "Choice"]);
  });

  it("creates list boxes and combo boxes with options", async () => {
    const { form } = await create([
      makeWidget({
        pageId: "page-1",
        name: "l",
        type: "listbox",
        options: ["a", "b"],
        multiSelect: true,
      }),
      makeWidget({ pageId: "page-1", name: "d", type: "combobox", options: ["x"], editable: true }),
      makeWidget({ pageId: "page-1", name: "l2", type: "listbox", options: ["a"] }),
      makeWidget({ pageId: "page-1", name: "d2", type: "combobox", options: ["x"] }),
    ]);
    expect(form.getOptionList("l").isMultiselect()).toBe(true);
    expect(form.getOptionList("l2").isMultiselect()).toBe(false);
    expect(form.getDropdown("d").isEditable()).toBe(true);
    expect(form.getDropdown("d2").isEditable()).toBe(false);
  });

  it("creates unsigned signature fields with an appearance", async () => {
    const { form, ctx } = await create([
      makeWidget({
        pageId: "page-1",
        name: "sig",
        type: "signature",
        borderColor: "#000000",
        backgroundColor: "#EEEEEE",
      }),
      makeWidget({
        pageId: "page-1",
        name: "sig",
        type: "signature",
        borderColor: null,
        backgroundColor: null,
      }),
    ]);
    const field = form.getField("sig");
    expect(field.acroField.dict.get(PDFName.of("FT"))).toBe(PDFName.of("Sig"));
    const kids = field.acroField.dict.lookup(PDFName.of("Kids"), PDFArray);
    expect(kids.size()).toBe(2);
    expect(ctx.outputPages[0].page.node.Annots()?.size()).toBe(2);
  });

  it("adds widgets to an existing signature field", async () => {
    const { ctx, form, warnings } = await create([
      makeWidget({ pageId: "page-1", name: "sig", type: "signature" }),
    ]);
    ctx.model.fields = [makeWidget({ pageId: "page-1", name: "sig", type: "signature" })];
    createFields(ctx, form, await ctx.fonts.get("Helvetica", false, false));
    expect(form.getField("sig").acroField.dict.lookup(PDFName.of("Kids"), PDFArray).size()).toBe(2);
    expect(warnings).toEqual([]);
  });

  it("warns when an existing signature field cannot take widgets", async () => {
    const { ctx, form } = await create([
      makeWidget({ pageId: "page-1", name: "sig", type: "signature" }),
    ]);
    form.getField("sig").acroField.dict.delete(PDFName.of("Kids"));
    const warnings: string[] = [];
    ctx.warn = (w) => warnings.push(w.code);
    createFields(ctx, form, await ctx.fonts.get("Helvetica", false, false));
    expect(warnings).toEqual(["FIELD_TYPE_CONFLICT"]);
  });

  it("skips widgets of pages that are not exported", async () => {
    const { form } = await create([makeWidget({ pageId: "other", name: "ghost" })]);
    expect(form.getFieldMaybe("ghost")).toBeUndefined();
  });

  it("turns creation errors into warnings", async () => {
    const { warnings } = await create([makeWidget({ pageId: "page-1", name: "bad..name" })]);
    expect(warnings.map((w) => w.code)).toEqual(["FIELD_CREATE"]);
  });

  it("adds widgets to existing fields of every type", async () => {
    const types: FormWidget["type"][] = ["text", "checkbox", "radio", "listbox", "combobox"];
    const fields = types.map((type) =>
      makeWidget({ pageId: "page-1", name: type, type, options: ["a"] }),
    );
    const { ctx, form } = await create(fields);
    ctx.model.fields = fields.map((w) => ({ ...w, id: `${w.id}-2` }));
    createFields(ctx, form, await ctx.fonts.get("Helvetica", false, false));
    for (const type of types) expect(form.getField(type).acroField.getWidgets()).toHaveLength(2);
  });
});
