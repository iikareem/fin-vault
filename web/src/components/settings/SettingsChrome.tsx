"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { useI18n } from "@/components/I18nProvider";

type BackLink = { href: string; label: string };

export function SettingsBack({ back }: { back?: BackLink }) {
  const { t } = useI18n();
  return (
    <Link
      href={back?.href ?? "/profile"}
      className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[var(--accent-b-text)]"
    >
      <span aria-hidden className="rtl:rotate-180">←</span> {back?.label ?? t("settingsBack")}
    </Link>
  );
}

export function SettingsPage({
  title,
  back,
  hint,
  children,
}: {
  title: string;
  back?: BackLink;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <PageShell>
      <SettingsBack back={back} />
      <header className="mt-1">
        <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-tight text-fg">
          {title}
        </h1>
        {hint ? (
          <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
            {hint}
          </p>
        ) : null}
      </header>
      <div className="mt-4 space-y-3.5">{children}</div>
      <BottomNav />
    </PageShell>
  );
}

export function SettingsCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`surface space-y-3.5 rounded-card p-4 ${className}`.trim()}
    >
      {children}
    </section>
  );
}

export function PrefToggle({
  checked,
  disabled,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 rounded-control bg-[var(--panel-soft)] px-3.5 py-3.5 text-start transition hover:opacity-95 active:scale-[0.99] disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-body font-bold leading-tight text-[var(--foreground)]">
            {label}
          </span>
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wide ${
              checked
                ? "bg-[color-mix(in_srgb,var(--accent-b)_18%,transparent)] text-[var(--accent-b)]"
                : "bg-[color-mix(in_srgb,var(--muted)_16%,transparent)] text-muted"
            }`}
          >
            {checked ? t("prefOn") : t("prefOff")}
          </span>
        </span>
        <span className="mt-1 block text-caption text-muted">{hint}</span>
      </span>
      <span className="mt-0.5 flex shrink-0 flex-col items-center gap-1">
        <span
          className={`inline-flex h-7 w-12 items-center rounded-full px-0.5 transition ${
            checked
              ? "justify-end bg-[var(--accent-b)]"
              : "justify-start bg-[var(--input-border)]"
          }`}
          aria-hidden
        >
          <span className="h-6 w-6 rounded-full bg-white shadow" />
        </span>
        <span
          className={`text-[0.65rem] font-bold ${
            checked ? "text-[var(--accent-b)]" : "text-muted"
          }`}
        >
          {checked ? t("prefOn") : t("prefOff")}
        </span>
      </span>
    </button>
  );
}
