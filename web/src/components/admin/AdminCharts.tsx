"use client";

import { useState, type ReactNode } from "react";

/**
 * Small single-series charts for the admin console. Magnitude only, so every
 * mark uses the theme accent; the hovered/tapped bar is described in a readout
 * line above the plot (works on touch, not just mouse).
 */

export type BarPoint = { label: string; value: number };

export function ColumnChart({
  title,
  points,
  summary,
  reduceMotion,
  height = 96,
  tickEvery,
}: {
  title: string;
  points: BarPoint[];
  /** Shown in the readout when nothing is hovered. */
  summary: ReactNode;
  reduceMotion: boolean;
  height?: number;
  /** Show an x-axis label every N bars (first and last always shown). */
  tickEvery?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.value));
  const hovered = active != null ? points[active] : null;
  const every = tickEvery ?? Math.max(1, Math.ceil(points.length / 6));

  return (
    <figure className="min-w-0">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-bold text-[var(--foreground)]">
          {title}
        </span>
        <span
          className="truncate text-caption tabular-nums text-[var(--muted)]"
          aria-live="polite"
        >
          {hovered ? (
            <>
              <span className="font-semibold text-[var(--foreground)]">
                {hovered.value}
              </span>{" "}
              · {hovered.label}
            </>
          ) : (
            summary
          )}
        </span>
      </figcaption>
      <div
        className="relative mt-3 flex items-end gap-[2px] border-b border-[var(--input-border)]"
        style={{ height }}
        onMouseLeave={() => setActive(null)}
        role="img"
        aria-label={`${title}: ${points
          .map((p) => `${p.label} ${p.value}`)
          .join(", ")}`}
      >
        {points.map((p, i) => {
          const pct = p.value > 0 ? Math.max(4, (p.value / max) * 100) : 0;
          const isActive = active === i;
          return (
            <button
              key={i}
              type="button"
              tabIndex={-1}
              aria-hidden
              title={`${p.label}: ${p.value}`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onClick={() => setActive(isActive ? null : i)}
              className="flex h-full min-w-0 flex-1 items-end"
            >
              <span
                className={`block w-full rounded-t-[4px] ${
                  reduceMotion ? "" : "transition-[height,opacity] duration-300"
                }`}
                style={{
                  height: p.value > 0 ? `${pct}%` : "2px",
                  background:
                    p.value > 0 ? "var(--accent-b)" : "var(--panel-soft)",
                  opacity: active == null || isActive ? 1 : 0.45,
                }}
              />
            </button>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-[2px] text-[0.65rem] tabular-nums text-[var(--muted)]">
        {points.map((p, i) => (
          <span key={i} className="min-w-0 flex-1 overflow-visible text-center">
            {i === 0 || i === points.length - 1 || i % every === 0
              ? p.label
              : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Ranked horizontal bars with the value in text ink at the end. */
export function BarList({
  rows,
  max,
  reduceMotion,
}: {
  rows: { key: string; label: ReactNode; value: number; sub?: ReactNode }[];
  /** Scale bars against this (e.g. total users); defaults to largest row. */
  max?: number;
  reduceMotion: boolean;
}) {
  const top = Math.max(1, max ?? Math.max(0, ...rows.map((r) => r.value)));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key} className="min-w-0">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold text-[var(--foreground)]">
              {r.label}
            </span>
            <span className="shrink-0 tabular-nums text-[var(--muted)]">
              <span className="font-bold text-[var(--foreground)]">
                {r.value}
              </span>
              {r.sub ? <> {r.sub}</> : null}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-[var(--panel-soft)]">
            <div
              className={`h-full rounded-full bg-[var(--accent-b)] ${
                reduceMotion ? "" : "transition-[width] duration-500"
              }`}
              style={{ width: `${Math.min(100, (r.value / top) * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Big number tile with an optional delta/sub line. */
export function KpiTile({
  label,
  value,
  sub,
  subTone = "muted",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  subTone?: "muted" | "pos" | "neg";
}) {
  const tone =
    subTone === "pos"
      ? "text-pos"
      : subTone === "neg"
        ? "text-neg"
        : "text-[var(--muted)]";
  return (
    <div className="min-w-0 rounded-control bg-[var(--panel-soft)] px-3 py-3">
      <p className="truncate text-caption font-semibold text-[var(--muted)]">
        {label}
      </p>
      <p className="mt-0.5 text-2xl font-extrabold tabular-nums tracking-tight text-[var(--foreground)]">
        {value}
      </p>
      {sub ? (
        <p className={`mt-0.5 truncate text-caption font-medium ${tone}`}>
          {sub}
        </p>
      ) : null}
    </div>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
