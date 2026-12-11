/**
 * Document versioning in the viewer (spec V4 manual version, V5 Versions panel, V7 restore
 * confirm). The host side is a fake `VersioningHost`; what it stores is the host's business.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { makePngBytes } from "../../../tests/fixtures/docx/factories";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import {
  addCommentViaUi,
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  renderViewer,
} from "../../test/renderViewer";
import {
  currentOnly,
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  setViewerWidth,
  versionItem,
  type FakeVersioningHost,
} from "../../test/versioning";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

installViewerWidth();

const CREATE_VERSION = /^create version/i;

type Mode = "pdf" | "image";

async function fileFor(mode: Mode): Promise<NonNullable<NinoxDocumentViewerProps["file"]>> {
  return mode === "pdf"
    ? { bytes: await makePdf(2), name: "Report.pdf" }
    : { bytes: makePngBytes(), name: "Scan.png" };
}

async function open(mode: Mode, props: Partial<NinoxDocumentViewerProps> = {}) {
  const viewer = await renderViewer({ file: await fileFor(mode), ...props });
  await flush();
  return viewer;
}

/** Opens "Create version…" from the main menu and returns the dialog. */
function openCreateDialog(): HTMLElement {
  openMainMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: CREATE_VERSION }));
  return openDialog();
}

function commentBox(dialog: HTMLElement): HTMLInputElement | HTMLTextAreaElement {
  return within(dialog).getByRole("textbox", { name: /comment/i }) as HTMLTextAreaElement;
}

function confirmCreate(dialog: HTMLElement): void {
  fireEvent.click(within(dialog).getByRole("button", { name: /^create/i }));
}

