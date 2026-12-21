/**
 * Issue #101: the Properties panel names the author only when the annotation has one; an
 * unnamed annotation no longer reads "Author: Author".
 */
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeSquare } from "../../../tests/fixtures/factories";
import { addAnnotations } from "../../lib/model/mutations";
import { flush, makePdf, renderViewer } from "../../test/renderViewer";

async function metaFor(author: string) {
  const viewer = await renderViewer({ file: { bytes: await makePdf(1), name: "doc.pdf" } });
  const pageId = viewer.doc()!.pages[0].id;
  act(() => {
    const s = viewer.store.getState();
    s.commit((d) => addAnnotations(d, [makeSquare({ id: "a1", author, pageId })]));
    s.select({ kind: "annotation", ids: ["a1"] });
    s.openRightTab("style");
  });
  await flush();
  return document.querySelector(".ndv-style-panel .ndv-meta")?.textContent ?? "";
}

describe("StylePanel author line", () => {
  it("names a set author", async () => {
    expect(await metaFor("Alice")).toMatch(/^Author: Alice · Created:/);
  });

  it("leaves out an empty author", async () => {
    expect(await metaFor("")).toMatch(/^Created:/);
  });
});
