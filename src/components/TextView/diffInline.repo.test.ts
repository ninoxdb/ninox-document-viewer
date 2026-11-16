// @vitest-environment node
/**
 * spec-diff-inline DV3 (the separate diff pane and the own line diff are removed) and DV6 (licence records of the new
 * `@codemirror/merge` dependency). Repository checks: they read source and record files, not the running viewer.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const PACKAGE = resolve(__dirname, "../../..");
const read = (path: string) => readFileSync(path, "utf8");

/** Every file under `dir`, recursively. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe("DV3 removed parts", () => {
  it.each([
    "src/components/TextView/TextDiff.tsx",
    "src/components/TextView/useTextDiff.ts",
    "src/lib/text/diff.ts",
  ])("%s is gone", (path) => {
    expect(existsSync(join(PACKAGE, path))).toBe(false);
  });

  it("no source file or style refers to the old diff pane or line diff", () => {
    const self = relative(PACKAGE, __filename);
    const hits = filesUnder(join(PACKAGE, "src"))
      .filter((path) => relative(PACKAGE, path) !== self)
      .filter((path) =>
        /\b(TextDiff|useTextDiff|diffLines)\b|nxdv-text-diff|text\/diff["']/.test(read(path)),
      )
      .map((path) => relative(PACKAGE, path));

    expect(hits).toEqual([]);
  });
});

describe("DV6 licence records", () => {
  it("package.json lists @codemirror/merge ^6.12.3 as a dependency", () => {
    const pkg = JSON.parse(read(join(PACKAGE, "package.json"))) as {
      dependencies?: Record<string, string>;
    };

    expect(pkg.dependencies?.["@codemirror/merge"]).toMatch(/^\^6\.(1[2-9]|[2-9]\d)\.\d+$/);
  });

  it("the lockfile resolves @codemirror/merge", () => {
    const lock = JSON.parse(read(join(PACKAGE, "package-lock.json"))) as {
      packages: Record<string, { version?: string; license?: string }>;
    };
    const entry = lock.packages["node_modules/@codemirror/merge"];

    expect(entry?.version).toMatch(/^6\.\d+\.\d+$/);
    expect(entry?.license).toBe("MIT");
  });

  it("THIRD_PARTY_NOTICES.md has an MIT row for it and the dated hand check (C5)", () => {
    const notices = read(join(PACKAGE, "THIRD_PARTY_NOTICES.md"));
    const row = notices.split("\n").find((line) => /^\|\s*@codemirror\/merge\s*\|/.test(line));

    expect(row).toBeDefined();
    const cells = row!.split("|").map((cell) => cell.trim());
    expect(cells[2]).toMatch(/^6\.\d+\.\d+$/);
    expect(cells[3]).toBe("MIT");
    expect(cells[5]).toBe("Yes");
    expect(cells[6]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(notices).toMatch(/`@codemirror\/merge` checked 2026-11-08/);
  });
});
