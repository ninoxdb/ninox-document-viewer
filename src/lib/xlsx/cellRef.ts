/** Last zero-based row index of a worksheet (row 1,048,576). */
export const MAX_ROW = 1_048_575;

/** Last zero-based column index of a worksheet (column XFD). */
export const MAX_COLUMN = 16_383;

/** A cell position, zero-based. */
export interface CellAddress {
  row: number;
  col: number;
}

/** A rectangular block of cells, zero-based and inclusive. */
export interface CellRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

const ADDRESS = /^\$?([A-Za-z]{1,3})?\$?(\d{1,7})?$/;

function columnIndex(letters: string): number {
  let index = 0;
  for (const char of letters.toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

/**
 * Parses an A1-style cell reference.
 *
 * @param ref - Reference such as `B12` or `$B$12`.
 * @returns The zero-based address, or `null` if `ref` is not a valid cell reference.
 * @example
 * ```ts
 * parseCellAddress("C2"); // { row: 1, col: 2 }
 * ```
 */
export function parseCellAddress(ref: string): CellAddress | null {
  const match = ADDRESS.exec(ref.trim());
  if (!match?.[1] || !match[2]) return null;
  const col = columnIndex(match[1]);
  const row = Number(match[2]) - 1;
  if (col > MAX_COLUMN || row < 0 || row > MAX_ROW) return null;
  return { row, col };
}

/**
 * Parses an A1-style range. Whole columns (`A:C`) and whole rows (`2:5`) span the full sheet
 * in the other direction; a single cell (`B2`) is a one-cell range.
 *
 * @param ref - Range such as `A1:C3`, `$A:$C`, `2:5` or `B2`.
 * @returns The normalised range (top ≤ bottom, left ≤ right), or `null` if invalid.
 */
export function parseCellRange(ref: string): CellRange | null {
  const [first, second, ...rest] = ref.trim().split(":");
  if (rest.length > 0) return null;
  if (second === undefined) {
    // Without a colon only a single cell is valid; "A" or "3" alone are not ranges.
    const cell = parseCellAddress(first);
    return cell && { top: cell.row, left: cell.col, bottom: cell.row, right: cell.col };
  }
  const a = ADDRESS.exec(first);
  const b = ADDRESS.exec(second);
  if (!a || !b) return null;
  const hasColumns = Boolean(a[1] && b[1]);
  const hasRows = Boolean(a[2] && b[2]);
  // Mixed forms such as "A1:C" are not valid references.
  if ((a[1] ? 1 : 0) + (b[1] ? 1 : 0) === 1 || (a[2] ? 1 : 0) + (b[2] ? 1 : 0) === 1) return null;
  if (!hasColumns && !hasRows) return null;
  const left = hasColumns ? columnIndex(a[1]) : 0;
  const right = hasColumns ? columnIndex(b[1]) : MAX_COLUMN;
  const top = hasRows ? Number(a[2]) - 1 : 0;
  const bottom = hasRows ? Number(b[2]) - 1 : MAX_ROW;
  const range = {
    top: Math.min(top, bottom),
    left: Math.min(left, right),
    bottom: Math.max(top, bottom),
    right: Math.max(left, right),
  };
  if (range.top < 0 || range.bottom > MAX_ROW || range.right > MAX_COLUMN) return null;
  return range;
}
