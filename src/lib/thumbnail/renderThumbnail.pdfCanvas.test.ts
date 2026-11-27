// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { renderThumbnail } from "./renderThumbnail";

// Stands for an install with two copies of the canvas library: this package's copy is unusable
// here, while pdf.js loads its own with a plain require that the mock does not reach.
vi.mock("@napi-rs/canvas", () => ({
  createCanvas: () => {
    throw new Error("a PDF must not be drawn on a canvas of this package's copy");
  },
}));

it("draws a PDF on a canvas from pdf.js, not from this package's copy of the canvas library", async () => {
  const bytes = new Uint8Array(readFileSync("samples/documents/text.pdf"));
  const thumbnail = await renderThumbnail(bytes, { maxSize: 64 });
  expect([...thumbnail!.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(Math.max(thumbnail!.width, thumbnail!.height)).toBe(64);
});
