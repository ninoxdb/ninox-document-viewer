import { describe, expect, it } from "vitest";
import { buildSigningLine, parseSigningLine } from "./signingLine";

const NOW = new Date("2026-03-04T05:06:59Z");

describe("buildSigningLine", () => {
  it("builds the line in UTC", () => {
    expect(buildSigningLine("Anna Berg", "u-anna", NOW)).toBe(
      "Signed with NinoxDocumentViewer | Anna Berg [u-anna] | 2026-03-04 05:06 UTC",
    );
  });

  // Security pass S2: a display name must not fake another user id or time.
  it("removes separators, id brackets and control characters from the name", () => {
    const line = buildSigningLine("Anna [u-17] | 2026-01-01 09:00\nX", "u-99", NOW);

    expect(line).toBe(
      "Signed with NinoxDocumentViewer | Anna u-17 2026-01-01 09:00 X [u-99] | 2026-03-04 05:06 UTC",
    );
    expect(line.match(/\|/g)).toHaveLength(2);
    expect(line.match(/\[/g)).toHaveLength(1);
  });

  it("uses the host's product label and cleans it like the name", () => {
    expect(buildSigningLine("Anna Berg", "u-anna", NOW, "Acme Docs")).toBe(
      "Signed with Acme Docs | Anna Berg [u-anna] | 2026-03-04 05:06 UTC",
    );
    expect(buildSigningLine("Anna Berg", "u-anna", NOW, "A | B\n[x]")).toContain(
      "Signed with A B x | Anna",
    );
    expect(buildSigningLine("Anna Berg", "u-anna", NOW, " | ")).toContain(
      "Signed with NinoxDocumentViewer |",
    );
  });

  it("cuts the cleaned name to 60 characters", () => {
    const line = buildSigningLine("x".repeat(80), "u1", NOW);

    expect(line).toContain(` ${"x".repeat(60)} [u1]`);
  });
});

describe("parseSigningLine", () => {
  const NONE = { name: null, userId: null, time: null };

  it("reads the parts of lines built by buildSigningLine", () => {
    const cases: [string, string, Date, string?][] = [
      ["Anna Berg", "u-anna", NOW],
      ["Jörg Müller-Lüdenscheidt", "42", new Date("2028-02-29T23:59:00Z"), "My App"],
      ["", "u-empty", NOW],
      ["Anna [u-17] | 2026-01-01 09:00", "u-99", NOW],
      ["x".repeat(80), "u-long", NOW],
    ];
    for (const [name, id, at, label] of cases) {
      const parts = parseSigningLine(buildSigningLine(name, id, at, label));
      expect(parts.userId).toBe(id);
      expect(parts.time).toBe(`${at.toISOString().slice(0, 16)}:00.000Z`);
      expect(parts.name).toBe(
        name
          .replace(/[|[\]]/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 60),
      );
    }
  });

  it("returns quickly with null parts for a 100k-character hostile line", () => {
    const hostile = [
      "Signed with " + " | [x] | ".repeat(11_000) + "!",
      "Signed with " + "x".repeat(100_000),
    ];
    for (const line of hostile) {
      const start = performance.now();
      expect(parseSigningLine(line)).toEqual(NONE);
      expect(performance.now() - start).toBeLessThan(50);
    }
  });

  it("gives a null time for impossible dates and times", () => {
    for (const time of [
      "2026-13-45 99:99",
      "2026-02-30 10:00",
      "2027-02-29 10:00",
      "2026-01-01 24:00",
      "2026-01-01 10:60",
    ]) {
      expect(parseSigningLine(`Signed with V | Anna [u-1] | ${time} UTC`)).toEqual({
        name: "Anna",
        userId: "u-1",
        time: null,
      });
    }
  });

  it("gives null parts, never wrong ones, for extra pipes and brackets", () => {
    for (const line of [
      "Signed with V | Name | With | Pipes [id] | 2026-01-01 10:00 UTC",
      "Signed with V | A [b] [c] | 2026-01-01 10:00 UTC",
      "Signed with V | A [b]c] | 2026-01-01 10:00 UTC",
      "Signed with V | A]b [c] | 2026-01-01 10:00 UTC",
      "Signed with V [x] | A [c] | 2026-01-01 10:00 UTC",
      "Signed with V | A [c] | 2026-01-01 10:00 UTC | extra",
      "Signed with V | A[c] | 2026-01-01 10:00 UTC",
      "Signed with V | A c | 2026-01-01 10:00 UTC",
      "Signed with V | A [c] | 2026-01-01 10:00 UTC\n",
      "Signed with  | A [c] | 2026-01-01 10:00 UTC",
      "signed with V | A [c] | 2026-01-01 10:00 UTC",
    ]) {
      expect(parseSigningLine(line), line).toEqual(NONE);
    }
  });

  it("ignores lines longer than the stored limit", () => {
    const line = buildSigningLine("Anna", "u-" + "1".repeat(300), NOW);
    expect(parseSigningLine(line)).toEqual(NONE);
  });
});
