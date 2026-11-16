import { describe, expect, it } from "vitest";
import { makeOleHeader, makeZip } from "../../../tests/fixtures/docx/factories";
import { classifyOoxmlContainer } from "./container";

const PART = "ppt/presentation.xml";

/** Overwrites the end-of-central-directory signature so the central directory cannot be found. */
function withoutCentralDirectory(zip: Uint8Array): Uint8Array {
  const copy = zip.slice();
  const view = new DataView(copy.buffer);
  for (let offset = copy.length - 22; offset >= 0; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      copy[offset] = 0;
      return copy;
    }
  }
  throw new Error("no end of central directory");
}

describe("classifyOoxmlContainer", () => {
  it("returns match for an archive containing the main part", async () => {
    const bytes = await makeZip({ "[Content_Types].xml": "<Types/>", [PART]: "<p/>" });

    expect(classifyOoxmlContainer(bytes, PART)).toBe("match");
  });

  it("accepts an ArrayBuffer and a byte view that does not start at offset 0", async () => {
    const bytes = await makeZip({ [PART]: "<p/>" });
    const padded = new Uint8Array(bytes.length + 5);
    padded.set(bytes, 5);

    expect(classifyOoxmlContainer(bytes.slice().buffer, PART)).toBe("match");
    expect(classifyOoxmlContainer(padded.subarray(5), PART)).toBe("match");
  });

  it("returns zip when only another format's part or a longer name is present", async () => {
    const word = await makeZip({ "word/document.xml": "<w/>" });
    const longer = await makeZip({ [`${PART}.bak`]: "<p/>" });

    expect(classifyOoxmlContainer(word, PART)).toBe("zip");
    expect(classifyOoxmlContainer(longer, PART)).toBe("zip");
  });

  it("returns ole for compound files", () => {
    expect(classifyOoxmlContainer(makeOleHeader(), PART)).toBe("ole");
  });

  it("returns unknown for empty, short and non-zip input", () => {
    expect(classifyOoxmlContainer(new Uint8Array(), PART)).toBe("unknown");
    expect(classifyOoxmlContainer(new Uint8Array([0x50, 0x4b, 0x03]), PART)).toBe("unknown");
    expect(classifyOoxmlContainer(new TextEncoder().encode("%PDF-1.7"), PART)).toBe("unknown");
  });

  it("falls back to local headers when the central directory is missing", async () => {
    const match = withoutCentralDirectory(await makeZip({ [PART]: "<p/>" }));
    const other = withoutCentralDirectory(await makeZip({ "a.txt": "x" }));

    expect(classifyOoxmlContainer(match, PART)).toBe("match");
    expect(classifyOoxmlContainer(other, PART)).toBe("zip");
  });
});
