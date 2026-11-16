import { PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { destinationPage, destinationSlot, resolveDestination } from "./destinations";

async function docWithPage() {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  return { doc, page, context: doc.context };
}

describe("destinationSlot", () => {
  it("finds /Dest and GoTo actions", async () => {
    const { context } = await docWithPage();
    const withDest = context.obj({ Dest: [] });
    const action = context.obj({ S: "GoTo", D: [] });
    const withAction = context.obj({ A: action });
    expect(destinationSlot(context, withDest)).toEqual({ holder: withDest, key: "Dest" });
    expect(destinationSlot(context, withAction)).toEqual({ holder: action, key: "D" });
  });

  it("ignores other actions and missing destinations", async () => {
    const { context } = await docWithPage();
    expect(
      destinationSlot(context, context.obj({ A: { S: "URI", URI: PDFString.of("x") } })),
    ).toBeUndefined();
    expect(destinationSlot(context, context.obj({}))).toBeUndefined();
  });
});

describe("resolveDestination", () => {
  it("returns explicit arrays, also behind references", async () => {
    const { doc, page, context } = await docWithPage();
    const array = context.obj([page.ref, PDFName.of("Fit")]);
    expect(resolveDestination(doc, array)).toBe(array);
    expect(resolveDestination(doc, context.register(array))).toBe(array);
  });

  it("resolves names through the catalog /Dests dictionary", async () => {
    const { doc, page, context } = await docWithPage();
    doc.catalog.set(
      PDFName.of("Dests"),
      context.obj({ Intro: { D: [page.ref, PDFName.of("Fit")] } }),
    );
    expect(destinationPage(doc, PDFName.of("Intro"))).toBe(page.ref);
  });

  it("resolves strings through the /Names /Dests tree, including kids", async () => {
    const { doc, page, context } = await docWithPage();
    const leaf = context.obj({
      Names: [PDFHexString.fromText("chapter"), [page.ref, PDFName.of("Fit")]],
    });
    const root = context.obj({
      Kids: [
        context.register(context.obj({ Names: [PDFString.of("other"), []] })),
        context.register(leaf),
      ],
    });
    doc.catalog.set(PDFName.of("Names"), context.obj({ Dests: root }));
    expect(destinationPage(doc, PDFString.of("chapter"))).toBe(page.ref);
    expect(resolveDestination(doc, PDFString.of("missing"))).toBeUndefined();
  });

  it("returns undefined for unresolvable destinations", async () => {
    const { doc } = await docWithPage();
    expect(resolveDestination(doc, PDFName.of("Nowhere"))).toBeUndefined();
    expect(resolveDestination(doc, PDFString.of("nowhere"))).toBeUndefined();
    expect(resolveDestination(doc, undefined)).toBeUndefined();
  });
});

describe("destinationPage", () => {
  it("returns undefined for numeric page destinations", async () => {
    const { doc, context } = await docWithPage();
    expect(destinationPage(doc, context.obj([0, PDFName.of("Fit")]))).toBeUndefined();
  });
});
