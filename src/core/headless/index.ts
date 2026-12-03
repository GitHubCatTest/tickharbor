// Provider
export { KlinechartsUIProvider } from "./provider/ChartTerminalProvider";
export {
  KlinechartsUIStateContext,
  KlinechartsUIDispatchContext,
  useKlinechartsUI,
} from "./provider/ChartTerminalContext";
export type {
  KlinechartsUIOptions,
  KlinechartsUIState,
  KlinechartsUIAction,
  KlinechartsUIContextValue,
  KlinechartsUIDispatchValue,
  UndoRedoInstance,
  UndoRedoListener,
  Datafeed,
  PartialSymbolInfo,
} from "./provider/types";

// Hooks
export {
  useKlinechartsUITheme,
  type UseKlinechartsUIThemeReturn,
} from "./hooks/useKlinechartsUITheme";
export {
  useKlinechartsUILoading,
  type UseKlinechartsUILoadingReturn,
} from "./hooks/useKlinechartsUILoading";
export { usePeriods, type UsePeriodsReturn } from "./hooks/usePeriods";
export {
  useTimezone,
  type UseTimezoneReturn,
  type TimezoneItem,
} from "./hooks/useTimezone";
export {
  useSymbolSearch,
  type UseSymbolSearchReturn,
} from "./hooks/useSymbolSearch";
export {
  useIndicators,
  type UseIndicatorsReturn,
  type IndicatorInfo,
  type AddIndicatorOptions,
} from "./hooks/useIndicators";
export {
  useDrawingTools,
  drawingLabel,
  type UseDrawingToolsReturn,
  type DrawingToolItem,
  type DrawingCategoryItem,
  type DrawingOverlayInfo,
} from "./hooks/useDrawingTools";
export {
  useKlinechartsUISettings,
  type UseKlinechartsUISettingsReturn,
  type KlinechartsUISettingsState,
  type CandleTypeItem,
} from "./hooks/useKlinechartsUISettings";
export {
  useScreenshot,
  type UseScreenshotReturn,
} from "./hooks/useScreenshot";
export {
  useHotkeys,
  type UseHotkeysReturn,
  type HotkeyTemplate,
  type Hotkey,
  type HotkeyActionParams,
} from "./hooks/useHotkeys";
export {
  useChartAxes,
  type UseChartAxesReturn,
  type XAxisOverride,
  type YAxisOverride,
  type YAxisFilter,
  type YAxis,
} from "./hooks/useChartAxes";
export {
  useFullscreen,
  type UseFullscreenReturn,
} from "./hooks/useFullscreen";
export {
  useOrderLines,
  type UseOrderLinesReturn,
  type OrderLineOptions,
} from "./hooks/useOrderLines";
export {
  useUndoRedo,
  type UseUndoRedoReturn,
  type UndoRedoAction,
  type UndoRedoActionType,
} from "./hooks/useUndoRedo";
export {
  useLayoutManager,
  type UseLayoutManagerReturn,
  type LayoutExportOperationResult,
  type LayoutImportOperationResult,
  type LayoutEntry,
  type ChartLayoutState,
} from "./hooks/useLayoutManager";
export {
  useScriptEditor,
  compileScriptSource,
  parseScriptParams,
  sanitizeScriptFileBaseName,
  validateScriptImportFile,
  validateScriptResult,
  validateScriptSource,
  MAX_SCRIPT_FILE_BYTES,
  MAX_SCRIPT_SOURCE_CHARS,
  type CompiledScript,
  type ParsedScriptParams,
  type ScriptResultValidation,
  type ScriptSourceValidation,
  type UseScriptEditorReturn,
  type ScriptPlacement,
} from "./hooks/useScriptEditor";
export {
  useCrosshair,
  type UseCrosshairReturn,
  type CrosshairBarData,
} from "./hooks/useCrosshair";
export {
  useAlerts,
  applyAlertTrigger,
  claimAlertTrigger,
  evaluateAlert,
  formatAlertNotification,
  getAlertDefaultText,
  getAlertDefinitionDefaultText,
  getAlertEvaluationGranularity,
  getAlertFrequency,
  getAlertNotificationPermission,
  getAlertOverlayLines,
  getAlertPeriodDurationMs,
  getAlertStatus,
  getAlertTargetKind,
  getAlertTriggerPatch,
  isAlertBarComplete,
  isAlertChannelCondition,
  isAlertEnabled,
  isAlertExpired,
  isDuplicateAlertTrigger,
  isValidAlertChannel,
  isValidAlertComparison,
  isValidAlertCondition,
  isValidAlertEvaluationGranularity,
  isValidAlertExpiration,
  isValidAlertFrequency,
  isValidAlertTarget,
  renderAlertMessage,
  validateAlertSpec,
  MAX_ALERT_LOOKBACK_BARS,
  MAX_ALERT_PERCENT_THRESHOLD,
  MAX_ALERT_TARGET_TEXT_CHARS,
  MAX_ALERT_TRIGGER_HISTORY,
  MAX_ALERT_VOLUME_THRESHOLD,
  type AddAlertOptions,
  type AlertUpdate,
  type UseAlertsReturn,
  type Alert,
  type AlertChannel,
  type AlertCandleMetric,
  type AlertCandleSource,
  type AlertComparison,
  type AlertCondition,
  type AlertEvaluationBar,
  type AlertEvaluationGranularity,
  type AlertEvaluationInput,
  type AlertEvaluationPeriod,
  type AlertEvaluationResult,
  type AlertEvaluationSkip,
  type AlertFrequency,
  type AlertOverlayLineSpec,
  type AlertPlaceholderContext,
  type AlertNotificationPermission,
  type AlertStatus,
  type AlertTarget,
  type AlertTrigger,
  type AlertTriggerDirection,
  type AlertLineExtendData,
} from "./hooks/useAlerts";
export {
  useAlertNotifications,
  appendAlertNotification,
  createAlertNotificationEntry,
  isValidAlertNotificationEntry,
  MAX_ALERT_NOTIFICATION_HISTORY,
  type UseAlertNotificationsReturn,
  type AlertNotificationEntry,
  type AlertNotificationKind,
} from "./hooks/useAlertNotifications";
export {
  useDataExport,
  type UseDataExportReturn,
  type ExportFormat,
} from "./hooks/useDataExport";
export {
  useWatchlist,
  watchlistQuoteKey,
  type UseWatchlistReturn,
  type WatchlistItem,
} from "./hooks/useWatchlist";
export {
  useReplay,
  clampReplayIndex,
  replayBarsPerTick,
  replayTickIntervalMs,
  type UseReplayReturn,
  type ReplaySpeed,
} from "./hooks/useReplay";
export {
  useCompare,
  type UseCompareReturn,
  type CompareSymbol,
  type AddCompareSymbolOptions,
  type CompareIndicatorResult,
} from "./hooks/useCompare";
export {
  buildCompareSeriesResults,
  compareDisplayName,
  comparePercentChange,
  compareSeriesKey,
  findCompareAnchor,
  isSelfComparison,
  normalizeCompareSource,
  normalizeCompareTicker,
  parseCompareInput,
  parseCompareSeriesKey,
  projectCompareClose,
  type CompareAnchor,
  type CompareBarResult,
} from "./utils/compareSeries";
export {
  COMPARE_STATE_VERSION,
  MAX_COMPARE_SERIES,
  compareSeriesEntriesFromSymbols,
  compareSeriesSnapshotMatches,
  createCompareSeriesSnapshot,
  normalizeCompareSeriesEntries,
  normalizeCompareSeriesEntry,
  normalizeCompareSeriesSnapshot,
  type CompareSeriesEntry,
  type CompareSeriesSnapshot,
} from "./utils/compareState";
export {
  useMeasure,
  type UseMeasureReturn,
  type MeasureResult,
  type MeasurePoint,
} from "./hooks/useMeasure";
export {
  useAnnotations,
  type UseAnnotationsReturn,
  type Annotation,
} from "./hooks/useAnnotations";
// Data
export {
  DEFAULT_PERIODS,
  MAX_TERMINAL_PERIOD_SPAN,
  createTerminalPeriod,
  formatTerminalPeriodLabel,
  isValidTerminalPeriodShape,
  normalizeTerminalPeriod,
  parseTerminalPeriodLabel,
  type TerminalPeriod,
  TIMEZONES,
  MAIN_INDICATORS,
  SUB_INDICATORS,
  INDICATOR_PARAMS,
  DRAWING_CATEGORIES,
  CANDLE_TYPES,
  TIME_SERIES_CHART_TYPES,
  TIME_SERIES_CHART_TYPE_KEYS,
  CHART_TYPE_RENDERER_INDICATOR_NAME,
  isChartTypeRendererIndicator,
  isTimeSeriesChartTypeKey,
  nativeCandleTypeForChartType,
  usesCustomTimeSeriesRenderer,
  PRICE_AXIS_TYPES,
  YAXIS_POSITIONS,
  COMPARE_RULES,
  TOOLTIP_SHOW_RULES,
} from "./data";
export type {
  TimezoneOption,
  IndicatorParamConfig,
  IndicatorDefinition,
  DrawingTool,
  DrawingToolCategory,
  MagnetMode,
  CandleTypeOption,
  TimeSeriesChartTypeKey,
  PriceAxisType,
  YAxisPosition,
  CompareRule,
  TooltipShowRule,
} from "./data";

