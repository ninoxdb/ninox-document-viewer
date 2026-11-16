import { Eye, EyeOff } from "lucide-react";
import { setLayerVisibility } from "../../lib/model/mutations";
import {
  isLayerVisible,
  layerChanges,
  type LayerNode,
  type SourceLayers,
} from "../../lib/pdf/layers";
import { selectDoc } from "../../state/store";
import { useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";

function LayerList({
  source,
  nodes,
  depth,
}: {
  source: SourceLayers;
  nodes: LayerNode[];
  depth: number;
}) {
  const { store } = useViewer();
  const overrides = useViewerState((s) => selectDoc(s)?.layerVisibility[source.sourceKey]);
  return (
    <ul className="nxdv-tree">
      {nodes.map((node, i) => {
        if (node.kind === "label") {
          // pdf.js collects layers the file's order leaves out under an unnamed label.
          if (node.name === null) {
            return (
              <li key={i}>
                <LayerList source={source} nodes={node.children} depth={depth} />
              </li>
            );
          }
          return (
            <li key={i}>
              <div className="nxdv-layer-label" style={{ paddingInlineStart: depth * 14 }}>
                {node.name}
              </div>
              <LayerList source={source} nodes={node.children} depth={depth + 1} />
            </li>
          );
        }
        const group = source.groups.find((g) => g.id === node.id);
        if (!group) return null;
        return (
          <li key={node.id}>
            <label className="nxdv-layer" style={{ paddingInlineStart: depth * 14 + 4 }}>
              <input
                type="checkbox"
                checked={isLayerVisible(group, overrides)}
                onChange={(e) => {
                  const changes = layerChanges(group, e.target.checked);
                  // Showing layers is viewing, so it also works read-only.
                  store
                    .getState()
                    .commit((d) => setLayerVisibility(d, source.sourceKey, changes), true);
                }}
              />
              {group.name}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** Layers (optional content groups) of the open PDFs, with a checkbox per layer. */
export function LayersPanel() {
  const { store, t } = useViewer();
  const layers = useViewerState((s) => s.layers);
  const doc = useViewerState(selectDoc);
  // Layers of a PDF whose pages were all deleted no longer show.
  const shown = layers.filter((l) =>
    doc?.pages.some((p) => p.source.kind === "pdf" && p.source.sourceKey === l.sourceKey),
  );
  if (shown.length === 0) return <p className="nxdv-empty">{t("noLayers")}</p>;
  const setAll = (visible: boolean) =>
    store
      .getState()
      .commit(
        (d) =>
          shown.reduce(
            (next, source) =>
              setLayerVisibility(
                next,
                source.sourceKey,
                Object.fromEntries(source.groups.map((g) => [g.id, visible])),
              ),
            d,
          ),
        true,
      );
  return (
    <div>
      <div className="nxdv-panel-toolbar">
        <IconButton
          label={t("showAllLayers")}
          text={t("showAllLayers")}
          icon={<Eye size={16} />}
          onClick={() => setAll(true)}
        />
        <IconButton
          label={t("hideAllLayers")}
          text={t("hideAllLayers")}
          icon={<EyeOff size={16} />}
          onClick={() => setAll(false)}
        />
      </div>
      {shown.map((source) => (
        <section key={source.sourceKey} aria-label={source.fileName}>
          {shown.length > 1 && <h3 className="nxdv-panel-heading">{source.fileName}</h3>}
          <LayerList source={source} nodes={source.tree} depth={0} />
        </section>
      ))}
    </div>
  );
}
