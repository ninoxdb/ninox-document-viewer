// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const readFile = vi.hoisted(() => vi.fn());
vi.mock("node:fs/promises", () => ({ readFile }));

const { nodeFontProvider } = await import("./fonts.node");

describe("nodeFontProvider", () => {
  it("caches a font file and reads it again after a failed read", async () => {
    const provider = nodeFontProvider();
    readFile.mockRejectedValueOnce(new Error("busy"));
    await expect(provider.load("Helvetica", false, false)).rejects.toThrow("busy");
    readFile.mockResolvedValue(Buffer.from([1, 2, 3]));
    expect(await provider.load("Helvetica", false, false)).toEqual(new Uint8Array([1, 2, 3]));
    await provider.load("Helvetica", false, false);
    expect(readFile).toHaveBeenCalledTimes(2);
    expect(String(readFile.mock.calls[0][0])).toMatch(/noto-sans.*\.woff$/);
  });
});
