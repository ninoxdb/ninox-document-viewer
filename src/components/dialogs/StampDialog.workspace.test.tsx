/**
 * Spec addendum L7–L10 (workspace stamps): with the `workspaceStamps` prop the stamp dialog lists
 * the workspace's stamps (marked "Workspace", storage key `library:workspace-stamps`) next to the
 * user's own (`library:stamps`). Only `canManage` chooses the scope of a new stamp, deletes
 * workspace stamps, and picks the set to export or the list to import into. Imported items whose
 * id exists in the other list get a new id. A rejected workspace save shows an error, reloads the
 * list from storage and shows no "imported" toast. Without the prop everything is as before;
 * signatures never get a scope.
 *
 * File transfer goes through the platform (`pickFiles`/`saveFile`): both the `platform` prop and
 * the browser adapter are backed by the same spies.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { parseLibrary, serializeLibrary, type LibraryItem } from "../../lib/storage/library";
import { fakePlatform, flush, makePdf, openDialog, renderViewer } from "../../test/renderViewer";

const io = vi.hoisted(() => ({
  saveFile: vi.fn(async (_data: Uint8Array | string, _name: string, _mime: string) => undefined),
  pickFiles: vi.fn(async (_accept: string, _multiple: boolean) => [] as File[]),
}));

vi.mock("../../lib/platform/browserPlatform.browser", () => ({
  browserPlatform: {
    saveFile: (data: Uint8Array | string, name: string, mime: string) =>
      io.saveFile(data, name, mime),
    pickFiles: (accept: string, multiple: boolean) => io.pickFiles(accept, multiple),
    print: async () => undefined,
  },
}));

const MY_KEY = "library:stamps";
const WS_KEY = "library:workspace-stamps";
const SIGNATURES_KEY = "library:signatures";

const stamp = (id: string, label: string): LibraryItem => ({
  id,
  name: label,
  createdAt: "2026-11-07T00:00:00.000Z",
  appearance: { kind: "text", label, color: "#1D4ED8" },
});

const TEAM_SEAL = stamp("w1", "TEAM SEAL");
const MY_MARK = stamp("m1", "MY MARK");

const ADMIN = { canManage: true };
const MEMBER = { canManage: false };

interface Setup {
  workspaceStamps?: { canManage: boolean };
  mine?: LibraryItem[];
  workspace?: LibraryItem[];
  storage?: KeyValueStore;
}

/** Renders the viewer on a (seeded) memory store and opens the stamp dialog. */
async function openStamps({ workspaceStamps, mine, workspace, storage }: Setup = {}) {
  const kv = storage ?? createMemoryStore();
  await kv.set(MY_KEY, mine ?? []);
  if (workspace) await kv.set(WS_KEY, workspace);
  const platform = fakePlatform({ saveFile: io.saveFile, pickFiles: io.pickFiles });
  const viewer = await renderViewer({
    file: { bytes: await makePdf(), name: "doc.pdf" },
    storage: kv,
    platform,
    workspaceStamps,
  });
  act(() => viewer.store.getState().openDialog("stamp"));
  await flush();
  return { viewer, kv, dialog: openDialog() };
}

/** Buttons and menu items with this name (the UI may offer a choice either way). */
function controls(name: string | RegExp, container: HTMLElement = document.body): HTMLElement[] {
  return [
    ...within(container).queryAllByRole("button", { name }),
    ...within(container).queryAllByRole("menuitem", { name }),
  ];
}

async function findControl(
  name: string | RegExp,
  container: HTMLElement = document.body,
): Promise<HTMLElement> {
  return waitFor(() => {
    const [found] = controls(name, container);
    if (!found) throw new Error(`No button or menu item named ${String(name)}`);
    return found;
  });
}

const isDisabled = (el: HTMLElement) =>
  el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";

/** The list entry (li) of a library item, found by the item's name. */
function entry(name: string): HTMLElement | undefined {
  return screen
    .queryAllByRole("listitem")
    .find((li) => within(li).queryByRole("button", { name: new RegExp(name) }));
}

function listed(name: string): HTMLElement {
  const li = entry(name);
  if (!li) throw new Error(`No list entry for ${name}`);
  return li;
}

function deleteButton(name: string): HTMLElement | null {
  return within(listed(name)).queryByRole("button", { name: /delete/i });
}

const ids = (items: unknown) => ((items as LibraryItem[] | undefined) ?? []).map((i) => i.id);
const names = (items: unknown) => ((items as LibraryItem[] | undefined) ?? []).map((i) => i.name);

