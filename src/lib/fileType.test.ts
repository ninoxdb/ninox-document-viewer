import { describe, expect, it } from "vitest";
import { makeHeader } from "../../tests/fixtures/libFactories";
import {
  detectFileKind,
  detectImageFormat,
  imageMimeType,
  withExtension,
  type ImageFormat,
} from "./fileType";

const ftyp = (brand: string) => makeHeader([0, 0, 0, 0x18, "ftyp", brand]);

describe("detectImageFormat", () => {
  it.each<[string, Uint8Array, ImageFormat]>([
    ["PNG", makeHeader([0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a]), "png"],
    ["JPEG", makeHeader([0xff, 0xd8, 0xff, 0xe0]), "jpeg"],
    ["GIF", makeHeader(["GIF89a"]), "gif"],
    ["BMP", makeHeader(["BM"]), "bmp"],
    ["WebP", makeHeader(["RIFF", 0, 0, 0, 0, "WEBP"]), "webp"],
    ["little-endian TIFF", makeHeader(["II*", 0]), "tiff"],
    ["big-endian TIFF", makeHeader(["MM", 0, "*"]), "tiff"],
    ["AVIF", ftyp("avif"), "avif"],
    ["AVIF sequence", ftyp("avis"), "avif"],
    ["HEIC", ftyp("heic"), "heic"],
    ["HEIF mif1", ftyp("mif1"), "heic"],
    ["HEIF sequence msf1", ftyp("msf1"), "heic"],
  ])("recognises %s", (_name, bytes, format) => {
    expect(detectImageFormat(bytes)).toBe(format);
  });

  it("returns null for fewer than 12 bytes", () => {
    const bytes = makeHeader([0x89, "PNG"], 11).subarray(0, 11);

    expect(detectImageFormat(bytes)).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(detectImageFormat(new Uint8Array(0))).toBeNull();
  });

  it("returns null for an unknown ftyp brand", () => {
    expect(detectImageFormat(ftyp("isom"))).toBeNull();
  });

  it("returns null for a RIFF container that is not WebP", () => {
    expect(detectImageFormat(makeHeader(["RIFF", 0, 0, 0, 0, "WAVE"]))).toBeNull();
  });

  it("returns null for unrecognised bytes", () => {
    expect(detectImageFormat(makeHeader(["hello world!"]))).toBeNull();
  });
});

