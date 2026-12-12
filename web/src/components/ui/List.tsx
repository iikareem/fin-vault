import Link from "next/link";
import type { ReactNode } from "react";

/** Grouped card of rows separated by hairlines (settings-style list). */
export function ListGroup({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <ul
      className={`surface divide-y divide-line overflow-hidden rounded-card ${className}`}
    >
      {children}
    </ul>
  );
}

export function Chevron({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={16}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`shrink-0 text-muted rtl:rotate-180 ${className}`}
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

type RowProps = {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  href?: string;
  onClick?: () => void;
  chevron?: boolean;
  className?: string;
};

/** One row inside `ListGroup`. Renders a link, a button or a plain row. */
export function ListRow({
  icon,
  title,
  subtitle,
  trailing,
  href,
  onClick,
  chevron,
  className = "",
}: RowProps) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1 text-start" dir="auto">
        <span className="block truncate text-body font-semibold">{title}</span>
        {subtitle ? (
          <span className="mt-0.5 block truncate text-caption text-muted">
            {subtitle}
          </span>
        ) : null}
      </span>
      {trailing ? <span className="shrink-0">{trailing}</span> : null}
      {chevron ? <Chevron /> : null}
    </>
  );
  const base = `flex min-h-14 w-full items-center gap-3 px-3.5 py-3 ${className}`;
  const press = "transition-colors active:bg-[var(--press)]";
  return (
    <li>
      {href ? (
        <Link href={href} className={`${base} ${press}`}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={`${base} ${press}`}>
          {body}
        </button>
      ) : (
        <div className={base}>{body}</div>
      )}
    </li>
  );
}
