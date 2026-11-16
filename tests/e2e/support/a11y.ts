import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Options for {@link expectNoSeriousA11yViolations}. */
export interface A11yScanOptions {
  /** CSS selector that limits the scan, e.g. an open `dialog`. */
  include?: string;
  /**
   * CSS selector of rendered document content (e.g. worksheet pages). Its colours are the
   * author's, which the viewer must reproduce, so it is checked with every rule except colour
   * contrast; the viewer's own UI is still checked for contrast.
   */
  documentContent?: string;
  /**
   * CSS selector left out of every scan, e.g. a `sandbox=""` preview frame: its content is the
   * file's, and axe hangs on such frames in Chromium and WebKit.
   */
  exclude?: string;
}

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"];

// axe cannot see the background of the tooltip, a top-layer popover without pointer events, and
// measures its text against the page behind it. tooltips.spec.ts checks the tooltip's contrast.
const TOOLTIP = ".nxdv-tooltip";

// In the monorepo @axe-core/playwright is hoisted to the root and typed against the root's older
// playwright-core; it only calls Page methods both versions have.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]["page"];

/**
 * Runs axe on the page (or a part of it) and fails on serious or critical violations.
 *
 * @param page - Page under test.
 * @param options - A selector limiting the scan, or scan options.
 */
export async function expectNoSeriousA11yViolations(
  page: Page,
  options?: string | A11yScanOptions,
): Promise<void> {
  const { include, documentContent, exclude } =
    typeof options === "string" ? { include: options } : (options ?? {});
  const axePage = page as unknown as AxePage;
  let builder = new AxeBuilder({ page: axePage }).withTags(TAGS);
  if (include) builder = builder.include(include);
  if (exclude) builder = builder.exclude(exclude);
  const noContrastCheck = documentContent ? [documentContent, TOOLTIP] : [TOOLTIP];
  for (const selector of noContrastCheck) builder = builder.exclude(selector);
  const violations = [...(await builder.analyze()).violations];
  for (const selector of noContrastCheck) {
    const content = new AxeBuilder({ page: axePage })
      .withTags(TAGS)
      .include(selector)
      .disableRules(["color-contrast"]);
    if (exclude) content.exclude(exclude);
    violations.push(...(await content.analyze()).violations);
  }
  const serious = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => ({
        target: n.target.join(" "),
        html: n.html.slice(0, 160),
        summary: n.failureSummary?.split("\n").slice(0, 3).join(" "),
      })),
    }));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}
