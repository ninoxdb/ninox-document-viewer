/**
 * AC6 (spec ninoxdocumentviewer-upload-empty-src): with `onPickFile`, only files the viewer supports reach
 * the host. Supported = pdf, image, docx, pptx, xlsx, dxf, text by content, and a name that does
 * not end in `.xfdf` (whatever the content). Everything else shows `unsupportedFile` on the start
 * page; nothing reaches the callback, nothing opens.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makePngBytes } from "../../../tests/fixtures/docx/factories";
import { createTranslator } from "../../lib/i18n";
import { fakePlatform, fileOf, flush, makePdf, renderViewer } from "../../test/renderViewer";

const t = createTranslator("en-US");

type PickedFile = { name: string; bytes: Uint8Array; type: string };
type OnPickFile = (file: PickedFile) => void | Promise<void>;

const XFDF =
  '<?xml version="1.0" encoding="UTF-8"?><xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve"><annots/></xfdf>';
/** DWG header (AutoCAD 2018) followed by binary bytes. */
const DWG = new Uint8Array([
  0x41, 0x43, 0x31, 0x30, 0x33, 0x32, 0x00, 0x00, 0x00, 0x00, 0x06, 0x01,
]);
/** Binary bytes that are no known format and not text. */
const UNKNOWN = new Uint8Array([
  0x00, 0x01, 0x02, 0xff, 0xfe, 0x00, 0x10, 0x80, 0x7f, 0x00, 0x00, 0x03,
]);

const startOpenButton = () =>
  within(document.querySelector<HTMLElement>(".ndv-empty-state")!).queryByRole("button", {
    name: t("openFile"),
  });

function drop(file: File) {
  const root = document.querySelector<HTMLElement>(".ndv")!;
  const dataTransfer = { types: ["Files"], files: [file] };
  fireEvent.dragOver(root, { dataTransfer });
  fireEvent.drop(root, { dataTransfer });
}

async function renderUpload(picked: File[] = []) {
  const onPickFile = vi.fn<OnPickFile>(async () => undefined);
  const viewer = await renderViewer({
    onPickFile,
    platform: fakePlatform({ pickFiles: vi.fn(async () => picked) }),
  } as Parameters<typeof renderViewer>[0]);
  return { viewer, onPickFile };
}

const UNSUPPORTED: Array<[string, () => Promise<File>]> = [
  ["an .xfdf file", async () => fileOf(new TextEncoder().encode(XFDF), "notes.xfdf")],
  [
    "an .XFDF-named file with PDF bytes",
    async () => fileOf(await makePdf(), "scan.XFDF", "application/pdf"),
  ],
  ["a .dwg file", async () => fileOf(DWG, "plan.dwg")],
  ["a file of unknown kind", async () => fileOf(UNKNOWN, "blob.bin")],
];

describe("NinoxDocumentViewer onPickFile file types", { timeout: 30000 }, () => {
  describe.each([
    ["picked with the Open button", "pick"],
    ["dropped on the viewer", "drop"],
  ] as const)("%s", (_label, how) => {
    it.each(UNSUPPORTED)(
      "rejects %s with unsupportedFile and keeps the start page",
      async (_name, make) => {
        const file = await make();
        const { viewer, onPickFile } = await renderUpload([file]);

        if (how === "pick") fireEvent.click(startOpenButton()!);
        else drop(file);

        await waitFor(() =>
          expect(screen.getByRole("alert")).toHaveTextContent(
            t("unsupportedFile", { name: file.name }),
          ),
        );
        await flush(100);

        expect(onPickFile).not.toHaveBeenCalled();
        expect(viewer.store.getState().mode).toBeNull();
        expect(startOpenButton()).toBeInTheDocument();
      },
    );
  });

  it.each([
    ["a PDF", async () => fileOf(await makePdf(), "doc.pdf", "application/pdf")],
    ["a PNG image", async () => fileOf(makePngBytes(), "photo.png", "image/png")],
    [
      "a text file",
      async () => fileOf(new TextEncoder().encode("hello"), "notes.txt", "text/plain"),
    ],
  ])("hands %s to the callback", async (_name, make) => {
    const file = await make();
    const { onPickFile } = await renderUpload([file]);

    fireEvent.click(startOpenButton()!);
    await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));

    expect(onPickFile.mock.calls[0][0].name).toBe(file.name);
  });
});
