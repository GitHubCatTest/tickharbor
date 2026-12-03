# Open-source use, obligations, and roadmap

TickHarbor is intended to be a transparent open-source trading-terminal implementation. This document explains what the project reuses, what downstream users need to preserve, and which legal or operational boundaries still belong to the user.

This document is project guidance, not legal advice.

## Reused open-source software

| Component | License | Role in TickHarbor |
| --- | --- | --- |
| [`klinechart-ui-core`](https://github.com/aztharion/klinechart-ui-core) | Apache-2.0 | Direct upstream source tree from which TickHarbor was seeded. The exact upstream commit is recorded in `NOTICE`. |
| [KLineChart](https://github.com/klinecharts/KLineChart) | Apache-2.0 | Candlestick and financial-canvas rendering engine. |
| [React](https://react.dev/) | MIT | UI runtime. |
| [Radix UI](https://www.radix-ui.com/) | MIT | Accessible primitive behaviors used by the component layer. |
| [Tailwind CSS](https://tailwindcss.com/) | MIT | Utility-first styling pipeline. |
| [shadcn/ui](https://github.com/shadcn/ui) | MIT | Vendored Tailwind CSS preset used by the component system. |
| [i18next](https://www.i18next.com/) | MIT | Translation runtime and language detection. |
| [Lucide](https://lucide.dev/) | ISC | General UI iconography. |
| Be Vietnam Pro and Poppins | SIL Open Font License 1.1 | Bundled font families; their `OFL.txt` files are distributed with the fonts. |

The dependency list evolves with `package.json`. Before redistribution, review the current dependency tree and its licenses rather than treating the table above as exhaustive.

## License and attribution obligations

TickHarbor is licensed under Apache-2.0. The repository includes:

- `LICENSE` — the Apache-2.0 license text;
- `NOTICE` — provenance and attribution notices, including the upstream `klinechart-ui-core` commit;
- font license files under `public/fonts/`.

When copying, modifying, or redistributing TickHarbor, downstream users should:

1. retain the Apache-2.0 license text;
2. retain applicable copyright, attribution, patent, trademark, and notice statements;
3. retain or accurately update `NOTICE` when the upstream provenance remains true;
4. mark modified files or otherwise provide prominent notice of modifications as required by Apache-2.0;
5. preserve bundled font license texts when redistributing those fonts;
6. review third-party dependency licenses in the actual package tree being distributed.

Attribution must not be removed merely because the product name changes. At the same time, upstream names must not be presented as an endorsement of TickHarbor or of a downstream fork.

## Proprietary boundary

TickHarbor is an independent open-source implementation. Contributors and downstream users must not copy proprietary TradingView application code, artwork, icons, brand assets, or private data into this repository or a derivative distribution.

General ideas such as candles, trend lines, Fibonacci measurements, and volume profiles are widely used across financial software, but implementation details and creative assets still need clean-room, licensed, or original sources. If a contribution's provenance cannot be explained, it should not be merged.

References to third-party products or exchanges are nominative only and do not imply affiliation or endorsement.

## Market-data terms caution

TickHarbor's exchange adapters use public REST and WebSocket endpoints operated by Binance, Bybit, OKX, Bitget, Kraken, and Hyperliquid, plus browser-accessible Yahoo Finance endpoints for delayed/best-effort traditional-market data. "Public endpoint" does not mean "unrestricted data license."

Before production or commercial use, users are responsible for checking:

- current API and market-data terms;
- redistribution and display restrictions;
- rate limits and fair-use rules;
- regional availability and blocking rules;
- trademark and attribution requirements;
- whether delayed, cached, or derived data has additional restrictions.

The synthetic data source is locally generated demo data. It must be identified as simulated and must not be represented as venue data.

## Data and execution boundaries

The standalone TickHarbor application:

- does not require exchange API keys;
- does not include a backend proxy;
- does not transmit orders to an exchange or broker;
- does not provide portfolio accounting, custody, payment, or execution services;
- stores terminal preferences in the browser unless an integrator supplies another storage adapter.

A fork that adds authenticated data or order execution takes on additional legal, security, privacy, and operational obligations. Those features should be designed explicitly rather than added as hidden side effects of charting code.

## Contribution expectations for open-source hygiene

Contributors should:

- use original, permissively licensed, or properly attributed material;
- include license texts for bundled assets when required;
- avoid committing credentials, personal machine paths, private URLs, tokens, or customer data;
- avoid copying proprietary visual assets or code even when they are publicly accessible;
- document exchange-specific assumptions in adapters;
- keep generated data clearly labeled as synthetic.

See [CONTRIBUTING.md](../CONTRIBUTING.md) for workflow guidance.

## Evaluated reuse opportunities

A 2026-12-02 survey of open-source trading infrastructure found no permissively licensed full terminal that should replace TickHarbor's current KLineChart/React foundation. The most relevant future reuse candidates are:

- [CCXT](https://github.com/ccxt/ccxt) (MIT) for optional server-side exchange connectivity, never for embedding private credentials in the browser;
- [trading-signals](https://github.com/bennycode/trading-signals) (MIT) for streaming indicator calculations if the current built-in indicator layer needs expansion;
- [dockview](https://github.com/dockview/dockview) (MIT) or [FlexLayout](https://github.com/caplin/FlexLayout) (MIT) if the workspace evolves into user-rearranged docking;
- [FerroChart](https://github.com/0x0077/ferrochart) (Apache-2.0) only as an experimental order-flow rendering reference because the project is very young;
- [QuantConnect LEAN](https://github.com/QuantConnect/Lean) (Apache-2.0) or [Hummingbot](https://github.com/hummingbot/hummingbot) (Apache-2.0) as optional separate backend services for sophisticated backtesting or execution workflows.

Copyleft terminals such as `tradoor` and `Flowsurface` may be useful UX references, but their AGPL/GPL code should not be copied or vendored into TickHarbor's Apache-2.0 codebase.

## Roadmap

The roadmap is directional rather than a commitment or release schedule.

### Near term

- Harden exchange adapters against venue payload changes, disconnects, and rate limits.
- Expand automated coverage for registry routing, precision, volume profile, persistence, and drawing serialization.
- Improve accessibility, keyboard behavior, responsive layout, and localization completeness.
- Finish coherent TickHarbor branding and remove inherited legacy names from implementation internals where it is safe.

### Medium term

- Clarify source-embedding and packaging guidance for downstream React applications.
- Continue improving multi-chart workspace composition, docking ergonomics, and documentation.
- Add more transparent data-quality and connection-status indicators.
- Improve offline/demo behavior without confusing synthetic data for real venue data.
- Document adapter conformance expectations and test fixtures.

### Longer term

- Optional examples for integrating controlled backends or execution systems, with explicit security and market-data boundaries.
- Broader exchange-source coverage where public terms and technical access permit it.
- Collaboration-friendly persistence, docking ergonomics, and optional backend integrations with explicit security boundaries.
- Performance profiling and reduced bundle size for embeddable use cases.

Roadmap items should be discussed in public issues before large implementation work begins.
