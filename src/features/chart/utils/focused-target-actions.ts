import type { ChartFocusTarget } from "@/features/chart/types/chart-focus-target";

export interface FocusedTargetDeleteActions {
  removeDrawing: (id: string) => void;
  removeMainIndicator: (name: string) => void;
  removeSubIndicator: (name: string) => void;
}

export function deleteFocusedChartTarget(
  target: ChartFocusTarget,
  actions: FocusedTargetDeleteActions,
): void {
  if (target.kind === "overlay") {
    actions.removeDrawing(target.id);
  } else if (target.isMain) {
    actions.removeMainIndicator(target.name);
  } else {
    actions.removeSubIndicator(target.name);
  }
}
