import type { Box } from "../../src/lib/textSelection";

/**
 * Builds a synthetic file header: the given bytes or ASCII strings in order,
 * padded with zeros to `length` so signature checks have enough data.
 *
 * @param parts - Byte values or ASCII strings, concatenated.
 * @param length - Minimum total length.
 * @returns The padded bytes.
 */
export function makeHeader(parts: readonly (number | string)[], length = 16): Uint8Array {
  const values: number[] = [];
  for (const part of parts) {
    if (typeof part === "number") values.push(part);
    else for (const char of part) values.push(char.charCodeAt(0));
  }
  while (values.length < length) values.push(0);
  return Uint8Array.from(values);
}

/**
 * Builds a screen-space box from position and size.
 *
 * @param left - Left edge.
 * @param top - Top edge.
 * @param width - Width.
 * @param height - Height.
 * @returns The box.
 */
export function makeBox(left: number, top: number, width: number, height: number): Box {
  return { left, top, right: left + width, bottom: top + height };
}
