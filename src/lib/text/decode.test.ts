import { describe, expect, it } from "vitest";
import { latin1, utf16, utf8 } from "../../../tests/fixtures/text/factories";
import { decodeText, encodeText, isLikelyText } from "./decode";

describe("isLikelyText", () => {
  it("accepts valid UTF-8", () => {
    expect(isLikelyText(utf8("Grüße aus Berlin\n"))).toBe(true);
  });

  it("accepts UTF-16 with a byte order mark although it contains NUL bytes", () => {
    expect(isLikelyText(utf16("abc", "le"))).toBe(true);
    expect(isLikelyText(utf16("abc", "be"))).toBe(true);
  });

  it("rejects an empty file", () => {
    expect(isLikelyText(new Uint8Array(0))).toBe(false);
  });

  it("rejects bytes with a NUL in the first 8 KB", () => {
    expect(isLikelyText(Uint8Array.of(0x61, 0x00, 0x62))).toBe(false);
  });

  it("accepts a NUL byte after the first 8 KB in otherwise valid UTF-8", () => {
    const bytes = utf8(`${"a".repeat(8192)}\0b`);

    expect(isLikelyText(bytes)).toBe(true);
  });

  it("rejects bytes that are not valid UTF-8", () => {
    expect(isLikelyText(latin1("Grüße"))).toBe(false);
  });
});

describe("decodeText", () => {
  it("decodes UTF-8 without byte order mark", () => {
    expect(decodeText(utf8("Grüße"))).toEqual({
      text: "Grüße",
      bom: false,
      lineEnding: "\n",
      encoding: "utf-8",
    });
  });

  it("drops a UTF-8 byte order mark and remembers it", () => {
    expect(decodeText(utf8("abc", true))).toEqual({
      text: "abc",
      bom: true,
      lineEnding: "\n",
      encoding: "utf-8",
    });
  });

  it("decodes UTF-16 little endian", () => {
    expect(decodeText(utf16("Grüße", "le"))).toEqual({
      text: "Grüße",
      bom: true,
      lineEnding: "\n",
      encoding: "utf-16le",
    });
  });

  it("decodes UTF-16 big endian", () => {
    expect(decodeText(utf16("Grüße", "be")).text).toBe("Grüße");
  });

  it("falls back to Windows-1252 for invalid UTF-8", () => {
    expect(decodeText(Uint8Array.of(0x80, 0x20, 0xe4)).text).toBe("€ ä");
  });

  it("normalises CRLF line endings and remembers them", () => {
    expect(decodeText(utf8("a\r\nb\r\n"))).toEqual({
      text: "a\nb\n",
      bom: false,
      lineEnding: "\r\n",
      encoding: "utf-8",
    });
  });

  it("normalises lone CR line endings to LF", () => {
    expect(decodeText(utf8("a\rb"))).toEqual({
      text: "a\nb",
      bom: false,
      lineEnding: "\n",
      encoding: "utf-8",
    });
  });

  it("decodes an empty file", () => {
    expect(decodeText(new Uint8Array(0))).toEqual({
      text: "",
      bom: false,
      lineEnding: "\n",
      encoding: "utf-8",
    });
  });
});

describe("encodeText", () => {
  it("encodes as UTF-8 with LF line endings", () => {
    expect(encodeText("a\nä", { bom: false, lineEnding: "\n" })).toEqual(utf8("a\nä"));
  });

  it("restores CRLF line endings", () => {
    expect(encodeText("a\nb\n", { bom: false, lineEnding: "\r\n" })).toEqual(utf8("a\r\nb\r\n"));
  });

  it("writes a UTF-8 byte order mark when the original had one", () => {
    expect(encodeText("abc", { bom: true, lineEnding: "\n" })).toEqual(utf8("abc", true));
  });

  it("encodes empty text without byte order mark as zero bytes", () => {
    expect(encodeText("", { bom: false, lineEnding: "\n" })).toHaveLength(0);
  });

  it("round-trips a CRLF file with byte order mark unchanged", () => {
    const original = utf8("one\r\ntwo\r\n", true);

    expect(encodeText(decodeText(original).text, decodeText(original))).toEqual(original);
  });
});

// spec-lock-text-diff LT12/LT13: the decoder records the source encoding (only UTF-8 is editable) and writes a file
// with mixed line endings with its dominant style. Assumed field name: `DecodedText.encoding`.
describe("decodeText source encoding (LT12)", () => {
  it.each([
    ["UTF-8", new TextEncoder().encode("grüße\n"), "utf-8"],
    ["UTF-8 with BOM", new Uint8Array([0xef, 0xbb, 0xbf, 0x61]), "utf-8"],
    ["ASCII", new TextEncoder().encode("plain"), "utf-8"],
    ["UTF-16 LE", new Uint8Array([0xff, 0xfe, 0x61, 0x00]), "utf-16le"],
    ["UTF-16 BE", new Uint8Array([0xfe, 0xff, 0x00, 0x61]), "utf-16be"],
    ["Windows-1252", new Uint8Array([0x67, 0x72, 0xfc, 0xdf, 0x65]), "windows-1252"],
  ])("records %s", (_case, bytes, encoding) => {
    expect((decodeText(bytes) as { encoding?: string }).encoding).toBe(encoding);
  });
});

describe("decodeText dominant line ending (LT13)", () => {
  it.each([
    ["mostly LF with one CRLF", "a\r\nb\nc\nd\n", "\n"],
    ["mostly CRLF with one LF", "a\r\nb\r\nc\nd\r\n", "\r\n"],
    ["only CRLF", "a\r\nb\r\n", "\r\n"],
    ["only LF", "a\nb\n", "\n"],
  ])("%s", (_case, text, lineEnding) => {
    expect(decodeText(new TextEncoder().encode(text)).lineEnding).toBe(lineEnding);
  });
});
