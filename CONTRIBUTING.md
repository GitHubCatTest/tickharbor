# Contributing to TickHarbor

Thank you for helping improve TickHarbor. Contributions of bug reports, documentation, tests, translations, design improvements, and code are welcome.

## Before you start

- Search existing issues and pull requests to avoid duplicate work.
- Open an issue or discussion before large architectural changes, new dependencies, new exchange adapters, or changes that affect embedding APIs.
- Keep changes focused. Unrelated cleanup makes review harder.
- Do not copy proprietary application code, icons, artwork, brand assets, or private data into the repository.
- Do not commit tokens, API keys, account credentials, private URLs, personal machine paths, or customer/trading data.

By contributing, you agree that your contribution is provided under the repository's Apache-2.0 license.

## Development setup

Use a current Node.js LTS release and pnpm.

```bash
git clone https://github.com/GitHubCatTest/tickharbor.git
cd tickharbor
pnpm install
pnpm dev
```

The Vite output prints the local development URL, normally `http://localhost:5173`.

## Verification

Before opening a pull request, run the checks relevant to your change:

```bash
pnpm typecheck
pnpm test
pnpm build
```

When changing market-data behavior, also manually verify the affected adapter against its public REST/WebSocket endpoint where possible. Venue payloads, precision rules, intervals, rate limits, and socket behavior can differ from fixtures.

## Code guidelines

- Follow the existing TypeScript, React, and formatting style in neighboring files.
- Prefer existing hooks, primitives, and utility abstractions before adding new ones.
- Keep exchange-specific normalization inside `src/features/chart/datafeed` rather than leaking venue payload shapes into UI components.
- Keep reusable chart behavior in the headless/core layers and shell-specific behavior in `src/features/chart`.
- Handle unavailable browser storage, network failures, malformed market data, and missing optional depth feeds without breaking the chart.
- Do not persist secrets or confidential user data in browser storage.
- Add or update tests when changing routing, parsing, precision, calculations, serialization, or other deterministic logic.
- Update translations for user-visible strings when practical, or clearly mark follow-up translation needs in the pull request.

## Documentation and naming

- Keep README and docs factual; avoid claiming features, integrations, performance, or deployment guarantees that are not implemented.
- Preserve upstream attribution in `NOTICE` and license files.
- Use `TickHarbor` for product-facing names. Legacy names may remain only where needed for compatibility or historical provenance.
- Clearly label generated market data as synthetic.
- Do not use third-party trademarks in a way that implies affiliation or endorsement.

## Pull requests

A good pull request includes:

1. a concise description of the problem and approach;
2. a list of user-visible or API-visible changes;
3. verification steps actually run;
4. screenshots or recordings for UI changes when useful;
5. notes about market-data terms, licensing, persistence compatibility, or migration risk when relevant.

Keep pull requests reviewable. If a change depends on another pull request, say so explicitly.

## Security reports

Do not open public issues containing vulnerability details. Follow [SECURITY.md](SECURITY.md).
