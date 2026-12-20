"use client";

import type { ReactNode } from "react";
import { SettingsCard } from "@/components/settings/SettingsChrome";

export function HelperHero({
  title,
  hint,
  action,
  onAction,
  disabled,
  tone,
}: {
  title: string;
  hint: string;
  action: string;
  onAction: () => void;
  disabled?: boolean;
  tone: string;
}) {
  return (
    <section
      className={
        "rounded-hero p-5 text-white shadow-md " + tone
      }
    >
      <h2 className="text-xl font-extrabold tracking-tight">{title}</h2>
      <p className="mt-1.5 text-body-sm leading-relaxed text-white/90">{hint}</p>
      <button
        type="button"
        disabled={disabled}
        onClick={onAction}
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-white/95 px-5 text-sm font-bold text-[#1c1917] disabled:opacity-60"
      >
        <span aria-hidden className="text-xl">
          +
        </span>
        {action}
      </button>
    </section>
  );
}

export function HelperStatus({
  failed,
  retryLabel,
  failLabel,
  onRetry,
}: {
  failed: boolean;
  retryLabel: string;
  failLabel: string;
  onRetry: () => void;
}) {
  if (!failed) return null;
  return (
    <p role="alert" className="text-sm text-neg">
      {failLabel}{" "}
      <button className="min-h-11 font-bold underline" onClick={onRetry}>
        {retryLabel}
      </button>
    </p>
  );
}

export function HelperEmpty({
  title,
  hint,
}: {
  title: string;
  hint: string;
}) {
  return (
    <SettingsCard className="text-center">
      <h3 className="font-bold">{title}</h3>
      <p className="text-sm text-muted">{hint}</p>
    </SettingsCard>
  );
}

export function HelperRow({
  title,
  meta,
  status,
  statusClass,
  onRemove,
  removeLabel,
  removing,
}: {
  title: string;
  meta: ReactNode;
  status: string;
  statusClass: string;
  onRemove: () => void;
  removeLabel: string;
  removing: boolean;
}) {
  return (
    <article className="surface rounded-card px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-base font-extrabold [overflow-wrap:anywhere]" dir="auto">
          {title}
        </h3>
        <span
          className={
            "shrink-0 rounded-full px-2.5 py-1 text-caption font-bold " +
            statusClass
          }
        >
          {status}
        </span>
      </div>
      <div className="mt-1 text-body-sm text-muted">{meta}</div>
      <div className="mt-2 flex justify-end border-t border-dashed border-line">
        <button
          disabled={removing}
          aria-label={removeLabel + " " + title}
          className="min-h-11 font-bold text-neg"
          onClick={onRemove}
        >
          {removing ? "…" : removeLabel}
        </button>
      </div>
    </article>
  );
}

export function QuoteBanner({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <SettingsCard>
      <div className="space-y-1 text-body-sm text-muted">{children}</div>
    </SettingsCard>
  );
}

export function LeadChips({
  value,
  options,
  onChange,
}: {
  value: number;
  options: number[];
  onChange: (next: number) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2 min-[360px]:grid-cols-3">
      {options.map((days) => (
        <button
          type="button"
          key={days}
          aria-pressed={value === days}
          className={
            "min-h-11 rounded-tile text-body-sm font-bold " +
            (value === days
              ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
              : "bg-panel text-fg ring-1 ring-inset ring-line")
          }
          onClick={() => onChange(days)}
        >
          {days}
        </button>
      ))}
    </div>
  );
}
