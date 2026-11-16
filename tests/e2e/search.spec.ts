import { files } from "./support/files";
import { expect, test } from "./fixtures";

test.describe("search", () => {
  test.beforeEach(async ({ viewer }) => {
    await viewer.openDocument(files.text, 3);
    await viewer.topBarButton("Search").click();
  });

  test("finds all matches across pages and steps through them", async ({ viewer, page }) => {
    const search = page.getByRole("search");
    const input = search.getByRole("searchbox", { name: "Search in document" });
    await expect(input).toBeFocused();
    await input.fill("zebra");
    await expect(search.getByText("1 of 3")).toBeVisible();
    await expect(viewer.pageInput).toHaveValue("1");

    await search.getByRole("button", { name: "Next match" }).click();
    await expect(search.getByText("2 of 3")).toBeVisible();
    await expect(viewer.pageRegion(2)).toBeInViewport();

    await input.press("Enter");
    await expect(search.getByText("3 of 3")).toBeVisible();
    await expect(viewer.pageRegion(3)).toBeInViewport();

    // Wraps around to the first match.
    await search.getByRole("button", { name: "Next match" }).click();
    await expect(search.getByText("1 of 3")).toBeVisible();

    await search.getByRole("button", { name: "Previous match" }).click();
    await expect(search.getByText("3 of 3")).toBeVisible();
    await input.press("Shift+Enter");
    await expect(search.getByText("2 of 3")).toBeVisible();
  });

  test("highlights the matches on the page", async ({ viewer, page }) => {
    await page.getByRole("searchbox", { name: "Search in document" }).fill("synthetic report");
    await expect(page.getByRole("search").getByText("1 of 4")).toBeVisible();
    // Match highlights are decorative; the page area turns highlighted pixels on, compare screenshots.
    const page1 = viewer.pageRegion(1);
    const withHighlights = await page1.screenshot();
    await page.getByRole("search").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("search")).toBeHidden();
    await expect
      .poll(async () => Buffer.compare(await page1.screenshot(), withHighlights))
      .not.toBe(0);
  });

  test("respects match case and whole words", async ({ page }) => {
    const search = page.getByRole("search");
    const input = search.getByRole("searchbox", { name: "Search in document" });
    await input.fill("Zebra");
    await expect(search.getByText("1 of 3")).toBeVisible();
    await search.getByRole("button", { name: "Match case" }).click();
    await expect(search.getByText("No matches")).toBeVisible();
    await search.getByRole("button", { name: "Match case" }).click();
    await input.fill("zeb");
    await expect(search.getByText("1 of 3")).toBeVisible();
    await search.getByRole("button", { name: "Whole words" }).click();
    await expect(search.getByText("No matches")).toBeVisible();
  });

  test("reports no matches and disables stepping", async ({ page }) => {
    const search = page.getByRole("search");
    await search.getByRole("searchbox", { name: "Search in document" }).fill("nonexistentword");
    await expect(search.getByText("No matches")).toBeVisible();
    await expect(search.getByRole("button", { name: "Next match" })).toBeDisabled();
    await expect(search.getByRole("button", { name: "Previous match" })).toBeDisabled();
  });

  test("finds a word that occurs on one page only and jumps there", async ({ viewer, page }) => {
    await page.getByRole("searchbox", { name: "Search in document" }).fill("quokka");
    await expect(page.getByRole("search").getByText("1 of 1")).toBeVisible();
    await expect(viewer.pageRegion(2)).toBeInViewport();
  });

  test("Escape closes the search bar", async ({ page }) => {
    const input = page.getByRole("searchbox", { name: "Search in document" });
    await input.press("Escape");
    await expect(page.getByRole("search")).toBeHidden();
  });
});
