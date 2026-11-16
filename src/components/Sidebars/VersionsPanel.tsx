import { Columns2, Eye, FileImage, FileText, Lock, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { formatWhen } from "../../lib/format";
import { selectDoc } from "../../state/store";
import { refreshVersions } from "../../state/versions";
import { useViewer, useViewerState } from "../context";
import { IconButton, ShortHash } from "../ui/ui";

/** File type of a name for "same file type" (D4): extension in lower case, jpeg = jpg, tiff = tif. */
const fileType = (name: string) => {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return ext === "jpeg" ? "jpg" : ext === "tiff" ? "tif" : ext;
};

/** Live page-1 preview of the open document for the current row (LC8; not stored). */
function CurrentThumb() {
  const { runtime } = useViewer();
  const page = useViewerState((s) => selectDoc(s)?.pages[0]);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!page) return;
    let cancelled = false;
    void runtime.getThumbnail(page, 60).then(
      (u) => !cancelled && setUrl(u || null),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [page, runtime]);
  return url ? <img className="nxdv-version-thumb" src={url} alt="" /> : <TypeIcon />;
}

/** File-type icon of a version without a thumbnail. */
function TypeIcon() {
  const image = useViewerState((s) => s.mode === "image");
  const Icon = image ? FileImage : FileText;
  return <Icon className="nxdv-version-thumb nxdv-version-thumb-icon" aria-hidden="true" />;
}

/** Right-sidebar tab "Versions" (spec V5): current state and archived versions, newest first. */
export function VersionsPanel() {
  const { store, controller, t, locale, versioning } = useViewer();
  const versions = useViewerState((s) => s.versions);
  const wide = useViewerState((s) => s.wide);
  // Compare for pages (EF17) and text (LT18).
  const comparable = useViewerState(
    (s) => s.mode === "pdf" || s.mode === "image" || s.mode === "text",
  );

  /** "Upload new version…" (EF18, EF19): picker limited to the document's type, then the dialog. */
  const pickUpload = async () => {
    const { fileName, toast } = store.getState();
    const type = fileType(fileName);
    const accept = type === "jpg" ? ".jpg,.jpeg" : type === "tif" ? ".tif,.tiff" : `.${type}`;
    const [file] = await controller.platform.pickFiles(accept, false);
    if (!file) return;
    if (fileType(file.name) !== type) {
      const ext = fileName.slice(fileName.lastIndexOf(".") + 1).toUpperCase();
      toast(t("uploadWrongType", { ext }), "error");
      return;
    }
    store.setState({ uploadFile: file, dialog: "uploadVersion" });
  };

  useEffect(() => {
    if (versioning) void refreshVersions(store, versioning);
  }, [store, versioning]);

  if (!versioning) return null;
  if (versions === null) return <p className="nxdv-empty">{t("loading")}</p>;
  if (versions === "error") return <p className="nxdv-empty">{t("versioningUnavailable")}</p>;
  const show = (n: number, compare: boolean) => store.setState({ versionView: { n, compare } });
  const lockButton = (n: number) =>
    versioning.canWrite &&
    versioning.lock && (
      <IconButton
        label={t("lockVersion")}
        icon={<Lock size={16} />}
        onClick={() => store.setState({ restoreTarget: n, dialog: "lockVersion" })}
      />
    );
  return (
    <div className="nxdv-versions-panel">
      {versioning.canWrite && versioning.upload && (
        <button type="button" className="nxdv-button" onClick={() => void pickUpload()}>
          {t("uploadVersion")}
        </button>
      )}
      <ul className="nxdv-version-list">
        {versions.map((v) => (
          <li key={`${v.n}:${v.current}`} className="nxdv-version">
            {/* The stored thumb of the current state is stale by design; the live page is shown. */}
            {v.current ? (
              <CurrentThumb />
            ) : v.thumb ? (
              <img className="nxdv-version-thumb" src={v.thumb} alt="" />
            ) : (
              <TypeIcon />
            )}
            <div className="nxdv-version-head">
              <strong>{t("versionN", { n: v.n })}</strong>{" "}
              {v.current && (
                <span className="nxdv-version-badge nxdv-version-badge--current">
                  {t("currentVersion")}
                </span>
              )}{" "}
              {v.manual && (
                <span className="nxdv-version-badge nxdv-version-badge--manual">
                  {t("manualVersion")}
                </span>
              )}{" "}
              {v.restoredFrom !== undefined && (
                <span className="nxdv-version-badge nxdv-version-badge--restored">
                  {t("restoredFrom", { n: v.restoredFrom })}
                </span>
              )}{" "}
              {v.locked && (
                <span
                  className="nxdv-version-badge nxdv-version-badge--locked"
                  data-tooltip={
                    v.lockedBy || v.lockedAt
                      ? t("versionLockedBy", {
                          by: v.lockedBy || t("unknownUser"),
                          date: formatWhen(v.lockedAt, locale) || "–",
                        })
                      : undefined
                  }
                >
                  {t("versionLockedBadge")}
                </span>
              )}
            </div>
            <div className="nxdv-version-meta">
              {[formatWhen(v.at, locale), v.byName || t("unknownUser")].filter(Boolean).join(" · ")}
              {v.sha256 && (
                <>
                  {" · "}
                  {t("infoSha256")} <ShortHash hash={v.sha256} copyLabel={t("copyHash")} />
                </>
              )}
            </div>
            {v.comment && <p className="nxdv-version-comment">{v.comment}</p>}
            {/* The current state's only action (LT2). */}
            {v.current && !v.locked && versioning.canWrite && versioning.lock && (
              <div className="nxdv-version-actions">{lockButton(v.n)}</div>
            )}
            {!v.current && (
              <div className="nxdv-version-actions">
                <IconButton
                  label={t("open")}
                  icon={<Eye size={16} />}
                  onClick={() => show(v.n, false)}
                />
                {wide && comparable && (
                  <IconButton
                    label={t("compare")}
                    icon={<Columns2 size={16} />}
                    onClick={() => show(v.n, true)}
                  />
                )}
                {versioning.canWrite && (
                  <IconButton
                    label={t("restore")}
                    icon={<RotateCcw size={16} />}
                    onClick={() => store.setState({ restoreTarget: v.n, dialog: "restoreVersion" })}
                  />
                )}
                {!v.locked && lockButton(v.n)}
                {versioning.canDelete && !v.locked && (
                  <IconButton
                    label={t("delete")}
                    icon={<Trash2 size={16} />}
                    onClick={() => store.setState({ restoreTarget: v.n, dialog: "deleteVersion" })}
                  />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {versions.every((v) => v.current) && <p className="nxdv-empty">{t("noVersions")}</p>}
    </div>
  );
}
