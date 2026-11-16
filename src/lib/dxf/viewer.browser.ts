import type { DxfViewer, DxfViewerOptions } from "dxf-viewer";
import { cssColor, drawingPage, type DrawingPage } from "./layout";

/** A layer of a DXF drawing. */
export interface DxfLayer {
  name: string;
  displayName: string;
  /** CSS colour, `#rrggbb`. */
  color: string;
  /** Shown when the file opens (the drawing can switch layers off). */
  visible: boolean;
}

/** A rendered page image of the drawing. */
export interface DxfPageImage {
  png: Uint8Array;
  page: DrawingPage;
}

/** A DXF drawing shown in a container. */
export interface DxfDrawing {
  readonly layers: DxfLayer[];
  /** Shows or hides a layer on screen. */
  showLayer(name: string, visible: boolean): void;
  /** Fits the whole drawing into the view. */
  fit(): void;
  /**
   * Renders the drawing with the given layers onto an A3 page.
   *
   * @param hidden - Names of layers to leave out.
   * @param dpi - Image resolution; capped by what the GPU supports.
   */
  renderPage(hidden: ReadonlySet<string>, dpi: number): Promise<DxfPageImage>;
  /** Releases the WebGL context and the file's object URL. */
  destroy(): void;
}

/** Thrown when the browser cannot create a WebGL context, which dxf-viewer needs. */
export class WebGlUnavailableError extends Error {
  constructor() {
    super("WebGL is not available.");
    this.name = "WebGlUnavailableError";
  }
}

// Noto Sans as WOFF 1.0 (opentype.js reads it, not WOFF2); loaded only when a DXF opens.
const FONT_URLS = [
  () => import("@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url"),
  () => import("@fontsource/noto-sans/files/noto-sans-latin-ext-400-normal.woff?url"),
  () => import("@fontsource/noto-sans/files/noto-sans-greek-400-normal.woff?url"),
  () => import("@fontsource/noto-sans/files/noto-sans-cyrillic-400-normal.woff?url"),
];

const WHITE = 0xffffff;

async function createViewer(container: HTMLElement, options: DxfViewerOptions): Promise<DxfViewer> {
  const { DxfViewer } = await import("dxf-viewer");
  // Makes white and light entities dark on the white paper.
  const viewer = new DxfViewer(container, { colorCorrection: true, ...options });
  if (!viewer.HasRenderer()) {
    viewer.Destroy();
    throw new WebGlUnavailableError();
  }
  viewer.SetClearColor(WHITE);
  return viewer;
}

/** Destroys a viewer and frees its WebGL context at once; browsers allow only a few. */
function release(viewer: DxfViewer): void {
  const renderer = viewer.GetRenderer();
  viewer.Destroy();
  renderer?.forceContextLoss();
  renderer?.domElement.remove();
}

async function fontUrls(): Promise<string[]> {
  return Promise.all(FONT_URLS.map(async (load) => (await load()).default));
}

/** Largest canvas side the GPU can render into. */
function maxCanvasSide(viewer: DxfViewer): number {
  const gl = viewer.GetRenderer()?.getContext();
  if (!gl) return 4096;
  const renderbuffer = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number;
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
  return Math.min(renderbuffer, viewport[0], viewport[1]);
}

/**
 * Loads a DXF file into a container and shows it with pan and zoom.
 *
 * @param bytes - The DXF file.
 * @param container - Element the canvas is added to; it should have a size.
 * @returns The drawing.
 * @throws {WebGlUnavailableError} When WebGL is not available.
 * @throws {Error} When the file cannot be parsed.
 */
export async function openDxf(bytes: Uint8Array, container: HTMLElement): Promise<DxfDrawing> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/vnd.dxf" }));
  const fonts = await fontUrls();
  let viewer: DxfViewer | null = null;
  try {
    viewer = await createViewer(container, { autoResize: true });
    await viewer.Load({ url, fonts });
  } catch (error) {
    if (viewer) release(viewer);
    URL.revokeObjectURL(url);
    throw error;
  }
  const screen = viewer;
  const layers = [...screen.GetLayers(true)].map((layer) => ({
    name: layer.name,
    displayName: layer.displayName,
    color: cssColor(layer.color),
    visible: layer.visible,
  }));

  const fit = () => {
    const bounds = screen.GetBounds();
    const origin = screen.GetOrigin();
    if (!bounds) return;
    screen.FitView(
      bounds.minX - origin.x,
      bounds.maxX - origin.x,
      bounds.minY - origin.y,
      bounds.maxY - origin.y,
    );
  };

  const renderPage = async (hidden: ReadonlySet<string>, dpi: number): Promise<DxfPageImage> => {
    // A separate viewer, so the screen keeps its size and view while the page renders.
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-100000px;top:0;width:1px;height:1px;overflow:hidden";
    document.body.append(host);
    const offscreen = await createViewer(host, { preserveDrawingBuffer: true, antialias: true });
    try {
      await offscreen.Load({ url, fonts });
      const bounds = offscreen.GetBounds() ?? { minX: 0, maxX: 1, minY: 0, maxY: 1 };
      const page = drawingPage(bounds, { dpi, maxPixels: maxCanvasSide(offscreen) });
      offscreen.GetRenderer()?.setPixelRatio(1);
      offscreen.SetSize(page.pixelWidth, page.pixelHeight);
      for (const name of hidden) offscreen.ShowLayer(name, false);
      const origin = offscreen.GetOrigin();
      const halfWidth = page.viewWidth / 2;
      const halfHeight = (page.viewWidth * (page.pixelHeight / page.pixelWidth)) / 2;
      offscreen.FitView(
        page.centerX - origin.x - halfWidth,
        page.centerX - origin.x + halfWidth,
        page.centerY - origin.y - halfHeight,
        page.centerY - origin.y + halfHeight,
        0,
      );
      offscreen.Render();
      const blob = await new Promise<Blob | null>((resolve) =>
        offscreen.GetCanvas().toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("The drawing could not be encoded as an image.");
      return { png: new Uint8Array(await blob.arrayBuffer()), page };
    } finally {
      release(offscreen);
      host.remove();
    }
  };

  return {
    layers,
    showLayer: (name, visible) => screen.ShowLayer(name, visible),
    fit,
    renderPage,
    destroy() {
      release(screen);
      URL.revokeObjectURL(url);
    },
  };
}
