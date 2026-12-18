import type { XmlElement } from "../../xfdf/xml";
import { MAX_COLUMN, MAX_ROW, parseCellAddress } from "../../xlsx/cellRef";
import { BOOLEAN_TEXT } from "../../xlsx/html";
import {
  builtInFormatCode,
  createNumberFormatter,
  type FormatLocale,
} from "../../xlsx/numberFormat";
import { CoreError } from "../errors";
import { buildOutline } from "./outline";
import { child, children, decodeEscapes, type OfficeParts } from "./parts";
import { countElements, elementSlices } from "./scan";
import type { OfficeCell, OfficeContent, OfficeSection } from "./types";

/** Column letters of a zero-based column index, e.g. 27 → `AB`. */
export function columnName(col: number): string {
  let name = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** Plain text of a string item (`<si>` or `<is>`): its `<t>` or the `<t>` of every run. */
function stringItem(item: XmlElement): string {
  const plain = child(item, "t");
  if (plain) return decodeEscapes(plain.textContent ?? "");
  return children(item, "r")
    .map((run) => decodeEscapes(child(run, "t")?.textContent ?? ""))
    .join("");
}

/** Converts an ISO 8601 date (`t="d"` cells) to a serial date, as the viewer does. */
function isoToSerial(iso: string, date1904: boolean): number | null {
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) || !iso.includes("T") ? iso : `${iso}Z`;
  const time = Date.parse(withZone.includes("T") ? withZone : `${withZone}T00:00:00Z`);
  if (Number.isNaN(time)) return null;
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return (time - epoch) / 86_400_000;
}

function isLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

/** Characters of a name or reference token in a formula. */
function isTokenChar(code: number): boolean {
  return isLetter(code) || isDigit(code) || code === 36 || code === 95 || code === 46;
}

/**
 * Moves the relative references of a shared formula from its anchor cell to another cell, as
 * Excel fills it: `B2*2` anchored at C2 becomes `B3*2` in C3. Text in quotes, quoted sheet
 * names and structured references stay as they are. One linear pass, no regular expressions.
 *
 * @param formula - Formula of the anchor cell, without `=`.
 * @param rows - Rows between the anchor and the cell.
 * @param cols - Columns between the anchor and the cell.
 * @returns The formula for the cell; references moved off the sheet become `#REF!`.
 */
export function shiftFormula(formula: string, rows: number, cols: number): string {
  let out = "";
  let i = 0;
  while (i < formula.length) {
    const char = formula[i];
    if (char === '"' || char === "'") {
      // A string or quoted sheet name; a doubled quote is an escaped quote.
      let end = i + 1;
      for (;;) {
        const next = formula.indexOf(char, end);
        if (next < 0) {
          end = formula.length;
          break;
        }
        if (formula[next + 1] === char) end = next + 2;
        else {
          end = next + 1;
          break;
        }
      }
      out += formula.slice(i, end);
      i = end;
    } else if (char === "[") {
      const end = formula.indexOf("]", i);
      const stop = end < 0 ? formula.length : end + 1;
      out += formula.slice(i, stop);
      i = stop;
    } else if (isTokenChar(char.charCodeAt(0))) {
      let end = i;
      while (end < formula.length && isTokenChar(formula.charCodeAt(end))) end++;
      const token = formula.slice(i, end);
      const next = formula[end];
      // A function name is followed by "(", a sheet name by "!"; a whole column or row is part
      // of a range ("A:C", "2:5"), otherwise a lone number or short name is not a reference.
      const inRange = next === ":" || formula[i - 1] === ":";
      out += next === "(" || next === "!" ? token : shiftToken(token, rows, cols, inRange);
      i = end;
    } else {
      out += char;
      i++;
    }
  }
  return out;
}

