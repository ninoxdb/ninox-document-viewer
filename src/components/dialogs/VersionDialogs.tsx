import { Check, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { DocumentInfo, StampsReason } from "../NinoxDocumentViewer/NinoxDocumentViewer";
import type { MessageKey } from "../../lib/i18n";
import { useViewer, useViewerState } from "../context";
import { formatSize, formatWhen } from "../../lib/format";
import { refreshVersions, versionEntries } from "../../state/versions";
import { Dialog, Field, ShortHash } from "../ui/ui";

/** Longest version comment (spec §3.2). */
const MAX_COMMENT = 500;

/** "Create version…": asks for an optional comment and lets the host label the state (spec V4). */
export function CreateVersionDialog() {
  const open = useViewerState((s) => s.dialog === "createVersion");
  return open ? <CreateVersionForm /> : null;
}

function CreateVersionForm() {
  const { store, t, versioning } = useViewer();
  return (
    <CommentDialog
      title={t("createVersionTitle")}
      action={t("create")}
      run={async (comment) => {
        if (!versioning) return;
        const { toast } = store.getState();
        try {
          const { n } = await versioning.create(comment);
          toast(t("versionCreated", { n }), "success");
          void refreshVersions(store, versioning);
        } catch (error) {
          console.error("NinoxDocumentViewer: the version could not be created", error);
          toast(t("versionCreateFailed"), "error");
        }
      }}
    />
  );
}

/** "Upload new version…" (EF18, EF19): optional comment, then the host replaces the document. */
export function UploadVersionDialog() {
  const file = useViewerState((s) => (s.dialog === "uploadVersion" ? s.uploadFile : null));
  return file ? <UploadVersionForm file={file} /> : null;
}

function UploadVersionForm({ file }: { file: File }) {
  const { store, t, versioning } = useViewer();
  return (
    <CommentDialog
      title={t("uploadVersionTitle")}
      action={t("upload")}
      run={async (comment) => {
        if (!versioning?.upload) return;
        const { toast } = store.getState();
        try {
          const { n } = await versioning.upload(file, comment);
          toast(t("versionUploaded", { n }), "success");
          store.setState({ versionView: null });
          void refreshVersions(store, versioning);
        } catch (error) {
          console.error("NinoxDocumentViewer: the new version could not be uploaded", error);
          toast(t("uploadFailed"), "error");
        }
      }}
    >
      <p>{file.name}</p>
    </CommentDialog>
  );
}

/**
 * Optional version comment with Cancel and `action`. It stays open with disabled buttons while
 * `run` works, so no edit can slip in between the host's export and its markSaved().
 */
function CommentDialog({
  title,
  action,
  run,
  children,
}: {
  title: string;
  action: string;
  run: (comment: string) => Promise<void>;
  children?: ReactNode;
}) {
  const { store, t } = useViewer();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => store.setState({ dialog: null, uploadFile: null });
  return (
    <Dialog
      title={title}
      open
      onClose={() => !busy && close()}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={close} disabled={busy}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="ndv-button ndv-button-primary"
            onClick={() => {
              setBusy(true);
              void run(comment.slice(0, MAX_COMMENT)).then(close);
            }}
            disabled={busy}
          >
            {action}
          </button>
        </>
      }
    >
      {children}
      <Field label={t("versionComment")}>
        <textarea
          value={comment}
          maxLength={MAX_COMMENT}
          rows={3}
          onChange={(e) => setComment(e.target.value)}
        />
      </Field>
    </Dialog>
  );
}

/**
 * "Flatten annotations…" (EF12, EF13): confirms, then hands the document with the annotations drawn
 * into the pages, built from the current model, to the host. The host keeps the current state as a
 * version when it has versioning.
 */
export function FlattenDialog() {
  const open = useViewerState((s) => s.dialog === "flatten");
  return open ? <FlattenConfirm /> : null;
}

