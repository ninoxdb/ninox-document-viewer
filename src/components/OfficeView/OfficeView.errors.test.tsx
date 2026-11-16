/**
 * S3 (hardening spec), UI part: a DOCX that exceeds the limits shows the translated
 * "too large" message (German and English), not the developer-facing English error text.
 */
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeMinimalDocx } from "../../../tests/fixtures/docx/factories";
import { CATALOGS, type MessageKey } from "../../lib/i18n/translate";
import { renderViewer } from "../../test/renderViewer";

// Message key the viewer uses for the `too-large` render error code (all catalogs).
const KEY = "docxTooLarge" as MessageKey;
const PART_LIMIT = 128 * 1024 * 1024;

/** A DOCX whose central directory declares a part larger than the XLSX part limit. */
async function makeOversizedDeclaration(): Promise<Uint8Array> {
  const copy = new Uint8Array(await makeMinimalDocx());
  const view = new DataView(copy.buffer);
  let eocd = copy.length - 22;
  while (view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  view.setUint32(view.getUint32(eocd + 16, true) + 24, PART_LIMIT + 1, true);
  return copy;
}

describe("OfficeView render errors", { timeout: 30000 }, () => {
  it("has a translated message for a too-large document in every language", () => {
    for (const [locale, messages] of Object.entries(CATALOGS)) {
      expect(typeof messages[KEY], `${locale} lacks ${KEY}`).toBe("string");
      expect((messages[KEY] as string).length).toBeGreaterThan(0);
    }
    expect(CATALOGS["de-DE"][KEY]).not.toBe(CATALOGS["en-US"][KEY]);
  });

  it.each([
    ["de", "de-DE"],
    ["en-US", "en-US"],
  ] as const)("shows the translated message for locale %s", async (locale, catalog) => {
    await renderViewer({
      file: { bytes: await makeOversizedDeclaration(), name: "big.docx" },
      locale,
    });

    const expected = (CATALOGS[catalog][KEY] as string | undefined) ?? `<missing ${KEY}>`;
    const alert = await screen.findByText(expected, undefined, { timeout: 5000 });

    expect(alert).toHaveAttribute("role", "alert");
    expect(document.body.textContent).not.toContain("could not be read");
  });
});
