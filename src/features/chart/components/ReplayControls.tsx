import { useEffect } from "react";
import { useReplay } from "@/core/headless";
import type { ReplaySpeed } from "@/core/headless";
import { Play, Pause, SkipBack, SkipForward, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useChartT } from "@/features/chart/hooks/use-chart-t";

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

/** Bottom playback bar, visible only while a replay session is active. */
export function ReplayControls() {
  const { t } = useChartT();
  const {
    isReplaying,
    isPaused,
    speed,
    barIndex,
    totalBars,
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
  // the common case where the chart/body has focus during playback.
  useEffect(() => {
    if (!isReplaying) return;
    const seekBy = (delta: number) => {
      const target = Math.max(0, Math.min(totalBars, barIndex + delta));
      if (target !== barIndex) seekTo(target);
    };
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || inInteractiveElement(e.target)) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePause();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekBy(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekBy(-1);
      } else if (e.key === "Home") {
        e.preventDefault();
        if (barIndex !== 0) seekTo(0);
      } else if (e.key === "End") {
        e.preventDefault();
        if (barIndex !== totalBars) seekTo(totalBars);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isReplaying, barIndex, totalBars, seekTo, togglePause]);

  if (!isReplaying) return null;

  const playPauseLabel = isPaused
    ? tt("rp.play", "Play")
    : tt("rp.pause", "Pause");

  return (
    <div
      className="flex h-10 shrink-0 items-center gap-2 border-t border-border bg-card px-3"
      role="group"
      aria-label={tt("rp.controls", "Replay controls")}
    >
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

      <Button variant="ghost" size="icon-sm" onClick={stopReplay} aria-label={t("rp.stop")}>
        <Square className="size-4" />
      </Button>
    </div>
  );
}
