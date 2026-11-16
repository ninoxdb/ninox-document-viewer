import { parseCellRange, type CellRange } from "./cellRef";
import { XlsxRenderError } from "./errors";
import {
  booleanAttribute,
  childNamed,
  childrenNamed,
  numberAttribute,
  parseXmlPart,
  relationshipId,
} from "./xml";

/** A worksheet listed in the workbook. */
export interface WorkbookSheet {
  name: string;
  /** Path of the worksheet part, e.g. `xl/worksheets/sheet1.xml`. */
  path: string;
  /** Hidden and very hidden sheets are not shown. */
  hidden: boolean;
  /** Print areas defined for the sheet (`_xlnm.Print_Area`); empty if none. */
  printAreas: CellRange[];
}

/** What the viewer needs from `xl/workbook.xml` and its relationships. */
export interface Workbook {
  /** Worksheets in tab order. Chart sheets and other sheet types are left out. */
  sheets: WorkbookSheet[];
  /** Whether dates count from 1904-01-01 instead of 1900-01-00. */
  date1904: boolean;
  sharedStringsPath: string | null;
  stylesPath: string | null;
  themePath: string | null;
}

/** A relationship from one part to another. */
export interface Relationship {
  /** Last segment of the relationship type URI, e.g. `worksheet`. */
  type: string;
  /** Resolved part path without leading slash. */
  path: string;
}

/**
 * Resolves a relationship target against the part that declares it.
 *
 * @param sourcePath - Path of the source part, e.g. `xl/workbook.xml`.
 * @param target - Target as written, e.g. `worksheets/sheet1.xml` or `/xl/styles.xml`.
 * @returns The part path without leading slash.
 */
export function resolvePartPath(sourcePath: string, target: string): string {
  const segments = target.startsWith("/") ? [] : sourcePath.split("/").slice(0, -1);
  for (const segment of target.split("/")) {
    if (segment === "..") segments.pop();
    else if (segment !== "." && segment !== "") segments.push(segment);
  }
  return segments.join("/");
}

/**
 * Reads a relationships part.
 *
 * @param xml - Text of the `.rels` part, or `null` if the part is missing.
 * @param sourcePath - Path of the part the relationships belong to.
 * @returns Relationship id → relationship. External targets are left out.
 * @throws {XlsxRenderError} `corrupt` if the XML is malformed.
 */
export function parseRelationships(
  xml: string | null,
  sourcePath: string,
): Map<string, Relationship> {
  const relationships = new Map<string, Relationship>();
  if (xml === null) return relationships;
  const root = parseXmlPart(xml, `${sourcePath} relationships`);
  for (const element of childrenNamed(root, "Relationship")) {
    const id = element.getAttribute("Id");
    const target = element.getAttribute("Target");
    if (!id || !target || element.getAttribute("TargetMode") === "External") continue;
    const type = (element.getAttribute("Type") ?? "").split("/").pop() ?? "";
    relationships.set(id, { type, path: resolvePartPath(sourcePath, target) });
  }
  return relationships;
}

/** Splits a defined-name formula on commas outside quoted sheet names. */
function splitAreas(formula: string): string[] {
  const areas: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of formula) {
    if (char === "'") quoted = !quoted;
    if (char === "," && !quoted) {
      areas.push(current);
      current = "";
    } else current += char;
  }
  areas.push(current);
  return areas;
}

/**
 * Parses a print area formula such as `'Q1 Sales'!$A$1:$F$40,'Q1 Sales'!$H$1:$J$10`.
 *
 * @param formula - Text of the `_xlnm.Print_Area` defined name.
 * @returns The ranges; invalid parts are skipped.
 */
export function parsePrintAreas(formula: string): CellRange[] {
  return splitAreas(formula).flatMap((area) => {
    const range = parseCellRange(area.slice(area.lastIndexOf("!") + 1));
    return range ? [range] : [];
  });
}

/**
 * Reads the sheet list, date system and shared part locations of a workbook.
 *
 * @param workbookXml - Text of `xl/workbook.xml`.
 * @param relationshipsXml - Text of `xl/_rels/workbook.xml.rels`, or `null`.
 * @param workbookPath - Path of the workbook part.
 * @returns The workbook summary.
 * @throws {XlsxRenderError} `corrupt` if the XML is malformed or lists no sheets.
 */
export function parseWorkbook(
  workbookXml: string,
  relationshipsXml: string | null,
  workbookPath = "xl/workbook.xml",
): Workbook {
  const root = parseXmlPart(workbookXml, workbookPath);
  const relationships = parseRelationships(relationshipsXml, workbookPath);
  const byType = (type: string) =>
    [...relationships.values()].find((r) => r.type === type)?.path ?? null;

  const printAreas = new Map<number, CellRange[]>();
  for (const name of childrenNamed(childNamed(root, "definedNames"), "definedName")) {
    const sheetIndex = numberAttribute(name, "localSheetId");
    if (name.getAttribute("name") !== "_xlnm.Print_Area" || sheetIndex === undefined) continue;
    printAreas.set(sheetIndex, parsePrintAreas(name.textContent ?? ""));
  }

  const sheetElements = childrenNamed(childNamed(root, "sheets"), "sheet");
  if (sheetElements.length === 0) {
    throw new XlsxRenderError("corrupt", "The workbook contains no sheets.");
  }
  const sheets = sheetElements.flatMap((element, index): WorkbookSheet[] => {
    const id = relationshipId(element);
    const relationship = id ? relationships.get(id) : undefined;
    if (relationship?.type !== "worksheet") return [];
    const state = element.getAttribute("state");
    return [
      {
        name: element.getAttribute("name") ?? `Sheet${index + 1}`,
        path: relationship.path,
        hidden: state === "hidden" || state === "veryHidden",
        printAreas: printAreas.get(index) ?? [],
      },
    ];
  });

  return {
    sheets,
    date1904: booleanAttribute(childNamed(root, "workbookPr"), "date1904", false),
    sharedStringsPath: byType("sharedStrings"),
    stylesPath: byType("styles"),
    themePath: byType("theme"),
  };
}
