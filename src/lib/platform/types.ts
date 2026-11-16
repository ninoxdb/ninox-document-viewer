/** Page images handed to the print engine. */
export interface PrintJob {
  /** Object or data URLs of the rendered pages, in order. */
  pages: Array<{ url: string; widthPt: number; heightPt: number }>;
  orientation: "auto" | "portrait" | "landscape";
  /** `fit` scales each page to the paper, `actual` prints at its physical size. */
  scaling: "fit" | "actual";
}

/**
 * Everything the viewer needs from the host platform. The browser implementation
 * is the default; Electron or Capacitor shells can supply native dialogs.
 */
export interface PlatformAdapter {
  /** Lets the user save a file (download in browsers). */
  saveFile(data: Uint8Array | string, name: string, mimeType: string): Promise<void>;
  /** Lets the user pick files. Resolves with an empty list when cancelled. */
  pickFiles(accept: string, multiple: boolean): Promise<File[]>;
  /** Prints rendered page images with the platform's print dialog. */
  print(job: PrintJob): Promise<void>;
  /**
   * Prints a PDF with the host's own print engine (e.g. the native dialog of a mobile app). When
   * set, PDFs, images and converted Office and DXF documents are handed over as PDF instead of
   * being printed through the browser; text files still print through the browser.
   */
  printPdf?(bytes: Uint8Array, name: string): Promise<void>;
  /**
   * Opens an external link (PDF links, outline entries, Markdown links). Absent: the link opens in
   * a new browser tab (`target="_blank"`).
   */
  openUrl?(url: string): void;
}
