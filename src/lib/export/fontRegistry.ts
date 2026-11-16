import type { PDFDocument, PDFFont } from "@cantoo/pdf-lib";
import type { FontFamily } from "../model/types";
import { fontFileFor, type FontSubset } from "./fontFiles";
import { ExportError, type FontProvider, type WarningSink } from "./types";
import { toSfnt } from "./woff";

/** A font embedded in the output document. */
export interface EmbeddedFont {
  font: PDFFont;
  /** The face is upright although italic was requested; drawing code must slant it. */
  syntheticItalic: boolean;
  /** Unicode code points the font has glyphs for. */
  codePoints: ReadonlySet<number>;
  /** Extra subset faces for characters `font` lacks, tried in order (see `textWidth`, `drawTextLine`). */
  fallbacks?: EmbeddedFont[];
}

/** Shear factor for synthesized italics, about 12 degrees like typical oblique faces. */
export const SYNTHETIC_ITALIC_SHEAR = 0.21;

const REPLACEMENT = "?";

// Rough ranges of the extra @fontsource subsets; a face is embedded only for text with such characters.
// shortcut: no CJK, Greek or other scripts, so typed CJK text still exports as "?"; add a subset here when a locale needs it.
const FALLBACK_SUBSETS: { subset: FontSubset; range: RegExp }[] = [
  {
    subset: "latin-ext",
    range: /[\u0100-\u02ff\u1d00-\u1eff\u20a0-\u20c0\u2c60-\u2c7f\ua720-\ua7ff]/,
  },
  { subset: "cyrillic", range: /[\u0400-\u045f\u0490\u0491\u04b0\u04b1\u2116]/ },
];

/**
 * Embeds fonts on demand, at most once per style, and guards text against missing glyphs.
 *
 * Fonts are embedded whole rather than subset: pdf-lib's subsetter fails on the Noto files, and a
 * full font also avoids the PDF/A-1 requirement to describe subsets with a `/CIDSet`.
 */
export class FontRegistry {
  private readonly fonts = new Map<string, Promise<EmbeddedFont>>();
  private readonly reportedMissing = new Set<string>();

  /**
   * @param doc - Output document; fontkit must already be registered on it.
   * @param provider - Source of font files.
   * @param warn - Receives a warning when text contains characters no font can show.
   */
  constructor(
    private readonly doc: PDFDocument,
    private readonly provider: FontProvider,
    private readonly warn: WarningSink,
  ) {}

  /**
   * Returns the embedded font for a style, embedding it on first use. The Latin face is always
   * used; Latin-extended and Cyrillic faces are added as `fallbacks` only when `text` needs them.
   *
   * @param family - Model font family.
   * @param bold - Bold weight.
   * @param italic - Italic style.
   * @param text - Text that will be drawn with the font.
   * @returns The embedded font.
   * @throws {ExportError} `FONT_LOAD` when the provider fails, `FONT_FORMAT` for unusable files.
   */
  async get(family: FontFamily, bold: boolean, italic: boolean, text = ""): Promise<EmbeddedFont> {
    const font = await this.face(family, bold, italic, "latin");
    const missing = Array.from(text.normalize("NFC")).filter(
      (ch) => !font.codePoints.has(ch.codePointAt(0) as number),
    );
    const subsets = FALLBACK_SUBSETS.filter(({ range }) => missing.some((ch) => range.test(ch)));
    if (subsets.length === 0) return font;
    const fallbacks = await Promise.all(
      subsets.map(({ subset }) => this.face(family, bold, italic, subset)),
    );
    return { ...font, fallbacks };
  }

  private face(
    family: FontFamily,
    bold: boolean,
    italic: boolean,
    subset: FontSubset,
  ): Promise<EmbeddedFont> {
    const key = `${family}/${bold}/${italic}/${subset}`;
    let pending = this.fonts.get(key);
    if (!pending) {
      pending = this.embed(family, bold, italic, subset);
      this.fonts.set(key, pending);
    }
    return pending;
  }

  /**
   * Replaces characters the font has no glyph for with `?`, so no `.notdef` glyph is drawn
   * (PDF/A-2 and later forbid referencing it). Each missing character is reported once.
   *
   * @param font - Font the text will be drawn with.
   * @param text - Text to draw; line breaks are kept.
   * @returns Text that is safe to draw with `font`.
   */
  sanitize(font: EmbeddedFont, raw: string): string {
    // NFC keeps a base letter and its combining accent in one face (e.g. "o" + U+0301 → "ó").
    const text = raw.normalize("NFC");
    const missing = missingCharacters(font, text);
    if (missing.length === 0) return text;
    this.report(missing);
    const missingSet = new Set(missing);
    return Array.from(text, (ch) => (missingSet.has(ch) ? REPLACEMENT : ch)).join("");
  }

  /**
   * Reports characters of form field values that cannot be shown. Field values are left intact
   * because they are user data; only their appearance is affected.
   *
   * @param font - Font used for field appearances.
   * @param text - Field value.
   */
  checkFieldText(font: EmbeddedFont, text: string): void {
    const missing = missingCharacters(font, text);
    if (missing.length > 0) this.report(missing);
  }

  private report(missing: string[]): void {
    const fresh = missing.filter((ch) => !this.reportedMissing.has(ch));
    if (fresh.length === 0) return;
    fresh.forEach((ch) => this.reportedMissing.add(ch));
    this.warn({
      code: "FONT_MISSING_GLYPHS",
      message: `The embedded fonts cannot show these characters: ${fresh.join(" ")}`,
    });
  }

  private async embed(
    family: FontFamily,
    bold: boolean,
    italic: boolean,
    subset: FontSubset,
  ): Promise<EmbeddedFont> {
    let bytes: Uint8Array;
    try {
      bytes = await this.provider.load(family, bold, italic, subset);
    } catch (error) {
      if (error instanceof ExportError) throw error;
      throw new ExportError("FONT_LOAD", `Loading font ${family} failed: ${String(error)}`);
    }
    const font = await this.doc.embedFont(await toSfnt(bytes), { subset: false });
    return {
      font,
      syntheticItalic: fontFileFor(family, bold, italic).syntheticItalic,
      codePoints: new Set(font.getCharacterSet()),
    };
  }
}

function missingCharacters(font: EmbeddedFont, text: string): string[] {
  const missing = new Set<string>();
  for (const ch of text) {
    if (ch === "\n" || ch === "\r") continue;
    const codePoint = ch.codePointAt(0) as number;
    if (![font, ...(font.fallbacks ?? [])].some((f) => f.codePoints.has(codePoint)))
      missing.add(ch);
  }
  return [...missing];
}
