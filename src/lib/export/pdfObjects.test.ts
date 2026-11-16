import { PDFDocument, PDFName, PDFNumber, PDFRef, PDFString } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import {
  AnnotFlag,
  annotFlags,
  annotsOf,
  asArray,
  asDict,
  nameOf,
  numberOf,
  numbersOf,
  parsePdfjsId,
  refsOf,
  removeRef,
} from "./pdfObjects";

async function context() {
  return (await PDFDocument.create()).context;
}

describe("parsePdfjsId", () => {
  it("parses generation 0 and other generations", () => {
    expect(parsePdfjsId("12R")).toBe(PDFRef.of(12, 0));
    expect(parsePdfjsId("12R3")).toBe(PDFRef.of(12, 3));
  });

  it("returns undefined for ids of direct objects", () => {
    expect(parsePdfjsId("pdfjs_internal_id_3")).toBeUndefined();
  });
});

describe("asDict", () => {
  it("resolves dictionaries, references and stream dictionaries", async () => {
    const ctx = await context();
    const dict = ctx.obj({ A: 1 });
    const stream = ctx.stream("x", { B: 2 });
    expect(asDict(ctx, dict)).toBe(dict);
    expect(asDict(ctx, ctx.register(dict))).toBe(dict);
    expect(asDict(ctx, stream)).toBe(stream.dict);
    expect(asDict(ctx, PDFNumber.of(1))).toBeUndefined();
    expect(asDict(ctx, undefined)).toBeUndefined();
  });
});

describe("asArray", () => {
  it("resolves arrays and references to arrays", async () => {
    const ctx = await context();
    const array = ctx.obj([1]);
    expect(asArray(ctx, ctx.register(array))).toBe(array);
    expect(asArray(ctx, ctx.obj({}))).toBeUndefined();
  });
});

describe("nameOf", () => {
  it("reads direct and indirect names", async () => {
    const ctx = await context();
    const dict = ctx.obj({ S: "GoTo", T: ctx.register(PDFName.of("Ref")), U: 3 });
    expect(nameOf(ctx, dict, "S")).toBe("GoTo");
    expect(nameOf(ctx, dict, "T")).toBe("Ref");
    expect(nameOf(ctx, dict, "U")).toBeUndefined();
  });
});

describe("numberOf", () => {
  it("reads direct and indirect numbers", async () => {
    const ctx = await context();
    const dict = ctx.obj({ A: 2, B: ctx.register(PDFNumber.of(5)), C: "x" });
    expect(numberOf(ctx, dict, "A")).toBe(2);
    expect(numberOf(ctx, dict, "B")).toBe(5);
    expect(numberOf(ctx, dict, "C")).toBeUndefined();
  });
});

describe("numbersOf", () => {
  it("reads numeric arrays and rejects mixed ones", async () => {
    const ctx = await context();
    const dict = ctx.obj({ Rect: [1, 2, 3, 4], Bad: [1, PDFString.of("x")] });
    expect(numbersOf(ctx, dict, "Rect")).toEqual([1, 2, 3, 4]);
    expect(numbersOf(ctx, dict, "Bad")).toBeUndefined();
    expect(numbersOf(ctx, dict, "Missing")).toBeUndefined();
  });
});

describe("refsOf", () => {
  it("lists references and skips direct objects", async () => {
    const ctx = await context();
    const ref = ctx.register(ctx.obj({}));
    expect(refsOf(ctx.obj([ref, 1, ctx.obj({})]))).toEqual([ref]);
    expect(refsOf(undefined)).toEqual([]);
  });
});

describe("removeRef", () => {
  it("removes every occurrence and reports whether something was removed", async () => {
    const ctx = await context();
    const ref = ctx.register(ctx.obj({}));
    const array = ctx.obj([ref, 1, ref]);
    expect(removeRef(array, ref)).toBe(true);
    expect(array.size()).toBe(1);
    expect(removeRef(array, ref)).toBe(false);
  });
});

describe("annotsOf", () => {
  it("returns the existing array or creates one", async () => {
    const ctx = await context();
    const page = ctx.obj({});
    const created = annotsOf(ctx, page);
    expect(annotsOf(ctx, page)).toBe(created);
  });
});

describe("annotFlags", () => {
  it("reads /F and defaults to 0", async () => {
    const ctx = await context();
    expect(annotFlags(ctx, ctx.obj({ F: AnnotFlag.Print | AnnotFlag.Hidden }))).toBe(6);
    expect(annotFlags(ctx, ctx.obj({}))).toBe(0);
  });
});
