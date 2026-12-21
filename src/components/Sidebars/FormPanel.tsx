import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ListFilter,
  Plus,
  Trash2,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import type { MessageKey } from "../../lib/i18n";
import {
  addRadioOption,
  alignWidgets,
  renameExportValue,
  selectionUnits,
  setCaption,
  setFontSize,
  takesCaption,
  type FieldAlignment,
} from "../../lib/model/formDesign";
import { deleteWidgets, setFormValue, updateWidget } from "../../lib/model/mutations";
import type { FormWidget } from "../../lib/model/types";
import { commitDelete, selectDoc } from "../../state/store";
import { useStructuralBlockReason, useViewer, useViewerState } from "../context";
import { toolLabel } from "../toolLabel";
import { ColorPicker, Field, FilterButton, IconButton } from "../ui/ui";

function WidgetProperties({ widget: w }: { widget: FormWidget }) {
  const { store, t } = useViewer();
  const blocked = useStructuralBlockReason();
  const value = useViewerState((s) => selectDoc(s)?.formValues[w.name]);
  const fields = useViewerState((s) => selectDoc(s)?.fields);
  const names = (fields ?? []).map((f) => f.name);
  const state = store.getState;
  const patch = (p: Partial<FormWidget>) => state().commit((d) => updateWidget(d, w.id, p));
  const nameTaken = (name: string) =>
    w.type !== "radio" && names.filter((n) => n === name).length > (name === w.name ? 1 : 0);
  const caption = fields?.find((f) => f.captionOf === w.id);
  const focusText = useViewerState((s) => s.editingId === w.id);
  const isLabel = w.type === "label";
  // FD5: the rejected duplicate, shown until the next edit so the revert is not silent.
  const [takenValue, setTakenValue] = useState<string>();

  return (
    // Field edits are structural changes (D-6); a disabled fieldset disables every control in it.
    <fieldset className="ndv-form-props" disabled={blocked !== undefined} data-tooltip={blocked}>
      <p className="ndv-panel-subtitle">{t(toolLabel(`field-${w.type}`))}</p>
      {isLabel && (
        <Field label={t("labelText")}>
          <input
            key={`${w.id}-text`}
            defaultValue={w.text}
            // FD3: a label placed just now is ready for its text.
            autoFocus={focusText}
            onBlur={(e) => e.target.value !== w.text && patch({ text: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </Field>
      )}
      {!isLabel && (
        <Field label={t("fieldName")}>
          <input
            key={w.id}
            defaultValue={w.name}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name && name !== w.name && !nameTaken(name)) patch({ name });
              else e.target.value = w.name;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              e.stopPropagation();
            }}
          />
        </Field>
      )}
      {takesCaption(w) && (
        <Field label={t("caption")}>
          <input
            key={`${w.id}-caption-${caption?.id}`}
            defaultValue={caption?.text ?? ""}
            onBlur={(e) => {
              const text = e.target.value.trim();
              if (text !== (caption?.text ?? "")) state().commit((d) => setCaption(d, w.id, text));
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </Field>
      )}
      {(w.type === "listbox" || w.type === "combobox") && (
        <Field label={t("fieldOptions")}>
          <textarea
            key={`${w.id}-options`}
            rows={4}
            defaultValue={w.options.join("\n")}
            onBlur={(e) =>
              patch({
                options: e.target.value
                  .split("\n")
                  .map((o) => o.trim())
                  .filter(Boolean),
              })
            }
            onKeyDown={(e) => e.stopPropagation()}
          />
        </Field>
      )}
      {(w.type === "checkbox" || w.type === "radio") && (
        <Field
          label={t("exportValue")}
          hint={takenValue === undefined ? undefined : t("exportValueTaken", { value: takenValue })}
        >
          <input
            key={`${w.id}-export`}
            defaultValue={w.exportValue}
            aria-invalid={takenValue !== undefined || undefined}
            onChange={() => setTakenValue(undefined)}
            onBlur={(e) => {
              const value = e.target.value.trim();
              const doc = selectDoc(state());
              // FD5: a value another option of the group has is rejected.
              if (!value || !doc || renameExportValue(doc, w.id, value) === null) {
                if (value && doc) setTakenValue(value);
                e.target.value = w.exportValue;
                return;
              }
              if (value !== w.exportValue)
                state().commit((d) => renameExportValue(d, w.id, value) ?? d);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </Field>
      )}
      {w.type === "radio" && (
        <IconButton
          label={t("addOption")}
          text={t("addOption")}
          icon={<Plus size={16} />}
          onClick={() => state().commit((d) => addRadioOption(d, w.id))}
        />
      )}
      {w.type === "text" && (
        <Field label={t("defaultValue")}>
          <input
            value={typeof value === "string" ? value : ""}
            onChange={(e) => state().commit((d) => setFormValue(d, w.name, e.target.value))}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </Field>
      )}
      {!isLabel && (
        <>
          <Field label={t("tooltip")}>
            <input
              key={`${w.id}-tip`}
              defaultValue={w.tooltip}
              onBlur={(e) => patch({ tooltip: e.target.value })}
              onKeyDown={(e) => e.stopPropagation()}
            />
          </Field>
          <div className="ndv-checks">
            <label>
              <input
                type="checkbox"
                checked={w.required}
                onChange={(e) => patch({ required: e.target.checked })}
              />{" "}
              {t("required")}
            </label>
            <label>
              <input
                type="checkbox"
                checked={w.readOnly}
                onChange={(e) => patch({ readOnly: e.target.checked })}
              />{" "}
              {t("readOnly")}
            </label>
            {w.type === "text" && (
              <label>
                <input
                  type="checkbox"
                  checked={w.multiline}
                  onChange={(e) => patch({ multiline: e.target.checked })}
                />{" "}
                {t("multiline")}
              </label>
            )}
            {w.type === "listbox" && (
              <label>
                <input
                  type="checkbox"
                  checked={w.multiSelect}
                  onChange={(e) => patch({ multiSelect: e.target.checked })}
                />{" "}
                {t("multiSelect")}
              </label>
            )}
            {w.type === "combobox" && (
              <label>
                <input
                  type="checkbox"
                  checked={w.editable}
                  onChange={(e) => patch({ editable: e.target.checked })}
                />{" "}
                {t("editable")}
              </label>
            )}
          </div>
        </>
      )}
      {w.type === "text" && (
        <Field label={t("maxLength")}>
          <input
            type="number"
            min={0}
            value={w.maxLength ?? ""}
            onChange={(e) =>
              patch({
                maxLength: e.target.value === "" ? null : Math.max(0, Number(e.target.value)),
              })
            }
          />
        </Field>
      )}
      {w.type !== "signature" && (
        <Field label={t("fontSize")}>
          <input
            type="number"
            min={0}
            max={72}
            value={w.fontSize}
            // FD4: a check box or radio button and its caption follow the size.
            onChange={(e) => state().commit((d) => setFontSize(d, w.id, Number(e.target.value)))}
          />
        </Field>
      )}
      <Field label={t("textColor")}>
        <ColorPicker
          label={t("textColor")}
          value={w.textColor}
          onChange={(c) => c && patch({ textColor: c })}
        />
      </Field>
      {!isLabel && (
        <>
          <Field label={t("background")}>
            <ColorPicker
              label={t("background")}
              value={w.backgroundColor}
              allowNone
              noneLabel={t("noFill")}
              onChange={(c) => patch({ backgroundColor: c })}
            />
          </Field>
          <Field label={t("borderColor")}>
            <ColorPicker
              label={t("borderColor")}
              value={w.borderColor}
              allowNone
              noneLabel={t("noFill")}
              onChange={(c) => patch({ borderColor: c })}
            />
          </Field>
        </>
      )}
      <div className="ndv-panel-actions">
        <IconButton
          label={t("delete")}
          text={t("delete")}
          icon={<Trash2 size={16} />}
          disabledReason={blocked}
          onClick={() => {
            void commitDelete(store, (d) => deleteWidgets(d, [w.id]), t("fieldDeleted"));
            state().select(null);
          }}
        />
      </div>
    </fieldset>
  );
}

const ALIGNMENTS: Array<[FieldAlignment, MessageKey, typeof AlignStartVertical]> = [
  ["left", "alignFieldsLeft", AlignStartVertical],
  ["centerH", "alignFieldsCenterH", AlignCenterVertical],
  ["right", "alignFieldsRight", AlignEndVertical],
  ["top", "alignFieldsTop", AlignStartHorizontal],
  ["centerV", "alignFieldsCenterV", AlignCenterHorizontal],
  ["bottom", "alignFieldsBottom", AlignEndHorizontal],
];

/** Several selected fields (FD6/FD7): align them in design mode, or delete them, one undo step each. */
function MultiProperties({ ids }: { ids: string[] }) {
  const { store, t } = useViewer();
  const blocked = useStructuralBlockReason();
  const design = useViewerState((s) => s.formDesign);
  const state = store.getState;
  return (
    <fieldset className="ndv-form-props" disabled={blocked !== undefined} data-tooltip={blocked}>
      <p className="ndv-panel-subtitle">{t("fieldsSelected", { count: ids.length })}</p>
      {design && (
        <div className="ndv-panel-actions" role="toolbar" aria-label={t("align")}>
          {ALIGNMENTS.map(([how, label, Icon]) => (
            <IconButton
              key={how}
              label={t(label)}
              icon={<Icon size={16} />}
              disabledReason={blocked}
              onClick={() => state().commit((d) => alignWidgets(d, ids, how))}
            />
          ))}
        </div>
      )}
      <div className="ndv-panel-actions">
        <IconButton
          label={t("delete")}
          text={t("delete")}
          icon={<Trash2 size={16} />}
          disabledReason={blocked}
          onClick={() => {
            void commitDelete(
              store,
              (d) => deleteWidgets(d, ids),
              ids.length === 1 ? t("fieldDeleted") : t("fieldsDeleted", { count: ids.length }),
            );
            state().select(null);
          }}
        />
      </div>
    </fieldset>
  );
}

/** Form field list and the property editor of the selected field. */
export function FormPanel() {
  const { store, controller, t } = useViewer();
  const doc = useViewerState(selectDoc);
  const selection = useViewerState((s) => s.selection);
  const design = useViewerState((s) => s.formDesign);
  const filters = useViewerState((s) => s.listFilters);
  if (!doc) return null;
  const units = selection?.kind === "widget" ? selectionUnits(doc.fields, selection.ids) : [];
  const selected = units.length === 1 ? doc.fields.find((w) => w.id === units[0]) : undefined;
  // L2-8: name, tooltip or text; a check box or radio button also by its caption's text.
  const query = filters.fieldQuery.trim().toLowerCase();
  const captionText = new Map(
    doc.fields.filter((w) => w.captionOf !== undefined).map((w) => [w.captionOf, w.text]),
  );
  const listed = doc.fields.filter(
    (w) =>
      !filters.fieldTypes.includes(w.type) &&
      [w.name, w.tooltip, w.text, captionText.get(w.id)].some((text) =>
        text?.toLowerCase().includes(query),
      ),
  );
  const setFilters = (patch: Partial<typeof filters>) =>
    store.setState({ listFilters: { ...store.getState().listFilters, ...patch } });
  return (
    <div className="ndv-form-panel">
      <label className="ndv-switch">
        <input
          type="checkbox"
          checked={design}
          onChange={(e) => store.setState({ formDesign: e.target.checked, selection: null })}
        />
        <Wrench size={14} aria-hidden="true" /> {t("formDesign")}
      </label>
      {units.length > 1 ? (
        <MultiProperties ids={units} />
      ) : selected ? (
        <WidgetProperties key={selected.id} widget={selected} />
      ) : doc.fields.length === 0 ? (
        <p className="ndv-empty">{t("noFields")}</p>
      ) : (
        <>
          <h3 className="ndv-panel-heading">{t("fieldsInDocument")}</h3>
          <div className="ndv-list-filter">
            <input
              type="text"
              aria-label={t("searchFields")}
              placeholder={t("searchFields")}
              value={filters.fieldQuery}
              onChange={(e) => setFilters({ fieldQuery: e.target.value })}
            />
            <FilterButton
              label={t("filter")}
              icon={<ListFilter size={16} />}
              selectAllLabel={t("selectAll")}
              deselectAllLabel={t("deselectAll")}
              sections={[
                {
                  items: [...new Set(doc.fields.map((w) => w.type))].map((type) => ({
                    value: type,
                    label: t(toolLabel(`field-${type}`)),
                  })),
                  excluded: filters.fieldTypes,
                  onChange: (fieldTypes) => setFilters({ fieldTypes }),
                },
              ]}
            />
          </div>
          {listed.length === 0 ? (
            <p className="ndv-empty">{t("noMatchingFields")}</p>
          ) : (
            <ul className="ndv-list">
              {listed.map((w) => {
                const index = doc.pages.findIndex((p) => p.id === w.pageId);
                return (
                  <li key={w.id} className="ndv-list-item">
                    <button
                      type="button"
                      className="ndv-list-label"
                      onClick={() => {
                        store.setState({
                          formDesign: true,
                          selection: { kind: "widget", ids: [w.id] },
                        });
                        controller.goToPage(index, "smooth");
                      }}
                    >
                      {w.name}
                      <small>
                        {t(toolLabel(`field-${w.type}`))} · {t("page")} {index + 1}
                      </small>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
