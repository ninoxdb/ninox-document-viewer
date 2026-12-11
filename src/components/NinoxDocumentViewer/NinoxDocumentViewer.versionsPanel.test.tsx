/**
 * spec-live-check-1 LC6-LC8 (viewer): badge modifier classes in the Versions tab (LC6), icon
 * actions with aria-label and tooltip while "Upload new version…" keeps its text (LC7), and the
 * stored `thumb` of an archived version rendered as an image, a file-type icon without one, and
 * the current row never showing its stored `thumb` (LC8).
 * Assumed interface: `VersionEntry.thumb?: string` (spec LC8, list field `thumb`).
 */
import { waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flush, makePdf, renderViewer } from "../../test/renderViewer";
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

/** Valid stored thumbnails (LC8 format: `data:image/jpeg;base64,…`). */
const ARCHIVED_THUMB = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgH";
const CURRENT_THUMB = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD/2wBDAAoHBwgHBgoI";

type ThumbEntry = VersionEntry & { thumb?: string };

/**
 * Current 5 (restored from 2, with a stored thumb), 4 manual with a thumb, 3 locked, 2 and 1
 * automatic without a thumb.
 */
function entries(): ThumbEntry[] {
  return [
    {
      n: 5,
      current: true,
      byName: "Anna Berg",
      at: T0 + 4 * DAY,
      restoredFrom: 2,
      thumb: CURRENT_THUMB,
    },
    {
      n: 4,
      current: false,
      byName: "Ben Kurz",
      at: T0 + 3 * DAY,
      manual: true,
      comment: "draft",
      thumb: ARCHIVED_THUMB,
    },
    {
      n: 3,
      current: false,
      byName: "Ben Kurz",
      at: T0 + 2 * DAY,
      locked: true,
      lockedBy: "Ben Kurz",
      lockedAt: T0 + 5 * DAY,
    },
    { n: 2, current: false, byName: "Anna Berg", at: T0 + DAY },
    { n: 1, current: false, byName: "Anna Berg", at: T0 },
  ];
}

function host() {
  const versioning = fakeVersioningHost({ canDelete: true, entries: entries() as VersionEntry[] });
  return Object.assign(versioning, {
    lock: vi.fn(async (_n: number) => undefined),
    upload: vi.fn(async (_file: File, _comment: string) => ({ n: 5 })),
  }) satisfies VersioningHost;
}

async function open() {
  await renderViewer({ file: { bytes: await makePdf(2), name: "Report.pdf" }, versioning: host() });
  await flush();
}

async function row(n: number) {
  const panel = await openVersionsTab();
  return waitFor(() => versionItem(panel, n));
}

/** Svg icons of a row that are not part of an action button (the thumbnail slot). */
const iconsOutsideButtons = (el: HTMLElement) =>
  [...el.querySelectorAll("svg")].filter((svg) => !svg.closest("button"));

describe("NinoxDocumentViewer Versions panel (LC6-LC8)", { timeout: 30000 }, () => {
  beforeEach(async () => {
    await setViewerWidth(1280);
  });

  describe("LC6 badge modifier classes", () => {
    it("marks the Current badge with ndv-version-badge--current", async () => {
      await open();

      expect(within(await row(5)).getByText("Current")).toHaveClass("ndv-version-badge--current");
    });

    it("marks the Manual badge with ndv-version-badge--manual", async () => {
      await open();

      expect(within(await row(4)).getByText("Manual")).toHaveClass("ndv-version-badge--manual");
    });

    it("marks the Locked badge with ndv-version-badge--locked", async () => {
      await open();

      expect(within(await row(3)).getByText("Locked")).toHaveClass("ndv-version-badge--locked");
    });

    it("marks the 'Restored from' badge with ndv-version-badge--restored", async () => {
      await open();

      expect(within(await row(5)).getByText(/^Restored from 2$/)).toHaveClass(
        "ndv-version-badge--restored",
      );
    });
  });

  describe("LC7 icon actions", () => {
    it.each(["Open", "Compare", "Restore", "Lock", "Delete"])(
      "%s on an archived version is an icon button with aria-label and tooltip",
      async (label) => {
        await open();

        const button = within(await row(2)).getByRole("button", { name: label });
        expect(button).toHaveAttribute("aria-label", label);
        expect(button).toHaveAttribute("data-tooltip", label);
        expect(button.textContent?.trim()).toBe("");
        expect(button.querySelector("svg")).not.toBeNull();
      },
    );

    it("Lock on the current state is an icon button with aria-label and tooltip", async () => {
      await open();

      const button = within(await row(5)).getByRole("button", { name: "Lock" });
      expect(button).toHaveAttribute("data-tooltip", "Lock");
      expect(button.textContent?.trim()).toBe("");
      expect(button.querySelector("svg")).not.toBeNull();
    });

    it("keeps the text label of 'Upload new version…'", async () => {
      await open();
      const panel = await openVersionsTab();

      expect(within(panel).getByRole("button", { name: "Upload new version…" })).toHaveTextContent(
        "Upload new version…",
      );
    });

    it("keeps the visibility rules: current Lock only, locked version without Lock and Delete", async () => {
      await open();
      const names = (el: HTMLElement) =>
        within(el)
          .queryAllByRole("button")
          .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "");

      expect(names(await row(5))).toEqual(["Lock"]);
      expect(names(await row(2))).toEqual(["Open", "Compare", "Restore", "Lock", "Delete"]);
      expect(names(await row(3))).toEqual(["Open", "Compare", "Restore"]);
    });
  });

  describe("LC8 thumbnails", () => {
    it("renders the stored thumb of an archived version as an image", async () => {
      await open();

      const img = (await row(4)).querySelector("img");
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe(ARCHIVED_THUMB);
    });

    it("shows a file-type icon and no image for an entry without a thumb", async () => {
      await open();
      const item = await row(2);

      expect(item.querySelector("img")).toBeNull();
      expect(iconsOutsideButtons(item).length).toBeGreaterThan(0);
    });

    it("ignores the stored thumb of the current row", async () => {
      await open();
      const item = await row(5);

      const srcs = [...item.querySelectorAll("img")].map((i) => i.getAttribute("src"));
      expect(srcs).not.toContain(CURRENT_THUMB);
    });
  });
});
