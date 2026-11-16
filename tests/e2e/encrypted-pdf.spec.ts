import { expectNoSeriousA11yViolations } from "./support/a11y";
import { ENCRYPTED_PASSWORD, files } from "./support/files";
import { expect, test } from "./fixtures";

test.describe("encrypted PDF", () => {
  test("asks for the password, rejects a wrong one and opens with the right one", async ({
    viewer,
    page,
  }) => {
    await viewer.open(files.encrypted);
    const dialog = viewer.dialog("Password protected document");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("“encrypted.pdf” is encrypted.");
    await expectNoSeriousA11yViolations(page, "dialog[open]");

    const password = dialog.getByLabel("Password");
    await password.fill("wrong-password");
    await dialog.getByRole("button", { name: "Unlock" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Incorrect password. Try again.");
    // A new attempt starts with an empty field.
    await expect(password).toHaveValue("");

    await password.fill(ENCRYPTED_PASSWORD);
    await password.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(viewer.pageRegion(1)).toBeVisible();
    await expect(viewer.pageCountLabel).toHaveText("/ 2");
  });

  test("cancelling the password prompt returns to the start screen", async ({ viewer }) => {
    await viewer.open(files.encrypted);
    const dialog = viewer.dialog("Password protected document");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(viewer.emptyStateHeading).toBeVisible();
    await expect(viewer.pageRegion(1)).toHaveCount(0);
  });

  test("Escape closes the password prompt", async ({ viewer, page }) => {
    await viewer.open(files.encrypted);
    const dialog = viewer.dialog("Password protected document");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(viewer.emptyStateHeading).toBeVisible();
  });
});
