import Link from "next/link";
import type { ReactNode } from "react";

/** Section title with optional hint and "See all"-style link. */
export function SectionHeader({
  title,
  hint,
  action,
  className = "",
}: {
  title: ReactNode;
  hint?: ReactNode;
  action?: { label: ReactNode; href: string };
  className?: string;
}) {
  return (
    <div className={`flex items-end justify-between gap-3 px-0.5 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-section">{title}</h2>
        {hint ? (
          <p className="mt-0.5 text-body-sm text-muted">{hint}</p>
        ) : null}
      </div>
      {action ? (
        <Link
          href={action.href}
          className="inline-flex shrink-0 items-center gap-0.5 text-body-sm font-bold text-[var(--accent-b-text)]"
        >
          {action.label}
          <span aria-hidden className="text-base leading-none">
            ›
          </span>
        </Link>
      ) : null}
    </div>
  );
}

/** Page title block with optional back link and trailing action. */
export function PageHeader({
  title,
  subtitle,
  backHref,
  backLabel,
  trailing,
  className = "",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  backHref?: string;
  backLabel?: string;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`flex items-start gap-3 ${className}`}>
      {backHref ? (
        <Link
          href={backHref}
          aria-label={backLabel}
          className="icon-btn !min-h-10 !min-w-10 shrink-0 rounded-control"
        >
          <svg
            viewBox="0 0 24 24"
            width={18}
            height={18}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className="rtl:rotate-180"
          >
            <path d="m15 6-6 6 6 6" />
          </svg>
        </Link>
      ) : null}
      <div className="min-w-0 flex-1">
        <h1 className="page-title">{title}</h1>
        {subtitle ? (
          <p className="mt-1 text-body-sm text-muted">{subtitle}</p>
        ) : null}
      </div>
      {trailing ? <div className="shrink-0">{trailing}</div> : null}
    </header>
  );
}
