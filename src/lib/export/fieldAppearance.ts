import { PDFName, PDFTextField, type PDFField } from "@cantoo/pdf-lib";

/** Size used for auto-sized multi-line fields, like Acrobat's starting size. */
const MULTILINE_AUTO_SIZE = 12;

const AUTO_SIZE = /(\/[^\s/]+\s+)0(?:\.0+)?(\s+Tf)/;

/**
 * Runs an appearance update without letting it change the field's `/DA` strings.
 *
 * pdf-lib rewrites `/DA` of the field and its widgets with the font it drew with and the size it
 * computed. That loses auto-size (`0 Tf`) and names a font that is not in `/DR`, so viewers that
 * rebuild the appearance would fall back to a different font. The original strings are put back
 * afterwards. Auto-sized multi-line fields are drawn at 12 pt: pdf-lib's auto size grows the text
 * until it fills the box, which looks oversized and clips the last line.
 *
 * @param field - Field whose appearance is regenerated.
 * @param update - The appearance update.
 */
export function keepingDefaultAppearance(field: PDFField, update: () => void): void {
  const holders = [field.acroField, ...field.acroField.getWidgets()];
  const saved = holders.map((holder) => holder.getDefaultAppearance());
  const capSize = field instanceof PDFTextField && field.isMultiline();
  holders.forEach((holder, i) => {
    const da = saved[i];
    if (capSize && da !== undefined && AUTO_SIZE.test(da)) {
      holder.setDefaultAppearance(da.replace(AUTO_SIZE, `$1${MULTILINE_AUTO_SIZE}$2`));
    }
  });
  try {
    update();
  } finally {
    holders.forEach((holder, i) => {
      const da = saved[i];
      if (da === undefined) holder.dict.delete(PDFName.of("DA"));
      else holder.setDefaultAppearance(da);
    });
  }
}
