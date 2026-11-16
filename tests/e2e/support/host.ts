import type { Page } from "@playwright/test";

/** Host props the dev app (`src/app/main.tsx`) reads from its URL. */
export interface HostParams {
  /** `author` prop. */
  author?: string;
  /** `authorId` prop. */
  authorId?: string;
  /** `users` prop, passed as JSON. */
  users?: ReadonlyArray<{ id: string; name: string }>;
  /** `false` adds `titlebar=0` (viewer embedded in a host with its own title bar). */
  titleBar?: boolean;
  /** `true` adds `structuralSave=1`: the `structuralSave` prop (confirm dialogs, D-6). */
  structuralSave?: boolean;
}

/**
 * App URL that mounts the viewer with the given host props.
 *
 * @example viewerUrl({ author: "Anna Berg", authorId: "u-anna" }) // "/?author=Anna+Berg&authorId=u-anna"
 */
export function viewerUrl({
  author,
  authorId,
  users,
  titleBar,
  structuralSave,
}: HostParams = {}): string {
  const params = new URLSearchParams();
  if (author !== undefined) params.set("author", author);
  if (authorId !== undefined) params.set("authorId", authorId);
  if (users !== undefined) params.set("users", JSON.stringify(users));
  if (titleBar === false) params.set("titlebar", "0");
  if (structuralSave) params.set("structuralSave", "1");
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

declare global {
  interface Window {
    /** Every value the dev app's `onFullscreenChange` received, in order. */
    __fullscreenChanges?: boolean[];
  }
}

/** Values the viewer reported through `onFullscreenChange` so far. */
export function fullscreenChanges(page: Page): Promise<boolean[]> {
  return page.evaluate(() => window.__fullscreenChanges ?? []);
}

/** One version row the fake versioning host lists (spec V5; `VersionEntry` of the viewer). */
export interface FakeVersionEntry {
  n: number;
  current: boolean;
  byName: string;
  at: number | null;
  comment?: string;
  manual?: boolean;
  restoredFrom?: number;
}

/** Calls the viewer made on the fake versioning host, in order. */
export interface VersioningCalls {
  list: number;
  load: number[];
  create: string[];
  restore: number[];
}

declare global {
  interface Window {
    /**
     * Fake `VersioningHost` installed by {@link installFakeVersioningHost} before the app loads.
     * The dev app passes it as the `versioning` prop when present.
     */
    __nxdvVersioning?: {
      canWrite: boolean;
      list(): Promise<FakeVersionEntry[]>;
      load(n: number): Promise<{ name: string; bytes: Uint8Array; xfdf: string | null }>;
      create(comment: string): Promise<{ n: number }>;
      restore(n: number): Promise<void>;
    };
    /** Calls recorded by the fake versioning host. */
    __nxdvVersioningCalls?: VersioningCalls;
  }
}

/**
 * Installs a fake versioning host in the page before the dev app starts (the app reads
 * `window.__nxdvVersioning` and passes it as the `versioning` prop). It lists `entries`, serves
 * `versionPdf` for every archived version (as `versionName`, default "Report.pdf"; a text name serves the bytes as a
 * text version), and records every call; create and restore update the list like a real host would.
 *
 * @param page - Page before `goto`.
 * @param options - Archived version content and file name, initial list and write permission.
 */
export async function installFakeVersioningHost(
  page: Page,
  options: {
    versionPdf: Uint8Array;
    versionName?: string;
    entries: FakeVersionEntry[];
    canWrite?: boolean;
  },
): Promise<void> {
  await page.addInitScript(
    ({ pdf, name, entries: initial, canWrite }) => {
      let entries: FakeVersionEntry[] = initial;
      const calls: VersioningCalls = { list: 0, load: [], create: [], restore: [] };
      window.__nxdvVersioningCalls = calls;
      const bytes = () => Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
      window.__nxdvVersioning = {
        canWrite,
        list: async () => {
          calls.list += 1;
          return entries;
        },
        load: async (n) => {
          calls.load.push(n);
          return { name, bytes: bytes(), xfdf: null };
        },
        create: async (comment) => {
          calls.create.push(comment);
          const [current, ...rest] = entries;
          entries = [{ ...current, manual: true, comment, at: Date.now() }, ...rest];
          return { n: current.n };
        },
        restore: async (k) => {
          calls.restore.push(k);
          const [current, ...rest] = entries;
          entries = [
            {
              n: current.n + 1,
              current: true,
              byName: "Anna Berg",
              at: Date.now(),
              restoredFrom: k,
            },
            { ...current, current: false },
            ...rest,
          ];
        },
      };
    },
    {
      pdf: Buffer.from(options.versionPdf).toString("base64"),
      name: options.versionName ?? "Report.pdf",
      entries: options.entries,
      canWrite: options.canWrite ?? true,
    },
  );
}

/** Calls the viewer made on the fake versioning host so far. */
export function versioningCalls(page: Page): Promise<VersioningCalls | undefined> {
  return page.evaluate(() => window.__nxdvVersioningCalls);
}