describe("detectFileKind", () => {
  it("detects a DWG file by its version header", () => {
    expect(detectFileKind(makeHeader(["AC1032", 0, 0]), "plan.bin")).toBe("dwg");
    expect(detectFileKind(makeHeader(["AC1015"]), "plan.dwg")).toBe("dwg");
    expect(detectFileKind(makeHeader(["AC2.10"]), "old.dwg")).toBe("dwg");
  });

  it("does not take other AC prefixes for DWG", () => {
    expect(detectFileKind(makeHeader(["AC1999 notes"]), "notes.txt")).toBe("text");
  });

  it("detects an ASCII DXF by its first group codes", () => {
    expect(detectFileKind(makeHeader(["  0\r\nSECTION\r\n  2\r\nHEADER\r\n"]), "x")).toBe("dxf");
  });

  it("detects an ASCII DXF that starts with a comment", () => {
    const bytes = makeHeader(["999\nmade by a tool\n0\nSECTION\n2\nENTITIES\n"]);

    expect(detectFileKind(bytes, "drawing")).toBe("dxf");
  });

  it("tolerates trailing spaces and blank lines around the first group codes", () => {
    const bytes = makeHeader(["\n\n999 \t\r\ncomment\r\n\n0 \t\r\n\nSECTION \r\n"]);

    expect(detectFileKind(bytes, "drawing")).toBe("dxf");
  });

  it("does not take long runs of line breaks for a DXF", () => {
    expect(detectFileKind(makeHeader(["999\n\n", "\n".repeat(1000)]), "x.bin")).toBe("text");
    expect(detectFileKind(makeHeader(["0\n", "\n".repeat(1000)]), "x.bin")).toBe("text");
  });

  it("detects a binary DXF by its sentinel", () => {
    expect(detectFileKind(makeHeader(["AutoCAD Binary DXF\r\n", 0x1a, 0]), "x.bin")).toBe("dxf");
  });

  it("detects a DXF by its extension", () => {
    expect(detectFileKind(makeHeader(["not a DXF header"]), "Plan.DXF")).toBe("dxf");
  });

  it("treats other text with SECTION as text", () => {
    expect(detectFileKind(makeHeader(["SECTION 0\n"]), "notes.txt")).toBe("text");
  });

  it("detects a PDF by its header", () => {
    expect(detectFileKind(makeHeader(["%PDF-1.7"]), "file.bin")).toBe("pdf");
  });

  it("detects a PDF header preceded by junk within the first 1024 bytes", () => {
    const bytes = makeHeader([" ".repeat(500), "%PDF-1.4"]);

    expect(detectFileKind(bytes, "scan")).toBe("pdf");
  });

  it("ignores a PDF header after the first 1024 bytes", () => {
    const bytes = makeHeader([" ".repeat(1024), "%PDF-1.4", 0]);

    expect(detectFileKind(bytes, "scan")).toBe("unknown");
  });

  it("detects images by content regardless of the name", () => {
    expect(detectFileKind(makeHeader([0xff, 0xd8, 0xff]), "photo.pdf")).toBe("image");
  });

  it("detects a ZIP file named .docx as docx", () => {
    expect(detectFileKind(makeHeader(["PK", 3, 4]), "Report.DOCX")).toBe("docx");
  });

  it("does not treat a ZIP file with another extension as docx", () => {
    expect(detectFileKind(makeHeader(["PK", 3, 4]), "archive.zip")).toBe("unknown");
  });

  it("does not treat a non-ZIP file named .docx as docx", () => {
    expect(detectFileKind(makeHeader(["plain text"]), "fake.docx")).toBe("unknown");
  });

  it("detects a ZIP file named .pptx as pptx", () => {
    expect(detectFileKind(makeHeader(["PK", 3, 4]), "Review.PPTX")).toBe("pptx");
  });

  it("does not treat a non-ZIP file named .pptx as pptx", () => {
    expect(detectFileKind(makeHeader(["plain text"]), "fake.pptx")).toBe("unknown");
  });

  it("detects a ZIP file named .xlsx as xlsx", () => {
    expect(detectFileKind(makeHeader(["PK", 3, 4]), "Budget.XLSX")).toBe("xlsx");
  });

  it("does not treat a non-ZIP file named .xlsx as xlsx", () => {
    expect(detectFileKind(makeHeader(["plain text"]), "fake.xlsx")).toBe("unknown");
  });

  it("detects XFDF by file name", () => {
    expect(detectFileKind(makeHeader(["anything"]), "notes.XFDF")).toBe("xfdf");
  });

  it("detects XFDF by its root element", () => {
    const bytes = makeHeader(['<?xml version="1.0"?><xfdf xmlns="http://ns.adobe.com/xfdf/">']);

    expect(detectFileKind(bytes, "notes.xml")).toBe("xfdf");
  });

  it("detects XFDF with a bare root element", () => {
    expect(detectFileKind(makeHeader(["<xfdf>"]), "notes.xml")).toBe("xfdf");
  });

  it("does not match elements that only start with xfdf, so the .xml file opens as text", () => {
    expect(detectFileKind(makeHeader(["<xfdfx>"]), "notes.xml")).toBe("text");
  });

  it("detects a file with a known text extension as text", () => {
    expect(detectFileKind(makeHeader(["# Title"]), "README.md")).toBe("text");
  });

  it("detects an XML file that is not XFDF as text", () => {
    expect(detectFileKind(makeHeader(["<?xml version='1.0'?><root/>"]), "data.xml")).toBe("text");
  });

  it("prefers XFDF over text for an .xml file with an xfdf root", () => {
    expect(detectFileKind(makeHeader(["<xfdf>"]), "notes.xml")).toBe("xfdf");
  });

  it("detects UTF-8 content with an unknown extension as text", () => {
    expect(detectFileKind(new TextEncoder().encode("hello"), "notes.xyz")).toBe("text");
  });

  it("does not treat binary content with an unknown extension as text", () => {
    expect(detectFileKind(makeHeader(["hello"]), "data.bin")).toBe("unknown");
  });

  it("returns unknown for empty input with an empty name", () => {
    expect(detectFileKind(new Uint8Array(0), "")).toBe("unknown");
  });
});

describe("imageMimeType", () => {
  it("maps jpeg to image/jpeg", () => {
    expect(imageMimeType("jpeg")).toBe("image/jpeg");
  });

  it.each<ImageFormat>(["png", "gif", "bmp", "webp", "heic", "avif", "tiff"])(
    "maps %s to the matching image/ subtype",
    (format) => {
      expect(imageMimeType(format)).toBe(`image/${format}`);
    },
  );
});

describe("withExtension", () => {
  it("replaces the existing extension", () => {
    expect(withExtension("report.pdf", "png")).toBe("report.png");
  });

  it("replaces only the last extension", () => {
    expect(withExtension("archive.tar.gz", "zip")).toBe("archive.tar.zip");
  });

  it("appends the extension when there is none", () => {
    expect(withExtension("report", "pdf")).toBe("report.pdf");
  });

  it("keeps a leading dot as part of the name", () => {
    expect(withExtension(".hidden", "pdf")).toBe(".hidden.pdf");
  });

  it("uses 'document' for an empty name", () => {
    expect(withExtension("", "pdf")).toBe("document.pdf");
  });
});
