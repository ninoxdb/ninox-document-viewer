/**
 * spec-lock-text-diff LT2/LT3 (viewer): "Lock" on every entry of the Versions tab for writers (the current entry's only
 * action), absent once locked; confirm "Lock version k? A locked version can no longer be deleted. This cannot be
 * undone."; a "Locked" badge with tooltip "Locked by <by> on <date>"; no unlock anywhere; a locked archived version has
 * no Delete in the Versions tab or the version bar.
 * Assumed interface: `VersioningHost.lock(n)`, `VersionEntry.locked/lockedBy/lockedAt` (spec Interfaces).
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { actionNames, flush, makePdf, openDialog, renderViewer } from "../../test/renderViewer";
import {
  DAY,
  T0,
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  setViewerWidth,
  versionItem,
} from "../../test/versioning";
import type { VersionEntry, VersioningHost } from "./NinoxDocumentViewer";

installViewerWidth();

type LockEntry = VersionEntry & { locked?: boolean; lockedBy?: string; lockedAt?: number };

/** Current 4 (unlocked), 3 locked by Ben Kurz, 2 and 1 unlocked. */
function lockedEntries(currentLocked = false): LockEntry[] {
  return [
    { n: 4, current: true, byName: "Anna Berg", at: T0 + 3 * DAY, locked: currentLocked },
    {
      n: 3,
      current: false,
      byName: "Ben Kurz",
      at: T0 + 2 * DAY,
      locked: true,
      lockedBy: "Ben Kurz",
      lockedAt: T0 + 5 * DAY,
    },
    { n: 2, current: false, byName: "", at: T0 + DAY },
    { n: 1, current: false, byName: "Anna Berg", at: T0 },
  ];
}

function lockHost(
  options: { canWrite?: boolean; canDelete?: boolean; currentLocked?: boolean } = {},
) {
  const host = fakeVersioningHost({
    canWrite: options.canWrite,
    canDelete: options.canDelete,
    entries: lockedEntries(options.currentLocked),
  });
  return Object.assign(host, { lock: vi.fn(async (_n: number) => undefined) });
}

async function openPdf(versioning: VersioningHost) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(2), name: "Report.pdf" },
    versioning,
  });
  await flush();
  return viewer;
}

async function row(n: number) {
  const panel = await openVersionsTab();
  return waitFor(() => versionItem(panel, n));
}

const buttonNames = (el: HTMLElement) =>
  within(el)
    .queryAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "");

/** The dialog's confirming button (not Cancel/Close). */
const confirmButton = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("button")
    .filter((b) => !/cancel|close/i.test(b.getAttribute("aria-label") ?? b.textContent ?? ""))
    .at(-1)!;