/** Number shown in each row of the Versions panel, top to bottom. */
function listedNumbers(panel: HTMLElement): number[] {
  return within(panel)
    .queryAllByRole("listitem")
    .map((li) => /\bVersion\s+(\d+)\b/.exec(li.textContent ?? "")?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
}

describe("NinoxDocumentViewer versioning", { timeout: 30000 }, () => {
  beforeEach(async () => {
    await setViewerWidth(1280);
  });

  describe("V4 Create version", () => {
    it.each<Mode>(["pdf", "image"])(
      "offers 'Create version…' in the main menu (%s)",
      async (mode) => {
        await open(mode, { versioning: fakeVersioningHost() });

        expect(openMainMenu()).toContainEqual(expect.stringMatching(CREATE_VERSION));
      },
    );

    it("is not offered without a versioning host", async () => {
      await open("pdf");

      expect(openMainMenu()).not.toContainEqual(expect.stringMatching(CREATE_VERSION));
    });

    it("is not offered when the host cannot write", async () => {
      await open("pdf", { versioning: fakeVersioningHost({ canWrite: false }) });

      expect(openMainMenu()).not.toContainEqual(expect.stringMatching(CREATE_VERSION));
    });

    it.each<Mode>(["pdf", "image"])(
      "calls versioning.create with the comment and shows 'Version n created' (%s)",
      async (mode) => {
        const versioning = fakeVersioningHost();
        await open(mode, { versioning });

        const dialog = openCreateDialog();
        fireEvent.change(commentBox(dialog), { target: { value: "signed by both parties" } });
        confirmCreate(dialog);

        await waitFor(() =>
          expect(versioning.create).toHaveBeenCalledWith("signed by both parties"),
        );
        await waitFor(() => expect(screen.getByText("Version 4 created")).toBeInTheDocument());
      },
    );

    it("creates a version without a comment (the comment is optional)", async () => {
      const versioning = fakeVersioningHost();
      await open("pdf", { versioning });

      confirmCreate(openCreateDialog());

      await waitFor(() => expect(versioning.create).toHaveBeenCalledWith(""));
    });

    it("accepts a comment of exactly 500 characters", async () => {
      const versioning = fakeVersioningHost();
      await open("pdf", { versioning });
      const comment = "x".repeat(500);

      const dialog = openCreateDialog();
      fireEvent.change(commentBox(dialog), { target: { value: comment } });
      confirmCreate(dialog);

      await waitFor(() => expect(versioning.create).toHaveBeenCalledWith(comment));
    });

    it("never sends a comment longer than 500 characters", async () => {
      const versioning = fakeVersioningHost();
      await open("pdf", { versioning });

      const dialog = openCreateDialog();
      const box = commentBox(dialog);
      expect(box).toHaveAttribute("maxLength", "500");
      fireEvent.change(box, { target: { value: "y".repeat(501) } });
      confirmCreate(dialog);
      await flush(50);

      for (const [comment] of versioning.create.mock.calls)
        expect(comment.length).toBeLessThanOrEqual(500);
    });

    it("shows an error toast and creates nothing else when the host fails", async () => {
      const versioning = fakeVersioningHost();
      versioning.create.mockRejectedValueOnce(new Error("disk full"));
      await open("pdf", { versioning });

      confirmCreate(openCreateDialog());

      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(screen.queryByText(/version \d+ created/i)).not.toBeInTheDocument();
    });

    it("does not call the host when the dialog is cancelled", async () => {
      const versioning = fakeVersioningHost();
      await open("pdf", { versioning });

      const dialog = openCreateDialog();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await flush();

      expect(versioning.create).not.toHaveBeenCalled();
    });
  });

  describe("V5 Versions panel", () => {
    it.each<Mode>(["pdf", "image"])(
      "has a Versions tab in the right sidebar (%s)",
      async (mode) => {
        await open(mode, { versioning: fakeVersioningHost() });

        const panel = await openVersionsTab();

        expect(panel).toBeInTheDocument();
      },
    );

    it("has no Versions tab without a versioning host", async () => {
      await open("pdf");
      fireEvent.click(screen.getAllByRole("button", { name: "Toggle right panel" })[0]);

      expect(screen.queryByRole("tab", { name: "Versions" })).not.toBeInTheDocument();
    });

    it("lists the current state and all archived versions, newest first", async () => {
      await open("pdf", { versioning: fakeVersioningHost() });

      const panel = await openVersionsTab();

      await waitFor(() => expect(listedNumbers(panel)).toEqual([4, 3, 2, 1]));
    });

    it("shows date, user name and comment of a version", async () => {
      await open("pdf", { versioning: fakeVersioningHost() });

      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 3));

      expect(row).toHaveTextContent("Ben Kurz");
      expect(row).toHaveTextContent("draft");
      expect(row).toHaveTextContent("2026");
    });

    it("shows 'Unknown' for a version without a user name", async () => {
      await open("pdf", { versioning: fakeVersioningHost() });

      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 2));

      expect(row).toHaveTextContent("Unknown");
    });

    it("marks manual versions and restored states with badges", async () => {
      await open("pdf", { versioning: fakeVersioningHost() });

      const panel = await openVersionsTab();
      await waitFor(() => versionItem(panel, 4));

      expect(versionItem(panel, 3)).toHaveTextContent(/manual/i);
      expect(versionItem(panel, 2)).not.toHaveTextContent(/manual/i);
      expect(versionItem(panel, 4)).toHaveTextContent(/restored from 2/i);
    });

    it("shows an empty state when nothing is archived", async () => {
      await open("pdf", { versioning: fakeVersioningHost({ entries: currentOnly() }) });

      const panel = await openVersionsTab();

      await waitFor(() => expect(panel).toHaveTextContent(/no .*versions/i));
      expect(within(panel).queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
    });

    it("offers Open, Compare and Restore on archived versions for writers", async () => {
      await open("pdf", { versioning: fakeVersioningHost() });

      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 2));

      expect(within(row).getByRole("button", { name: "Open" })).toBeInTheDocument();
      expect(within(row).getByRole("button", { name: "Compare" })).toBeInTheDocument();
      expect(within(row).getByRole("button", { name: "Restore" })).toBeInTheDocument();
    });

    it("offers no Open, Compare or Restore on the current state", async () => {
      await open("pdf", { versioning: fakeVersioningHost() });

      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 4));

      for (const name of ["Open", "Compare", "Restore"])
        expect(within(row).queryByRole("button", { name })).not.toBeInTheDocument();
    });

    it("offers readers Open and Compare but not Restore", async () => {
      await open("pdf", { versioning: fakeVersioningHost({ canWrite: false }) });

      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 2));

      expect(within(row).getByRole("button", { name: "Open" })).toBeInTheDocument();
      expect(within(row).getByRole("button", { name: "Compare" })).toBeInTheDocument();
      expect(within(row).queryByRole("button", { name: "Restore" })).not.toBeInTheDocument();
    });

    it("hides Compare while the viewer is narrower than 1024 px", async () => {
      await open("pdf", { versioning: fakeVersioningHost() });
      const panel = await openVersionsTab();
      await waitFor(() => versionItem(panel, 2));

      await setViewerWidth(1023);
      expect(
        within(versionItem(panel, 2)).queryByRole("button", { name: "Compare" }),
      ).not.toBeInTheDocument();

      await setViewerWidth(1024);
      expect(
        within(versionItem(panel, 2)).getByRole("button", { name: "Compare" }),
      ).toBeInTheDocument();
    });

    it("refreshes the list after a version was created", async () => {
      const versioning = fakeVersioningHost();
      await open("pdf", { versioning });
      const panel = await openVersionsTab();
      await waitFor(() => versionItem(panel, 4));
      const listCalls = versioning.list.mock.calls.length;

      const dialog = openCreateDialog();
      fireEvent.change(commentBox(dialog), { target: { value: "final" } });
      confirmCreate(dialog);

      await waitFor(() => expect(versioning.list.mock.calls.length).toBeGreaterThan(listCalls));
      await waitFor(() => expect(versionItem(panel, 4)).toHaveTextContent("final"));
    });

    it("refreshes the list after a restore", async () => {
      const versioning = fakeVersioningHost();
      await open("pdf", { versioning });
      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 2));

      fireEvent.click(within(row).getByRole("button", { name: "Restore" }));
      fireEvent.click(within(openDialog()).getByRole("button", { name: "Restore" }));

      await waitFor(() => expect(listedNumbers(panel)).toEqual([5, 4, 3, 2, 1]));
      expect(versionItem(panel, 5)).toHaveTextContent(/restored from 2/i);
    });

    it("remembers the Versions tab across sessions (tab id 'versions')", async () => {
      const storage: KeyValueStore = createMemoryStore();
      const first = await open("pdf", { versioning: fakeVersioningHost(), storage });
      await openVersionsTab();
      first.unmount();
      await flush();

      expect(await storage.get("settings")).toMatchObject({
        rightSidebar: { open: true, tab: "versions" },
      });
      await open("pdf", { versioning: fakeVersioningHost(), storage });

      expect(screen.getByRole("tab", { name: "Versions" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
  });

  describe("V7 Restore confirm", () => {
    async function clickRestore(versioning: FakeVersioningHost, n: number): Promise<HTMLElement> {
      await open("pdf", { versioning });
      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, n));
      fireEvent.click(within(row).getByRole("button", { name: "Restore" }));
      return openDialog();
    }

    it("asks 'Restore version k? The current state is kept as version c.'", async () => {
      const dialog = await clickRestore(fakeVersioningHost(), 2);

      expect(dialog).toHaveTextContent(
        "Restore version 2? The current state is kept as version 4.",
      );
    });

    it("calls versioning.restore with k after confirming", async () => {
      const versioning = fakeVersioningHost();
      const dialog = await clickRestore(versioning, 2);

      fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));

      await waitFor(() => expect(versioning.restore).toHaveBeenCalledWith(2));
      expect(versioning.restore).toHaveBeenCalledTimes(1);
    });

    it("does not restore when cancelled", async () => {
      const versioning = fakeVersioningHost();
      const dialog = await clickRestore(versioning, 2);

      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await flush();

      expect(versioning.restore).not.toHaveBeenCalled();
    });

    it("shows an error when the host fails to restore", async () => {
      const versioning = fakeVersioningHost();
      versioning.restore.mockRejectedValueOnce(new Error("stale"));
      const dialog = await clickRestore(versioning, 2);

      fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));

      expect(await screen.findByRole("alert")).toBeInTheDocument();
    });
  });

  describe("VD2 Delete a version (Versions panel)", () => {
    async function panelWith(versioning: FakeVersioningHost): Promise<HTMLElement> {
      await open("pdf", { versioning });
      const panel = await openVersionsTab();
      await waitFor(() => versionItem(panel, 2));
      return panel;
    }

    async function clickDelete(versioning: FakeVersioningHost, n: number): Promise<HTMLElement> {
      const panel = await panelWith(versioning);
      fireEvent.click(within(versionItem(panel, n)).getByRole("button", { name: "Delete" }));
      return openDialog();
    }

    it("offers Delete on archived versions when the host can delete", async () => {
      const panel = await panelWith(fakeVersioningHost({ canDelete: true }));

      for (const n of [3, 2, 1])
        expect(
          within(versionItem(panel, n)).getByRole("button", { name: "Delete" }),
        ).toBeInTheDocument();
    });

    it("offers no Delete on the current state", async () => {
      const panel = await panelWith(fakeVersioningHost({ canDelete: true }));

      expect(
        within(versionItem(panel, 4)).queryByRole("button", { name: "Delete" }),
      ).not.toBeInTheDocument();
    });

    it("offers no Delete when canDelete is false, even for writers", async () => {
      const panel = await panelWith(fakeVersioningHost({ canWrite: true, canDelete: false }));

      expect(
        within(versionItem(panel, 2)).getByRole("button", { name: "Restore" }),
      ).toBeInTheDocument();
      expect(within(panel).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    });

    it("asks 'Delete version k? This cannot be undone.' with Cancel and Delete", async () => {
      const dialog = await clickDelete(fakeVersioningHost({ canDelete: true }), 2);

      expect(dialog).toHaveTextContent("Delete version 2? This cannot be undone.");
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Delete" })).toBeInTheDocument();
    });

    it("does not delete when cancelled", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      const dialog = await clickDelete(versioning, 2);

      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await flush();

      expect(versioning.remove).not.toHaveBeenCalled();
    });

    it("keeps the dialog open with disabled buttons until the host finishes", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      let finish!: () => void;
      versioning.remove.mockImplementationOnce(
        () => new Promise<void>((resolve) => (finish = resolve)),
      );
      const dialog = await clickDelete(versioning, 2);

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
      await flush();

      expect(versioning.remove).toHaveBeenCalledWith(2);
      expect(openDialog()).toBe(dialog);
      expect(within(dialog).getByRole("button", { name: "Delete" })).toBeDisabled();
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();

      finish();
      await flush();
      expect(document.querySelector("dialog[open]")).toBeNull();
    });

    it("deletes without saving or archiving pending edits", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      const viewer = await open("pdf", { versioning });
      await addCommentViaUi();
      const edited = viewer.doc();
      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 2));

      fireEvent.click(within(row).getByRole("button", { name: "Delete" }));
      fireEvent.click(within(openDialog()).getByRole("button", { name: "Delete" }));
      await waitFor(() => expect(versioning.remove).toHaveBeenCalledWith(2));
      await flush();

      expect(versioning.remove).toHaveBeenCalledTimes(1);
      expect(versioning.create).not.toHaveBeenCalled();
      expect(versioning.restore).not.toHaveBeenCalled();
      expect(viewer.doc()).toBe(edited);
      expect(viewer.handle.isChangedSinceOpen()).toBe(true);
    });

    it("shows 'Version k deleted' and refreshes the list on success", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      const dialog = await clickDelete(versioning, 2);
      const listCalls = versioning.list.mock.calls.length;
      const panel = screen.getByRole("complementary", { name: "Versions" });

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      expect(await screen.findByText("Version 2 deleted")).toBeInTheDocument();
      await waitFor(() => expect(listedNumbers(panel)).toEqual([4, 3, 1]));
      expect(versioning.list.mock.calls.length).toBeGreaterThan(listCalls);
    });

    it("shows 'Version k could not be deleted' and changes nothing on failure", async () => {
      const versioning = fakeVersioningHost({ canDelete: true });
      versioning.remove.mockRejectedValueOnce(new Error("not writable"));
      const dialog = await clickDelete(versioning, 2);
      const panel = screen.getByRole("complementary", { name: "Versions" });

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Version 2 could not be deleted");
      expect(screen.queryByText("Version 2 deleted")).not.toBeInTheDocument();
      expect(listedNumbers(panel)).toEqual([4, 3, 2, 1]);
    });
  });
});