const toastsOf = (viewer: Awaited<ReturnType<typeof openStamps>>["viewer"], kind: string) =>
  viewer.store.getState().toasts.filter((toast) => toast.kind === kind);

/** Makes `pickFiles` return a library file with these stamps. */
function pickLibraryFile(items: LibraryItem[], kind: "stamps" | "signatures" = "stamps") {
  io.pickFiles.mockResolvedValue([
    new File([serializeLibrary(kind, items)], "library.json", { type: "application/json" }),
  ]);
}

/** Creates a stamp through the form, optionally choosing its scope first. */
async function createStamp(text: string, scope?: "Only me" | "All workspace users") {
  if (scope) fireEvent.click(screen.getByRole("radio", { name: scope }));
  fireEvent.change(within(openDialog()).getByRole("textbox", { name: "Text" }), {
    target: { value: text },
  });
  fireEvent.click(within(openDialog()).getByRole("button", { name: "Add" }));
  await flush();
}

beforeEach(() => {
  io.saveFile.mockReset().mockResolvedValue(undefined);
  io.pickFiles.mockReset().mockResolvedValue([]);
});

describe("without the workspaceStamps prop (as today)", () => {
  it("lists only the user's stamps, offers no scope and never reads the workspace key", async () => {
    const storage = createMemoryStore();
    const get = vi.spyOn(storage, "get");

    await openStamps({ storage, mine: [MY_MARK], workspace: [TEAM_SEAL] });

    expect(entry("MY MARK")).toBeDefined();
    expect(entry("TEAM SEAL")).toBeUndefined();
    expect(screen.queryByRole("radiogroup", { name: "Available to" })).toBeNull();
    expect(screen.queryByText("Workspace")).toBeNull();
    expect(get).not.toHaveBeenCalledWith(WS_KEY);
  });

  it("Export saves the user's stamps directly", async () => {
    await openStamps({ mine: [MY_MARK] });

    fireEvent.click(await findControl("Export", openDialog()));
    await waitFor(() => expect(io.saveFile).toHaveBeenCalledTimes(1));

    expect(ids(parseLibrary("stamps", io.saveFile.mock.calls[0][0] as string))).toEqual(["m1"]);
  });

  it("Import merges into the user's stamps without asking for a target", async () => {
    pickLibraryFile([stamp("n1", "NEW SEAL")]);
    const { viewer, kv } = await openStamps({ mine: [MY_MARK] });

    fireEvent.click(await findControl("Import", openDialog()));

    await waitFor(async () => expect(ids(await kv.get(MY_KEY))).toEqual(["m1", "n1"]));
    expect(controls("Workspace")).toEqual([]);
    expect(toastsOf(viewer, "success")).toHaveLength(1);
  });
});

