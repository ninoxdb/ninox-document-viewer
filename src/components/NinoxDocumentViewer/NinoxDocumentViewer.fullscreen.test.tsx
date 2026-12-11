/**
 * AC4: the full-screen toggle (browser Fullscreen API on the viewer root plus the host callback),
 * leaving full screen by browser means, and Escape not closing the viewer while in full screen.
 * jsdom has no Fullscreen API; it is stubbed at that system boundary.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makePdf, press, renderViewer } from "../../test/renderViewer";

const FULLSCREEN_NAME = /^(Full screen|Exit full screen)$/;

let fullscreenElement: Element | null = null;
let fullscreenEnabled = false;

/** What the browser does when a full-screen request succeeds. */
function enterFullscreen(element: Element) {
  fullscreenElement = element;
  document.dispatchEvent(new Event("fullscreenchange"));
}

/** Installs a Fullscreen API whose requests succeed (or reject) and fire `fullscreenchange`. */
function stubFullscreenApi({ enabled = true, reject = false } = {}) {
  fullscreenEnabled = enabled;
  Object.defineProperty(document, "fullscreenEnabled", {
    configurable: true,
    get: () => fullscreenEnabled,
  });
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    get: () => fullscreenElement,
  });
  const requestFullscreen = vi.fn(function (this: Element) {
    if (reject) return Promise.reject(new TypeError("Permissions check failed"));
    enterFullscreen(this);
    return Promise.resolve();
  });
  const exitFullscreen = vi.fn(() => {
    fullscreenElement = null;
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  });
  Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
    configurable: true,
    value: requestFullscreen,
  });
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exitFullscreen });
  return { requestFullscreen, exitFullscreen };
}

afterEach(() => {
  fullscreenElement = null;
  for (const key of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"])
    Reflect.deleteProperty(document, key);
  Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
  vi.restoreAllMocks();
});

async function renderPdf(props: Parameters<typeof renderViewer>[0] = {}) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(), name: "doc.pdf" },
    ...props,
  });
  const root = viewer.container.firstElementChild as HTMLElement;
  return { ...viewer, root };
}

const toggle = () => screen.getByRole("button", { name: FULLSCREEN_NAME });

/** On means pressed, or the button now offers to exit. */
function isOn(button: HTMLElement): boolean {
  return (
    button.getAttribute("aria-pressed") === "true" ||
    button.getAttribute("aria-label") === "Exit full screen" ||
    button.textContent?.trim() === "Exit full screen"
  );
}

async function click(button: HTMLElement) {
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
}

