// @vitest-environment node
import { describe, expect, it } from "vitest";
import { nodeFontProvider } from "../../../tests/fixtures/export/fonts";
import { ExportError } from "./types";
import { toSfnt } from "./woff";

function woffHeader(numTables: number, signature = 0x774f4646): Uint8Array {
  const bytes = new Uint8Array(44 + numTables * 20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, signature);
  view.setUint32(4, 0x00010000);
  view.setUint16(12, numTables);
  return bytes;
}

describe("toSfnt", () => {
  it("unpacks a WOFF font into a TrueType program", async () => {
    const woff = await nodeFontProvider().load("Helvetica", false, false);

    const ttf = await toSfnt(woff);

    const view = new DataView(ttf.buffer, ttf.byteOffset);
    expect(view.getUint32(0)).toBe(0x00010000);
    expect(view.getUint16(4)).toBe(new DataView(woff.buffer, woff.byteOffset).getUint16(12));
    expect(ttf.byteLength % 4).toBe(0);
  });

  it("returns sfnt input unchanged", async () => {
    const ttf = Uint8Array.from([0, 1, 0, 0, 1, 2, 3]);
    expect(await toSfnt(ttf)).toBe(ttf);
  });

  it("keeps tables that WOFF stored uncompressed", async () => {
    const bytes = new Uint8Array(44 + 20 + 4);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x774f4646);
    view.setUint32(4, 0x00010000);
    view.setUint16(12, 1);
    view.setUint32(44, 0x74657374); // "test"
    view.setUint32(48, 64);
    view.setUint32(52, 4);
    view.setUint32(56, 4);
    bytes.set([9, 8, 7, 6], 64);

    const ttf = await toSfnt(bytes);

    expect(Array.from(ttf.subarray(28, 32))).toEqual([9, 8, 7, 6]);
  });

  it("rejects WOFF2 and empty files", async () => {
    await expect(toSfnt(woffHeader(0, 0x774f4632))).rejects.toMatchObject({ code: "FONT_FORMAT" });
    await expect(toSfnt(new Uint8Array(2))).rejects.toBeInstanceOf(ExportError);
  });

  it("rejects truncated WOFF files", async () => {
    await expect(toSfnt(woffHeader(0).subarray(0, 20))).rejects.toMatchObject({
      code: "FONT_FORMAT",
    });
    await expect(toSfnt(woffHeader(3).subarray(0, 50))).rejects.toMatchObject({
      code: "FONT_FORMAT",
    });
    const pastEnd = woffHeader(1);
    new DataView(pastEnd.buffer).setUint32(48, 1000);
    new DataView(pastEnd.buffer).setUint32(52, 10);
    await expect(toSfnt(pastEnd)).rejects.toMatchObject({ code: "FONT_FORMAT" });
  });

  it("rejects tables that inflate to the wrong length", async () => {
    const compressed = Uint8Array.from([
      0x78, 0x9c, 0x63, 0x60, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01,
    ]); // zlib("\0")
    const bytes = new Uint8Array(64 + compressed.length);
    bytes.set(woffHeader(1));
    const view = new DataView(bytes.buffer);
    view.setUint32(48, 64);
    view.setUint32(52, compressed.length);
    view.setUint32(56, 50);
    bytes.set(compressed, 64);

    await expect(toSfnt(bytes)).rejects.toMatchObject({ code: "FONT_FORMAT" });
  });
});
