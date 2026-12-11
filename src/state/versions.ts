import type {
  VersionEntry,
  VersioningHost,
} from "../components/NinoxDocumentViewer/NinoxDocumentViewer";
import type { ViewerState, ViewerStore } from "./store";

const NO_VERSIONS: VersionEntry[] = [];

/**
 * The loaded version list (spec V5), or no entries while loading or after a failure.
 *
 * @param versions - `versions` of the viewer state.
 * @returns The entries, current first.
 */
export function versionEntries(versions: ViewerState["versions"]): VersionEntry[] {
  return Array.isArray(versions) ? versions : NO_VERSIONS;
}

/**
 * Loads the version list from the host into the viewer state; a failure is logged and stored
 * as "error" (the panel then shows "Versioning not available").
 *
 * @param store - Viewer store.
 * @param host - The host's versioning.
 */
export async function refreshVersions(store: ViewerStore, host: VersioningHost): Promise<void> {
  try {
    store.setState({ versions: await host.list() });
  } catch (error) {
    console.error("NinoxDocumentViewer: the version list could not be loaded", error);
    store.setState({ versions: "error" });
  }
}
