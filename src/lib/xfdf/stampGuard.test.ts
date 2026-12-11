/**
 * spec-edit-flatten-upload EF7: the shared stamp appearance guard (`isStampAppearance` in
 * `ndvData.ts`) accepts image data URLs only as `data:image/png|jpeg;base64,`. The XFDF import uses
 * the same guard, so an XFDF stamp with another image data URL never reaches the model as that
 * image and the import reports it through the warning path.
 */
import { describe, expect, it, vi } from "vitest";
import { customData, xfdfElement } from "../../../tests/fixtures/xfdf/xfdf";
import { readAnnotationElement } from "./readElement";

const COMMON = `page="0" rect="10,20,110,70" name="s1" title="Anna Berg"`;

function readStamp(inner: string) {
  const warn = vi.fn();
  const result = readAnnotationElement(
    xfdfElement(`<stamp ${COMMON}>${inner}</stamp>`),
    "page-1",
    warn,
  );
  return { result, warn };
}

const ndvData = (appearance: unknown) => customData({ "ndv-data": JSON.stringify({ appearance }) });

const imageUrlOf = (result: ReturnType<typeof readStamp>["result"]) =>
  result?.type === "stamp" && result.appearance.kind === "image"
    ? result.appearance.dataUrl
    : undefined;

describe("XFDF stamp appearance guard (EF7)", () => {
  it.each([
    ["svg", "data:image/svg+xml;base64,PHN2Zy8+"],
    ["gif", "data:image/gif;base64,R0lGODlh"],
    ["webp", "data:image/webp;base64,UklGRg=="],
    ["javascript:", "javascript:alert(1)"],
    ["png without base64", "data:image/png,raw"],
  ])("rejects an ndv-data image appearance with a %s URL and warns", (_label, dataUrl) => {
    const { result, warn } = readStamp(ndvData({ kind: "image", dataUrl }));

    expect(imageUrlOf(result)).not.toBe(dataUrl);
    expect(warn).toHaveBeenCalled();
  });

  it("rejects an <imagedata> stamp whose data URL is not png or jpeg and warns", () => {
    const dataUrl = "data:image/gif;base64,R0lGODlh";

    const { result, warn } = readStamp(`<imagedata>${dataUrl}</imagedata>`);

    expect(imageUrlOf(result)).not.toBe(dataUrl);
    expect(warn).toHaveBeenCalled();
  });

  it.each([
    ["png", "data:image/png;base64,AAAA"],
    ["jpeg", "data:image/jpeg;base64,/9j/"],
  ])("keeps an ndv-data image appearance with a %s data URL", (_label, dataUrl) => {
    const { result, warn } = readStamp(ndvData({ kind: "image", dataUrl }));

    expect(imageUrlOf(result)).toBe(dataUrl);
    expect(warn).not.toHaveBeenCalled();
  });
});
