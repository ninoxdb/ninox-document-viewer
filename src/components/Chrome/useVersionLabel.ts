import { formatWhen } from "../../lib/format";
import { versionEntries } from "../../state/versions";
import { useViewer, useViewerState } from "../context";

/** "<head> · date · user" of a version list entry; the current version when `n` is undefined. */
export function useVersionLabel(n: number | undefined): string {
  const { t, locale } = useViewer();
  const entry = useViewerState((s) =>
    versionEntries(s.versions).find((v) => (n === undefined ? v.current : v.n === n)),
  );
  if (n === undefined && !entry) return t("currentVersionPane");
  const head = n === undefined ? `${t("currentVersionPane")} · ${entry!.n}` : t("versionN", { n });
  return [
    head,
    formatWhen(entry?.at ?? null, locale) || "–",
    entry?.byName || t("unknownUser"),
  ].join(" · ");
}
