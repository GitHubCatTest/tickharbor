# TickHarbor architecture

This document describes the current architecture as implemented in the repository. It is intended for contributors and downstream integrators who need to understand where responsibilities and trust boundaries live.

## Design goals

- **Client-side operation:** run as a static browser application without a TickHarbor backend.
- **Inspectable market-data flow:** keep exchange adapters explicit, replaceable, and separate from rendering.
- **Composable terminal state:** expose headless provider state and hooks independently from the full terminal shell.
- **Canvas performance with React ergonomics:** use KLineChart for rendering while exposing React components and hooks around it.
- **Open extension boundaries:** allow additional data sources, overlays, indicators, storage adapters, and panel compositions without hiding logic in a proprietary service.

## High-level runtime

```mermaid
flowchart TD
    subgraph External[External services]
        BIN[Binance public REST/WebSocket]
        BYB[Bybit public REST/WebSocket]
        OKX[OKX public REST/WebSocket]
        BGT[Bitget public REST/WebSocket]
    end

    subgraph Browser[Browser runtime]
        subgraph DataLayer[src/features/chart/datafeed]
            DS[DataSource adapters]
            REG[DatafeedRegistry]
            SYN[SyntheticDataSource]
        end

        subgraph Core[src/core]
            HP[KlinechartsUIProvider\nheadless state and hooks]
            OV[Overlay and indicator templates]
            WSYNC[Workspace synchronization]
            ST[Storage adapter interfaces]
            RC[React KLineChart bridge]
        end

        subgraph Feature[src/features/chart]
            TT[TradingTerminal composition]
            CV[ChartView]
            PANELS[Watchlist / screener / order book / symbol info]
            SCR[Screener dock panel]
            DLG[Settings / indicators / layouts / alerts]
            URL[URL and local persistence helpers]
        end

        subgraph Screener[src/features/screener]
            SNAP[Public 24h ticker snapshots]
            VIEW[Table and heatmap views]
        end

        subgraph UI[src/components/ui]
            PRIM[Radix-based primitives]
        end
    end

    BIN --> DS
    BYB --> DS
    OKX --> DS
    BGT --> DS
    SYN --> REG
    DS --> REG --> HP
    HP --> OV
    HP --> WSYNC
    HP <--> ST
    HP --> TT
    TT --> CV --> RC
    TT --> PANELS
    TT --> SCR
    BIN --> SNAP
    BYB --> SNAP
    OKX --> SNAP
    BGT --> SNAP
    SNAP --> SCR --> VIEW
    TT --> DLG
    TT <--> URL
    PANELS --> PRIM
    DLG --> PRIM
```

## Layers

### 1. Market-data adapters

`src/features/chart/datafeed` defines the `DataSource` interface and concrete adapters for Binance, Bybit, OKX, Bitget, Kraken, Hyperliquid, Yahoo Finance delayed/best-effort data (REST history plus a shared browser websocket for live ticks where Yahoo provides them), lazily loaded static US stock/ETF symbol metadata, and synthetic data.

A source is responsible for:

- symbol discovery and filtering;
- historical candle retrieval;
- candle subscription and unsubscription;
- optional order-book depth subscription.

`DatafeedRegistry` aggregates sources behind the datafeed interface consumed by the headless provider. It tags search results with the owning source id and routes history or subscription calls back to that source. Search can span all sources or be scoped to one source.

The synthetic source generates random-walk data locally. It is useful for offline development and demonstrations, but it is not a real market feed and is not a guarantee of automatic failover if an exchange endpoint fails.

### 2. Headless terminal core

`src/core/headless` contains the reusable state and behavior layer:

- `provider/` — central reducer state, actions, feature state, layout serialization, undo/redo, and shared state;
- `hooks/` — chart behaviors such as drawing tools, indicators, alerts, annotations, order lines, replay, screenshots, crosshair, timezone, and layouts;
- `overlays/` and `indicators/` — templates registered with KLineChart;
- `storage/` — synchronous storage-adapter contracts for persistence;
- `workspace/` — multi-chart cell state and synchronization primitives used by the standalone workspace shell.

This layer intentionally does not own the visual shell. Consumers can use the provider and hooks to compose a different terminal layout while reusing chart behavior.

### 3. React canvas bridge

`src/core/klinechart` adapts the KLineChart canvas API to React. It exposes the chart instance through context plus declarative indicator, overlay, widget, and event hooks. Imperative canvas operations remain available when a feature needs them, but React ownership and cleanup are centralized in the bridge.

### 4. Terminal feature shell

`src/features/chart` is the complete terminal composition:

- `components/TradingTerminal.tsx` wires the provider, default datafeed, initial state, and major panels;
- `components/ChartView.tsx` renders the canvas and coordinates chart interactions;
- toolbar, drawing sidebar, right dock, status bar, dialogs, and command palette provide the user-facing workstation;
- the right dock can compose the separate market-screener feature beside watchlist, symbol-info, and order-book panels;
- `hooks/` and `utils/` connect browser concerns such as URL state, document title, local persistence, language, and theme.

`src/features/screener` is deliberately separate from the chart datafeed. It periodically polls public 24-hour ticker endpoints for broad market snapshots, isolates venue failures, and uses clearly marked generated rows only when every live venue is unavailable. `ScreenerPanel` exposes a symbol-selection callback seam for embedders; inside TickHarbor its default path routes a selected row through the terminal provider's symbol-selection flow.

