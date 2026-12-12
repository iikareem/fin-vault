import type { ReactNode } from "react";
import type { Tone } from "@/lib/tx-tone";
import { TONE_BG } from "./IconTile";

const VALUE_TONE = {
  pos: "text-pos",
  neg: "text-neg",
  warn: "text-warn",
  none: "",
} as const;

/** Small labelled number (summaries in Analytics, Gold, Goals …). */
export function StatTile({
  label,
  value,
  sub,
  tone = "none",
  className = "",
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: keyof typeof VALUE_TONE;
  className?: string;
}) {
  return (
    <div className={`min-w-0 rounded-control bg-panel p-3 ${className}`}>
      <p className="truncate text-caption font-medium text-muted">{label}</p>
      <p className={`mt-0.5 truncate text-lg font-bold leading-tight ${VALUE_TONE[tone]}`}>
        {value}
      </p>
      {sub ? <p className="mt-0.5 text-caption text-muted">{sub}</p> : null}
    </div>
  );
}

const BAR_TONE = {
  accent: "bg-[var(--accent-b)]",
  pos: "bg-pos",
  warn: "bg-warn",
  neg: "bg-neg",
} as const;

/** Thin progress track (month limit, goals, trip budget, bills). */
export function ProgressBar({
  value,
  max,
  tone = "accent",
  label,
  className = "",
}: {
  value: number;
  max: number;
  tone?: keyof typeof BAR_TONE;
  label?: string;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={`h-2 w-full overflow-hidden rounded-full bg-panel ${className}`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${BAR_TONE[tone]}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Small pill label ("Track only", "Savings", "On trip"). */
export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-caption font-semibold text-fg ${TONE_BG[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/** Friendly empty list placeholder. */
export function EmptyState({
  icon,
  title,
  action,
  className = "",
}: {
  icon: ReactNode;
  title: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center gap-2 rounded-card bg-panel px-4 py-8 text-center ${className}`}
    >
      <span className="text-3xl leading-none" aria-hidden>
        {icon}
      </span>
      <p className="text-body text-muted">{title}</p>
      {action}
    </div>
  );
}

/** Pulsing placeholder bar while a value loads; inherits the text color. */
export function Skeleton({ className = "w-20" }: { className?: string }) {
  return (
    <>
      <span aria-hidden className={`skeleton ${className}`} />
      <span className="sr-only">…</span>
    </>
  );
}