describe("NinoxDocumentViewer full screen", { timeout: 30000 }, () => {
  describe("toggle", () => {
    it.each([true, false])(
      "is shown when the host passes onFullscreenChange (title bar: %s)",
      async (titleBar) => {
        await renderPdf({ titleBar, onFullscreenChange: vi.fn() });

        expect(screen.getAllByRole("button", { name: FULLSCREEN_NAME })).toHaveLength(1);
      },
    );

    it("is shown when the browser supports full screen and the host passes no callback", async () => {
      stubFullscreenApi();
      await renderPdf();

      expect(toggle()).toBeVisible();
    });

    it("is hidden without callback and without browser full-screen support", async () => {
      await renderPdf();

      expect(screen.queryByRole("button", { name: FULLSCREEN_NAME })).toBeNull();
    });
  });

  it("requests browser full screen on the viewer root and reports it to the host", async () => {
    const { requestFullscreen } = stubFullscreenApi();
    const onFullscreenChange = vi.fn();
    const { root } = await renderPdf({ onFullscreenChange });

    await click(toggle());

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(requestFullscreen.mock.contexts[0]).toBe(root);
    expect(onFullscreenChange).toHaveBeenLastCalledWith(true);
    expect(root).toHaveAttribute("data-fullscreen");
    expect(isOn(toggle())).toBe(true);
  });

  it("still fills the host window when the browser refuses full screen", async () => {
    stubFullscreenApi({ reject: true });
    const onFullscreenChange = vi.fn();
    const { root } = await renderPdf({ onFullscreenChange });

    await click(toggle());

    expect(onFullscreenChange).toHaveBeenLastCalledWith(true);
    expect(root).toHaveAttribute("data-fullscreen");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not request browser full screen where it is unavailable", async () => {
    const { requestFullscreen } = stubFullscreenApi({ enabled: false });
    const onFullscreenChange = vi.fn();
    const { root } = await renderPdf({ onFullscreenChange });

    await click(toggle());

    expect(requestFullscreen).not.toHaveBeenCalled();
    expect(onFullscreenChange).toHaveBeenLastCalledWith(true);
    expect(root).toHaveAttribute("data-fullscreen");
  });

  it("exits browser full screen and reports it when toggled off", async () => {
    const { exitFullscreen } = stubFullscreenApi();
    const onFullscreenChange = vi.fn();
    const { root } = await renderPdf({ onFullscreenChange });
    await click(toggle());

    await click(toggle());

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(onFullscreenChange).toHaveBeenLastCalledWith(false);
    expect(root).not.toHaveAttribute("data-fullscreen");
    expect(isOn(toggle())).toBe(false);
  });

  it("switches off when the browser leaves full screen (Esc, browser UI)", async () => {
    stubFullscreenApi();
    const onFullscreenChange = vi.fn();
    const { root } = await renderPdf({ onFullscreenChange });
    await click(toggle());

    await act(async () => {
      fullscreenElement = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    });

    expect(onFullscreenChange).toHaveBeenLastCalledWith(false);
    expect(root).not.toHaveAttribute("data-fullscreen");
    expect(isOn(toggle())).toBe(false);
  });

  it("does not close the viewer on Escape while the root is the full-screen element", async () => {
    stubFullscreenApi();
    const onClose = vi.fn();
    const onFullscreenChange = vi.fn();
    const { root } = await renderPdf({ onClose, onFullscreenChange });
    await click(toggle());
    expect(document.fullscreenElement).toBe(root);

    await act(async () => {
      press("Escape");
      await Promise.resolve();
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(onFullscreenChange).toHaveBeenLastCalledWith(false);
    expect(isOn(toggle())).toBe(false);
  });

  it("leaves window-filling full screen on Escape when the browser refused it, without closing", async () => {
    stubFullscreenApi({ reject: true });
    const onClose = vi.fn();
    const onFullscreenChange = vi.fn();
    const { root } = await renderPdf({ onClose, onFullscreenChange });
    await click(toggle());
    expect(root).toHaveAttribute("data-fullscreen");

    await act(async () => {
      press("Escape");
      await Promise.resolve();
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(onFullscreenChange).toHaveBeenLastCalledWith(false);
    expect(root).not.toHaveAttribute("data-fullscreen");
  });

  it.each(["notes.txt", "notes.md"])(
    "shows the toggle next to Close for %s without the title bar",
    async (name) => {
      await renderViewer({
        file: { bytes: new TextEncoder().encode("line one\n"), name },
        titleBar: false,
        onClose: vi.fn(),
        onFullscreenChange: vi.fn(),
      });

      expect(screen.getAllByRole("button", { name: FULLSCREEN_NAME })).toHaveLength(1);
    },
  );

  it("leaves browser full screen before calling onClose", async () => {
    const { exitFullscreen } = stubFullscreenApi();
    const calls: string[] = [];
    exitFullscreen.mockImplementation(() => {
      calls.push("exitFullscreen");
      fullscreenElement = null;
      return Promise.resolve();
    });
    const onClose = vi.fn(() => calls.push("onClose"));
    await renderPdf({ onClose, onFullscreenChange: vi.fn() });
    await click(toggle());

    await click(screen.getByRole("button", { name: "Close" }));

    expect(calls).toEqual(["exitFullscreen", "onClose"]);
  });
});
