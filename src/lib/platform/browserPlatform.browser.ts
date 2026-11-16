import type { PlatformAdapter, PrintJob } from "./types";

function saveFile(data: Uint8Array | string, name: string, mimeType: string): Promise<void> {
  const blob = new Blob([data as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
  // Safari needs the URL to stay valid until the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Promise.resolve();
}

function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = "none";
    input.addEventListener("change", () => {
      resolve(Array.from(input.files ?? []));
      input.remove();
    });
    input.addEventListener("cancel", () => {
      // Firefox can fire `cancel` shortly before `change` when files are set programmatically
      // (Playwright); a following `change` wins, a real cancel resolves empty a moment later.
      setTimeout(() => {
        resolve([]);
        input.remove();
      }, 500);
    });
    document.body.append(input);
    input.click();
  });
}

const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Builds the HTML of the print document. Exported for reuse by other shells. */
export function printDocumentHtml(job: PrintJob): string {
  const size =
    job.orientation === "auto" ? "auto" : job.orientation === "portrait" ? "portrait" : "landscape";
  const pages = job.pages
    .map((p) => {
      const style =
        job.scaling === "actual"
          ? `width:${p.widthPt / 72}in;height:${p.heightPt / 72}in`
          : "max-width:100%;max-height:100%";
      return `<div class="page"><img src="${escapeAttr(p.url)}" style="${style}"></div>`;
    })
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Print</title><style>
@page { size: ${size}; margin: 0; }
html, body { margin: 0; padding: 0; }
.page { width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; overflow: hidden; break-after: page; page-break-after: always; }
.page:last-child { break-after: auto; page-break-after: auto; }
img { display: block; object-fit: contain; }
</style></head><body>${pages}</body></html>`;
}

async function print(job: PrintJob): Promise<void> {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.append(frame);
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!win || !doc) {
    frame.remove();
    throw new Error("Printing is not available");
  }
  doc.open();
  doc.write(printDocumentHtml(job));
  doc.close();
  await Promise.all(
    Array.from(doc.images, (img) =>
      img.complete ? Promise.resolve() : img.decode().catch(() => undefined),
    ),
  );
  win.focus();
  win.print();
  // print() blocks in most browsers; Safari returns early, so wait before removing the frame.
  setTimeout(() => frame.remove(), 60_000);
}

/** Platform adapter for web browsers. */
export const browserPlatform: PlatformAdapter = { saveFile, pickFiles, print };
