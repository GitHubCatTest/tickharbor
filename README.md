# TickHarbor

> A free and open-source multi-market charting terminal for the browser.

TickHarbor combines a canvas-based candlestick chart, drawing tools, technical indicators, watchlists, order-book panels, and public crypto market-data feeds in a React/TypeScript application. It is built transparently from open-source components and is available under the Apache-2.0 license.

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![KLineChart](https://img.shields.io/badge/KLineChart-v10-f97316)](https://klinecharts.com/)

![TickHarbor terminal preview](assets/preview.jpg)

## Mission

TickHarbor exists to make serious charting and market-analysis workflows inspectable, modifiable, and reusable. Instead of a black-box widget, the repository keeps the terminal UI, state management, drawing logic, datafeed adapters, and persistence boundaries in open TypeScript that developers can audit and extend.

The project is independent community software. It is not affiliated with, endorsed by, or sponsored by any exchange or proprietary charting vendor.

## Feature matrix

| Capability | Status | Notes |
| --- | --- | --- |
| Candlestick charting | Implemented | Powered by the open-source [KLineChart](https://github.com/klinecharts/KLineChart) canvas engine. Standard intervals can be combined with user-defined fixed-width minute/hour/day intervals and exact calendar multi-week, multi-month, and multi-year intervals. |
| Public market data | Implemented | Browser-native REST and WebSocket adapters for Binance, Bybit, OKX, Bitget, Kraken, and Hyperliquid, plus a zero-config Yahoo Finance delayed/best-effort adapter for traditional-market discovery and charting. Yahoo symbols now receive direct browser websocket price ticks when available, and a compact static metadata universe covers 12,700+ US stocks and ETFs for offline symbol browsing/search. No API key is required for public market data. |
| Synthetic demo data | Implemented | Locally generated `SIM:` symbols for offline demonstration and development. Synthetic data is not exchange data. |
| Drawing tools | Implemented | Twenty-six registered drawing overlays, including lines, channels, geometric shapes, Fibonacci tools, waves, measure, brush, and long/short position tools. |
| Technical indicators | Implemented | A catalog of 78 user-facing moving-average, trend, momentum, volatility, volume, channel, regression, and statistics indicators, including independently implemented expansion indicators and volume-profile variants. Formula variants and approximation choices are documented in code and tests. |
| Volume profile | Implemented | Visible-range and fixed-range volume-profile calculations with point-of-control and value-area logic. |
| Advanced chart types | Implemented | Renko, Line Break, Kagi approximation, and Point & Figure approximation are generated client-side from closing prices with configurable reversal/box settings. They disclose close-only and limited-backfill semantics rather than claiming proprietary rendering parity. |
| Bar-close countdown | Implemented | The status bar exposes an accessible countdown for time-based charts and hides it for non-time-based chart types. |
| Market screener | Implemented | A dock panel provides sortable table and heatmap views across crypto venues and expanded Yahoo Finance traditional-market rows, computed range/turnover/volatility columns, advanced numeric/text/source/asset-class filters, named filter presets, serialized filter-state sharing, persisted columns, keyboard multi-select, CSV export, watchlist actions, and clearly marked simulated rows if every live venue is unavailable. |
| Watchlists | Implemented | Multiple named source-aware watchlists with notes, flag colors, reordering, duplicate prevention, validated import/export, legacy migration, screener integration, and source-routed realtime quotes where venue streams are available. The compact realtime percent is the move of the currently forming subscribed bar, not a rolling 24h venue ticker statistic. |
| Symbol info and order book | Implemented | Right-side market panels use the active symbol's data source where supported. |
| Order-flow analysis | Implemented | Order-book ladder, depth chart, microprice/imbalance metrics, and a live or clearly-labelled simulated trade tape. |
| Liquidation monitor | Implemented in beta | Expandable workstation panel for Binance USDⓈ-M public liquidation-order snapshots, aggregation windows, heatmap, tape, and explicit synthetic demo mode. |
| Paper trading | Implemented in beta | Local persistent paper account with market/limit plus stop, stop-limit, take-profit, trailing-stop, reduce-only, post-only-validation, OCO, and parent/child bracket behavior; includes conservative candle replay validation, fees/slippage, positions, orders, trades, and account summary. It is a local approximation, not exchange execution. |
| Backtesting | Implemented in beta | Bottom-dock example strategies run against loaded chart candles with next-open execution, cash/fees/slippage/sizing/shorting controls, equity curve, drawdown, metrics, trade list, deterministic parameter sweeps, cancellation/progress, ranking, and overfitting warnings. |
| Object tree | Implemented | Right-dock drawing inventory with grouping, focus, visibility, lock, rename, delete, keyboard navigation, and undo-aware batch clearing. |
| Alerts | Implemented | Browser-local alert center supports price, indicator-value, candle-move, volume, and channel conditions; crossing/directional comparisons; validation; history; import/export; sound and browser-notification tests. Alerts are evaluated only while the tab is open. |
| Annotations, layouts, presets, and settings | Implemented | Headless state hooks and browser persistence are included; layouts and drawing/indicator presets can be exported/imported through validated portable JSON, and interface density is configurable. |
| Multi-chart workspace | Implemented | The standalone app supports 1×1 through 4×4 layouts with up to sixteen synchronized or independent charts, persisted per-cell symbols/timeframes, resizable grid separators, keyboard navigation, per-cell maximize/restore, and optional crosshair/range/zoom/symbol/interval synchronization. |
| Localization | Implemented | English, Vietnamese, and Simplified Chinese translation resources are included. |
| Live trading or broker execution | Not included | Buy/sell controls create visual order lines and a local journal-draft dialog only. TickHarbor does not transmit orders to a broker or exchange. |
| Accounts, authentication, backend sync, server alerts, webhooks, and broker execution | Not included in the standalone app | The application is client-side and uses public market-data endpoints. Features requiring a backend service, licensed data entitlements, user accounts, server-side evaluation, or real order routing remain outside the repository. |

## Quickstart

### Requirements

- A current Node.js LTS release
- pnpm

### Run the terminal

```bash
git clone https://github.com/GitHubCatTest/tickharbor.git
cd tickharbor
pnpm install
pnpm dev
```

Open the local URL printed by Vite, normally `http://localhost:5173`.

### Verify and build

```bash
pnpm typecheck
pnpm test
pnpm build
```

`pnpm build` writes the static production application to `dist/`.

## Using the code in another application

The terminal implementation is exported from `src/index.ts`, centered on the `TradingTerminal` React component and the `DatafeedRegistry` extension point. The repository is currently published as source for the standalone application rather than as a versioned npm package, so downstream users should expect to vendor or fork the code and follow its TypeScript/React build requirements.

The main integration boundaries are:

- `TradingTerminal` for the complete terminal UI;
- `DataSource` and `DatafeedRegistry` for additional public or private market-data adapters;
- `KlinechartsUIProvider` and headless hooks for custom terminal compositions;
- the storage-adapter interfaces for application-controlled persistence.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the concrete data flow, extension points, and security boundaries.

## Market-data notice

TickHarbor requests public crypto market data directly from exchange-operated REST and WebSocket endpoints. Yahoo Finance rows are fetched through browser-compatible no-key pass-through endpoints because Yahoo does not emit cross-origin browser headers. Those endpoints may be rate-limited, unavailable, region-restricted, delayed, or changed by their operators. Public availability does not grant a right to redistribute the data or use exchange trademarks.

Before commercial, production, or redistributive use, review and comply with each venue's current market-data terms, API terms, rate limits, and trademark rules. Synthetic `SIM:` symbols are generated locally and must not be presented as real market data.

Market data and visual analysis tools are provided for software-development and informational purposes only. TickHarbor is not financial, investment, legal, or tax advice.

## Architecture at a glance

```mermaid
flowchart LR
    subgraph Sources[Market-data sources]
        REST[Public REST history]
        WS[Public WebSocket streams]
        SIM[Local synthetic generator]
    end

    subgraph Terminal[TickHarbor browser app]
        DF[DatafeedRegistry]
        HP[Headless provider and hooks]
        KC[KLineChart React bridge]
        UI[React terminal UI]
        STORE[Persistence adapters]
    end

    REST --> DF
    WS --> DF
    SIM --> DF
    DF --> HP --> KC --> UI
    HP <--> STORE
```

The browser is the runtime boundary: there is no TickHarbor backend proxy and no embedded exchange credential. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

## Project layout

```text
src/
├── components/ui/          # Accessible UI primitives
├── core/
│   ├── headless/           # Terminal state, hooks, overlays, indicators, workspace, storage
│   └── klinechart/         # React bridge around the KLineChart canvas engine
├── features/chart/
│   ├── components/         # Terminal panels, dialogs, toolbar, chart view
│   ├── datafeed/           # Exchange and synthetic chart-data adapters
│   ├── hooks/              # Chart-shell hooks
│   ├── lib/                # Overlay and volume-profile implementations
│   └── utils/              # URL, locale, formatting, and persistence helpers
├── features/screener/      # Market screener snapshots, table, and heatmap
├── features/orderflow/       # Depth, ladder, imbalance, and trade-tape models/components
├── features/liquidations/    # Public liquidation feed aggregation and monitor panel
├── features/trading/         # Paper-trading engine and account/position/order tables
├── features/backtesting/     # Candle backtests, strategy configuration, and parameter sweeps
├── features/alerts/          # Browser-local alert center, evaluation, history, and transfer format
├── features/presets/         # Drawing-style and indicator parameter/style presets
├── features/watchlist/       # Multi-list watchlist state, rows, and quote reconciliation
├── features/workspace/       # Multi-chart workspace shell and layout state
├── features/terminal-panels/ # Reusable bottom workstation dock
├── hooks/                  # Shared application hooks
├── i18n/                   # i18next configuration
└── styles/                 # Global styles
```

## Open-source provenance

TickHarbor was seeded from the Apache-2.0 [`klinechart-ui-core`](https://github.com/aztharion/klinechart-ui-core) project at upstream commit `189261ed52ba1798907aad2bdba93bf4d4dbf26c`, and it uses the Apache-2.0 KLineChart canvas library. Required notices are retained in [NOTICE](NOTICE), and the license text is in [LICENSE](LICENSE).

TickHarbor does not copy or redistribute proprietary TradingView application code, artwork, icons, brand assets, or private market data. Exchange and vendor names are used only to identify third-party services or compatibility context; those names and marks belong to their respective owners.

More detail about reused software, license obligations, market-data caution, and project direction is in [docs/OPEN_SOURCE.md](docs/OPEN_SOURCE.md).

## Contributing and security

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Security reports should follow [SECURITY.md](SECURITY.md) rather than being filed as public issues.

## License

TickHarbor is distributed under the [Apache License, Version 2.0](LICENSE). Unless required by applicable law or agreed to in writing, the software is distributed on an "AS IS" basis, without warranties or conditions of any kind.
