import { useEffect, useLayoutEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BringToFront,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Palette,
  SendToBack,
  Settings2,
  Trash2,
} from "lucide-react";
import { useIndicators, useKlinechartsUI } from "@/core/headless";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { useChartInteraction } from "@/features/chart/context/chart-interaction-context";
import { useObjectOperations } from "@/features/object-tree/use-object-operations";
import { DRAWING_GROUP_ID } from "@/core/headless/provider/drawingOverlays";
import { IndicatorParamsPopover } from "@/features/chart/components/indicator-params-popover";
import { DrawingPresetDialog } from "@/features/presets/DrawingPresetDialog";
import { useDrawingPresetTemplateSync } from "@/features/presets/use-drawing-preset-template-sync";
import { useDrawingToolDefaultsSync } from "@/features/presets/use-drawing-tool-defaults-sync";
import { drawToolLabel } from "@/features/chart/utils/draw-tool-label";
import {
  ChartContextMenuItem,
  ChartContextMenuSeparator,
  ChartFloatingContextMenu,
  clampMenuPosition,
} from "@/features/chart/components/chart-context-menu";

/** Floating context menu for a focused chart object (overlay or indicator). */
export function ChartObjectContextMenu() {
  const { t } = useChartT();
  const { state } = useKlinechartsUI();
  const ind = useIndicators();
  const {
    contextMenu,
    closeContextMenu,
    deleteFocusedTarget,
    toggleOverlayLock,
    openIndicatorEdit,
    indicatorEdit,
    closeIndicatorEdit,
  } = useChartInteraction();
  const objectOps = useObjectOperations();

  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [drawingPresetTarget, setDrawingPresetTarget] = useState<{ id: string; name: string } | null>(null);
  const [drawingPresetsOpen, setDrawingPresetsOpen] = useState(false);
  useDrawingPresetTemplateSync();
  useDrawingToolDefaultsSync();

  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const menu = document.getElementById("chart-object-context-menu");
      if (menu?.contains(e.target as Node)) return;
      closeContextMenu();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [contextMenu, closeContextMenu]);

  useLayoutEffect(() => {
    if (!contextMenu) {
      setPosition(null);
      return;
    }
    const el = document.getElementById("chart-object-context-menu");
    if (!el) {
      setPosition({ x: contextMenu.x, y: contextMenu.y });
      return;
    }
    const rect = el.getBoundingClientRect();
    setPosition(clampMenuPosition(contextMenu.x, contextMenu.y, rect.width, rect.height));
  }, [contextMenu]);

  const overlayLocked =
    contextMenu?.target.kind === "overlay"
      ? (state.chart?.getOverlays?.({ id: contextMenu.target.id })?.[0]?.lock ?? false)
      : false;
  const overlayVisible =
    contextMenu?.target.kind === "overlay"
      ? (state.chart?.getOverlays?.({ id: contextMenu.target.id })?.[0]?.visible ?? true)
      : true;
  // Copy/duplicate/z-order/visibility are drawing-group operations: the
  // scoped mutation engine deliberately no-ops on foreign overlays (order
  // lines, alert lines), so offering them there would be dishonest UI.
  const isDrawingGroupOverlay =
    contextMenu?.target.kind === "overlay" &&
    state.chart?.getOverlays?.({ id: contextMenu.target.id })?.[0]?.groupId === DRAWING_GROUP_ID;

  if (!contextMenu && !indicatorEdit && !drawingPresetsOpen) return null;

  const menuTarget = contextMenu?.target;
  const menuTitle =
    menuTarget?.kind === "indicator"
      ? t("ctx.titleIndicator", { name: menuTarget.name })
      : menuTarget?.kind === "overlay"
        ? t("ctx.titleDrawing", {
            name: drawToolLabel(t, menuTarget.name),
          })
        : undefined;

  const coords = position ?? (contextMenu ? { x: contextMenu.x, y: contextMenu.y } : null);

  return (
    <>
      {contextMenu && menuTarget && coords && (
        <ChartFloatingContextMenu
          id="chart-object-context-menu"
          x={coords.x}
          y={coords.y}
          title={menuTitle}
        >
          {menuTarget.kind === "indicator" && (
            <ChartContextMenuItem
              icon={Settings2}
              label={t("ctx.settings")}
              onClick={() =>
                openIndicatorEdit({
                  name: menuTarget.name,
                  paneId: menuTarget.paneId,
                  isMain: menuTarget.isMain,
                })
              }
            />
          )}
          {menuTarget.kind === "overlay" && (
            <>
              {isDrawingGroupOverlay && (
              <ChartContextMenuItem
                icon={Palette}
                label={t("ctx.presets")}
                onClick={() => {
                  setDrawingPresetTarget({ id: menuTarget.id, name: menuTarget.name });
                  setDrawingPresetsOpen(true);
                  closeContextMenu();
                }}
              />
              )}
              {isDrawingGroupOverlay && (
                <>
              <ChartContextMenuItem
                icon={Copy}
                label={t("ctx.copy")}
                onClick={() => {
                  objectOps.copyObjects([menuTarget.id]);
                  closeContextMenu();
                }}
              />
              <ChartContextMenuItem
                icon={CopyPlus}
                label={t("ctx.duplicate")}
                onClick={() => {
                  objectOps.duplicateObjects([menuTarget.id]);
                  closeContextMenu();
                }}
              />
              <ChartContextMenuSeparator />
              <ChartContextMenuItem
                icon={ArrowUp}
                label={t("ctx.bringForward")}
                onClick={() => {
                  objectOps.bringObjectsForward([menuTarget.id]);
                  closeContextMenu();
                }}
              />
              <ChartContextMenuItem
                icon={ArrowDown}
                label={t("ctx.sendBackward")}
                onClick={() => {
                  objectOps.sendObjectsBackward([menuTarget.id]);
                  closeContextMenu();
                }}
              />
              <ChartContextMenuItem
                icon={BringToFront}
                label={t("ctx.bringToFront")}
                onClick={() => {
                  objectOps.bringObjectsToFront([menuTarget.id]);
                  closeContextMenu();
                }}
              />
              <ChartContextMenuItem
                icon={SendToBack}
                label={t("ctx.sendToBack")}
                onClick={() => {
                  objectOps.sendObjectsToBack([menuTarget.id]);
                  closeContextMenu();
                }}
              />
              <ChartContextMenuSeparator />
              <ChartContextMenuItem
                icon={overlayVisible ? EyeOff : Eye}
                label={overlayVisible ? t("ctx.hide") : t("ctx.show")}
                onClick={() => {
                  objectOps.setObjectsVisible([menuTarget.id], !overlayVisible);
                  closeContextMenu();
                }}
              />
                </>
              )}
              <ChartContextMenuItem
                icon={overlayLocked ? LockOpen : Lock}
                label={overlayLocked ? t("ctx.unlock") : t("ctx.lock")}
                onClick={() => toggleOverlayLock(menuTarget.id)}
              />
            </>
          )}
          <ChartContextMenuSeparator />
          <ChartContextMenuItem
            icon={Trash2}
            label={t("ctx.remove")}
            shortcut={t("ctx.deleteKey")}
            destructive
            onClick={() => deleteFocusedTarget()}
          />
        </ChartFloatingContextMenu>
      )}

      <DrawingPresetDialog
        open={drawingPresetsOpen}
        onOpenChange={setDrawingPresetsOpen}
        target={drawingPresetTarget}
      />

      {indicatorEdit && (
        <IndicatorParamsPopover
          name={indicatorEdit.name}
          paneId={indicatorEdit.paneId}
          hideTrigger
          open
          onOpenChange={(open) => {
            if (!open) closeIndicatorEdit();
          }}
          onApply={(paneId, values) => {
            ind.updateIndicatorParams(indicatorEdit.name, paneId, values);
          }}
        />
      )}
    </>
  );
}