/** Shifts a cell reference (`A1`, `$A1`, `A$1`), a column (`A`, from `A:B`) or a row (`3`, from `3:5`). */
function shiftToken(token: string, rows: number, cols: number, inRange: boolean): string {
  let i = 0;
  const colAbsolute = token[i] === "$";
  if (colAbsolute) i++;
  const letters = i;
  while (i < token.length && isLetter(token.charCodeAt(i))) i++;
  const columnLetters = token.slice(letters, i);
  const rowAbsolute = token[i] === "$";
  if (rowAbsolute) i++;
  const digits = i;
  while (i < token.length && isDigit(token.charCodeAt(i))) i++;
  const rowDigits = token.slice(digits, i);
  if (i !== token.length || columnLetters.length > 3 || rowDigits.length > 7) return token;
  if (!columnLetters || !rowDigits) {
    // A whole column or row: only inside a range, and without a "$" on the missing part.
    if (!inRange || (!columnLetters && colAbsolute) || (!rowDigits && rowAbsolute)) return token;
    if (!columnLetters && !rowDigits) return token;
  }
  let column = "";
  if (columnLetters) {
    const address = parseCellAddress(`${columnLetters}1`);
    if (!address) return token;
    const col = colAbsolute ? address.col : address.col + cols;
    if (col < 0 || col > MAX_COLUMN) return "#REF!";
    column = (colAbsolute ? "$" : "") + columnName(col);
  }
  let row = "";
  if (rowDigits) {
    const value = Number(rowDigits) - 1;
    const shifted = rowAbsolute ? value : value + rows;
    if (shifted < 0 || shifted > MAX_ROW) return "#REF!";
    row = (rowAbsolute ? "$" : "") + String(shifted + 1);
  }
  return column + row;
}

interface Sheet {
  name: string;
  path: string;
}

interface SharedFormula {
  formula: string;
  row: number;
  col: number;
}

/** Number format code of each cell style (`cellXfs`). */
function styleFormats(styles: XmlElement | null, locale: FormatLocale): string[] {
  const custom = new Map<number, string>();
  for (const format of children(child(styles, "numFmts"), "numFmt")) {
    const id = Number(format.getAttribute("numFmtId"));
    const code = format.getAttribute("formatCode");
    if (Number.isInteger(id) && code !== null) custom.set(id, code);
  }
  return children(child(styles, "cellXfs"), "xf").map((xf) => {
    const id = Number(xf.getAttribute("numFmtId") ?? 0);
    return custom.get(id) ?? builtInFormatCode(Number.isInteger(id) ? id : 0, locale);
  });
}

/**
 * Reads the cells of an XLSX file: per visible worksheet, every non-empty cell with its A1
 * address, value (shared strings resolved, the cached result of formulas), the text the viewer
 * shows and the formula; sheet names as outline.
 *
 * @param parts - The file's parts.
 * @param locale - Locale of number formats and TRUE/FALSE, as the viewer's UI language.
 * @returns One section per visible worksheet, in tab order, and the outline.
 * @throws {CoreError} `DAMAGED_FILE`, `LIMIT_EXCEEDED`.
 */
