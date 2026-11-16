/**
 * S3 (hardening spec): shared check of the sizes a ZIP archive declares in its central directory,
 * used by the DOCX renderer with the same limits as the XLSX reader.
 */
import { describe, expect, it } from "vitest";
import { makeMinimalDocx, makeZip } from "../../../tests/fixtures/docx/factories";
import { DEFAULT_PACKAGE_LIMITS } from "../xlsx/package";
import { exceedsZipLimits } from "./zipLimits";

const LIMITS = { maxPartBytes: 1000, maxTotalBytes: 2500 };

/** Rewrites the uncompressed size each central-directory entry declares, in entry order. */
function declareSizes(bytes: Uint8Array, sizes: number[]): Uint8Array {
  const copy = new Uint8Array(bytes);
  const view = new DataView(copy.buffer);
  let eocd = copy.length - 22;
  while (view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  for (let entry = 0; entry < count; entry++) {
    view.setUint32(offset + 24, sizes[entry] ?? sizes[sizes.length - 1], true);
    offset +=
      46 +
      view.getUint16(offset + 28, true) +
      view.getUint16(offset + 30, true) +
      view.getUint16(offset + 32, true);
  }
  return copy;
}

async function threeParts(): Promise<Uint8Array> {
  return makeZip({ "a.xml": "<a/>", "b.xml": "<b/>", "c.bin": "c" });
}

describe("exceedsZipLimits", () => {
  it("accepts an archive whose declared sizes are within the limits", async () => {
    expect(exceedsZipLimits(await threeParts(), LIMITS)).toBe(false);
  });

  it("accepts sizes exactly at the limits", async () => {
    const bytes = declareSizes(await threeParts(), [1000, 1000, 500]);

    expect(exceedsZipLimits(bytes, LIMITS)).toBe(false);
  });

  it("rejects one part that declares more than the part limit", async () => {
    const bytes = declareSizes(await threeParts(), [1001, 1, 1]);

    expect(exceedsZipLimits(bytes, LIMITS)).toBe(true);
  });

  it("rejects parts that are each small but declare more than the total limit together", async () => {
    const bytes = declareSizes(await threeParts(), [1000, 1000, 501]);

    expect(exceedsZipLimits(bytes, LIMITS)).toBe(true);
  });

  it("counts every entry, not only XML parts", async () => {
    const bytes = declareSizes(await threeParts(), [1, 1, 5000]);

    expect(exceedsZipLimits(bytes, LIMITS)).toBe(true);
  });

  it("uses the XLSX package limits by default", async () => {
    const within = declareSizes(await threeParts(), [DEFAULT_PACKAGE_LIMITS.maxPartBytes, 1, 1]);
    const over = declareSizes(await threeParts(), [DEFAULT_PACKAGE_LIMITS.maxPartBytes + 1, 1, 1]);

    expect(exceedsZipLimits(within)).toBe(false);
    expect(exceedsZipLimits(over)).toBe(true);
  });

  it("accepts a real minimal DOCX with the default limits", async () => {
    expect(exceedsZipLimits(await makeMinimalDocx())).toBe(false);
  });

  it.each([
    ["empty input", new Uint8Array(0)],
    ["bytes that are not a ZIP archive", new Uint8Array([1, 2, 3, 4, 5])],
    ["an archive without a central directory", new Uint8Array(64)],
  ])("does not throw for %s and reports no excess", (_name, bytes) => {
    expect(exceedsZipLimits(bytes, LIMITS)).toBe(false);
  });
});
