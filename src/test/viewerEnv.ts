/**
 * Browser APIs jsdom lacks but the full viewer component uses (media queries, observers, modal
 * dialogs, pointer capture, 2D canvas, image decoding). Stubbed at the system boundary so
 * component tests can render `NinoxDocumentViewer`. Canvas output is a fixed small PNG/JPEG: tests check
 * which path ran and what it handed to the platform, not pixels.
 */
import { vi } from "vitest";
import { makeJpegBytes, makePngBytes } from "../../tests/fixtures/docx/factories";

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

function fakeContext2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const target: Record<string | symbol, unknown> = {
    canvas,
    measureText: (text: string) => ({ width: text.length * 5, actualBoundingBoxAscent: 8 }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
    }),
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
    }),
    getTransform: () => new DOMMatrixStub(),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createPattern: () => ({}),
    isPointInPath: () => false,
    getLineDash: () => [],
  };
  return new Proxy(target, {
    get: (t, key) => (key in t ? t[key] : () => undefined),
    set: (t, key, value) => {
      t[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

class DOMMatrixStub {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;
  is2D = true;
  isIdentity = true;
  invertSelf() {
    return this;
  }
  multiplySelf() {
    return this;
  }
  preMultiplySelf() {
    return this;
  }
  translateSelf() {
    return this;
  }
  scaleSelf() {
    return this;
  }
  inverse() {
    return new DOMMatrixStub();
  }
  multiply() {
    return new DOMMatrixStub();
  }
  translate() {
    return new DOMMatrixStub();
  }
  scale() {
    return new DOMMatrixStub();
  }
  transformPoint(point: { x?: number; y?: number } = {}) {
    return { x: point.x ?? 0, y: point.y ?? 0, z: 0, w: 1 };
  }
}

/** Installs the stubs; idempotent. Call at the top of a component test file. */
export function installViewerEnv(): void {
  if (!window.matchMedia)
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList;
  if (!("Path2D" in globalThis))
    vi.stubGlobal(
      "Path2D",
      class {
        addPath() {}
        moveTo() {}
        lineTo() {}
        bezierCurveTo() {}
        quadraticCurveTo() {}
        rect() {}
        closePath() {}
      },
    );
  if (!("ResizeObserver" in window)) vi.stubGlobal("ResizeObserver", NoopObserver);
  if (!("IntersectionObserver" in window)) vi.stubGlobal("IntersectionObserver", NoopObserver);
  const dialog = HTMLDialogElement.prototype;
  if (!dialog.showModal)
    dialog.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
  if (!dialog.show)
    dialog.show = function (this: HTMLDialogElement) {
      this.open = true;
    };
  if (!dialog.close)
    dialog.close = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    };
  const emptyRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getClientRects ??= emptyRects;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  Element.prototype.scrollTo ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.hasPointerCapture ??= () => false;

  const canvas = HTMLCanvasElement.prototype;
  canvas.getContext = function (this: HTMLCanvasElement) {
    return fakeContext2d(this);
  } as unknown as typeof canvas.getContext;
  canvas.toBlob = function (callback: BlobCallback, type?: string) {
    const jpeg = type === "image/jpeg";
    const bytes = jpeg ? makeJpegBytes() : makePngBytes();
    setTimeout(() =>
      callback(new Blob([bytes as BlobPart], { type: jpeg ? "image/jpeg" : "image/png" })),
    );
  };
  canvas.toDataURL = function (type?: string) {
    const jpeg = type === "image/jpeg";
    const bytes = jpeg ? makeJpegBytes() : makePngBytes();
    return `data:${jpeg ? "image/jpeg" : "image/png"};base64,${Buffer.from(bytes).toString("base64")}`;
  };
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 2, height: 2, close: () => undefined })),
  );

  // Images "load" as soon as they get a source.
  const image = HTMLImageElement.prototype;
  const srcDescriptor = Object.getOwnPropertyDescriptor(image, "src");
  if (srcDescriptor?.set && !(srcDescriptor.set as { stubbed?: boolean }).stubbed) {
    const set = function (this: HTMLImageElement, value: string) {
      srcDescriptor.set!.call(this, value);
      setTimeout(() => this.dispatchEvent(new Event("load")));
    };
    (set as { stubbed?: boolean }).stubbed = true;
    Object.defineProperty(image, "src", { ...srcDescriptor, set });
    Object.defineProperty(image, "naturalWidth", { configurable: true, get: () => 2 });
    Object.defineProperty(image, "naturalHeight", { configurable: true, get: () => 2 });
    Object.defineProperty(image, "complete", { configurable: true, get: () => true });
    image.decode = () => Promise.resolve();
  }

  // jsdom has no layout: give rendered DOCX pages (<section>) a Letter-size box so PDF conversion
  // can measure them.
  const computed = window.getComputedStyle as typeof window.getComputedStyle & {
    stubbed?: boolean;
  };
  if (!computed.stubbed) {
    const stub = ((element: Element, pseudo?: string | null) => {
      const style = computed.call(window, element, pseudo);
      if (element.tagName !== "SECTION") return style;
      return new Proxy(style, {
        get: (target, key) =>
          key === "width" ? "816px" : key === "height" ? "1056px" : Reflect.get(target, key),
      });
    }) as typeof window.getComputedStyle & { stubbed?: boolean };
    stub.stubbed = true;
    vi.stubGlobal("getComputedStyle", stub);
  }
}

// pdf.js runs its "fake worker" in Node; hand it the worker module so it doesn't import the
// `?url` asset path, which only resolves in a browser.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import(
  // @ts-expect-error -- pdfjs-dist ships no type declarations for its worker entry.
  "pdfjs-dist/legacy/build/pdf.worker.mjs"
);
