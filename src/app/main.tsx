import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  NinoxDocumentViewer,
  type VersioningHost,
} from "../components/NinoxDocumentViewer/NinoxDocumentViewer";

const base = import.meta.env.BASE_URL;
const samples = [
  { name: "text.pdf", url: `${base}samples/text.pdf` },
  { name: "form.pdf", url: `${base}samples/form.pdf` },
  { name: "annotated.pdf", url: `${base}samples/annotated.pdf` },
  // The password is shown in the name because the viewer asks for it right after opening.
  { name: "encrypted.pdf (password: demo)", url: `${base}samples/encrypted.pdf` },
  { name: "newsletter.docx", url: `${base}samples/newsletter.docx` },
  { name: "season-plan.pptx", url: `${base}samples/season-plan.pptx` },
  { name: "budget.xlsx", url: `${base}samples/budget.xlsx` },
];

const params = new URLSearchParams(window.location.search);
// `?titlebar=0` shows the viewer as embedded in a host with its own title bar.
const titleBar = params.get("titlebar") !== "0";

// `?design=modern` and `?theme=dark` force the look, e.g. for the project page's live test.
const design = ["classic", "modern"].find((d) => d === params.get("design")) as
  "classic" | "modern" | undefined;
const theme = ["light", "dark", "system"].find((t) => t === params.get("theme")) as
  "light" | "dark" | "system" | undefined;

/** `?users=[{"id":"u1","name":"Anna"}]` lists the people who can be mentioned. */
function parseUsers(raw: string | null): { id: string; name: string }[] | undefined {
  if (!raw) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return undefined;
    return value.filter(
      (u): u is { id: string; name: string } =>
        typeof u?.id === "string" && typeof u?.name === "string",
    );
  } catch (error) {
    console.warn("NinoxDocumentViewer demo: ignoring invalid users parameter", error);
    return undefined;
  }
}

// Every full-screen change is recorded for the end-to-end tests, like a host would react to it.
const fullscreenChanges: boolean[] = [];
(window as { __fullscreenChanges?: boolean[] }).__fullscreenChanges = fullscreenChanges;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <NinoxDocumentViewer
      samples={samples}
      titleBar={titleBar}
      design={design}
      theme={theme}
      pdfjsAssetsUrl={`${base}pdfjs/`}
      author={params.get("author") ?? undefined}
      authorId={params.get("authorId") ?? undefined}
      users={parseUsers(params.get("users"))}
      // `?structuralSave=1` turns on the structural save confirms (D-6), as a host may do.
      structuralSave={params.get("structuralSave") === "1"}
      onFullscreenChange={(on) => fullscreenChanges.push(on)}
      // `?pick=1` is upload mode: the demo "host" only logs the picked file.
      onPickFile={
        params.get("pick") === "1"
          ? async (f) => {
              // eslint-disable-next-line no-console
              console.log("NinoxDocumentViewer demo: picked", f.name, f.bytes.length);
            }
          : undefined
      }
      // End-to-end tests install a fake versioning host here before the app loads.
      versioning={(window as { __ndvVersioning?: VersioningHost }).__ndvVersioning}
    />
  </StrictMode>,
);