// Utils
export { createDataLoader } from "./utils/createDataLoader";
export type { ReplayDataLoaderContext } from "./utils/createDataLoader";
export {
  MAX_SYMBOL_PRICE_PRECISION,
  decimalPlacesFromTickSize,
  detectPricePrecision,
  preferVenuePricePrecision,
  readVenuePricePrecision,
  validPricePrecision,
} from "./utils/pricePrecision";
export type {
  VenuePricePrecisionDecision,
  VenuePricePrecisionSource,
} from "./utils/pricePrecision";
export {
  LAYOUT_EXPORT_KIND,
  LAYOUT_EXPORT_SCHEMA_VERSION,
  MAX_LAYOUT_FILE_BYTES,
  parseLayoutImport,
  sanitizeLayoutFileBaseName,
  serializeLayoutEntry,
  validateLayoutImportFile,
  type LayoutExportPayload,
  type LayoutExportSerializationResult,
  type LayoutImportParseResult,
  type PortableChartLayout,
} from "./utils/layoutTransfer";
export { default as TA } from "./utils/TA";

// Chart Component Wrapper
export { ChartCanvas, type ChartCanvasProps } from "./chart";

// Persistence (pluggable storage adapter)
export {
  createDefaultStorage,
  resolveStorage,
  DEFAULT_STORAGE_NAMESPACES,
  DEFAULT_STORAGE_KEY_PREFIX,
  type StorageAdapter,
  type StorageNamespace,
  type StorageOptions,
  type ResolvedStorage,
} from "./storage";

// Workspace & multi-chart sync (foundation: crosshair/scroll/zoom mirroring)
export {
  WorkspaceProvider,
  useWorkspace,
  useChartSync,
  workspaceReducer,
  DEFAULT_SYNC_CONFIG,
  type WorkspaceProviderProps,
  type UseChartSyncOptions,
  type ChartCell,
  type WorkspaceState,
  type WorkspaceAction,
  type WorkspaceContextValue,
  type SyncChannel,
  type SyncConfig,
} from "./workspace";

// Drawing-tool overlay templates
export * from "./overlays";

// Custom indicator templates
export * from "./indicators";
export { slidingMinMax } from "./indicators/window";

// Extensions (registration + optional overlays)
export {
  registerExtensions,
  overlays,
  indicators,
  orderLine,
  depthOverlay,
  alertLine,
} from "./extensions";
export type {
  OrderLineExtendData,
  OrderLineLineStyle,
  OrderLineMarkStyle,
  OrderLineLabelStyle,
  OrderLineFontStyle,
  OrderLinePadding,
  DepthOverlayExtendData,
  DepthOverlayRow,
} from "./extensions";
