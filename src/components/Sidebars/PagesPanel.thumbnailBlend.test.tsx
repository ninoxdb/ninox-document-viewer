/**
 * spec-edit-flatten-upload EF24: the page thumbnail multiplies only highlights with the page
 * content, like the page view; every other annotation (here a filled polygon with opacity 1) is
 * drawn in a normal layer so it covers the page.
 */
import { describe, expect, it } from "vitest";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { flush, makePdf, renderViewer } from "../../test/renderViewer";

const XFDF = xfdfDocument(
  '<polygon page="0" rect="100,100,300,300" name="poly" color="#0000FF" interior-color="#0000FF" opacity="1">' +
    "<vertices>100,100;300,100;200,300</vertices></polygon>" +
    '<highlight page="0" rect="100,600,300,620" name="hl" color="#FFFF00" coords="100,620,300,620,100,600,300,600" />',
);

/** True when the element or an ancestor up to the thumbnail canvas is multiply-blended. */
function isMultiplied(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = (node as HTMLElement | SVGElement).style;
    if (style?.mixBlendMode === "multiply") return true;
    if (/multiply/.test(node.getAttribute("class") ?? "")) return true;
    if (node.classList.contains("nxdv-thumb-canvas")) return false;
  }
  return false;
}

function inThumbnail(id: string): Element {
  const thumb = document.querySelector(".nxdv-thumb-canvas");
  if (!thumb) throw new Error("No thumbnail rendered");
  const el = thumb.querySelector(`[data-annotation-id="${id}"]`);
  if (!el) throw new Error(`Annotation ${id} not drawn in the thumbnail`);
  return el;
}

describe("PagesPanel thumbnail blend (EF24)", { timeout: 30000 }, () => {
  it("draws the polygon outside the multiply layer and the highlight inside it", async () => {
    const viewer = await renderViewer({
      file: { bytes: await makePdf(1), name: "doc.pdf" },
      xfdf: XFDF,
    });
    expect(
      viewer
        .doc()!
        .annotations.map((a) => a.id)
        .sort(),
    ).toEqual(["hl", "poly"]);
    viewer.store.getState().openLeftTab("pages");
    await flush();

    expect(isMultiplied(inThumbnail("hl"))).toBe(true);
    expect(isMultiplied(inThumbnail("poly"))).toBe(false);
  });
});
