import { useCallback } from "react";
import { useKlinechartsUI } from "../provider/ChartTerminalContext";
import { isChartTypeRendererIndicator } from "../data/candle-types";
import {
  buildChartDataExport,
  chartExportFilename,
  downloadTextFile,
  mimeTypeForExportFormat,
  serializeChartDataExport,
  type ExportFormat,
} from "../utils/chartDataExport";

export type { ExportFormat } from "../utils/chartDataExport";

export interface UseDataExportReturn {
  /** Export all chart data */
  exportAll: (format: ExportFormat) => void;
  /** Export only the visible range */
  exportVisible: (format: ExportFormat) => void;
}

export function useDataExport(): UseDataExportReturn {
  const { state } = useKlinechartsUI();

  const exportData = useCallback(
    (format: ExportFormat, visibleOnly: boolean) => {
      const chart = state.chart;
      if (!chart) return;
      const dataList = chart.getDataList();
      if (!dataList || dataList.length === 0) return;

      const prepared = buildChartDataExport({
        dataList,
        indicators: chart.getIndicators().filter((indicator) => !isChartTypeRendererIndicator(indicator)),
        timezone: state.timezone,
        range: visibleOnly ? chart.getVisibleRange() : null,
      });
      const content = serializeChartDataExport(prepared, format);
      downloadTextFile(
        chartExportFilename(state.symbol?.ticker, format, visibleOnly ? "visible" : "all"),
        content,
        mimeTypeForExportFormat(format),
      );
    },
    [state.chart, state.symbol?.ticker, state.timezone],
  );

  const exportAll = useCallback(
    (format: ExportFormat) => exportData(format, false),
    [exportData],
  );

  const exportVisible = useCallback(
    (format: ExportFormat) => exportData(format, true),
    [exportData],
  );

  return { exportAll, exportVisible };
}
