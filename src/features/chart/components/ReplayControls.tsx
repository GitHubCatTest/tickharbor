import { useEffect } from "react";
import { useReplay } from "@/core/headless";
import type { ReplaySpeed } from "@/core/headless";
import { Play, Pause, SkipBack, SkipForward, X, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";
import { shouldSuppressTerminalShortcut } from "@/core/headless/utils/keyboard";
import { useWorkspaceKeyboardTarget } from "@/features/workspace/workspace-keyboard-routing";
import {
  isReplayKeypress,
  resolveReplayKeypress,
} from "./replay-keybinds";

const SPEEDS: ReplaySpeed[] = [1, 2, 5, 10];

/** True when a keystroke already belongs to the focused control. */
function inInteractiveElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    el.isContentEditable
  );
}

function formatReplayBarTime(timestamp: number): string {
  // UTC is deliberate: bar timestamps are exchange time, and mixing in the
  // viewer's local zone would mislabel the replayed session.
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  );
}

/**
 * Bottom playback bar, visible only while a replay session is active. The bar
 * doubles as the replay active-state indicator: a permanent "Replay" badge,
 * the timestamp of the newest revealed bar, and a labeled exit button make it
 * unambiguous that the chart is showing history rather than live data.
 */
export interface ReplayControlsProps {
  /** Workspace cell whose replay session these controls belong to. Omit standalone. */
  workspaceCellId?: string;
}

export function ReplayControls({ workspaceCellId }: ReplayControlsProps = {}) {
  const { t } = useChartT();
  const { isWorkspaceCell, isKeyboardTarget } = useWorkspaceKeyboardTarget(workspaceCellId);
  const {
    isReplaying,
    isPaused,
    speed,
    barIndex,
    totalBars,
    currentBarTimestamp,
    stopReplay,
    togglePause,
    stepForward,
    stepBackward,
    seekTo,
    setSpeed,
  } = useReplay();

  const tt = (key: string, fallback: string) => t(key, { defaultValue: fallback });

  // Replay-wide keyboard control. Native control behavior wins whenever focus
  // is on a button/input (so Space never toggles twice); these shortcuts cover
  // the common case where the chart/body has focus during playback. The
  // listener runs in the capture phase because plain arrows also navigate
  // workspace cells: an ACTIVE replay session owns those keys and stops them
  // before cell navigation, while inactive sessions leave navigation intact.
  useEffect(() => {
    if (!isReplaying) return;
    const handler = (e: KeyboardEvent) => {
      if (!isKeyboardTarget) return;
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        inInteractiveElement(e.target) ||
        // Workspace replay must never drive a chart behind a menu/dialog.
        // Standalone replay keeps its prior control-focused suppression rules.
        (isWorkspaceCell && shouldSuppressTerminalShortcut(e))
      ) {
        return;
      }
      if (!isReplayKeypress(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      const action = resolveReplayKeypress(e.key, {
        barIndex,
        totalBars,
        shiftKey: e.shiftKey,
      });
      if (!action) return;
      if (action.type === "togglePause") {
        togglePause();
      } else {
        seekTo(action.index);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [isReplaying, isKeyboardTarget, isWorkspaceCell, barIndex, totalBars, seekTo, togglePause]);

  if (!isReplaying) return null;

  const playPauseLabel = isPaused
    ? tt("rp.play", "Play")
    : tt("rp.pause", "Pause");

  return (
    <div
      className="flex h-10 shrink-0 items-center gap-2 border-t border-primary/40 bg-card px-3"
      role="group"
      aria-label={tt("rp.controls", "Replay controls")}
    >
      <span
        className="flex shrink-0 select-none items-center gap-1 rounded-sm bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary"
        aria-label={tt("rp.activeHint", "Replay mode is active — the chart shows historical data")}
      >
        <History className="size-3" aria-hidden />
        {tt("rp.badge", "Replay")}
      </span>

      <Button
        variant="ghost"
        size="icon-sm"
        onClick={stepBackward}
        disabled={!isPaused || barIndex <= 0}
        aria-label={t("rp.back")}
        aria-keyshortcuts="ArrowLeft"
      >
        <SkipBack className="size-4" />
      </Button>
      <Button
        variant="secondary"
        size="icon-sm"
        onClick={togglePause}
        aria-label={playPauseLabel}
        aria-keyshortcuts="Space"
      >
        {isPaused ? <Play className="size-4" /> : <Pause className="size-4" />}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={stepForward}
        disabled={!isPaused || barIndex >= totalBars}
        aria-label={t("rp.forward")}
        aria-keyshortcuts="ArrowRight"
      >
        <SkipForward className="size-4" />
      </Button>

      <input
        type="range"
        min={0}
        max={Math.max(0, totalBars)}
        value={Math.max(0, Math.min(totalBars, barIndex))}
        onChange={(e) => seekTo(Number(e.target.value))}
        aria-label={tt("rp.position", "Replay position")}
        aria-valuetext={tt("rp.positionValue", "{{current}} of {{total}} bars")
          .replace("{{current}}", String(barIndex))
          .replace("{{total}}", String(totalBars))}
        className="h-1 flex-1 cursor-pointer accent-primary"
      />

      {currentBarTimestamp != null && (
        <span
          className="hidden shrink-0 font-mono text-xs tabular-nums text-muted-foreground md:inline"
          aria-label={tt("rp.currentBar", "Current replayed bar")}
        >
          {formatReplayBarTime(currentBarTimestamp)}
        </span>
      )}

      <span className="w-24 shrink-0 text-end font-mono text-xs tabular-nums text-muted-foreground">
        {barIndex} / {totalBars}
      </span>

      <div className="flex items-center gap-0.5" role="group" aria-label={tt("rp.speed", "Replay speed")}>
        {SPEEDS.map((s) => (
          <Button
            key={s}
            variant="ghost"
            size="sm"
            onClick={() => setSpeed(s)}
            aria-pressed={speed === s}
            className={cn("px-2", speed === s && "text-primary")}
          >
            {s}×
          </Button>
        ))}
      </div>

      <Button
        variant="ghost"
        size="sm"
        onClick={stopReplay}
        aria-label={tt("rp.exit", "Exit replay")}
        className="shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground"
      >
        <X className="size-4" aria-hidden />
        <span className="hidden lg:inline">{tt("rp.exit", "Exit replay")}</span>
      </Button>
    </div>
  );
}