function FlattenConfirm() {
  const { store, controller, t, versioning, onFlatten } = useViewer();
  const current = useViewerState((s) => versionEntries(s.versions).find((v) => v.current));
  // A protected PDF is never rewritten (LC10a): the dialog explains and offers a lock instead.
  const protectedPdf = useViewerState((s) => s.mode === "pdf" && !!s.structuralInputs?.encrypted);
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(true);
  useEffect(() => {
    if (versioning) void refreshVersions(store, versioning);
  }, [store, versioning]);
  const close = () => store.getState().openDialog(null);
  // LC11: without automatic versioning the user decides whether the current state is kept.
  const askKeep = !!versioning && versioning.autoVersioning === false;
  const kept = !!versioning && (!askKeep || keep || !!current?.locked || !!current?.manual);
  const canLock = !!versioning?.lock && versioning.canWrite;
  const run = async () => {
    setBusy(true);
    try {
      const bytes = await controller.hostExport("flatten");
      await onFlatten?.(bytes, { keepVersion: keep });
    } catch (error) {
      console.error("NinoxDocumentViewer: the annotations could not be flattened", error);
      store.getState().toast(t("flattenFailed"), "error");
    }
    close();
  };
  const lock = async () => {
    const { toast } = store.getState();
    setBusy(true);
    try {
      await versioning?.lock?.(current?.n ?? 0, { save: true });
      toast(t("currentVersionLocked"), "success");
      if (versioning) void refreshVersions(store, versioning);
    } catch (error) {
      console.error("NinoxDocumentViewer: the current state could not be locked", error);
      toast(t("currentVersionLockFailed"), "error");
    }
    close();
  };
  if (protectedPdf) {
    return (
      <Dialog
        title={t("flattenTitle")}
        open
        closeButton={false}
        onClose={() => !busy && close()}
        footer={
          <>
            <button type="button" className="ndv-button" onClick={close} disabled={busy}>
              {t("cancel")}
            </button>
            {canLock && (
              <button
                type="button"
                className="ndv-button ndv-button-primary"
                onClick={() => void lock()}
                disabled={busy}
              >
                {t("lockThisVersion")}
              </button>
            )}
          </>
        }
      >
        <p>{t("flattenProtected")}</p>
        {canLock && <p>{t("flattenProtectedLock")}</p>}
      </Dialog>
    );
  }
  return (
    <Dialog
      title={t("flattenTitle")}
      open
      onClose={() => !busy && close()}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={close} disabled={busy}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="ndv-button ndv-button-primary"
            onClick={() => void run()}
            disabled={busy}
          >
            {t("flatten")}
          </button>
        </>
      }
    >
      <p>
        {t("flattenConfirm")}{" "}
        {kept ? t("flattenKeptAsVersion", { n: current?.n ?? "?" }) : t("flattenCannotUndo")}
      </p>
      {askKeep && (
        <label className="ndv-inline-check">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />{" "}
          {t("flattenKeepVersion")}
        </label>
      )}
    </Dialog>
  );
}

/** LC10 (b) request of the host: the reason, whether a lock can be offered, and the answer. */
export interface StampsPrompt {
  reason: StampsReason;
  canLock: boolean;
  resolve: (answer: "lock" | "close") => void;
}

const STAMPS_REASONS: Record<StampsReason, MessageKey> = {
  protected: "stampsReasonProtected",
  signed: "stampsReasonSigned",
  tooLarge: "stampsReasonTooLarge",
  notRewritable: "stampsReasonNotRewritable",
  sharedXfdf: "stampsReasonSharedXfdf",
  imageTooLarge: "stampsReasonImageTooLarge",
  exportFailed: "stampsReasonExportFailed",
};

/**
 * LC10 (b): after a save, stamps and signatures could not be made permanent. Offers to lock the saved
 * version, and to remember the answer in the setting `protectedSave`. The save already happened.
 */
export function StampsNotPermanentDialog({
  prompt,
  onDone,
}: {
  prompt: StampsPrompt;
  onDone: () => void;
}) {
  const { store, t } = useViewer();
  const [remember, setRemember] = useState(false);
  const answer = (choice: "lock" | "close", dismissed = false) => {
    // Escape or the backdrop is no decision, so it is never remembered.
    if (remember && !dismissed)
      store.getState().updateSettings({ protectedSave: choice === "lock" ? "lock" : "dontLock" });
    onDone();
    prompt.resolve(choice);
  };
  return (
    <Dialog
      title={t("stampsNotPermanentTitle")}
      open
      closeButton={false}
      onClose={() => answer("close", true)}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={() => answer("close")}>
            {t("close")}
          </button>
          {prompt.canLock && (
            <button
              type="button"
              className="ndv-button ndv-button-primary"
              onClick={() => answer("lock")}
            >
              {t("lockThisVersion")}
            </button>
          )}
        </>
      }
    >
      <p>
        {t(STAMPS_REASONS[prompt.reason] ?? "stampsReasonNotRewritable")} {t("stampsStayEditable")}
      </p>
      {prompt.canLock && (
        <>
          <p>{t("stampsLockHint")}</p>
          <label className="ndv-inline-check">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />{" "}
            {t("rememberDecision")}
          </label>
        </>
      )}
    </Dialog>
  );
}

