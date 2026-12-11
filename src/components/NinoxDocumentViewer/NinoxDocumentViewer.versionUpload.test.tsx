/**
 * spec-edit-flatten-upload EF17-EF19: the Versions tab for every mode (Compare and "Create
 * version…" stay pdf/image only) and "Upload new version…": offered to writers when the host has
 * `versioning.upload`, file picker limited to the document's extension, optional comment, the
 * same-extension check (jpg≡jpeg, tif≡tiff, case-insensitive) and the busy dialog.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeJpegBytes, makeMinimalDocx } from "../../../tests/fixtures/docx/factories";
import {
  fakePlatform,
  fileOf,
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  renderViewer,
} from "../../test/renderViewer";
import {
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  setViewerWidth,
  versionItem,
} from "../../test/versioning";
import type { NinoxDocumentViewerProps, VersioningHost } from "./NinoxDocumentViewer";

installViewerWidth();

const UPLOAD = /^upload new version/i;

type UploadHost = ReturnType<typeof fakeVersioningHost> & {
  upload?: ReturnType<typeof vi.fn<(file: File, comment: string) => Promise<{ n: number }>>>;
};

function hostWithUpload(options: Parameters<typeof fakeVersioningHost>[0] = {}): UploadHost {
  return Object.assign(fakeVersioningHost(options), {
    upload: vi.fn(async (_file: File, _comment: string) => ({ n: 4 })),
  });
}

async function open(
  file: NonNullable<NinoxDocumentViewerProps["file"]>,
  props: Partial<NinoxDocumentViewerProps> = {},
) {
  const viewer = await renderViewer({ file, ...props });
  await flush(100);
  return viewer;
}

const pdfFile = async () => ({ bytes: await makePdf(2), name: "Report.pdf" });
const docxFile = async () => ({ bytes: await makeMinimalDocx(), name: "Letter.docx" });

/** Comma-separated accept list as a sorted lower-case set. */
const acceptSet = (accept: string) =>
  accept
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .sort();

/** Clicks "Upload new version…" with `file` chosen in the picker; returns the platform. */
async function chooseUpload(
  panel: HTMLElement,
  platform: ReturnType<typeof fakePlatform>,
  file: File,
) {
  platform.pickFiles.mockResolvedValueOnce([file]);
  fireEvent.click(within(panel).getByRole("button", { name: UPLOAD }));
  await flush(50);
}

