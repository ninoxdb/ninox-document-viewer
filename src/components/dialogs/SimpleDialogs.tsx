import { Lock, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LOCALE_LABELS, LOCALE_TAGS } from "../../lib/i18n";
import { isOwnedBy } from "../../lib/annotations/ownership";
import { addRadioGroup } from "../../lib/model/formDesign";
import { clearComments } from "../../lib/model/mutations";
import { DEFAULT_SETTINGS } from "../../lib/storage/settings";
import type { ViewerState } from "../../state/store";
import { hostSave, saveDocument } from "../Chrome/documentActions";
import { useViewer, useViewerState } from "../context";
import { Dialog, Field, Segmented } from "../ui/ui";

/** Design, theme, menu tabs, language and author name. */
export function SettingsDialog() {
  const {
    store,
    t,
    authorLocked,
    designForced,
    themeForced,
    libraryOnServer,
    allowSave,
    saveOnClose,
    languageFixed,
  } = useViewer();
  const open = useViewerState((s) => s.dialog === "settings");
  const settings = useViewerState((s) => s.settings);
  if (!open) return null;
  const update = store.getState().updateSettings;
  const close = () => store.getState().openDialog(null);
  return (
    <Dialog
      title={t("settingsTitle")}
      open={open}
      onClose={close}
      footer={
        <>
          <button
            type="button"
            className="ndv-button"
            onClick={() =>
              // A host-fixed language keeps the stored one for the standalone viewer (LG2).
              update({
                ...DEFAULT_SETTINGS,
                author: settings.author,
                ...(languageFixed && { locale: settings.locale }),
              })
            }
          >
            {t("resetSettings")}
          </button>
          <button
            type="button"
            className="ndv-button"
            onClick={() => store.getState().openDialog("shortcuts")}
          >
            {t("shortcuts")}
          </button>
          <button type="button" className="ndv-button ndv-button-primary" onClick={close}>
            {t("done")}
          </button>
        </>
      }
    >
      <div className="ndv-form-grid">
        {!designForced && (
          <fieldset className="ndv-fieldset">
            <legend>{t("design")}</legend>
            <Segmented
              label={t("design")}
              value={settings.design}
              options={[
                { value: "classic", label: "Classic" },
                { value: "modern", label: "Modern" },
              ]}
              onChange={(design) => update({ design })}
            />
          </fieldset>
        )}
        {!themeForced && (
          <fieldset className="ndv-fieldset">
            <legend>{t("theme")}</legend>
            <Segmented
              label={t("theme")}
              value={settings.theme}
              options={[
                { value: "light", label: t("light"), icon: <Sun size={16} /> },
                { value: "dark", label: t("dark"), icon: <Moon size={16} /> },
                { value: "system", label: t("system"), icon: <Monitor size={16} /> },
              ]}
              onChange={(theme) => update({ theme })}
            />
          </fieldset>
        )}
        <fieldset className="ndv-fieldset">
          <legend>{t("ribbonTabs")}</legend>
          <Segmented
            label={t("ribbonTabs")}
            value={settings.ribbonTabs}
            options={[
              { value: "labels", label: t("ribbonTabsLabels") },
              { value: "icons", label: t("ribbonTabsIcons") },
              { value: "both", label: t("ribbonTabsBoth") },
            ]}
            onChange={(ribbonTabs) => update({ ribbonTabs })}
          />
        </fieldset>
        <fieldset className="ndv-fieldset">
          <legend>{t("ribbonTools")}</legend>
          <Segmented
            label={t("ribbonTools")}
            value={settings.ribbonTools}
            options={[
              { value: "labels", label: t("ribbonTabsLabels") },
              { value: "icons", label: t("ribbonTabsIcons") },
              { value: "both", label: t("ribbonTabsBoth") },
            ]}
            onChange={(ribbonTools) => update({ ribbonTools })}
          />
        </fieldset>
        {!languageFixed && (
          <Field label={t("language")}>
            <select
              value={settings.locale}
              onChange={(e) => update({ locale: e.target.value as typeof settings.locale })}
            >
              <option value="auto">{t("languageAuto")}</option>
              {LOCALE_TAGS.map((tag) => (
                <option key={tag} value={tag} lang={tag}>
                  {LOCALE_LABELS[tag]}
                </option>
              ))}
            </select>
          </Field>
        )}
        {saveOnClose && (
          <Field label={t("closeActionSetting")}>
            <select
              value={settings.closeAction}
              onChange={(e) =>
                update({ closeAction: e.target.value as typeof settings.closeAction })
              }
            >
              <option value="ask">{t("closeActionAsk")}</option>
              <option value="save">{t("closeActionSave")}</option>
            </select>
          </Field>
        )}
        {/* LC10 (b) asks only after a web save; the apps (no allowSave) never do. */}
        {allowSave && (
          <Field label={t("protectedSaveSetting")}>
            <select
              value={settings.protectedSave}
              onChange={(e) =>
                update({ protectedSave: e.target.value as typeof settings.protectedSave })
              }
            >
              <option value="ask">{t("protectedSaveAsk")}</option>
              <option value="lock">{t("protectedSaveLock")}</option>
              <option value="dontLock">{t("protectedSaveDontLock")}</option>
            </select>
          </Field>
        )}
        <Field label={t("authorName")}>
          <input
            value={settings.author}
            readOnly={authorLocked}
            maxLength={100}
            onChange={(e) => update({ author: e.target.value })}
            autoComplete="name"
          />
        </Field>
        <p className="ndv-field-hint">{t(libraryOnServer ? "storageHintServer" : "storageHint")}</p>
      </div>
    </Dialog>
  );
}

