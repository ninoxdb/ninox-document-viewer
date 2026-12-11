import { useState } from "react";
import { useViewer, useViewerState } from "../context";
import { Dialog, Field, Segmented } from "../ui/ui";

/**
 * "Protect document…" (sign-record P2/P3): draws signatures and stamps into the pages and hands the
 * PDF, encrypted with a permissions password and no open password, to the host. Closing unmounts
 * the form, so nothing typed is kept.
 */
export function ProtectDialog() {
  const open = useViewerState((s) => s.dialog === "protect");
  return open ? <ProtectForm /> : null;
}

function ProtectForm() {
  const { store, controller, t, onProtect } = useViewer();
  const [own, setOwn] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [printing, setPrinting] = useState(true);
  const [busy, setBusy] = useState(false);
  const close = () => store.getState().openDialog(null);
  const ready = !own || (password !== "" && password === confirmation);
  const run = async () => {
    setBusy(true);
    try {
      // The password goes into the encryption only; it is never stored, logged or passed on.
      const bytes = await controller.hostExport("burnStamps", {
        userPassword: "",
        // Empty: a random owner password (write protection).
        ownerPassword: own ? password : "",
        permissions: {
          printing: printing ? "highResolution" : "none",
          copying: true,
          contentAccessibility: true,
          modifying: false,
          annotating: false,
          fillingForms: false,
          documentAssembly: false,
        },
      });
      await onProtect?.(bytes);
    } catch (error) {
      console.error("NinoxDocumentViewer: the document could not be protected", error);
      store.getState().toast(t("protectFailed"), "error");
    }
    close();
  };
  return (
    <Dialog
      title={t("protectTitle")}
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
            disabled={busy || !ready}
          >
            {t("protectAction")}
          </button>
        </>
      }
    >
      <p>{t("protectExplanation")}</p>
      <Segmented
        label={t("protectMode")}
        value={own ? "own" : "write"}
        options={[
          { value: "write", label: t("protectWrite") },
          { value: "own", label: t("protectOwnPassword") },
        ]}
        onChange={(value) => setOwn(value === "own")}
      />
      {own && (
        <div className="ndv-field-row">
          <Field label={t("password")}>
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label={t("protectConfirmPassword")}>
            <input
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </Field>
        </div>
      )}
      <fieldset className="ndv-fieldset">
        <legend>{t("permissionPrint")}</legend>
        <Segmented
          label={t("permissionPrint")}
          value={printing ? "allowed" : "denied"}
          options={[
            { value: "allowed", label: t("permissionAllowed") },
            { value: "denied", label: t("permissionDenied") },
          ]}
          onChange={(value) => setPrinting(value === "allowed")}
        />
      </fieldset>
    </Dialog>
  );
}