describe("NinoxDocumentViewer locked versions (LT2, LT3)", { timeout: 30000 }, () => {
  beforeEach(async () => {
    await setViewerWidth(1280);
  });

  describe("LT2 Lock action", () => {
    it("is the current entry's first and only action for writers", async () => {
      await openPdf(lockHost());

      expect(buttonNames(await row(4))).toEqual(["Lock"]);
    });

    it("is offered on an unlocked archived version next to its other actions", async () => {
      await openPdf(lockHost());

      expect(buttonNames(await row(2))).toEqual(
        expect.arrayContaining(["Open", "Restore", "Lock"]),
      );
    });

    it("is absent on a locked archived version and on a locked current state", async () => {
      await openPdf(lockHost({ currentLocked: true }));

      expect(buttonNames(await row(3))).not.toContain("Lock");
      expect(buttonNames(await row(4))).not.toContain("Lock");
    });

    it("is not offered to readers", async () => {
      await openPdf(lockHost({ canWrite: false }));
      const panel = await openVersionsTab();
      await waitFor(() => versionItem(panel, 2));

      expect(within(panel).queryByRole("button", { name: "Lock" })).not.toBeInTheDocument();
    });

    it("asks to confirm with the cannot-be-undone text, then calls the host", async () => {
      const host = lockHost();
      await openPdf(host);

      fireEvent.click(within(await row(2)).getByRole("button", { name: "Lock" }));
      const dialog = openDialog();
      expect(dialog).toHaveTextContent(
        "Lock version 2? A locked version can no longer be deleted. This cannot be undone.",
      );
      fireEvent.click(confirmButton(dialog));
      await flush(50);

      expect(host.lock).toHaveBeenCalledWith(2);
    });

    it("locks the current state with its number", async () => {
      const host = lockHost();
      await openPdf(host);

      fireEvent.click(within(await row(4)).getByRole("button", { name: "Lock" }));
      fireEvent.click(confirmButton(openDialog()));
      await flush(50);

      expect(host.lock).toHaveBeenCalledWith(4);
    });

    it("Cancel locks nothing", async () => {
      const host = lockHost();
      await openPdf(host);

      fireEvent.click(within(await row(2)).getByRole("button", { name: "Lock" }));
      fireEvent.click(within(openDialog()).getByRole("button", { name: "Cancel" }));
      await flush(50);

      expect(host.lock).not.toHaveBeenCalled();
    });
  });

  describe("LT2 Locked badge", () => {
    it("marks a locked version 'Locked' with 'Locked by <by> on <date>'", async () => {
      await openPdf(lockHost());

      const badge = within(await row(3)).getByText("Locked");
      expect(badge.closest("[data-tooltip]")).toHaveAttribute(
        "data-tooltip",
        expect.stringMatching(/^Locked by Ben Kurz on .+/),
      );
    });

    it("marks a locked current state", async () => {
      await openPdf(lockHost({ currentLocked: true }));

      expect(within(await row(4)).getByText("Locked")).toBeInTheDocument();
    });

    it("leaves unlocked versions without the badge", async () => {
      await openPdf(lockHost());

      expect(within(await row(2)).queryByText("Locked")).not.toBeInTheDocument();
    });
  });

  describe("LT2 no unlock in the UI", () => {
    it("offers no unlock in the Versions tab or the bar of an opened locked version", async () => {
      await openPdf(lockHost({ canDelete: true, currentLocked: true }));
      const panel = await openVersionsTab();
      await waitFor(() => versionItem(panel, 3));
      expect(actionNames().filter((n) => /unlock/i.test(n))).toEqual([]);

      fireEvent.click(within(versionItem(panel, 3)).getByRole("button", { name: "Open" }));
      await screen.findByRole("button", { name: "Back to current" });

      expect(actionNames().filter((n) => /unlock/i.test(n))).toEqual([]);
    });
  });

  describe("LT3 no Delete on a locked version", () => {
    it("the Versions tab offers Delete on unlocked versions only", async () => {
      await openPdf(lockHost({ canDelete: true }));

      expect(buttonNames(await row(2))).toContain("Delete");
      expect(buttonNames(await row(3))).not.toContain("Delete");
    });

    it("the bar of the opened locked version has no Delete (Open and compare)", async () => {
      await openPdf(lockHost({ canDelete: true }));
      fireEvent.click(within(await row(3)).getByRole("button", { name: "Open" }));
      const back = await screen.findByRole("button", { name: "Back to current" });

      expect(
        within(back.parentElement!).queryByRole("button", { name: "Delete" }),
      ).not.toBeInTheDocument();

      fireEvent.click(within(back.parentElement!).getByRole("button", { name: "Compare" }));
      const exit = await screen.findByRole("button", { name: "Exit compare" });

      expect(
        within(exit.parentElement!).queryByRole("button", { name: "Delete" }),
      ).not.toBeInTheDocument();
    });

    it("the bar of an opened unlocked version still has Delete", async () => {
      await openPdf(lockHost({ canDelete: true }));
      fireEvent.click(within(await row(2)).getByRole("button", { name: "Open" }));
      const back = await screen.findByRole("button", { name: "Back to current" });

      expect(
        within(back.parentElement!).getByRole("button", { name: "Delete" }),
      ).toBeInTheDocument();
    });
  });
});
