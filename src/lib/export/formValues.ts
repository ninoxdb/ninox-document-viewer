import {
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  type PDFField,
  type PDFForm,
} from "@cantoo/pdf-lib";
import type { FieldValue } from "../model/types";
import type { EmbeddedFont, FontRegistry } from "./fontRegistry";
import type { WarningSink } from "./types";

/**
 * Writes model form values into the PDF fields of the same fully qualified name.
 *
 * Values are coerced to what each field type accepts; values a field cannot take (an option that
 * does not exist, text longer than `/MaxLen`) produce warnings instead of failing the export.
 *
 * @param form - pdf-lib form of the output document.
 * @param values - Model values by field name.
 * @param fonts - Font registry, to report characters the appearance font cannot show.
 * @param font - Font used for field appearances.
 * @param warn - Warning sink.
 */
export function applyFormValues(
  form: PDFForm,
  values: Readonly<Record<string, FieldValue>>,
  fonts: FontRegistry,
  font: EmbeddedFont,
  warn: WarningSink,
): void {
  for (const field of form.getFields()) {
    const name = field.getName();
    if (!Object.hasOwn(values, name)) continue;
    try {
      applyValue(field, values[name], fonts, font, warn);
    } catch (error) {
      warn({
        code: "FIELD_VALUE",
        message: `Value of field "${name}" could not be set: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
}

function applyValue(
  field: PDFField,
  value: FieldValue,
  fonts: FontRegistry,
  font: EmbeddedFont,
  warn: WarningSink,
): void {
  const name = field.getName();
  if (field instanceof PDFTextField) {
    let text = asText(value);
    const maxLength = field.getMaxLength();
    if (maxLength !== undefined && text.length > maxLength) {
      warn({
        code: "FIELD_VALUE",
        message: `Value of "${name}" was cut to ${maxLength} characters.`,
      });
      text = text.slice(0, maxLength);
    }
    fonts.checkFieldText(font, text);
    field.setText(text === "" ? undefined : text);
  } else if (field instanceof PDFCheckBox) {
    if (isChecked(value)) field.check();
    else field.uncheck();
  } else if (field instanceof PDFRadioGroup) {
    const choice = asText(value);
    if (choice === "" || choice === "Off") field.clear();
    else if (field.getOptions().includes(choice)) field.select(choice);
    else warnUnknown(warn, name, [choice]);
  } else if (field instanceof PDFOptionList) {
    const wanted = Array.isArray(value) ? value : asText(value) === "" ? [] : [asText(value)];
    const options = field.getOptions();
    const valid = wanted.filter((v) => options.includes(v));
    if (valid.length < wanted.length)
      warnUnknown(
        warn,
        name,
        wanted.filter((v) => !options.includes(v)),
      );
    const selected = field.isMultiselect() ? valid : valid.slice(0, 1);
    if (selected.length === 0) field.clear();
    else field.select(selected);
  } else if (field instanceof PDFDropdown) {
    const choice = asText(value);
    fonts.checkFieldText(font, choice);
    if (choice === "") field.clear();
    else if (field.isEditable() || field.getOptions().includes(choice)) field.select(choice);
    else warnUnknown(warn, name, [choice]);
  }
}

function asText(value: FieldValue): string {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "";
  return value;
}

function isChecked(value: FieldValue): boolean {
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.length > 0;
  return value !== "" && value !== "Off";
}

function warnUnknown(warn: WarningSink, name: string, values: string[]): void {
  warn({
    code: "FIELD_VALUE",
    message: `Field "${name}" has no option ${values.map((v) => `"${v}"`).join(", ")}; it was left unchanged.`,
  });
}
