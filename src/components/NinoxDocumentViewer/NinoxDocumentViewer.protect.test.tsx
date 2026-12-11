/**
 * Spec sign-record P1-P3: "Protect document…" with the optional prop
 * `onProtect?: (bytes: Uint8Array) => Promise<void>`.
 * - P1: the burger menu item exists only with the prop; it is disabled by the flatten block reason
 *   without the "no annotations" rule (so an unclean host `.xfdf` blocks it) and with "The document
 *   is already protected" for an encrypted PDF.
 * - P2: mode "Write protection" / "Own permissions password" (two `type="password"`,
 *   `autocomplete="new-password"` fields that must match and not be empty), printing Allowed
 *   (default) / Not allowed, the fixed explanation, no open-password field; cleared on close.
 * - P3: the bytes are the burnStamps export, encrypted with an empty user password (opens without
 *   one), printing high resolution or none, copying + accessibility allowed, everything else not;
 *   `onProtect` gets the bytes only; the password is never passed, logged or stored.
 */
import { PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOwnerEncryptedPdf } from "../../../tests/fixtures/dataSafetyPdfs";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { makeAnnotation } from "../../../tests/fixtures/factories";
import { buildSignedPdf } from "../../../tests/fixtures/signedPdf";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { addAnnotations } from "../../lib/model/mutations";
import type { StampAnnotation } from "../../lib/model/types";
import { createMemoryStore } from "../../lib/storage/kvStore";
import {
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const PROTECT = /^protect document/i;
const ALREADY = "The document is already protected";
const UNCLEAN = "The stored annotations could not be read completely.";
const EXPLANATION =
  "Signatures and stamps are drawn into the pages. Afterwards the PDF can no longer be changed or commented in programs that respect the protection; notes are stored separately. To undo, restore the version 'Before protecting'.";
const PASSWORD = "fixture-permissions-pw";

/** PDF permission bits (ISO 32000 table 22) as pdf.js numbers them. */
const BIT = {
  PRINT: 4,
  MODIFY: 8,
  COPY: 16,
  ANNOTATE: 32,
  FILL: 256,
  ACCESSIBILITY: 512,
  ASSEMBLE: 1024,
  PRINT_HIGH: 2048,
} as const;

type ProtectProps = NinoxDocumentViewerProps & { onProtect?: (bytes: Uint8Array) => Promise<void> };

const onProtectMock = () => vi.fn(async (_bytes: Uint8Array) => undefined);

afterEach(() => vi.restoreAllMocks());

async function open(
  file: NonNullable<NinoxDocumentViewerProps["file"]>,
  props: Partial<ProtectProps> = {},
): Promise<RenderedViewer> {
  const viewer = await renderViewer({ file, ...(props as NinoxDocumentViewerProps) });
  await flush(100);
  return viewer;
}

const pdf = async () => ({ bytes: await makePdf(1), name: "doc.pdf" });

function protectItem(): HTMLElement | null {
  openMainMenu();
  return (
    screen.queryAllByRole("menuitem").find((el) => PROTECT.test(el.textContent?.trim() ?? "")) ??
    null
  );
}

function requireItem(): HTMLElement {
  const item = protectItem();
  expect(item, "Protect document… menu item").not.toBeNull();
  return item!;
}

const isDisabled = (el: HTMLElement) =>
  (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";

function reasonOf(el: HTMLElement): string {
  const describedBy = el.getAttribute("aria-describedby");
  const described = describedBy
    ? describedBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
    : "";
  return (
    el.getAttribute("data-tooltip") ??
    el.getAttribute("title") ??
    el.getAttribute("aria-description") ??
    described
  ).trim();
}

/** Opens the Protect dialog through the burger menu. */
async function openProtect(): Promise<HTMLElement> {
  const item = protectItem();
  expect(item, "Protect document… menu item").not.toBeNull();
  expect(isDisabled(item!)).toBe(false);
  fireEvent.click(item!);
  await flush();
  return openDialog();
}

const passwordInputs = (dialog: HTMLElement) => [
  ...dialog.querySelectorAll<HTMLInputElement>("input[type=password]"),
];
/** The dialog's confirm button (the primary footer action). */
const confirmButton = (dialog: HTMLElement) =>
  dialog.querySelector<HTMLButtonElement>(".ndv-button-primary")!;

function addSignature(viewer: RenderedViewer) {
  act(() =>
    viewer.store.getState().commit((d) =>
      addAnnotations(d, [
        makeAnnotation<StampAnnotation>({
          type: "stamp",
          id: "sig-1",
          pageId: d.pages[0].id,
          rect: [100, 100, 220, 140],
          appearance: {
            kind: "ink",
            strokes: [
              [
                { x: 0, y: 0 },
                { x: 1, y: 1 },
              ],
            ],
            color: "#000000",
            strokeWidth: 1,
            aspectRatio: 3,
          },
          isSignature: true,
          rotation: 0,
        }),
      ]),
    ),
  );
}

/** The `/P` permission bits of an encrypted PDF (read without decrypting). */
async function permissionBits(bytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const encrypt = doc.context.lookup(doc.context.trailerInfo.Encrypt, PDFDict);
  return encrypt.lookup(PDFName.of("P"), PDFNumber).asNumber();
}

async function protect(
  _viewer: RenderedViewer,
  onProtect: ReturnType<typeof onProtectMock>,
  choose: (dialog: HTMLElement) => void = () => undefined,
): Promise<Uint8Array> {
  const dialog = await openProtect();
  choose(dialog);
  fireEvent.click(confirmButton(dialog));
  await waitFor(() => expect(onProtect).toHaveBeenCalledTimes(1), { timeout: 15000 });
  return onProtect.mock.calls[0][0];
}

describe("Protect document (P1-P3)", { timeout: 30000 }, () => {
  describe("P1 menu item", () => {
    it("is not offered without onProtect", async () => {
      await open(await pdf());

      expect(protectItem()).toBeNull();
    });

    it("is enabled with onProtect for a PDF without annotations (no 'no annotations' rule)", async () => {
      await open(await pdf(), { onProtect: onProtectMock() });

      const item = protectItem();
      expect(item).not.toBeNull();
      expect(isDisabled(item!)).toBe(false);
    });

    it("is disabled with the reason when the host .xfdf did not import cleanly", async () => {
      await open(await pdf(), {
        onProtect: onProtectMock(),
        xfdf: xfdfDocument('<square page="0" rect="100,100,200,200" name="s" />')
          .replace(/<xfdf\b/, "<notxfdf")
          .replace(/<\/xfdf>/, "</notxfdf>"),
      });

      const item = requireItem();
      expect(isDisabled(item)).toBe(true);
      expect(reasonOf(item)).toBe(UNCLEAN);
    });

    it("is disabled with a reason for a signed PDF", async () => {
      await open(
        { bytes: await buildSignedPdf(), name: "signed.pdf" },
        { onProtect: onProtectMock() },
      );

      const item = requireItem();
      expect(isDisabled(item)).toBe(true);
      expect(reasonOf(item)).not.toBe("");
    });

    it("is disabled with 'The document is already protected' for an encrypted PDF", async () => {
      await open(
        { bytes: await buildOwnerEncryptedPdf(), name: "owner-only.pdf" },
        { onProtect: onProtectMock() },
      );

      const item = requireItem();
      expect(isDisabled(item)).toBe(true);
      expect(reasonOf(item)).toBe(ALREADY);
    });
  });

  describe("P2 dialog", () => {
    it("offers both modes and Allowed / Not allowed printing, Allowed and write protection by default", async () => {
      await open(await pdf(), { onProtect: onProtectMock() });

      const dialog = await openProtect();

      const write = within(dialog).getByRole("radio", { name: "Write protection" });
      const own = within(dialog).getByRole("radio", { name: "Own permissions password" });
      expect(write).toBeChecked();
      expect(own).not.toBeChecked();
      expect(within(dialog).getByRole("radio", { name: "Allowed" })).toBeChecked();
      expect(within(dialog).getByRole("radio", { name: "Not allowed" })).not.toBeChecked();
      expect(within(dialog).queryByRole("radio", { name: /low res/i })).toBeNull();
      expect(dialog).toHaveTextContent(EXPLANATION);
    });

    it("has no password field in write protection mode and never an open-password field", async () => {
      await open(await pdf(), { onProtect: onProtectMock() });

      const dialog = await openProtect();
      expect(passwordInputs(dialog)).toHaveLength(0);
      fireEvent.click(within(dialog).getByRole("radio", { name: "Own permissions password" }));

      const fields = passwordInputs(dialog);
      expect(fields).toHaveLength(2);
      for (const field of fields) expect(field).toHaveAttribute("autocomplete", "new-password");
      expect(dialog).not.toHaveTextContent(/open password|password to open|user password/i);
    });

    it("disables confirm while the own passwords are empty or do not match", async () => {
      await open(await pdf(), { onProtect: onProtectMock() });
      const dialog = await openProtect();
      fireEvent.click(within(dialog).getByRole("radio", { name: "Own permissions password" }));
      const [password, confirmation] = passwordInputs(dialog);

      expect(confirmButton(dialog)).toBeDisabled();
      fireEvent.change(password, { target: { value: PASSWORD } });
      fireEvent.change(confirmation, { target: { value: `${PASSWORD}x` } });
      expect(confirmButton(dialog)).toBeDisabled();
      fireEvent.change(confirmation, { target: { value: PASSWORD } });
      expect(confirmButton(dialog)).toBeEnabled();
    });

    it("clears its state when closed", async () => {
      await open(await pdf(), { onProtect: onProtectMock() });
      let dialog = await openProtect();
      fireEvent.click(within(dialog).getByRole("radio", { name: "Own permissions password" }));
      fireEvent.click(within(dialog).getByRole("radio", { name: "Not allowed" }));
      fireEvent.change(passwordInputs(dialog)[0], { target: { value: PASSWORD } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await flush();

      dialog = await openProtect();

      expect(within(dialog).getByRole("radio", { name: "Write protection" })).toBeChecked();
      expect(within(dialog).getByRole("radio", { name: "Allowed" })).toBeChecked();
      fireEvent.click(within(dialog).getByRole("radio", { name: "Own permissions password" }));
      for (const field of passwordInputs(dialog)) expect(field.value).toBe("");
    });
  });

  describe("P3 output", () => {
    it("hands only the bytes to onProtect: encrypted, opens without a password, printing allowed", async () => {
      const onProtect = onProtectMock();
      const viewer = await open(await pdf(), { onProtect });

      const bytes = await protect(viewer, onProtect);

      expect(onProtect.mock.calls[0]).toHaveLength(1);
      expect(bytes).toBeInstanceOf(Uint8Array);
      const p = await permissionBits(bytes);
      expect(p & BIT.PRINT).toBe(BIT.PRINT);
      expect(p & BIT.PRINT_HIGH).toBe(BIT.PRINT_HIGH);
      expect(p & BIT.COPY).toBe(BIT.COPY);
      expect(p & BIT.ACCESSIBILITY).toBe(BIT.ACCESSIBILITY);
      for (const bit of [BIT.MODIFY, BIT.ANNOTATE, BIT.FILL, BIT.ASSEMBLE]) expect(p & bit).toBe(0);

      // Re-opened in a viewer: no password prompt.
      const reopened = await renderViewer({ file: { bytes, name: "protected.pdf" } });
      expect(reopened.store.getState().password).toBeNull();
      expect(reopened.store.getState().status).toBe("ready");
    });

    it("writes printing 'none' when printing is not allowed", async () => {
      const onProtect = onProtectMock();
      const viewer = await open(await pdf(), { onProtect });

      const bytes = await protect(viewer, onProtect, (dialog) =>
        fireEvent.click(within(dialog).getByRole("radio", { name: "Not allowed" })),
      );

      const p = await permissionBits(bytes);
      expect(p & BIT.PRINT).toBe(0);
      expect(p & BIT.PRINT_HIGH).toBe(0);
    });

    it("draws signatures into the page (burnStamps): no stamp annotation is left", async () => {
      const onProtect = onProtectMock();
      const viewer = await open(await pdf(), { onProtect });
      addSignature(viewer);

      const bytes = await protect(viewer, onProtect);

      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
      expect(annotDicts(doc, 0).filter((d) => subtypeOf(d) === "Stamp")).toEqual([]);
    });

    it("never passes, logs or stores the own password", async () => {
      const logged: unknown[] = [];
      for (const level of ["log", "info", "warn", "error", "debug"] as const)
        vi.spyOn(console, level).mockImplementation((...args) => void logged.push(...args));
      const written: unknown[] = [];
      const memory = createMemoryStore();
      const storage = {
        ...memory,
        set: async (key: string, value: unknown) => {
          written.push(key, value);
          await memory.set(key, value);
        },
      };
      const onProtect = onProtectMock();
      const viewer = await open(await pdf(), { onProtect, storage });

      const bytes = await protect(viewer, onProtect, (dialog) => {
        fireEvent.click(within(dialog).getByRole("radio", { name: "Own permissions password" }));
        const [password, confirmation] = passwordInputs(dialog);
        fireEvent.change(password, { target: { value: PASSWORD } });
        fireEvent.change(confirmation, { target: { value: PASSWORD } });
      });

      expect(onProtect.mock.calls[0]).toHaveLength(1);
      expect(new TextDecoder("latin1").decode(bytes)).not.toContain(PASSWORD);
      expect(JSON.stringify(logged.map(String))).not.toContain(PASSWORD);
      expect(JSON.stringify(written)).not.toContain(PASSWORD);
    });
  });
});