export function readXlsx(
  parts: OfficeParts,
  locale: FormatLocale,
  maxCells: number,
): OfficeContent {
  const workbookPath = "xl/workbook.xml";
  const workbook = parts.required(workbookPath);
  const relationships = parts.relationships(workbookPath);
  const partOf = (type: string) => [...relationships.values()].find((r) => r.type === type)?.path;
  const date1904 = ["1", "true"].includes(
    child(workbook, "workbookPr")?.getAttribute("date1904") ?? "",
  );
  const sharedStringsPath = partOf("sharedStrings");
  const sharedStrings = children(sharedStringsPath ? parts.xml(sharedStringsPath) : null, "si").map(
    stringItem,
  );
  const stylesPath = partOf("styles");
  const formats = styleFormats(stylesPath ? parts.xml(stylesPath) : null, locale);
  const formatter = createNumberFormatter(locale, date1904);
  const [falseText, trueText] = BOOLEAN_TEXT[locale];

  // Hidden sheets are left out, as in the viewer; chart sheets have no cells.
  const sheets: Sheet[] = [];
  for (const sheet of children(child(workbook, "sheets"), "sheet")) {
    const state = sheet.getAttribute("state");
    const target = relationships.get(sheet.getAttribute("r:id") ?? "");
    if (state === "hidden" || state === "veryHidden" || target?.type !== "worksheet") continue;
    sheets.push({ name: sheet.getAttribute("name") ?? "", path: target.path });
  }

  let cellCount = 0;
  const sections: OfficeSection[] = sheets.map((sheet, index) => {
    const xml = parts.text(sheet.path) ?? "";
    // Count the cells of all visible sheets before anything is built from them, then parse one row
    // at a time: memory follows the cells read, not the size of the sheet's XML.
    cellCount += countElements(xml, "c", maxCells - cellCount);
    if (cellCount > maxCells) {
      throw new CoreError(
        "LIMIT_EXCEEDED",
        `The workbook has more than ${maxCells} cells; the viewer shows at most that many`,
      );
    }
    const cells: OfficeCell[] = [];
    const shared = new Map<string, SharedFormula>();
    let rowIndex = -1;
    for (const rowXml of elementSlices(xml, "row")) {
      const row = parts.parse(sheet.path, rowXml);
      const r = Number(row.getAttribute("r"));
      rowIndex = Number.isInteger(r) && r > 0 ? r - 1 : rowIndex + 1;
      if (rowIndex > MAX_ROW) break;
      let colIndex = -1;
      for (const cell of children(row, "c")) {
        const address = parseCellAddress(cell.getAttribute("r") ?? "");
        colIndex = address ? address.col : colIndex + 1;
        const at = { row: address?.row ?? rowIndex, col: colIndex };
        if (at.col > MAX_COLUMN) continue;
        const formula = readFormula(child(cell, "f"), at, shared);
        const read = readValue(cell, sharedStrings, date1904);
        if (!read) continue;
        const code = formats[Number(cell.getAttribute("s") ?? 0)] ?? "General";
        const text =
          read.type === "number"
            ? formatter.formatNumber(read.value as number, code).text
            : read.type === "text"
              ? formatter.formatText(read.value as string, code).text
              : read.type === "boolean"
                ? read.value
                  ? trueText
                  : falseText
                : String(read.value);
        cells.push({
          address: columnName(at.col) + String(at.row + 1),
          row: at.row,
          col: at.col,
          type: read.type,
          value: read.value,
          text,
          formula,
        });
      }
    }
    cells.sort((a, b) => a.row - b.row || a.col - b.col);
    // One line per cell: line breaks in the shown text and the formula become spaces, so a line is
    // always one cell (`cells[i].formula` keeps them).
    const text = cells
      .map((c) => {
        const shown = c.text.replace(/[\r\n]+/g, " ");
        const formula = c.formula === null ? "" : `\t=${c.formula.replace(/[\r\n]+/g, " ")}`;
        return `${c.address}\t${shown}${formula}`;
      })
      .join("\n");
    return {
      index,
      id: `sheet-${index + 1}`,
      kind: "sheet",
      title: sheet.name,
      text,
      notesStart: null,
      cells,
    };
  });
  const outline = buildOutline(
    sections.map((s) => ({ level: 1, title: s.title, section: s.index })),
  );
  return { sections, outline };
}

function readFormula(
  f: XmlElement | null,
  at: { row: number; col: number },
  shared: Map<string, SharedFormula>,
): string | null {
  if (!f) return null;
  const text = f.textContent ?? "";
  if (f.getAttribute("t") !== "shared") return text || null;
  const id = f.getAttribute("si") ?? "";
  if (text) {
    shared.set(id, { formula: text, row: at.row, col: at.col });
    return text;
  }
  const anchor = shared.get(id);
  return anchor ? shiftFormula(anchor.formula, at.row - anchor.row, at.col - anchor.col) : null;
}

function readValue(
  cell: XmlElement,
  sharedStrings: readonly string[],
  date1904: boolean,
): Pick<OfficeCell, "type" | "value"> | null {
  const type = cell.getAttribute("t") ?? "n";
  const raw = child(cell, "v")?.textContent ?? null;
  switch (type) {
    case "inlineStr": {
      const item = child(cell, "is");
      return item ? { type: "text", value: stringItem(item) } : null;
    }
    case "s":
      return raw === null ? null : { type: "text", value: sharedStrings[Number(raw)] ?? "" };
    case "str":
      return raw === null ? null : { type: "text", value: raw };
    case "b":
      return raw === null ? null : { type: "boolean", value: raw.trim() === "1" };
    case "e":
      return raw === null ? null : { type: "error", value: raw };
    case "d": {
      const serial = raw === null ? null : isoToSerial(raw.trim(), date1904);
      return serial === null ? null : { type: "number", value: serial };
    }
    default: {
      if (raw === null || raw.trim() === "") return null;
      const value = Number(raw);
      return Number.isFinite(value) ? { type: "number", value } : { type: "text", value: raw };
    }
  }
}
