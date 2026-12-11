import { describe, expect, it } from "vitest";
import { buildSigningLine } from "./signingLine";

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
