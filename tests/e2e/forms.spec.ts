import { FORM_FIELDS } from "../fixtures/e2e/generate";
import { expectNoSeriousA11yViolations } from "./support/a11y";
import { files } from "./support/files";
import { inspectPdf } from "./support/pdf";
import { expect, test } from "./fixtures";
import type { ViewerPage } from "./pages/ViewerPage";

/** Exports the document as PDF with default options and returns the downloaded bytes. */
async function exportPdf(viewer: ViewerPage): Promise<Uint8Array> {
  await viewer.saveButton.click();
  const dialog = viewer.dialog("Save as / Export");
  const { bytes } = await viewer.download(() =>
    dialog.getByRole("button", { name: "Export", exact: true }).click(),
  );
  await expect(dialog).toBeHidden();
  return bytes;
}

test.describe("forms", () => {
  test("fills every field type and exports the values", async ({ viewer, page }) => {
    await viewer.openDocument(files.form, 1);
    const form = viewer.pageRegion(1);
    await form.getByRole("textbox", { name: FORM_FIELDS.text }).fill("Jane Example");
    await form.getByRole("checkbox", { name: FORM_FIELDS.checkbox }).check();
    await form.getByRole("radio", { name: FORM_FIELDS.radio }).nth(1).check();
    await form.getByRole("combobox", { name: FORM_FIELDS.combo }).selectOption("Germany");
    await form.getByRole("listbox", { name: FORM_FIELDS.list }).selectOption("Music");
    await expect(form.getByRole("radio", { name: FORM_FIELDS.radio }).first()).not.toBeChecked();
    await expectNoSeriousA11yViolations(page);

    const summary = await inspectPdf(await exportPdf(viewer));
    expect(summary.fieldValues[FORM_FIELDS.text]).toBe("Jane Example");
    expect(summary.fieldValues[FORM_FIELDS.checkbox]).not.toBe("Off");
    expect(summary.fieldValues[FORM_FIELDS.radio]).toBe(FORM_FIELDS.radioOptions[1]);
    expect([summary.fieldValues[FORM_FIELDS.combo]].flat()).toEqual(["Germany"]);
    expect([summary.fieldValues[FORM_FIELDS.list]].flat()).toEqual(["Music"]);
  });

  test("filling a field can be undone", async ({ viewer }) => {
    await viewer.openDocument(files.form, 1);
    const checkbox = viewer.pageRegion(1).getByRole("checkbox", { name: FORM_FIELDS.checkbox });
    await checkbox.check();
    await viewer.undoButton.click();
    await expect(checkbox).not.toBeChecked();
  });

  test("lists the document's fields in the form panel", async ({ viewer }) => {
    await viewer.openDocument(files.form, 1);
    await viewer.openRightTab("Form");
    await expect(
      viewer.rightSidebar.getByRole("heading", { name: "Fields in document" }),
    ).toBeVisible();
    for (const name of [
      FORM_FIELDS.text,
      FORM_FIELDS.checkbox,
      FORM_FIELDS.combo,
      FORM_FIELDS.list,
      FORM_FIELDS.signature,
    ]) {
      await expect(
        viewer.rightSidebar.getByRole("button", { name: new RegExp(`^${name}`) }),
      ).toBeVisible();
    }
  });

  test("design mode shows fields as editable boxes", async ({ viewer }) => {
    await viewer.openDocument(files.form, 1);
    await viewer.ribbonTab("Forms").click();
    await viewer.tool("Design mode").click();
    await expect(viewer.tool("Design mode")).toHaveAttribute("aria-pressed", "true");
    const form = viewer.pageRegion(1);
    await expect(form.getByRole("textbox", { name: FORM_FIELDS.text })).toHaveCount(0);
    const box = form.getByRole("button", { name: FORM_FIELDS.text, exact: true });
    await box.click();
    await expect(box).toHaveAttribute("aria-pressed", "true");
    await expect(viewer.rightSidebar).toHaveAccessibleName("Form");
    await expect(viewer.rightSidebar.getByRole("textbox", { name: "Name" })).toHaveValue(
      FORM_FIELDS.text,
    );

    // Keyboard users select fields with Enter.
    await form.getByRole("button", { name: FORM_FIELDS.combo, exact: true }).focus();
    await viewer.page.keyboard.press("Enter");
    await expect(viewer.rightSidebar.getByRole("textbox", { name: "Name" })).toHaveValue(
      FORM_FIELDS.combo,
    );

    await viewer.tool("Design mode").click();
    await expect(form.getByRole("textbox", { name: FORM_FIELDS.text })).toBeVisible();
  });

  test("adds each field type, edits its properties and exports the new form", async ({
    viewer,
  }) => {
    await viewer.openDocument(files.text, 3);
    const added: Array<{ tool: string; name: string; at: [number, number] }> = [
      { tool: "Text field", name: "e2e_text", at: [0.15, 0.3] },
      { tool: "Check box", name: "e2e_check", at: [0.15, 0.4] },
      // spec-form-designer FD5: the radio tool creates a group "Radio Group 1" through a dialog.
      { tool: "Radio button", name: "Radio Group 1", at: [0.15, 0.5] },
      { tool: "List box", name: "e2e_list", at: [0.5, 0.3] },
      { tool: "Combo box", name: "e2e_combo", at: [0.5, 0.45] },
      { tool: "Signature field", name: "e2e_sign", at: [0.5, 0.55] },
    ];
    for (const field of added) {
      await viewer.selectTool("Forms", field.tool);
      await viewer.clickOnPage(1, field.at);
      if (field.tool === "Radio button") {
        const dialog = viewer.page
          .getByRole("dialog")
          .filter({ has: viewer.page.getByRole("textbox", { name: "Options (one per line)" }) });
        await dialog.getByRole("button", { name: "OK" }).click();
        await expect(dialog).toBeHidden();
        continue;
      }
      await expect(viewer.rightSidebar).toHaveAccessibleName("Form");
      await expect(viewer.rightSidebar.getByText(field.tool, { exact: true })).toBeVisible();
      const name = viewer.rightSidebar.getByRole("textbox", { name: "Name" });
      await name.fill(field.name);
      await name.press("Enter");
      if (field.tool === "List box" || field.tool === "Combo box") {
        const options = viewer.rightSidebar.getByRole("textbox", {
          name: "Options (one per line)",
        });
        await options.fill("Red\nGreen\nBlue");
        await options.blur();
      }
      if (field.tool === "Text field") {
        await viewer.rightSidebar.getByRole("checkbox", { name: "Required" }).check();
        await viewer.rightSidebar.getByRole("textbox", { name: "Value" }).fill("Prefilled");
      }
    }

    // Leave design mode and fill one of the new fields like a user would.
    await viewer.ribbonTab("Forms").click();
    await viewer.tool("Design mode").click();
    await viewer.pageRegion(1).getByRole("combobox", { name: "e2e_combo" }).selectOption("Green");

    const summary = await inspectPdf(await exportPdf(viewer));
    const widgets = summary.annotations[0].filter((a) => a.subtype === "Widget");
    const typeOf = (name: string) => widgets.find((w) => w.fieldName === name)?.fieldType;
    expect(typeOf("e2e_text")).toBe("Tx");
    expect(typeOf("e2e_check")).toBe("Btn");
    expect(typeOf("Radio Group 1")).toBe("Btn");
    expect(typeOf("e2e_list")).toBe("Ch");
    expect(typeOf("e2e_combo")).toBe("Ch");
    expect(typeOf("e2e_sign")).toBe("Sig");
    expect(summary.fieldValues.e2e_text).toBe("Prefilled");
    expect([summary.fieldValues.e2e_combo].flat()).toEqual(["Green"]);
  });

  test("rejects a field name that is already taken", async ({ viewer }) => {
    await viewer.openDocument(files.form, 1);
    await viewer.selectTool("Forms", "Text field");
    await viewer.clickOnPage(1, [0.7, 0.1]);
    const name = viewer.rightSidebar.getByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue("Text 1");
    await name.fill(FORM_FIELDS.text);
    await name.press("Enter");
    await expect(name).toHaveValue("Text 1");
  });

  test("deletes a field in design mode", async ({ viewer }) => {
    await viewer.openDocument(files.form, 1);
    await viewer.selectTool("Forms", "Check box");
    await viewer.clickOnPage(1, [0.7, 0.1]);
    await viewer.rightSidebar.getByRole("button", { name: "Delete" }).click();
    await expect(
      viewer.rightSidebar.getByRole("heading", { name: "Fields in document" }),
    ).toBeVisible();
    await expect(viewer.rightSidebar.getByRole("button", { name: /^Check Box 1/ })).toHaveCount(0);
  });

  test("shows an empty state for documents without fields", async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.openRightTab("Form");
    await expect(
      viewer.rightSidebar.getByText("No form fields. Pick a field tool to place one."),
    ).toBeVisible();
  });
});