/** Asks for the password of an encrypted PDF. */
export function PasswordDialog() {
  const request = useViewerState((s) => s.password);
  // Keyed so every new request starts with an empty field.
  return request ? (
    <PasswordForm key={`${request.fileName}:${request.incorrect}`} request={request} />
  ) : null;
}

function PasswordForm({ request }: { request: { fileName: string; incorrect: boolean } }) {
  const { controller, t } = useViewer();
  const [password, setPassword] = useState("");
  return (
    <Dialog title={t("passwordTitle")} open onClose={() => controller.cancelPassword()}>
      <form
        className="ndv-form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          void controller.submitPassword(password);
        }}
      >
        <p>
          <Lock size={16} aria-hidden="true" /> {t("passwordPrompt", { name: request.fileName })}
        </p>
        <Field label={t("password")}>
          <input
            type="password"
            autoFocus
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {request.incorrect && (
          <p className="ndv-error" role="alert">
            {t("passwordWrong")}
          </p>
        )}
        <div className="ndv-dialog-footer">
          <button type="button" className="ndv-button" onClick={() => controller.cancelPassword()}>
            {t("cancel")}
          </button>
          <button type="submit" className="ndv-button ndv-button-primary">
            {t("unlock")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ["Ctrl/⌘ + O", "openFile"],
  ["Ctrl/⌘ + S", "save"],
  ["Ctrl/⌘ + Shift + S", "saveAs"],
  ["Ctrl/⌘ + P", "print"],
  ["Ctrl/⌘ + F", "search"],
  ["Ctrl/⌘ + Z", "undo"],
  ["Ctrl/⌘ + Shift + Z, Ctrl + Y", "redo"],
  ["Ctrl/⌘ + + / −", "zoom"],
  ["Ctrl/⌘ + 0", "fitWidth"],
  ["Ctrl/⌘ + A", "selectAll"],
  ["Ctrl/⌘ + C", "copy"],
  ["Ctrl/⌘ + X", "cut"],
  ["Ctrl/⌘ + V", "paste"],
  ["Shift / Ctrl/⌘ + Click", "addToSelection"],
  ["V / H", "toolSelect"],
  ["Entf / Delete", "delete"],
  ["Esc", "cancel"],
  ["← → ↑ ↓", "previousPage"],
];