describe(
  "NinoxDocumentViewer Versions tab for all modes and upload (EF17-EF19)",
  { timeout: 30000 },
  () => {
    beforeEach(async () => {
      await setViewerWidth(1280);
    });

    describe("EF17 Versions tab in docx mode", () => {
      it("lists the versions with Open and Restore but no Compare, even when wide", async () => {
        await open(await docxFile(), { versioning: fakeVersioningHost() });

        const panel = await openVersionsTab();
        const row = await waitFor(() => versionItem(panel, 2));

        expect(within(row).getByRole("button", { name: "Open" })).toBeInTheDocument();
        expect(within(row).getByRole("button", { name: "Restore" })).toBeInTheDocument();
        expect(within(row).queryByRole("button", { name: "Compare" })).not.toBeInTheDocument();
      });

      it("offers Delete on archived versions when the host can delete", async () => {
        await open(await docxFile(), { versioning: fakeVersioningHost({ canDelete: true }) });

        const panel = await openVersionsTab();
        const row = await waitFor(() => versionItem(panel, 2));

        expect(within(row).getByRole("button", { name: "Delete" })).toBeInTheDocument();
      });

      it("has no 'Create version…' in the main menu", async () => {
        await open(await docxFile(), { versioning: fakeVersioningHost() });
        await openVersionsTab();

        expect(openMainMenu().some((label) => /^create version/i.test(label))).toBe(false);
      });

      it("opens an archived version through the inner viewer", async () => {
        const versioning = fakeVersioningHost();
        versioning.load.mockResolvedValue({
          name: "Letter.docx",
          bytes: await makeMinimalDocx(),
          xfdf: null,
        });
        await open(await docxFile(), { versioning });
        const panel = await openVersionsTab();
        const row = await waitFor(() => versionItem(panel, 2));

        fireEvent.click(within(row).getByRole("button", { name: "Open" }));

        await waitFor(() => expect(versioning.load).toHaveBeenCalledWith(2));
      });
    });

    describe("EF18 Upload new version button", () => {
      it.each([
        ["pdf", pdfFile],
        ["docx", docxFile],
      ])("is offered to writers when the host can upload (%s)", async (_mode, file) => {
        await open(await file(), { versioning: hostWithUpload() as VersioningHost });

        const panel = await openVersionsTab();

        expect(await within(panel).findByRole("button", { name: UPLOAD })).toBeInTheDocument();
      });

      it("is not offered without versioning.upload", async () => {
        await open(await pdfFile(), { versioning: fakeVersioningHost() });

        const panel = await openVersionsTab();
        await flush(50);

        expect(within(panel).queryByRole("button", { name: UPLOAD })).not.toBeInTheDocument();
      });

      it("is not offered to readers", async () => {
        await open(await pdfFile(), {
          versioning: hostWithUpload({ canWrite: false }) as VersioningHost,
        });

        const panel = await openVersionsTab();
        await flush(50);

        expect(within(panel).queryByRole("button", { name: UPLOAD })).not.toBeInTheDocument();
      });

      it.each([
        ["Report.pdf", [".pdf"]],
        ["photo.jpg", [".jpeg", ".jpg"]],
        ["SCAN.TIFF", [".tif", ".tiff"]],
      ])("limits the picker of %s to its extension(s)", async (name, expected) => {
        const platform = fakePlatform();
        const bytes = name.endsWith(".pdf") ? await makePdf(1) : makeJpegBytes();
        await open({ bytes, name }, { versioning: hostWithUpload() as VersioningHost, platform });
        const panel = await openVersionsTab();

        fireEvent.click(await within(panel).findByRole("button", { name: UPLOAD }));
        await flush(50);

        expect(platform.pickFiles).toHaveBeenCalledTimes(1);
        const [accept, multiple] = platform.pickFiles.mock.calls[0];
        expect(acceptSet(accept)).toEqual(expected);
        expect(multiple).toBe(false);
      });
    });

    describe("EF19 upload dialog", () => {
      async function openUploadDialog(
        chosen: File,
        documentFile?: NonNullable<NinoxDocumentViewerProps["file"]>,
      ) {
        const platform = fakePlatform();
        const versioning = hostWithUpload();
        const viewer = await open(documentFile ?? (await pdfFile()), {
          versioning: versioning as VersioningHost,
          platform,
        });
        const panel = await openVersionsTab();
        await within(panel).findByRole("button", { name: UPLOAD });
        await chooseUpload(panel, platform, chosen);
        return { viewer, versioning, platform };
      }

      it("sends the chosen file and the comment after Upload", async () => {
        const chosen = fileOf(await makePdf(1), "new.pdf", "application/pdf");
        const { versioning } = await openUploadDialog(chosen);
        const dialog = openDialog();

        fireEvent.change(within(dialog).getByRole("textbox", { name: /comment/i }), {
          target: { value: "Signed copy" },
        });
        fireEvent.click(within(dialog).getByRole("button", { name: /^upload$/i }));

        await waitFor(() => expect(versioning.upload).toHaveBeenCalledTimes(1));
        expect(versioning.upload!.mock.calls[0][0]).toBe(chosen);
        expect(versioning.upload!.mock.calls[0][1]).toBe("Signed copy");
      });

      it("never sends a comment longer than 500 characters", async () => {
        const { versioning } = await openUploadDialog(fileOf(await makePdf(1), "new.pdf"));
        const dialog = openDialog();

        fireEvent.change(within(dialog).getByRole("textbox", { name: /comment/i }), {
          target: { value: "x".repeat(600) },
        });
        fireEvent.click(within(dialog).getByRole("button", { name: /^upload$/i }));
        await flush(50);

        for (const [, comment] of versioning.upload!.mock.calls)
          expect(comment.length).toBeLessThanOrEqual(500);
      });

      it("refuses a file with another extension and sends nothing", async () => {
        const { versioning } = await openUploadDialog(
          fileOf(makeJpegBytes(), "photo.jpg", "image/jpeg"),
        );

        expect(await screen.findByText("The file must be a PDF file.")).toBeInTheDocument();
        const dialog = document.querySelector<HTMLElement>("dialog[open]");
        const upload = dialog && within(dialog).queryByRole("button", { name: /^upload$/i });
        if (upload && !(upload as HTMLButtonElement).disabled) fireEvent.click(upload);
        await flush(50);
        expect(versioning.upload).not.toHaveBeenCalled();
      });

      it.each([
        ["photo.jpg", "NEW.JPEG"],
        ["photo.jpeg", "new.jpg"],
        ["Report.pdf", "NEW.PDF"],
      ])("treats %s and %s as the same type", async (docName, chosenName) => {
        const bytes = docName.endsWith(".pdf") ? await makePdf(1) : makeJpegBytes();
        const { versioning } = await openUploadDialog(fileOf(bytes, chosenName), {
          bytes,
          name: docName,
        });

        fireEvent.click(within(openDialog()).getByRole("button", { name: /^upload$/i }));

        await waitFor(() => expect(versioning.upload).toHaveBeenCalledTimes(1));
        expect(screen.queryByText(/^The file must be a/)).not.toBeInTheDocument();
      });

      it("keeps the dialog open with disabled buttons until the host settles", async () => {
        const { versioning } = await openUploadDialog(fileOf(await makePdf(1), "new.pdf"));
        let finish!: (value: { n: number }) => void;
        versioning.upload!.mockImplementationOnce(
          () => new Promise((resolve) => (finish = resolve)),
        );
        const dialog = openDialog();

        fireEvent.click(within(dialog).getByRole("button", { name: /^upload$/i }));
        await flush();

        expect(openDialog()).toBe(dialog);
        expect(within(dialog).getByRole("button", { name: /^upload$/i })).toBeDisabled();
        expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();

        finish({ n: 4 });
        await flush();
        expect(document.querySelector("dialog[open]")).toBeNull();
      });

      it("shows 'Version k saved. The new file is now the current document.' with k from the host", async () => {
        const { versioning } = await openUploadDialog(fileOf(await makePdf(1), "new.pdf"));
        versioning.upload!.mockResolvedValueOnce({ n: 7 });

        fireEvent.click(within(openDialog()).getByRole("button", { name: /^upload$/i }));

        expect(
          await screen.findByText("Version 7 saved. The new file is now the current document."),
        ).toBeInTheDocument();
      });

      it("shows an error toast when the host upload fails", async () => {
        const { versioning } = await openUploadDialog(fileOf(await makePdf(1), "new.pdf"));
        versioning.upload!.mockRejectedValueOnce(new Error("stamp changed"));

        fireEvent.click(within(openDialog()).getByRole("button", { name: /^upload$/i }));

        expect(await screen.findByRole("alert")).toBeInTheDocument();
      });

      it("does not call the host when cancelled", async () => {
        const { versioning } = await openUploadDialog(fileOf(await makePdf(1), "new.pdf"));

        fireEvent.click(within(openDialog()).getByRole("button", { name: "Cancel" }));
        await flush();

        expect(versioning.upload).not.toHaveBeenCalled();
      });
    });
  },
);
