/**
 * Test support for document versioning (spec V4, V5, V7, V8, V16): a fake `VersioningHost` whose
 * calls the test can inspect, synthetic version lists, and control over the viewer root width
 * (jsdom has no layout).
 */
import { act, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type {
  DocumentInfo,
  VersionContent,
  VersionEntry,
  VersioningHost,
} from "../components/NinoxDocumentViewer/NinoxDocumentViewer";
import { flush, makePdf } from "./renderViewer";

/** 2026-01-02 09:00 UTC and later days, so entries sort and render deterministically. */
export const DAY = 24 * 60 * 60 * 1000;
export const T0 = Date.UTC(2026, 0, 2, 9, 0, 0);

/**
 * Synthetic list of document "Report.pdf": current state 4 (restored from 2), manual version 3
 * with a comment, automatic version 2 without a user name, automatic version 1.
 */
export function sampleVersions(): VersionEntry[] {
  return [
    { n: 4, current: true, byName: "Anna Berg", at: T0 + 3 * DAY, restoredFrom: 2 },
    { n: 3, current: false, byName: "Ben Kurz", at: T0 + 2 * DAY, manual: true, comment: "draft" },
    { n: 2, current: false, byName: "", at: T0 + DAY },
    { n: 1, current: false, byName: "Anna Berg", at: T0 },
  ];
}

/** Only the current state: nothing archived yet. */
export function currentOnly(): VersionEntry[] {
  return [{ n: 1, current: true, byName: "Anna Berg", at: T0 }];
}

/** Content of an archived version: a two-page PDF unless other bytes are given. */
export async function versionContent(
  overrides: Partial<VersionContent> = {},
): Promise<VersionContent> {
  return { name: "Report.pdf", bytes: await makePdf(2), xfdf: null, ...overrides };
}

export type FakeVersioningHost = VersioningHost & {
  list: ReturnType<typeof vi.fn<() => Promise<VersionEntry[]>>>;
  load: ReturnType<typeof vi.fn<(n: number) => Promise<VersionContent>>>;
  create: ReturnType<typeof vi.fn<(comment: string) => Promise<{ n: number }>>>;
  restore: ReturnType<typeof vi.fn<(n: number) => Promise<void>>>;
  /** Delete is offered only when true (spec-version-delete VD2). */
  canDelete: boolean;
  /** Deletes archived version n; the fake drops it from the list. */
  remove: ReturnType<typeof vi.fn<(n: number) => Promise<void>>>;
};

/** A versioning host that serves `entries` and records every call. */
export function fakeVersioningHost(
  options: {
    canWrite?: boolean;
    canDelete?: boolean;
    entries?: VersionEntry[];
    content?: VersionContent;
  } = {},
): FakeVersioningHost {
  let entries = options.entries ?? sampleVersions();
  return {
    canWrite: options.canWrite ?? true,
    canDelete: options.canDelete ?? false,
    list: vi.fn(async () => entries),
    load: vi.fn(async () => options.content ?? (await versionContent())),
    create: vi.fn(async (comment: string) => {
      const n = entries[0].n;
      entries = [
        { n, current: true, byName: "Anna Berg", at: T0 + 10 * DAY, manual: true, comment },
        ...entries.slice(1),
      ];
      return { n };
    }),
    restore: vi.fn(async (k: number) => {
      const [current, ...archived] = entries;
      entries = [
        {
          n: current.n + 1,
          current: true,
          byName: "Anna Berg",
          at: T0 + 10 * DAY,
          restoredFrom: k,
        },
        { ...current, current: false },
        ...archived,
      ];
    }),
    remove: vi.fn(async (k: number) => {
      entries = entries.filter((e) => e.n !== k);
    }),
  };
}

/** A synthetic document information source. */
export function sampleDocumentInfo(overrides: Partial<DocumentInfo> = {}): DocumentInfo {
  return {
    name: "Report.pdf",
    type: "PDF",
    size: 2048,
    version: 4,
    createdBy: "Ben Kurz",
    createdAt: T0,
    modifiedBy: "Anna Berg",
    modifiedAt: T0 + 3 * DAY,
    versionBy: "Clara Diaz",
    versionAt: T0 + 2 * DAY,
    ...overrides,
  };
}

// ----------------------------------------------------------------- viewer root width

type Callback = (entries: ResizeObserverEntry[], observer: ResizeObserver) => void;
const observers = new Set<{ callback: Callback; targets: Set<Element>; self: ResizeObserver }>();
let rootWidth = 1280;

function isViewerRoot(el: Element): boolean {
  return el.classList.contains("ndv");
}

/**
 * Lets tests decide how wide the viewer root (`.ndv`) is. The width is reported through
 * `ResizeObserver` entries, `clientWidth`, `offsetWidth`, `getBoundingClientRect()` and
 * `window.innerWidth`, so it does not matter which of them the viewer reads. Call at the top of a
 * test file; the default width is 1280 px.
 */
export function installViewerWidth(): void {
  class TrackingObserver {
    private readonly entry: {
      callback: Callback;
      targets: Set<Element>;
      self: ResizeObserver;
    };
    constructor(callback: Callback) {
      this.entry = { callback, targets: new Set(), self: this as unknown as ResizeObserver };
      observers.add(this.entry);
    }
    observe(target: Element) {
      this.entry.targets.add(target);
      if (isViewerRoot(target)) {
        const run = () => this.entry.callback([entryFor(target)], this.entry.self);
        setTimeout(run);
      }
    }
    unobserve(target: Element) {
      this.entry.targets.delete(target);
    }
    disconnect() {
      this.entry.targets.clear();
      observers.delete(this.entry);
    }
    takeRecords() {
      return [];
    }
  }
  vi.stubGlobal("ResizeObserver", TrackingObserver);
  const proto = HTMLElement.prototype;
  for (const key of ["clientWidth", "offsetWidth"] as const) {
    const original = Object.getOwnPropertyDescriptor(proto, key) ??
      Object.getOwnPropertyDescriptor(Element.prototype, key) ?? { get: () => 0 };
    Object.defineProperty(proto, key, {
      configurable: true,
      get(this: HTMLElement) {
        return isViewerRoot(this) ? rootWidth : (original.get?.call(this) ?? 0);
      },
    });
  }
  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (!isViewerRoot(this)) return rect.call(this);
    return new DOMRect(0, 0, rootWidth, 800);
  };
  setWindowWidth(rootWidth);
}