describe("stamp list with workspace stamps (L8)", () => {
  it.each([
    ["member", MEMBER],
    ["admin", ADMIN],
  ])("%s: shows workspace stamps marked Workspace and the user's own stamps", async (_c, prop) => {
    await openStamps({ workspaceStamps: prop, mine: [MY_MARK], workspace: [TEAM_SEAL] });

    expect(within(listed("TEAM SEAL")).getByText("Workspace")).toBeTruthy();
    expect(entry("MY MARK")).toBeDefined();
    expect(within(listed("MY MARK")).queryByText("Workspace")).toBeNull();
  });

  it.each([
    ["TEAM SEAL", "workspace"],
    ["MY MARK", "own"],
  ])("a member can place %s (%s stamp)", async (name) => {
    const { viewer } = await openStamps({
      workspaceStamps: MEMBER,
      mine: [MY_MARK],
      workspace: [TEAM_SEAL],
    });

    fireEvent.click(within(listed(name)).getByRole("button", { name: new RegExp(name) }));

    await waitFor(() =>
      expect(viewer.store.getState().pending?.appearance).toMatchObject({ label: name }),
    );
  });

  it("member: no scope choice; a new stamp is private", async () => {
    const { kv } = await openStamps({ workspaceStamps: MEMBER, workspace: [TEAM_SEAL] });

    expect(screen.queryByRole("radiogroup", { name: "Available to" })).toBeNull();
    await createStamp("new seal");

    expect(names(await kv.get(MY_KEY))).toEqual(["NEW SEAL"]);
    expect(ids(await kv.get(WS_KEY))).toEqual(["w1"]);
  });

  it("admin: Available to Only me | All workspace users, Only me by default", async () => {
    await openStamps({ workspaceStamps: ADMIN });

    const group = screen.getByRole("radiogroup", { name: "Available to" });
    expect(within(group).getByRole("radio", { name: "Only me" })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "All workspace users" })).not.toBeChecked();
  });

  it("admin: a new stamp goes to the user's stamps by default", async () => {
    const { kv } = await openStamps({ workspaceStamps: ADMIN, workspace: [TEAM_SEAL] });

    await createStamp("new seal");

    expect(names(await kv.get(MY_KEY))).toEqual(["NEW SEAL"]);
    expect(ids(await kv.get(WS_KEY))).toEqual(["w1"]);
  });

  it("admin: All workspace users puts the new stamp into the workspace list", async () => {
    const { kv } = await openStamps({ workspaceStamps: ADMIN, workspace: [TEAM_SEAL] });

    await createStamp("new seal", "All workspace users");

    expect(names(await kv.get(WS_KEY))).toEqual(["TEAM SEAL", "NEW SEAL"]);
    expect(await kv.get(MY_KEY)).toEqual([]);
    expect(within(listed("NEW SEAL")).getByText("Workspace")).toBeTruthy();
  });

  it("member: delete on own stamps only, not on workspace stamps", async () => {
    await openStamps({ workspaceStamps: MEMBER, mine: [MY_MARK], workspace: [TEAM_SEAL] });

    expect(deleteButton("TEAM SEAL")).toBeNull();
    expect(deleteButton("MY MARK")).not.toBeNull();
  });

  it("admin: deletes a workspace stamp from the workspace list", async () => {
    const { kv } = await openStamps({
      workspaceStamps: ADMIN,
      mine: [MY_MARK],
      workspace: [TEAM_SEAL, stamp("w2", "PAID")],
    });

    expect(deleteButton("MY MARK")).not.toBeNull();
    fireEvent.click(deleteButton("TEAM SEAL")!);
    await flush();

    expect(ids(await kv.get(WS_KEY))).toEqual(["w2"]);
    expect(ids(await kv.get(MY_KEY))).toEqual(["m1"]);
    expect(entry("TEAM SEAL")).toBeUndefined();
  });

  it("after a workspace write the list is reloaded from storage (current server state)", async () => {
    const base = createMemoryStore();
    const otherAdmin = stamp("w9", "OTHER SEAL");
    // The host store applies the change to the server list, which meanwhile got another admin's stamp.
    const storage: KeyValueStore = {
      get: (key) => base.get(key),
      set: async (key, value) =>
        base.set(key, key === WS_KEY ? [...(value as LibraryItem[]), otherAdmin] : value),
      remove: (key) => base.remove(key),
    };
    await openStamps({ workspaceStamps: ADMIN, storage, workspace: [TEAM_SEAL] });

    await createStamp("new seal", "All workspace users");

    await waitFor(() => expect(entry("OTHER SEAL")).toBeDefined());
  });
});

describe("export (L9)", () => {
  it("member: Export saves the user's stamps directly, never workspace stamps", async () => {
    await openStamps({ workspaceStamps: MEMBER, mine: [MY_MARK], workspace: [TEAM_SEAL] });

    fireEvent.click(await findControl("Export", openDialog()));
    await waitFor(() => expect(io.saveFile).toHaveBeenCalledTimes(1));

    expect(ids(parseLibrary("stamps", io.saveFile.mock.calls[0][0] as string))).toEqual(["m1"]);
    expect(controls("Workspace stamps")).toEqual([]);
  });

  it.each([
    ["My stamps", ["m1"]],
    ["Workspace stamps", ["w1", "w2"]],
  ])("admin: %s writes a v1 stamps file of that set only", async (choice, expected) => {
    await openStamps({
      workspaceStamps: ADMIN,
      mine: [MY_MARK],
      workspace: [TEAM_SEAL, stamp("w2", "PAID")],
    });

    fireEvent.click(await findControl("Export", openDialog()));
    fireEvent.click(await findControl(choice));
    await waitFor(() => expect(io.saveFile).toHaveBeenCalledTimes(1));

    const json = io.saveFile.mock.calls[0][0] as string;
    expect(JSON.parse(json)).toMatchObject({ version: 1, kind: "stamps" });
    expect(ids(parseLibrary("stamps", json))).toEqual(expected);
  });

  it.each([
    ["My stamps", { mine: [], workspace: [TEAM_SEAL] }],
    ["Workspace stamps", { mine: [MY_MARK], workspace: [] }],
  ])("admin: %s is disabled when that set is empty", async (choice, lists) => {
    await openStamps({ workspaceStamps: ADMIN, ...lists });

    fireEvent.click(await findControl("Export", openDialog()));

    expect(isDisabled(await findControl(choice))).toBe(true);
    expect(
      isDisabled(await findControl(choice === "My stamps" ? "Workspace stamps" : "My stamps")),
    ).toBe(false);
  });
});