/**
 * Confirms restoring an archived version; the host keeps the current state as a version (V7).
 * Also confirms deleting one (spec-version-delete VD2): an open view or compare of it then closes,
 * and locking a version or the current state (LT2), which cannot be undone.
 */
export function RestoreVersionDialog() {
  const { store, t, versioning } = useViewer();
  const dialog = useViewerState((s) => s.dialog);
  const k = useViewerState((s) => s.restoreTarget);
  const current = useViewerState((s) => versionEntries(s.versions).find((v) => v.current));
  const [busy, setBusy] = useState(false);
  const kind =
    dialog === "deleteVersion" ? "delete" : dialog === "lockVersion" ? "lock" : "restore";
  if ((dialog !== "restoreVersion" && kind === "restore") || k === null || !versioning) return null;
  const close = () => store.setState({ dialog: null, restoreTarget: null });
  const run = async () => {
    const { toast } = store.getState();
    setBusy(true);
    try {
      if (kind === "delete") {
        await versioning.remove(k);
        toast(t("versionDeleted", { n: k }), "success");
        if (store.getState().versionView?.n === k) store.setState({ versionView: null });
      } else if (kind === "lock") {
        await versioning.lock?.(k);
        toast(t("versionLocked", { n: k }), "success");
      } else {
        await versioning.restore(k);
        store.setState({ versionView: null });
      }
      void refreshVersions(store, versioning);
    } catch (error) {
      const verb = { delete: "deleted", lock: "locked", restore: "restored" }[kind];
      console.error(`NinoxDocumentViewer: version ${k} could not be ${verb}`, error);
      toast(
        kind === "delete"
          ? t("versionDeleteFailed", { n: k })
          : kind === "lock"
            ? t("versionLockFailed", { n: k })
            : t("restoreFailed"),
        "error",
      );
    }
    setBusy(false);
    close();
  };
  const text = {
    delete: [t("deleteVersionTitle"), t("delete"), t("deleteVersionConfirm", { n: k })],
    lock: [t("lockVersionTitle"), t("lockVersion"), t("lockVersionConfirm", { n: k })],
    restore: [
      t("restoreVersionTitle"),
      t("restore"),
      t("restoreVersionConfirm", { n: k, current: current?.n ?? "?" }),
    ],
  }[kind];
  return (
    <Dialog
      title={text[0]}
      open
      onClose={() => !busy && close()}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={close} disabled={busy}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="ndv-button ndv-button-primary"
            onClick={() => void run()}
            disabled={busy}
          >
            {text[1]}
          </button>
        </>
      }
    >
      <p>{text[2]}</p>
    </Dialog>
  );
}

/** "Document information" (spec V16): file and version facts the host supplies. */
export function DocumentInfoDialog() {
  const open = useViewerState((s) => s.dialog === "documentInfo");
  return open ? <DocumentInfoContent /> : null;
}

/**
 * LC12 permission lines and their pdf.js `PermissionFlag` values. Display only (G4). Printing is
 * the "Printable" row (sign-record FI3).
 */
const PERMISSIONS: Array<[MessageKey, number]> = [
  ["permissionCopy", 16],
  ["permissionModify", 8],
  ["permissionAssemble", 1024],
  ["permissionAnnotate", 32],
  ["permissionFillForms", 256],
  ["permissionAccessibility", 512],
];

/**
 * Facts the viewer supplies for PDFs: "Read-only" (sign-record FI2), "Printable" (FI3), "Encrypted"
 * and, for encrypted PDFs, one line per permission (LC12).
 */