### 5. Workstation extensions

Additional feature folders compose around the same chart/provider boundary rather than owning the canvas engine:

- `features/orderflow/` normalizes depth and trade prints into ladder, depth-curve, imbalance, and tape views;
- `features/liquidations/` ingests public or explicitly synthetic liquidation snapshots and aggregates tape/table/heatmap views;
- `features/trading/` contains the local persistent paper-trading account engine, advanced-order validation/accounting logic, and workstation tables;
- `features/backtesting/` contains next-open candle backtesting, example strategies, metrics, equity-curve reporting, trade inspection, and bounded deterministic parameter sweeps;
- `features/alerts/` contains browser-local alert evaluation, channel overlays, history, and validated alert transfer logic;
- `features/presets/` contains validated drawing-style and indicator parameter/style preset state and transfer logic;
- `features/watchlist/` contains multi-list watchlist state, row rendering, and provider quote-subscription reconciliation;
- `features/terminal-panels/` provides the reusable bottom workstation dock that hosts order-flow, liquidation, paper-trading, and backtesting panels;
- `features/workspace/` provides the multi-chart shell, expanded layout switching, grid resizing, cell maximize/restore, and chart synchronization bridge used by the standalone app.

These modules are intentionally local-first. They do not introduce a backend account system, exchange credentials, order routing, or a market-data redistribution service.

The standalone app in `src/App.tsx` mounts `TradingTerminal` for the single-chart layout and `WorkspaceShell` for multi-chart layouts.

### 6. UI primitives and styling

`src/components/ui` contains reusable accessible primitives built on Radix-style APIs. Terminal-specific visual tokens and canvas-adjacent layout rules live in `src/features/chart/chart.css`; global application styles live in `src/styles/index.css`.

## Data flow

### Historical candles

1. The terminal selects a symbol and period.
2. The headless provider asks its configured datafeed for historical candles.
3. `DatafeedRegistry` resolves the symbol's `source` and delegates the request to that source.
4. The source normalizes exchange rows into KLineChart-compatible candles.
5. The provider supplies normalized data to the React KLineChart bridge.

Bars are expected in ascending timestamp order. Source adapters are responsible for venue-specific pagination, precision, and interval mapping.

### Live candles

1. The provider subscribes through the registry for the active symbol/period.
2. The registry routes the subscription to the owning source.
3. The source opens or reuses a public WebSocket stream, normalizes updates, and invokes the callback.
4. The chart bridge applies updates to the canvas.
5. Unsubscription is routed back through the same source when the symbol, period, or chart lifecycle changes.

### Order-book depth

Depth is optional in the `DataSource` contract. The order-book panel checks support through the registry and shows a placeholder when a source cannot provide depth. The included exchange adapters implement depth subscriptions, and the synthetic source generates local demo depth.

### Persistence

Two persistence styles exist:

1. **Terminal-shell preferences** in `src/features/chart/hooks/use-persistent-state.ts` use browser `localStorage` under the `tickharbor:chart:` prefix. Reads also recognize the older `klinechart:chart:` and `jtrader:chart:` prefixes so existing local preferences can migrate without losing user state.
2. **Headless provider persistence** uses the storage-adapter contract in `src/core/headless/storage`. Embedders can choose namespaces and key prefixes and can bridge storage to another synchronous cache or application backend.

Persistence is best-effort. Private browsing, quota exhaustion, or disabled storage must not prevent the chart from rendering.

## Extension points

### Add a market-data source

Implement `DataSource` from `src/features/chart/datafeed/types.ts`, then include it in a `DatafeedRegistry` instance. A source must normalize symbol metadata, historical candles, live subscriptions, and precision rules. Private or authenticated market data should be integrated only after reviewing the provider's terms and should never require committing credentials to the repository.

### Add an overlay or indicator

Overlay templates live in `src/core/headless/overlays`; custom indicators live in `src/core/headless/indicators`. Registration is centralized in `src/core/headless/extensions/index.ts`. Terminal-specific overlays such as position and fixed-range volume-profile tools live under `src/features/chart/lib`.

### Compose a custom terminal

Use `KlinechartsUIProvider`, headless hooks, and the React KLineChart bridge directly when the full `TradingTerminal` shell is not appropriate. `WorkspaceProvider` and `useChartSync` provide primitives for multi-chart cells and crosshair/scroll/zoom/symbol/period mirroring. The standalone shell supports one-to-six-cell rectangular layouts, normalized resizable row/column ratios, focus navigation, and temporary per-cell maximize state. It persists validated per-cell symbol/timeframe snapshots locally and mirrors the focused cell back into the single-chart state when switching layouts.

## Security and trust boundaries

- The standalone app has no TickHarbor backend and no embedded API credential.
- Public exchange responses are untrusted input and must be validated and normalized before rendering or persistence.
- The terminal does not execute live orders. Paper order lines and positions are local simulation artifacts; journal drafts remain local UI artifacts unless an integrator explicitly connects them to an execution system.
- Integrators who add execution or private data access are responsible for credential handling, user consent, exchange terms, and a backend security design.
- Browser storage is not confidential storage. Do not persist private keys, exchange secrets, access tokens, or sensitive trading credentials through the chart persistence helpers.

## Verification

Useful verification commands are:

```bash
pnpm typecheck
pnpm test
pnpm build
```

A change to datafeed behavior should also be checked against live public endpoints when possible, because venue payloads and rate limits can differ from unit-test fixtures.