describe("import (L10)", () => {
  it("admin: after picking the file, Workspace merges it into the workspace list", async () => {
    pickLibraryFile([stamp("n1", "NEW SEAL"), stamp("w1", "TEAM SEAL V2")]);
    const { viewer, kv } = await openStamps({
      workspaceStamps: ADMIN,
      mine: [MY_MARK],
      workspace: [TEAM_SEAL],
    });

    fireEvent.click(await findControl("Import", openDialog()));
    fireEvent.click(await findControl("Workspace"));

    await waitFor(async () =>
      expect(names(await kv.get(WS_KEY))).toEqual(["TEAM SEAL V2", "NEW SEAL"]),
    );
    expect(ids(await kv.get(MY_KEY))).toEqual(["m1"]);
    await waitFor(() => expect(toastsOf(viewer, "success")).toHaveLength(1));
  });

  it("admin: Only me merges it into the user's stamps", async () => {
    pickLibraryFile([stamp("n1", "NEW SEAL")]);
    const { kv } = await openStamps({
      workspaceStamps: ADMIN,
      mine: [MY_MARK],
      workspace: [TEAM_SEAL],
    });

    fireEvent.click(await findControl("Import", openDialog()));
    fireEvent.click(await findControl("Only me"));

    await waitFor(async () => expect(ids(await kv.get(MY_KEY))).toEqual(["m1", "n1"]));
    expect(ids(await kv.get(WS_KEY))).toEqual(["w1"]);
  });

  it("admin: Cancel imports nothing", async () => {
    pickLibraryFile([stamp("n1", "NEW SEAL")]);
    const { viewer, kv } = await openStamps({
      workspaceStamps: ADMIN,
      mine: [MY_MARK],
      workspace: [TEAM_SEAL],
    });

    fireEvent.click(await findControl("Import", openDialog()));
    await findControl("Workspace");
    fireEvent.click(await findControl("Cancel"));
    await flush();

    expect(ids(await kv.get(MY_KEY))).toEqual(["m1"]);
    expect(ids(await kv.get(WS_KEY))).toEqual(["w1"]);
    expect(toastsOf(viewer, "success")).toEqual([]);
  });

  it("member: imports into the user's stamps without asking; an id of a workspace stamp gets a new id", async () => {
    pickLibraryFile([stamp("w1", "COPY OF SEAL")]);
    const { kv } = await openStamps({ workspaceStamps: MEMBER, workspace: [TEAM_SEAL] });

    fireEvent.click(await findControl("Import", openDialog()));

    await waitFor(async () => expect(names(await kv.get(MY_KEY))).toEqual(["COPY OF SEAL"]));
    expect(controls("Workspace")).toEqual([]);
    expect(ids(await kv.get(MY_KEY))).not.toContain("w1");
    expect(await kv.get(WS_KEY)).toEqual([TEAM_SEAL]);
  });

  it("admin into Workspace: an id of one of the user's stamps gets a new id", async () => {
    pickLibraryFile([stamp("m1", "SHARED MARK")]);
    const { kv } = await openStamps({ workspaceStamps: ADMIN, mine: [MY_MARK] });

    fireEvent.click(await findControl("Import", openDialog()));
    fireEvent.click(await findControl("Workspace"));

    await waitFor(async () => expect(names(await kv.get(WS_KEY))).toEqual(["SHARED MARK"]));
    expect(ids(await kv.get(WS_KEY))).not.toContain("m1");
    expect(await kv.get(MY_KEY)).toEqual([MY_MARK]);
  });

  it("admin into Only me: an id of a workspace stamp gets a new id", async () => {
    pickLibraryFile([stamp("w1", "COPY OF SEAL")]);
    const { kv } = await openStamps({ workspaceStamps: ADMIN, workspace: [TEAM_SEAL] });

    fireEvent.click(await findControl("Import", openDialog()));
    fireEvent.click(await findControl("Only me"));

    await waitFor(async () => expect(names(await kv.get(MY_KEY))).toEqual(["COPY OF SEAL"]));
    expect(ids(await kv.get(MY_KEY))).not.toContain("w1");
    expect(await kv.get(WS_KEY)).toEqual([TEAM_SEAL]);
  });
});

