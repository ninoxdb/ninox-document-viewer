import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { MessageKey } from "../../lib/i18n";
import { createId } from "../../lib/model/id";
import type { StampAppearance } from "../../lib/model/types";
import {
  CUSTOM_STAMP_COLOR,
  PRESET_STAMPS,
  STAMP_INCLUDES_DATE,
  stampSubLabel,
  textStampSize,
} from "../../lib/stamps";
import { useViewer, useViewerState } from "../context";
import type { LibraryItem, LibraryList } from "../../lib/storage/library";
import { ColorPicker, Dialog, Field, IconButton, Segmented } from "../ui/ui";
import { appearanceAspect } from "./appearance";
import { AppearancePreview, LibraryTransfer } from "./SignatureDialog";

/** Pick a standard or custom stamp, or create and store a custom one. */
export function StampDialog() {
  const { store, controller, t, locale } = useViewer();
  const open = useViewerState((s) => s.dialog === "stamp");
  const custom = useViewerState((s) => s.library.stamps);
  const shared = useViewerState((s) => s.library["workspace-stamps"]);
  const workspace = useViewerState((s) => s.workspaceStamps);
  const [scope, setScope] = useState<"stamps" | "workspace-stamps">("stamps");
  const author = useViewerState((s) => s.settings.author);
  const [withDate, setWithDate] = useState(STAMP_INCLUDES_DATE);
  const [label, setLabel] = useState("");
  const [color, setColor] = useState(CUSTOM_STAMP_COLOR);
  if (!open) return null;
  const close = () => {
    setScope("stamps");
    store.getState().openDialog(null);
  };
  const sub = () => (withDate ? stampSubLabel(author, new Date(), locale) : undefined);

  const choose = async (appearance: StampAppearance) => {
    close();
    let width: number;
    let height: number;
    if (appearance.kind === "text") {
      ({ width, height } = textStampSize(appearance.label, appearance.subLabel));
    } else {
      width = 150;
      height = width / (await appearanceAspect(appearance));
    }
    store.setState({ pending: { appearance, isSignature: false, width, height }, tool: "stamp" });
  };

  // The button is named by hidden text, not aria-label: axe flags an aria-label that differs from
  // the text drawn in the preview, which includes the name and date (label-content-name-mismatch).
  const preview = (appearance: StampAppearance) => {
    const size =
      appearance.kind === "text"
        ? textStampSize(appearance.label, appearance.subLabel)
        : { width: 150, height: 50 };
    return <AppearancePreview appearance={appearance} width={size.width} height={size.height} />;
  };
  const namedPreview = (appearance: StampAppearance, name: string) => (
    <>
      <span aria-hidden="true" style={{ display: "contents" }}>
        {preview(appearance)}
      </span>
      <span className="ndv-sr-only">{name}</span>
    </>
  );

  return (
    <Dialog title={t("stamps")} open onClose={close} wide>
      <label className="ndv-inline-check">
        <input type="checkbox" checked={withDate} onChange={(e) => setWithDate(e.target.checked)} />{" "}
        {t("includeDate")}
      </label>
      {/* Library buttons are named by `title`: an aria-label would not contain the preview's
          visible text (name and date), which axe reports as label-content-name-mismatch. */}
      <h3 className="ndv-panel-heading">{t("standardStamps")}</h3>
      <ul className="ndv-library-grid">
        {PRESET_STAMPS.map((p) => {
          const appearance: StampAppearance = {
            kind: "text",
            label: t(`stamp_${p.key}` as MessageKey),
            subLabel: sub(),
            color: p.color,
          };
          return (
            <li key={p.key}>
              <button
                type="button"
                className="ndv-library-item"
                data-tooltip={appearance.label}
                onClick={() => void choose(appearance)}
              >
                {namedPreview(appearance, appearance.label)}
              </button>
            </li>
          );
        })}
      </ul>
      <h3 className="ndv-panel-heading">{t("customStamps")}</h3>
      <ul className="ndv-library-grid">
        {/* Workspace stamps (addendum L8) first; only a stamp manager deletes them. */}
        {[
          ...(workspace ? shared.map((item) => [item, "workspace-stamps"] as const) : []),
          ...custom.map((item) => [item, "stamps"] as const),
        ].map(([item, list]) => {
          const appearance: StampAppearance =
            item.appearance.kind === "text"
              ? { ...item.appearance, subLabel: sub() }
              : item.appearance;
          const items = list === "stamps" ? custom : shared;
          return (
            <li key={`${list}:${item.id}`}>
              <button
                type="button"
                className="ndv-library-item"
                data-tooltip={item.name}
                onClick={() => void choose(appearance)}
              >
                {namedPreview(appearance, item.name)}
              </button>
              {list === "workspace-stamps" && (
                <span className="ndv-library-badge">{t("workspace")}</span>
              )}
              {(list === "stamps" || workspace?.canManage) && (
                <IconButton
                  label={t("delete")}
                  icon={<Trash2 size={14} />}
                  onClick={() =>
                    void controller.saveLibrary(
                      list,
                      items.filter((s) => s.id !== item.id),
                    )
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="ndv-stamp-create"
        onSubmit={(e) => {
          e.preventDefault();
          const text = label.trim().toUpperCase();
          if (!text) return;
          const list: LibraryList = workspace?.canManage ? scope : "stamps";
          const items: LibraryItem[] = list === "stamps" ? custom : shared;
          void controller.saveLibrary(list, [
            ...items,
            {
              id: createId(),
              name: text,
              createdAt: new Date().toISOString(),
              appearance: { kind: "text", label: text, color },
            },
          ]);
          setLabel("");
        }}
      >
        <h3 className="ndv-panel-heading">{t("createStamp")}</h3>
        <div className="ndv-field-row">
          <Field label={t("stampText")}>
            <input value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <button type="submit" className="ndv-btn ndv-btn-text" disabled={!label.trim()}>
            <Plus size={16} /> <span>{t("add")}</span>
          </button>
        </div>
        <ColorPicker label={t("color")} value={color} onChange={(c) => c && setColor(c)} />
        {workspace?.canManage && (
          <Segmented
            label={t("availableTo")}
            value={scope}
            options={[
              { value: "stamps", label: t("onlyMe") },
              { value: "workspace-stamps", label: t("allWorkspaceUsers") },
            ]}
            onChange={setScope}
          />
        )}
        {label.trim() &&
          preview({ kind: "text", label: label.trim().toUpperCase(), subLabel: sub(), color })}
      </form>
      <LibraryTransfer kind="stamps" />
    </Dialog>
  );
}