/** Lists keyboard shortcuts. */
export function ShortcutsDialog() {
  const viewer = useViewer();
  const { store, t } = viewer;
  const open = useViewerState((s) => s.dialog === "shortcuts");
  // Ctrl+S saves to the host while a host Save is shown (SO2).
  const saveShown = useViewerState((s) => hostSave(s, viewer) !== undefined);
  if (!open) return null;
  return (
    <Dialog title={t("shortcuts")} open onClose={() => store.getState().openDialog(null)}>
      <table className="ndv-shortcuts">
        <tbody>
          {SHORTCUTS.filter(([, label]) => saveShown || label !== "save").map(([keys, label]) => (
            <tr key={keys}>
              <th scope="row">
                <kbd>{keys}</kbd>
              </th>
              <td>{t(label as Parameters<typeof t>[0])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}

/** "Clear all comments": removes the viewer's own comments and replies after confirmation. */
export function ClearCommentsDialog() {
  const { store, t } = useViewer();
  const open = useViewerState((s) => s.dialog === "clearComments");
  if (!open) return null;
  const close = () => store.getState().openDialog(null);
  const clear = () => {
    const { identity } = store.getState();
    store.getState().commit((d) => clearComments(d, (a) => isOwnedBy(a, identity)));
    close();
  };
  return (
    <Dialog
      title={t("clearComments")}
      open
      onClose={close}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={close}>
            {t("cancel")}
          </button>
          <button type="button" className="ndv-button ndv-button-danger" onClick={clear}>
            {t("clearComments")}
          </button>
        </>
      }
    >
      <p>{t("clearCommentsConfirm")}</p>
    </Dialog>
  );
}

/**
 * CL2: closing with unsaved changes asks Save / Don't save / Cancel. Only Save is remembered (G2);
 * Cancel, Escape and the backdrop keep the viewer open.
 */
export function CloseAskDialog() {
  const { store, t, closeAndSave, onDiscard } = useViewer();
  const open = useViewerState((s) => s.dialog === "closeAsk");
  const fileName = useViewerState((s) => s.fileName);
  const remember = useRef<HTMLInputElement>(null);
  if (!open) return null;
  const close = () => store.getState().openDialog(null);
  const save = () => {
    // Stored before the host's save starts, so a failed save keeps the decision.
    if (remember.current?.checked) store.getState().updateSettings({ closeAction: "save" });
    close();
    closeAndSave?.();
  };
  const dontSave = () => {
    close();
    onDiscard?.();
  };
  return (
    <Dialog
      title={t("closeAskTitle", { name: fileName })}
      open
      closeButton={false}
      onClose={close}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={dontSave}>
            {t("dontSave")}
          </button>
          <button type="button" className="ndv-button" onClick={close}>
            {t("cancel")}
          </button>
          <button type="button" className="ndv-button ndv-button-primary" onClick={save}>
            {t("save")}
          </button>
        </>
      }
    >
      <label className="ndv-inline-check">
        <input ref={remember} type="checkbox" /> {t("rememberDecision")}
      </label>
    </Dialog>
  );
}

/**
 * Opening another file (picker or drop) with unsaved changes asks Save / Don't save / Cancel;
 * without a host save, Save is "Export", as everywhere. The file opens once either succeeded.
 * Cancel takes the initial focus, so Enter right away cannot discard the changes.
 */
export function OpenAskDialog() {
  const viewer = useViewer();
  const { store, t, controller, allowSave } = viewer;
  const pending = useViewerState((s) => (s.dialog === "openAsk" ? s.pendingOpen : null));
  const fileName = useViewerState((s) => s.fileName);
  const saveAction = (s: ViewerState) =>
    hostSave(s, viewer) ?? (allowSave && s.mode ? () => saveDocument(viewer) : undefined);
  const canSave = useViewerState((s) => saveAction(s) !== undefined);
  const hostSaves = useViewerState((s) => hostSave(s, viewer) !== undefined);
  const cancel = useRef<HTMLButtonElement>(null);
  // After Dialog's showModal (child effects run first), which focuses the first button.
  useEffect(() => {
    if (pending) cancel.current?.focus();
  }, [pending]);
  if (!pending) return null;
  const close = () => store.setState({ dialog: null, pendingOpen: null });
  const dontSave = () => {
    store.setState({ dialog: null });
    void controller.openPending(pending, store.getState());
  };
  const save = async () => {
    // `pendingOpen` stays until the save is done (openDialog drops it); the export dialog takes it over.
    store.setState({ dialog: null });
    const saved = await saveAction(store.getState())?.();
    if (saved) void controller.openPending(pending);
    else if (saved === false && store.getState().pendingOpen === pending)
      store.setState({ pendingOpen: null });
  };
  return (
    <Dialog
      title={t("closeAskTitle", { name: fileName })}
      open
      closeButton={false}
      onClose={close}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={dontSave}>
            {t("dontSave")}
          </button>
          <button ref={cancel} type="button" className="ndv-button" onClick={close}>
            {t("cancel")}
          </button>
          {canSave && (
            <button
              type="button"
              className="ndv-button ndv-button-primary"
              onClick={() => void save()}
            >
              {t(hostSaves ? "save" : "export")}
            </button>
          )}
        </>
      }
    >
      <p>{t("openAskBody", { name: pending.name })}</p>
    </Dialog>
  );
}

/** CL3: "Close without saving…" confirms before the host closes without any write. */
export function DiscardDialog() {
  const { store, t, onDiscard } = useViewer();
  const open = useViewerState((s) => s.dialog === "discard");
  const fileName = useViewerState((s) => s.fileName);
  if (!open) return null;
  const close = () => store.getState().openDialog(null);
  return (
    <Dialog
      title={t("discardTitle", { name: fileName })}
      open
      closeButton={false}
      onClose={close}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={close}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="ndv-button ndv-button-primary"
            onClick={() => {
              close();
              onDiscard?.();
            }}
          >
            {t("discard")}
          </button>
        </>
      }
    >
      {null}
    </Dialog>
  );
}

/**
 * Confirm for a held structural change (spec-hardening D-6 c–e): signatures that become invalid,
 * foreign annotations to flatten, deleted annotations; Cancel only where the change cannot be saved.
 */
export function StructuralConfirmDialog() {
  const { store, t } = useViewer();
  const confirm = useViewerState((s) => s.structuralHold?.confirm);
  if (!confirm) return null;
  const answer = (accept: boolean) => store.getState().answerStructural(accept);
  let text: string;
  let accept: string | null = null;
  switch (confirm.kind) {
    case "signed":
      text = t("structuralSigned");
      accept = t("continue");
      break;
    case "foreign":
      text = t("structuralForeign");
      accept = t("flattenThem");
      break;
    case "uncleanXfdf":
      text = t("structuralUncleanXfdf");
      break;
    case "unreadable":
      text = t("structuralUnreadable");
      break;
    case "unknownIds":
      text = t("structuralUnknownIdsInserted");
      break;
    case "deletePages": {
      const single = confirm.pages.length === 1;
      const key = single
        ? confirm.others > 0
          ? "deletePageWithOthers"
          : "deletePageWithAnnotations"
        : confirm.others > 0
          ? "deletePagesWithOthers"
          : "deletePagesWithAnnotations";
      text = t(key, {
        count: confirm.count,
        others: confirm.others,
        page: confirm.pages.join(", "),
      });
      accept = t("delete");
      break;
    }
  }
  return (
    <Dialog title={t("structuralTitle")} open onClose={() => answer(false)}>
      <p>{text}</p>
      <div className="ndv-dialog-footer">
        <button type="button" className="ndv-button" onClick={() => answer(false)}>
          {t("cancel")}
        </button>
        {accept && (
          <button
            type="button"
            className="ndv-button ndv-button-primary"
            autoFocus
            onClick={() => answer(true)}
          >
            {accept}
          </button>
        )}
      </div>
    </Dialog>
  );
}

/** FD5: the radio tool asks for the options, one per line, and creates the group in one step (C4). */
export function RadioOptionsDialog() {
  const { store, t } = useViewer();
  const at = useViewerState((s) => (s.dialog === "radioOptions" ? s.radioAt : null));
  const options = useRef<HTMLTextAreaElement>(null);
  if (!at) return null;
  const close = () => {
    store.setState({ dialog: null, radioAt: null });
    if (!store.getState().toolLocked) store.getState().setTool("select");
  };
  const create = () => {
    const lines = (options.current?.value ?? "").split("\n");
    if (lines.some((line) => line.trim())) {
      store.getState().commit((d) => addRadioGroup(d, at.pageId, at, lines));
    }
    close();
    // C5: no option is selected afterwards; the Form panel lists the new buttons.
    store.setState({ selection: null, formDesign: true });
    store.getState().openRightTab("form");
  };
  return (
    <Dialog
      title={t("toolField-radio")}
      open
      closeButton={false}
      onClose={close}
      footer={
        <>
          <button type="button" className="ndv-button" onClick={close}>
            {t("cancel")}
          </button>
          <button type="button" className="ndv-button ndv-button-primary" onClick={create}>
            {t("ok")}
          </button>
        </>
      }
    >
      <Field label={t("fieldOptions")}>
        <textarea
          ref={options}
          rows={5}
          defaultValue={"Option 1\nOption 2\nOption 3"}
          autoFocus
          onKeyDown={(e) => e.stopPropagation()}
        />
      </Field>
    </Dialog>
  );
}