function entryFor(target: Element): ResizeObserverEntry {
  const size = [{ inlineSize: rootWidth, blockSize: 800 }];
  return {
    target,
    contentRect: new DOMRect(0, 0, rootWidth, 800),
    borderBoxSize: size,
    contentBoxSize: size,
    devicePixelContentBoxSize: size,
  } as unknown as ResizeObserverEntry;
}

function setWindowWidth(width: number): void {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
}

/** Changes the viewer root width and notifies observers and `resize` listeners. */
export async function setViewerWidth(width: number): Promise<void> {
  rootWidth = width;
  setWindowWidth(width);
  await act(async () => {
    for (const { callback, targets, self } of observers) {
      const roots = [...targets].filter(isViewerRoot);
      if (roots.length > 0) callback(roots.map(entryFor), self);
    }
    window.dispatchEvent(new Event("resize"));
  });
  await flush();
}

// ----------------------------------------------------------------- UI helpers

/** Opens the Versions tab of the right sidebar (and the sidebar when closed). */
export async function openVersionsTab(): Promise<HTMLElement> {
  if (!screen.queryByRole("complementary", { name: "Versions" })) {
    const tab = screen.queryByRole("tab", { name: "Versions" });
    if (!tab) {
      act(() => {
        screen.getAllByRole("button", { name: "Toggle right panel" })[0].click();
      });
    }
    act(() => {
      screen.getByRole("tab", { name: "Versions" }).click();
    });
  }
  await flush();
  return screen.getByRole("complementary", { name: "Versions" });
}

/** The list item of version `n` in the Versions panel; rows show the number as "Version n". */
export function versionItem(panel: HTMLElement, n: number): HTMLElement {
  const pattern = new RegExp(`\\bVersion\\s+${n}\\b`);
  const rows = within(panel)
    .queryAllByRole("listitem")
    .filter((li) => pattern.test(li.textContent ?? ""));
  // Innermost match, in case the list nests.
  const item = rows.at(-1);
  if (!item) throw new Error(`No list item for version ${n}`);
  return item;
}