describe("rejected workspace save (L11 viewer side)", () => {
  /** Storage with TEAM SEAL as workspace stamp whose workspace writes fail (e.g. server 403/5xx). */
  async function rejectingWorkspace(): Promise<KeyValueStore> {
    const base = createMemoryStore();
    await base.set(WS_KEY, [TEAM_SEAL]);
    return {
      get: (key) => base.get(key),
      set: (key, value) =>
        key === WS_KEY ? Promise.reject(new Error("HTTP 503")) : base.set(key, value),
      remove: (key) => base.remove(key),
    };
  }

  it("import: error toast, list restored from storage, no imported toast", async () => {
    pickLibraryFile([stamp("n1", "NEW SEAL")]);
    const { viewer } = await openStamps({
      workspaceStamps: ADMIN,
      storage: await rejectingWorkspace(),
    });

    fireEvent.click(await findControl("Import", openDialog()));
    fireEvent.click(await findControl("Workspace"));

    await waitFor(() => expect(toastsOf(viewer, "error")).toHaveLength(1));
    await flush();
    expect(toastsOf(viewer, "success")).toEqual([]);
    expect(entry("TEAM SEAL")).toBeDefined();
    expect(entry("NEW SEAL")).toBeUndefined();
  });

  it("delete: error toast and the workspace stamp is listed again", async () => {
    const { viewer } = await openStamps({
      workspaceStamps: ADMIN,
      storage: await rejectingWorkspace(),
    });

    fireEvent.click(deleteButton("TEAM SEAL")!);

    await waitFor(() => expect(toastsOf(viewer, "error")).toHaveLength(1));
    await waitFor(() => expect(entry("TEAM SEAL")).toBeDefined());
  });

  it("create for all workspace users: error toast and the stamp is not listed", async () => {
    const { viewer } = await openStamps({
      workspaceStamps: ADMIN,
      storage: await rejectingWorkspace(),
    });

    await createStamp("new seal", "All workspace users");

    await waitFor(() => expect(toastsOf(viewer, "error")).toHaveLength(1));
    await waitFor(() => expect(entry("NEW SEAL")).toBeUndefined());
  });
});

describe("signatures never get a scope", () => {
  const SIGNATURE = {
    ...stamp("s1", "Jane"),
    appearance: { kind: "text", label: "Jane", color: "#000000" },
  } as LibraryItem;

  async function openSignatures() {
    const storage = createMemoryStore();
    await storage.set(SIGNATURES_KEY, [SIGNATURE]);
    const viewer = await renderViewer({
      file: { bytes: await makePdf(), name: "doc.pdf" },
      storage,
      platform: fakePlatform({ saveFile: io.saveFile, pickFiles: io.pickFiles }),
      workspaceStamps: ADMIN,
    });
    act(() => viewer.store.getState().openDialog("signature"));
    await flush();
    fireEvent.click(screen.getByRole("radio", { name: "Saved signatures" }));
    await flush();
    return { viewer, storage };
  }

  it("admin: no scope choice, Export saves the signatures directly", async () => {
    await openSignatures();

    expect(screen.queryByRole("radiogroup", { name: "Available to" })).toBeNull();
    fireEvent.click(await findControl("Export", openDialog()));
    await waitFor(() => expect(io.saveFile).toHaveBeenCalledTimes(1));

    expect(ids(parseLibrary("signatures", io.saveFile.mock.calls[0][0] as string))).toEqual(["s1"]);
    expect(controls("Workspace stamps")).toEqual([]);
  });

  it("admin: Import merges into the signatures without asking for a target", async () => {
    pickLibraryFile([{ ...SIGNATURE, id: "s2", name: "John" }], "signatures");
    const { storage } = await openSignatures();

    fireEvent.click(await findControl("Import", openDialog()));

    await waitFor(async () => expect(ids(await storage.get(SIGNATURES_KEY))).toEqual(["s1", "s2"]));
    expect(controls("Workspace")).toEqual([]);
    expect(await storage.get(WS_KEY)).toBeUndefined();
  });
});