function ProtectionRows() {
  const { controller, t, readOnly } = useViewer();
  const isPdf = useViewerState((s) => s.mode === "pdf");
  // Encrypted or signed PDFs keep annotations in the separate .xfdf (LC10).
  const separate = useViewerState(
    (s) => !!s.structuralInputs?.encrypted || !!s.structuralInputs?.signed,
  );
  const source = controller.firstSource();
  if (!isPdf || source?.kind !== "pdf") return null;
  const { encrypted, password, permissions } = source;
  return (
    <>
      <div>
        <dt>{t("infoReadOnly")}</dt>
        <dd>
          {t(
            readOnly
              ? "infoReadOnlyNoAccess"
              : separate
                ? "infoReadOnlySeparate"
                : "infoReadOnlyNo",
          )}
        </dd>
      </div>
      <div>
        <dt>{t("infoPrintable")}</dt>
        <dd>{t(controller.printDenied() ? "infoPrintableNo" : "infoPrintableYes")}</dd>
      </div>
      <div>
        <dt>{t("infoEncrypted")}</dt>
        <dd>
          {!encrypted
            ? t("infoEncryptedNo")
            : password !== undefined
              ? t("infoEncryptedPassword")
              : t("infoEncryptedOwner")}
        </dd>
      </div>
      {encrypted && (
        <div>
          <dt>{t("infoPermissions")}</dt>
          <dd>
            <ul className="ndv-permission-list">
              {PERMISSIONS.map(([key, flag]) => {
                // pdf.js reports null when the file restricts nothing.
                const allowed = !permissions || permissions.includes(flag);
                const state = t(allowed ? "permissionAllowed" : "permissionDenied");
                return (
                  <li key={key} data-allowed={allowed}>
                    {allowed ? (
                      <Check size={14} role="img" aria-label={state} />
                    ) : (
                      <X size={14} role="img" aria-label={state} />
                    )}
                    <span>{t(key)}</span>
                  </li>
                );
              })}
            </ul>
          </dd>
        </div>
      )}
    </>
  );
}

/** File facts the viewer knows itself, for a PDF without host `documentInfo` (sign-record FI1). */
const viewerInfo = async (name: string, size: number | undefined): Promise<DocumentInfo> => ({
  name,
  type: "PDF",
  size: size ?? 0,
});

function DocumentInfoContent() {
  const { store, controller, t, locale, documentInfo } = useViewer();
  const [info, setInfo] = useState<DocumentInfo | "error" | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load =
      documentInfo ??
      (() => viewerInfo(store.getState().fileName, controller.firstSource()?.bytes.length));
    load().then(
      (loaded) => !cancelled && setInfo(loaded),
      (error: unknown) => {
        console.error("NinoxDocumentViewer: document information could not be loaded", error);
        if (!cancelled) setInfo("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [documentInfo, store, controller]);
  const who = (by?: string, at?: number) =>
    [by, formatWhen(at, locale)].filter(Boolean).join(" · ") || t("unknownUser");
  const rows: Array<[string, string]> =
    info && info !== "error"
      ? [
          [t("fileName"), info.name],
          [t("fileType"), info.type],
          [t("fileSize"), formatSize(info.size)],
          ...(info.version !== undefined
            ? [[t("infoVersion"), String(info.version)] as [string, string]]
            : []),
          // Who and when are host facts; the viewer alone does not know them.
          ...(documentInfo
            ? ([
                [t("created"), who(info.createdBy, info.createdAt)],
                [t("infoModified"), who(info.modifiedBy, info.modifiedAt)],
                [
                  t("infoVersionCreated"),
                  who(info.versionBy ?? info.modifiedBy, info.versionAt ?? info.modifiedAt),
                ],
              ] as Array<[string, string]>)
            : []),
        ]
      : [];
  return (
    <Dialog title={t("documentInfo")} open onClose={() => store.getState().openDialog(null)}>
      {info === null ? (
        <p>{t("loading")}</p>
      ) : info === "error" ? (
        <p>{t("infoUnavailable")}</p>
      ) : (
        <dl className="ndv-info-list">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          {info.sha256 && (
            <div>
              <dt>{t("infoSha256")}</dt>
              <dd>
                <ShortHash hash={info.sha256} copyLabel={t("copyHash")} />
              </dd>
            </div>
          )}
          <ProtectionRows />
        </dl>
      )}
    </Dialog>
  );
}
