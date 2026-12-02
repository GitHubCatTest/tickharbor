import { useCallback, useMemo } from "react";
import { useChartInteraction } from "@/features/chart/context/chart-interaction-context";
import { getChartToolIcon } from "@/features/chart/components/chart-tool-icons";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { drawToolLabel } from "@/features/chart/utils/draw-tool-label";
import {
  humanizeObjectTreeTypeName,
  type ObjectTreeItem,
} from "@/features/object-tree/model";
import { useObjectTree } from "@/features/object-tree/use-object-tree";
import {
  ObjectTreePanel,
  type ObjectTreePanelLabels,
} from "./ObjectTreePanel";

export interface ChartObjectTreePanelProps {
  className?: string;
  /** Localize/reword panel chrome without touching the shared locale files. */
  labels?: Partial<ObjectTreePanelLabels>;
  /** Disable the built-in confirmation when a host intercepts destructive actions itself. */
  confirmDestructiveActions?: boolean;
  /**
   * Optional host seam invoked after the row is selected and TickHarbor's
   * chart-object focus target is updated. klinecharts v10 has no imperative
   * canvas-selection API, so "focus" is the terminal's existing overlay focus
   * channel rather than a canvas selection override.
   */
  onSelectObject?: (item: ObjectTreeItem) => void;
}

/**
 * Chart-connected object tree for TickHarbor docks.
 *
 * Integration contract: mount inside both `KlinechartsUIProvider` and
 * `ChartInteractionProvider` (the standard TradingTerminal tree already does).
 * Hosts that need a different focus/selection owner can compose the lower-level
 * `useObjectTree` hook with the presentational `ObjectTreePanel` instead.
 */
export function ChartObjectTreePanel({
  className,
  labels,
  confirmDestructiveActions,
  onSelectObject,
}: ChartObjectTreePanelProps) {
  const { t } = useChartT();
  const interaction = useChartInteraction();

  const formatTypeLabel = useCallback(
    (overlayName: string) => drawToolLabel(t, overlayName),
    [t],
  );
  const formatCategoryLabel = useCallback(
    (categoryKey: string) => {
      const key = `draw.cat.${categoryKey}`;
      const translated = t(key);
      return translated === key ? humanizeObjectTreeTypeName(categoryKey) : translated;
    },
    [t],
  );

  const localizedLabels = useMemo<Partial<ObjectTreePanelLabels>>(
    () => ({
      title: t("objectTree.title"),
      clearVisible: t("objectTree.clearVisible"),
      emptyTitle: t("objectTree.emptyTitle"),
      emptyDescription: t("objectTree.emptyDescription"),
      renameObject: t("objectTree.renameObject"),
      renameInput: t("objectTree.renameInput"),
      showObject: t("objectTree.showObject"),
      hideObject: t("objectTree.hideObject"),
      lockObject: t("objectTree.lockObject"),
      unlockObject: t("objectTree.unlockObject"),
      deleteObject: t("objectTree.deleteObject"),
      hiddenState: t("objectTree.hiddenState"),
      lockedState: t("objectTree.lockedState"),
      expandGroup: t("objectTree.expandGroup"),
      collapseGroup: t("objectTree.collapseGroup"),
      confirmDeleteTitle: t("objectTree.confirmDeleteTitle"),
      confirmClearTitle: t("objectTree.confirmClearTitle"),
      cancel: t("objectTree.cancel"),
      deleteAction: t("objectTree.deleteAction"),
      clearAction: t("objectTree.clearAction"),
      objectSummary: (total, visible) =>
        t("objectTree.summary", { total, visible }),
      deleteDescription: (label) =>
        t("objectTree.deleteDescription", { label }),
      clearDescription: (count) =>
        t("objectTree.clearDescription", { count }),
    }),
    [t],
  );
  const panelLabels = useMemo(
    () => ({ ...localizedLabels, ...labels }),
    [localizedLabels, labels],
  );

  const tree = useObjectTree({ formatTypeLabel, formatCategoryLabel });

  const renderObjectIcon = useCallback((item: ObjectTreeItem) => {
    const Icon = getChartToolIcon(item.name);
    return <Icon className="size-3.5" aria-hidden="true" />;
  }, []);

  const handleSelectObject = useCallback(
    (item: ObjectTreeItem) => {
      interaction.closeContextMenu();
      interaction.focusTarget({
        kind: "overlay",
        id: item.id,
        name: item.name,
        paneId: item.paneId,
      });
      onSelectObject?.(item);
    },
    [interaction, onSelectObject],
  );

  const handleDeleteObject = useCallback(
    (id: string) => {
      const removed = tree.removeObject(id);
      if (
        removed &&
        interaction.focusedTarget?.kind === "overlay" &&
        interaction.focusedTarget.id === id
      ) {
        interaction.clearFocus();
      }
    },
    [tree, interaction],
  );

  const handleClearVisibleObjects = useCallback(() => {
    const focused = interaction.focusedTarget;
    const focusedVisible =
      focused?.kind === "overlay" &&
      tree.groups.some((group) =>
        group.items.some((item) => item.id === focused.id && item.visible),
      );
    const removed = tree.clearVisibleObjects();
    if (removed > 0 && focusedVisible) interaction.clearFocus();
  }, [tree, interaction]);

  const focusedObjectId =
    interaction.focusedTarget?.kind === "overlay"
      ? interaction.focusedTarget.id
      : undefined;

  return (
    <ObjectTreePanel
      className={className}
      labels={panelLabels}
      groups={tree.groups}
      symbolLabel={tree.symbolTicker}
      focusedObjectId={focusedObjectId}
      renderObjectIcon={renderObjectIcon}
      confirmDestructiveActions={confirmDestructiveActions}
      onSelectObject={handleSelectObject}
      onToggleObjectVisibility={tree.setObjectVisible}
      onToggleObjectLock={tree.setObjectLocked}
      onRenameObject={tree.renameObject}
      onDeleteObject={handleDeleteObject}
      onClearVisibleObjects={handleClearVisibleObjects}
    />
  );
}
