import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PresetFieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 text-xs">
      <span className="truncate text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function PresetColorInput({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="size-6 shrink-0 rounded border border-border/80"
        style={{ background: value || "transparent" }}
      />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={ariaLabel}
        placeholder="#000000 / rgba(…)"
        className="h-8 min-w-0 flex-1 font-mono text-xs"
      />
    </div>
  );
}

export function PresetSelect({
  value,
  onChange,
  options,
  ariaLabel,
  inheritLabel,
}: {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  options: { value: string; label: string }[];
  ariaLabel: string;
  inheritLabel: string;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
      aria-label={ariaLabel}
      className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <option value="">{inheritLabel}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  );
}

export function PresetNumberInput({
  value,
  onChange,
  ariaLabel,
  min,
  max,
  step = 1,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  ariaLabel: string;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <Input
      type="number"
      value={value ?? ""}
      min={min}
      max={max}
      step={step}
      aria-label={ariaLabel}
      onChange={(event) => {
        if (event.target.value === "") onChange(undefined);
        else onChange(Number(event.target.value));
      }}
      className="h-8 tabular-nums text-xs"
    />
  );
}

export function PresetNameForm({
  value,
  onChange,
  onSubmit,
  onCancel,
  nameLabel,
  submitLabel,
  cancelLabel,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  nameLabel: string;
  submitLabel: string;
  cancelLabel: string;
  placeholder: string;
}) {
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={nameLabel}
        placeholder={placeholder}
        className="h-8 min-w-0 flex-1 text-xs"
        autoFocus
      />
      <Button type="submit" size="xs">{submitLabel}</Button>
      <Button type="button" size="xs" variant="ghost" onClick={onCancel}>{cancelLabel}</Button>
    </form>
  );
}

export function PresetStatus({ status }: { status: { tone: "success" | "error"; text: string } | null }) {
  if (!status) return null;
  return (
    <p
      role={status.tone === "error" ? "alert" : "status"}
      className={cn(
        "text-xs",
        status.tone === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {status.text}
    </p>
  );
}
