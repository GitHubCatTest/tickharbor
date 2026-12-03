# Bar replay

TradingView-style bar-by-bar historical playback.

## Architecture

- `src/core/headless/hooks/useReplay.ts` — the replay state machine. Control
  state (`isReplaying`, `isPaused`, `speed`, `barIndex`, `totalBars`) lives in
  the provider store; the playback interval, saved data buffer, and window
  index are provider-owned refs, so every mounted `useReplay()` instance
  (toolbar, bottom controls, status bar, esc cascade) drives the same session.
- `src/core/headless/utils/createDataLoader.ts` — the replay-aware DataLoader.
  While a session is active it serves the saved buffer truncated to
  `[0, index)` instead of the live datafeed, for every request type, so no
  forward/backward pagination can leak live bars into a replayed chart.
  `subscribeBar` is a no-op during replay (no realtime ticks); teardown is
  always forwarded so live subscriptions never leak into the session either.
- `src/features/chart/components/ReplayControls.tsx` — the bottom playback
  bar: active-state badge, play/pause, step, position slider, current bar
  timestamp (UTC), speed selector, labeled exit.
- `src/features/chart/components/replay-keybinds.ts` — pure keypress → action
  mapping (Space, arrows, Shift+arrows for 10-bar jumps, Home/End), unit-tested
  in `replay-keybinds.test.ts`.

## Live-data integrity guarantees

- Starting a session snapshots `chart.getDataList()` once; restarting is
  blocked while a session is mid-playback so the unplayed tail cannot be
  overwritten by a truncated copy.
- Changing symbol or timeframe stops the session before the datafeed reloads,
  so two symbols' bars never mix.
- Exiting flips the replay intercept off *synchronously* before `resetData()`,
  so the reload goes to the live datafeed and the chart returns to live data.
- An in-flight live request that settles after replay start is discarded via
  the loader generation counter.

## Paper trading during replay — deliberately unsupported

Manual replay trading (placing paper orders against replayed bars) is **not**
implemented, by design:

1. The paper account (`usePaperTradingAccount`) is shared and
   localStorage-persistent. Fills booked against historical bars with
   wall-clock timestamps would permanently corrupt a live-context trading
   record.
2. Replay navigation is non-monotonic — step back, seek, restart — while the
   paper engine's candle processing explicitly rejects out-of-order input.
   An honest integration needs a *separate, non-persistent* replay account
   whose timeline can rewind with the chart, plus UI to manage it. That is a
   trading-panel redesign and out of scope for the replay feature.

To keep the exclusion honest rather than accidental, replay sessions are
hard-blocked from touching the engine (`ChartBuySell.tsx`):

- the 700 ms live-price poll is **not** forwarded to
  `adapter.processMarketPrice` while `state.replay.isReplaying` (during replay
  `useLivePrice` reads the replayed prefix, i.e. a past price);
- Buy/Sell order placement is disabled while a session is active.

The previously unguarded code path did feed replayed prices into the engine
at wall-clock time — fills could trigger at wrong-time prices. Resting orders
simply do not fill during a session now; they resume evaluating live prices
when the session ends. The standalone Paper Trading panel receives its
mark price as a prop from its host dock; the terminal bottom dock applies the
same rule and does not pass replayed prices as live marks.

## Keyboard workflow

- `R` toggles replay (also in the command palette); `Esc` exits a session as
  one step of the esc cascade.
- While active: `Space` play/pause, `←`/`→` one bar, `Shift+←/→` ten bars,
  `Home`/`End` jump to start/end. All seeks pause playback.
- The full inventory is centralized in
  `src/features/chart/components/keyboard-shortcut-map.ts`, rendered by the
  `?` shortcuts dialog and audited for conflicts in
  `keyboard-shortcuts.test.ts`. Single-key shortcuts are suppressed while
  typing in inputs and while menus/dialogs are open.
