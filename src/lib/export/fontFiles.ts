import type { FontFamily } from "../model/types";

/** @fontsource subset files the exporter uses: Latin always, the others only for text that needs them. */
export type FontSubset = "latin" | "latin-ext" | "cyrillic";

/** Which bundled font file serves a style, and how to fake what the file lacks. */
export interface FontFileSpec {
  /** npm package holding the file. */
  packageName: "@fontsource/noto-sans" | "@fontsource/noto-serif" | "@fontsource/noto-sans-mono";
  /** File name inside the package's `files/` folder. */
  fileName: string;
  /** True when italic was requested but the family has no italic face. */
  syntheticItalic: boolean;
}

const FAMILIES: Record<
  FontFamily,
  { packageName: FontFileSpec["packageName"]; hasItalic: boolean }
> = {
  Helvetica: { packageName: "@fontsource/noto-sans", hasItalic: true },
  Times: { packageName: "@fontsource/noto-serif", hasItalic: true },
  Courier: { packageName: "@fontsource/noto-sans-mono", hasItalic: false },
};

/**
 * Maps a model font style to the OFL Noto font file that replaces it.
 *
 * WOFF (not WOFF2) is used because WOFF 1.0 is plain zlib and can be unpacked to TrueType in the
 * browser without a Brotli decoder. Noto Sans Mono has no italic, so the upright face is returned
 * and the caller slants it.
 *
 * @param family - Model font family.
 * @param bold - Bold weight.
 * @param italic - Italic style.
 * @param subset - Unicode subset of the file; the subsets do not overlap (latin-ext has no ASCII).
 * @returns Package and file name of the font, plus whether italic must be synthesized.
 * @example
 * fontFileFor("Courier", false, true);
 * // { packageName: "@fontsource/noto-sans-mono", fileName: "noto-sans-mono-latin-400-normal.woff", syntheticItalic: true }
 */
export function fontFileFor(
  family: FontFamily,
  bold: boolean,
  italic: boolean,
  subset: FontSubset = "latin",
): FontFileSpec {
  const { packageName, hasItalic } = FAMILIES[family] ?? FAMILIES.Helvetica;
  const base = packageName.replace("@fontsource/", "");
  const style = italic && hasItalic ? "italic" : "normal";
  return {
    packageName,
    fileName: `${base}-${subset}-${bold ? 700 : 400}-${style}.woff`,
    syntheticItalic: italic && !hasItalic,
  };
}
