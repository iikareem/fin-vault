"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { Money } from "@/components/Money";
import { useI18n } from "@/components/I18nProvider";
import { useBooks } from "@/components/BooksProvider";
import { labelFor, categoryLabel, fill } from "@/lib/i18n";
import { useCalendarClock } from "@/hooks/useCalendarClock";
import {
  budgetMonthKey,
  budgetMonthRange,
  budgetWeekForDate,
  isoLocal,
  shiftBudgetWeek,
} from "@/lib/calendar";
import { householdPath } from "@/lib/space";
import { Hint } from "@/components/Hint";
import { DateField } from "@/components/DateField";
import {
  isLikelyOffline,
  isOfflineNetworkError,
} from "@/lib/offline-queue";
import type { CashWithdrawalChartItem } from "@/components/CashWithdrawalChart";

type Period = "day" | "week" | "month" | "year" | "range";
type DayRow = {
  day: string;
  income: number;
  expense: number;
  invested?: number;
  expenseFromCurrent?: number;
  expenseFromSavings?: number;
};

function dayInvested(d: DayRow) {
  return d.invested ?? 0;
}

type CatChild = {
  categoryId: string;
  name: string;
  nameAr?: string;
  emoji?: string;
  total: number;
};
type CatRow = {
  categoryId?: string;
  name: string;
  nameAr?: string;
  color: string;
  emoji?: string;
  type: string;
  total: number;
  kind?: "travel" | "category";
  children?: CatChild[];
};
type MemberRow = { name: string; type: string; total: number };
type SavingsMonth = {
  month: string;
  broughtForward: number;
  income: number;
  expense: number;
  saved: number;
  remaining: number;
};
type CashWithdrawalsSummary = {
  periodFrom: string;
  periodTo: string;
  total: number;
  count: number;
  items: CashWithdrawalChartItem[];
};
type IncomeSummary = {
  periodFrom: string;
  periodTo: string;
  total: number;
  count: number;
  items: CashWithdrawalChartItem[];
};

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function iso(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseIso(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysBetween(from: string, to: string) {
  const a = parseIso(from).getTime();
  const b = parseIso(to).getTime();
  return Math.max(0, Math.round((b - a) / 86400000) + 1);
}

function eachIsoDay(from: string, to: string) {
  const out: string[] = [];
  const cur = parseIso(from);
  const end = parseIso(to);
  while (cur <= end) {
    out.push(isoLocal(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

function eachMonthKey(from: string, to: string) {
  const out: string[] = [];
  const cur = parseIso(from);
  cur.setDate(1);
  const end = parseIso(to);
  end.setDate(1);
  while (cur <= end) {
    out.push(`${cur.getFullYear()}-${pad(cur.getMonth() + 1)}`);
    cur.setMonth(cur.getMonth() + 1);
  }
  return out;
}

function rangeFor(period: Period, cursor: Date, startDay = 1) {
  const y = cursor.getFullYear();
  if (period === "day") {
    const day = isoLocal(cursor);
    return { from: day, to: day };
  }
  if (period === "week") {
    const week = budgetWeekForDate(cursor, startDay);
    return { from: week.from, to: week.to };
  }
  if (period === "month") {
    const range = budgetMonthRange(cursor, startDay);
    return { from: range.from, to: range.to };
  }
  if (period === "year") {
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  const range = budgetMonthRange(cursor, startDay);
  return { from: range.from, to: range.to };
}

function shift(
  period: Exclude<Period, "range">,
  cursor: Date,
  dir: number,
  startDay = 1,
) {
  if (period === "day") {
    const next = new Date(cursor);
    next.setDate(next.getDate() + dir);
    return next;
  }
  if (period === "week") {
    return shiftBudgetWeek(cursor, dir, startDay);
  }
  if (period === "month") {
    if (startDay === 1) {
      return new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1);
    }
    const key = budgetMonthKey(cursor, startDay);
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m - 1 + dir, startDay);
  }
  return new Date(cursor.getFullYear() + dir, 0, 1);
}

function weekRangeLabel(from: string, to: string, locale: string) {
  const loc = locale === "ar" ? "ar" : "en";
  const a = parseIso(from);
  const b = parseIso(to);
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  if (sameMonth) {
    return `${a.toLocaleDateString(loc, { day: "numeric" })} – ${b.toLocaleDateString(loc, {
      day: "numeric",
      month: "short",
    })}`;
  }
  return `${a.toLocaleDateString(loc, {
    day: "numeric",
    month: "short",
  })} – ${b.toLocaleDateString(loc, {
    day: "numeric",
    month: "short",
  })}`;
}

function monthLabel(key: string, locale: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(locale === "ar" ? "ar" : "en", {
    month: "long",
    year: "numeric",
  });
}

function TrendChip({
  current,
  previous,
  kind,
  t,
}: {
  current: number;
  previous: number;
  /** in/saved: up is good. out: up is bad. */
  kind: "in" | "out" | "saved";
  t: (key: "vsNew" | "vsFlat") => string;
}) {
  const diff = current - previous;
  const flat = Math.abs(diff) < 0.001;
  const up = diff > 0.001;
  const good =
    kind === "out" ? !up && !flat : up;
  const bad =
    kind === "out" ? up : !up && !flat;
  const pct =
    Math.abs(previous) > 0.001
      ? Math.round((diff / Math.abs(previous)) * 100)
      : null;

  let text: string;
  if (flat) text = t("vsFlat");
  else if (Math.abs(previous) < 0.001 && Math.abs(current) > 0.001)
    text = t("vsNew");
  else if (pct != null) text = `${up ? "+" : "−"} ${Math.abs(pct)}%`;
  else text = up ? "+" : "−";

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-caption font-semibold tabular-nums leading-none ${
        flat
          ? "bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)] text-[var(--muted)]"
          : good
            ? "bg-pos-soft text-pos"
            : bad
              ? "bg-neg-soft text-neg"
              : "bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)] text-[var(--muted)]"
      }`}
    >
      {text}
    </span>
  );
}

/** Shown only when some period spend was paid from the Savings wallet.
 *  Out total stays the primary number; this clarifies current vs savings. */
function OutflowSourceSplit({
  fromCurrent,
  fromSavings,
  total,
  currency,
  locale,
  t,
  savingsHref,
}: {
  fromCurrent: number;
  fromSavings: number;
  total: number;
  currency: string;
  locale: "en" | "ar";
  savingsHref?: string;
  t: (
    key:
      | "outFromCurrent"
      | "outFromSavings"
      | "outPaidFrom"
      | "outShareOfSpend"
      | "spendFromSavingsHint"
      | "currentWallet"
      | "savingsWallet"
      | "savingsSpendOpenDetails",
  ) => string;
}) {
  if (fromSavings < 0.005) return null;
  const safeTotal = Math.max(total, fromCurrent + fromSavings, 0.001);
  const currentPct = Math.min(
    100,
    Math.max(0, Math.round((fromCurrent / safeTotal) * 100)),
  );
  const savingsPct = Math.max(0, 100 - currentPct);

  const savingsCardClass =
    "min-w-0 rounded-control bg-warn-soft px-2.5 py-2.5 ring-1 ring-inset ring-[color-mix(in_srgb,var(--warn)_30%,transparent)] transition";
  const savingsCardInner = (
    <>
      <div className="flex items-center gap-1.5">
        <span
          className="h-2 w-2 shrink-0 rounded-full bg-warn"
          aria-hidden
        />
        <span
          className="min-w-0 truncate text-caption font-medium text-warn"
          dir="auto"
        >
          {t("savingsWallet")}
        </span>
        {savingsHref ? (
          <span
            className="ms-auto shrink-0 text-caption text-muted"
            aria-hidden
          >
            ›
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 text-[0.95rem] font-semibold leading-none tabular-nums text-fg">
        <Money amount={fromSavings} currency={currency} locale={locale} />
      </p>
      <p className="mt-1 text-caption tabular-nums text-muted">
        {fill(t("outShareOfSpend"), { pct: String(savingsPct) })}
      </p>
      {savingsHref ? (
        <p className="mt-1 text-caption font-semibold text-warn">
          {t("savingsSpendOpenDetails")}
        </p>
      ) : null}
    </>
  );

  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-caption font-semibold tracking-wide text-[var(--muted)]">
          {t("outPaidFrom")}
        </p>
        <p className="text-caption tabular-nums text-[var(--muted)]" dir="ltr">
          {currentPct}% · {savingsPct}%
        </p>
      </div>

      <div
        className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--foreground)_6%,transparent)]"
        role="img"
        aria-label={`${t("outFromCurrent")} ${currentPct}%, ${t("outFromSavings")} ${savingsPct}%`}
      >
        <span
          className="h-full bg-muted transition-[width] duration-500 ease-out"
          style={{ width: `${currentPct}%` }}
        />
        <span
          className="h-full bg-warn transition-[width] duration-500 ease-out"
          style={{ width: `${savingsPct}%` }}
        />
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-control bg-[var(--panel-soft)] px-2.5 py-2.5">
          <div className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-muted"
              aria-hidden
            />
            <span
              className="min-w-0 truncate text-caption font-medium text-[var(--muted)]"
              dir="auto"
            >
              {t("currentWallet")}
            </span>
          </div>
          <p className="mt-1.5 text-[0.95rem] font-semibold leading-none tabular-nums text-[var(--foreground)]">
            <Money amount={fromCurrent} currency={currency} locale={locale} />
          </p>
          <p className="mt-1 text-caption tabular-nums text-[var(--muted)]">
            {fill(t("outShareOfSpend"), { pct: String(currentPct) })}
          </p>
        </div>

        {savingsHref ? (
          <Link
            href={savingsHref}
            className={`${savingsCardClass} hover:brightness-95 active:scale-[0.99]`}
            aria-label={`${t("savingsWallet")} — ${t("savingsSpendOpenDetails")}`}
          >
            {savingsCardInner}
          </Link>
        ) : (
          <div className={savingsCardClass}>{savingsCardInner}</div>
        )}
      </div>

      <p className="mt-2 text-caption leading-snug text-[var(--muted)]" dir="auto">
        {t("spendFromSavingsHint")}
      </p>
    </div>
  );
}

/** Out stays the full amount that left; this splits everyday spend vs investment. */
function SpendInvestSplit({
  spent,
  invested,
  total,
  currency,
  locale,
  t,
}: {
  spent: number;
  invested: number;
  total: number;
  currency: string;
  locale: "en" | "ar";
  t: (
    key:
      | "chartsSpentShort"
      | "chartsInvestedShort"
      | "chartsSpendInvestHint"
      | "chartsShareOfOut",
  ) => string;
}) {
  if (total < 0.005) return null;
  const safeTotal = Math.max(total, spent + invested, 0.001);
  const spentPct = Math.min(
    100,
    Math.max(0, Math.round((spent / safeTotal) * 100)),
  );
  const investedPct = Math.max(0, 100 - spentPct);

  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-control bg-[var(--panel-soft)] px-2.5 py-2.5">
          <div className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-b)]"
              aria-hidden
            />
            <span className="min-w-0 truncate text-caption font-medium text-[var(--muted)]">
              {t("chartsSpentShort")}
            </span>
          </div>
          <p className="mt-1.5 text-[0.95rem] font-semibold leading-none tabular-nums text-neg">
            <Money amount={spent} currency={currency} locale={locale} />
          </p>
          <p className="mt-1 text-caption tabular-nums text-muted">
            {fill(t("chartsShareOfOut"), { pct: String(spentPct) })}
          </p>
        </div>
        <div className="min-w-0 rounded-control bg-[color-mix(in_srgb,#d97706_12%,var(--panel-soft))] px-2.5 py-2.5 ring-1 ring-inset ring-[color-mix(in_srgb,#d97706_28%,transparent)]">
          <div className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[#d97706]"
              aria-hidden
            />
            <span className="min-w-0 truncate text-caption font-medium text-[#b45309]">
              {t("chartsInvestedShort")}
            </span>
          </div>
          <p className="mt-1.5 text-[0.95rem] font-semibold leading-none tabular-nums text-[var(--foreground)]">
            <Money amount={invested} currency={currency} locale={locale} />
          </p>
          <p className="mt-1 text-caption tabular-nums text-muted">
            {fill(t("chartsShareOfOut"), { pct: String(investedPct) })}
          </p>
        </div>
      </div>
      <p className="mt-2 text-caption leading-snug text-[var(--muted)]" dir="auto">
        {t("chartsSpendInvestHint")}
      </p>
    </div>
  );
}

function ShareRing({
  pct,
  label,
}: {
  pct: number;
  label: string;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = 18;
  const c = 2 * Math.PI * r;
  const dash = (clamped / 100) * c;
  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <div
        className="relative flex h-[3.75rem] w-[3.75rem] items-center justify-center"
        aria-label={`${clamped}% ${label}`}
      >
        <svg
          viewBox="0 0 44 44"
          className="absolute inset-0 h-full w-full -rotate-90"
          aria-hidden
        >
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            className="text-[color-mix(in_srgb,var(--foreground)_10%,transparent)]"
          />
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${c - dash}`}
            className="text-neg transition-[stroke-dasharray] duration-300"
          />
        </svg>
        <p className="relative z-[1] text-sm font-bold tabular-nums leading-none text-neg">
          {clamped}%
        </p>
      </div>
      <p className="max-w-[4.5rem] text-center text-caption font-medium leading-tight text-[var(--muted)]">
        {label}
      </p>
    </div>
  );
}

export default function AnalyticsPage() {
  const { t, locale } = useI18n();
  const { active, house, budgetMonthStartDay } = useBooks();
  const startDay = active?.kind === "PERSONAL" ? budgetMonthStartDay : 1;
  const cal = useCalendarClock(startDay);
  const [period, setPeriod] = useState<Period>("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [rangeFrom, setRangeFrom] = useState(() => {
    const now = new Date();
    return budgetMonthRange(now, 1).from;
  });
  const [rangeTo, setRangeTo] = useState(() => isoLocal(new Date()));
  const [days, setDays] = useState<DayRow[]>([]);
  const [prevIn, setPrevIn] = useState<number | null>(null);
  const [prevOut, setPrevOut] = useState<number | null>(null);
  const [prevOutCurrent, setPrevOutCurrent] = useState<number | null>(null);
  const [cats, setCats] = useState<CatRow[]>([]);
  const [excludeCommitments, setExcludeCommitments] = useState(false);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [expandedSubs, setExpandedSubs] = useState<string[]>([]);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [savingsMonths, setSavingsMonths] = useState<SavingsMonth[]>([]);
  const [savingsOpening, setSavingsOpening] = useState(0);
  const [cashWithdrawals, setCashWithdrawals] =
    useState<CashWithdrawalsSummary | null>(null);
  const [periodIncome, setPeriodIncome] = useState<IncomeSummary | null>(null);
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const currency = active?.currency ?? "EGP";
  const hideAggregates = active?.kind === "HOUSE" && house?.role !== "ADMIN";

  const { from, to } = useMemo(() => {
    if (period === "range") {
      const end = rangeTo >= rangeFrom ? rangeTo : rangeFrom;
      return { from: rangeFrom, to: end };
    }
    return rangeFor(period, cursor, startDay);
  }, [period, cursor, rangeFrom, rangeTo, startDay]);
  const monthKey = budgetMonthKey(cursor, startDay);

  const chartByMonth = period === "year" || (period === "range" && daysBetween(from, to) > 62);

  useEffect(() => {
    setCursor(new Date(cal.year, cal.month - 1, cal.day));
  }, [cal.monthKey]);

  useEffect(() => {
    if (period !== "range") return;
    const bounds = budgetMonthRange(new Date(), startDay);
    setRangeFrom(bounds.from);
  }, [startDay]);

  useEffect(() => {
    if (!active) return;
    setError("");
    if (isLikelyOffline()) {
      setDays([]);
      setCats([]);
      setMembers([]);
      setSavingsMonths([]);
      setError(t("offlineNeedsNetwork"));
      return;
    }
    const id = active.householdId;
    const q = new URLSearchParams({ from, to });
    const catQ = new URLSearchParams({ from, to });
    if (excludeCommitments) catQ.set("excludeCommitments", "1");
    Promise.all([
      api<DayRow[]>(householdPath(id, `/analytics/by-day?${q}`)),
      api<CatRow[]>(householdPath(id, `/analytics/by-category?${catQ}`)),
      api<MemberRow[]>(householdPath(id, `/analytics/by-member?${q}`)),
      api<{ opening: number; months: SavingsMonth[] }>(
        householdPath(id, "/analytics/savings"),
      ),
    ])
      .then(([d, c, m, s]) => {
        setDays(d);
        const expense = c.filter((x) => x.type === "EXPENSE");
        setCats(expense);
        // Keep explorer unselected until the user picks groups.
        setSelectedGroups([]);
        setExpandedSubs([]);
        setMembers(m);
        setSavingsOpening(s.opening);
        setSavingsMonths(s.months);
      })
      .catch((e) => {
        if (isOfflineNetworkError(e) || isLikelyOffline()) {
          setDays([]);
          setCats([]);
          setMembers([]);
          setSavingsMonths([]);
          setError(t("offlineNeedsNetwork"));
          return;
        }
        setError(e instanceof Error ? e.message : String(e));
      });
  }, [active?.householdId, from, to, excludeCommitments, t]);

  useEffect(() => {
    if (!active || period === "range") {
      setPrevIn(null);
      setPrevOut(null);
      setPrevOutCurrent(null);
      return;
    }
    const prevCursor = shift(period, cursor, -1, startDay);
    const prev = rangeFor(period, prevCursor, startDay);
    const q = `from=${prev.from}&to=${prev.to}`;
    let cancelled = false;
    api<DayRow[]>(
      householdPath(active.householdId, `/analytics/by-day?${q}`),
    )
      .then((rows) => {
        if (cancelled) return;
        setPrevIn(rows.reduce((s, d) => s + d.income, 0));
        setPrevOut(rows.reduce((s, d) => s + d.expense, 0));
        setPrevOutCurrent(
          rows.reduce((s, d) => {
            if (d.expenseFromCurrent != null) return s + d.expenseFromCurrent;
            // Older API: treat all expense as current.
            return s + d.expense - (d.expenseFromSavings ?? 0);
          }, 0),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setPrevIn(null);
          setPrevOut(null);
          setPrevOutCurrent(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [active?.householdId, period, cursor, startDay]);

  useEffect(() => {
    let cancelled = false;
    if (!active || period !== "month") {
      setCashWithdrawals(null);
      setPeriodIncome(null);
      return;
    }

    const incomeReq = api<IncomeSummary>(
      householdPath(
        active.householdId,
        `/analytics/income?period=${encodeURIComponent(monthKey)}`,
      ),
    )
      .then((result) => {
        if (!cancelled) setPeriodIncome(result);
      })
      .catch(() => {
        if (!cancelled) setPeriodIncome(null);
      });

    const withdrawReq =
      active.kind === "PERSONAL"
        ? api<CashWithdrawalsSummary>(
            householdPath(
              active.householdId,
              `/accounts/cash-withdrawals?period=${encodeURIComponent(monthKey)}`,
            ),
          )
            .then((result) => {
              if (!cancelled) setCashWithdrawals(result);
            })
            .catch(() => {
              if (!cancelled) setCashWithdrawals(null);
            })
        : Promise.resolve().then(() => {
            if (!cancelled) setCashWithdrawals(null);
          });

    void Promise.all([incomeReq, withdrawReq]);

    return () => {
      cancelled = true;
    };
  }, [active?.householdId, active?.kind, period, monthKey]);

  function catKey(c: CatRow) {
    return c.categoryId ?? c.name;
  }

  const selectedSet = useMemo(() => new Set(selectedGroups), [selectedGroups]);
  const selectionActive = selectedGroups.length > 0;

  const selectedCats = useMemo(() => {
    if (!selectionActive) return [];
    return cats.filter((c) => selectedSet.has(catKey(c)));
  }, [cats, selectedSet, selectionActive]);

  const selectedTotal = useMemo(
    () => selectedCats.reduce((s, c) => s + c.total, 0),
    [selectedCats],
  );

  function toggleGroup(key: string) {
    setSelectedGroups((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function unselectGroup(key: string) {
    setSelectedGroups((prev) => prev.filter((k) => k !== key));
  }

  function pickTop(n: number) {
    setSelectedGroups(cats.slice(0, n).map(catKey));
  }

  const months = useMemo(() => {
    const map = new Map<
      string,
      { key: string; income: number; expense: number; invested: number }
    >();
    for (const d of days) {
      const key = d.day.slice(0, 7);
      const cur = map.get(key) ?? { key, income: 0, expense: 0, invested: 0 };
      cur.income += d.income;
      cur.expense += d.expense;
      cur.invested += dayInvested(d);
      map.set(key, cur);
    }
    return [...map.values()];
  }, [days]);

  const totalIn = days.reduce((s, d) => s + d.income, 0);
  const dayOut = days.reduce((s, d) => s + d.expense, 0);
  const catOut = cats.reduce((s, c) => s + c.total, 0);
  // When commitment payments are excluded, category totals are the period base.
  const totalOut = excludeCommitments ? catOut : dayOut || catOut;
  const totalInvested = days.reduce((s, d) => s + dayInvested(d), 0);
  const totalSpent = Math.max(0, totalOut - totalInvested);
  const outFromSavings = days.reduce(
    (s, d) => s + (d.expenseFromSavings ?? 0),
    0,
  );
  // Keep current + savings aligned with the Out total shown (incl. excludeCommitments).
  const outFromCurrent = Math.max(0, totalOut - outFromSavings);
  const showOutSplit = outFromSavings >= 0.005;
  const savingsLogHref = showOutSplit
    ? `/analytics/savings-log?${new URLSearchParams({ from, to })}`
    : undefined;

  const prevCursor =
    period === "range" ? null : shift(period, cursor, -1, startDay);

  const navWeek =
    period === "week" ? budgetWeekForDate(cursor, startDay) : null;

  const periodTitle = useMemo(() => {
    const loc = locale === "ar" ? "ar" : "en";
    if (period === "day") {
      return cursor.toLocaleDateString(loc, {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    }
    if (period === "week" && navWeek) {
      return fill(t("weekOfMonth"), { n: String(navWeek.index) });
    }
    if (period === "month") {
      return monthLabel(budgetMonthKey(cursor, startDay), locale);
    }
    if (period === "year") {
      return String(cursor.getFullYear());
    }
    return `${rangeFrom} → ${rangeTo}`;
  }, [period, cursor, locale, startDay, t, rangeFrom, rangeTo, navWeek]);

  const vsSubtitle = useMemo(() => {
    if (period === "range" || !prevCursor) return "";
    const loc = locale === "ar" ? "ar" : "en";
    if (period === "month") {
      const prevKey = budgetMonthKey(prevCursor, startDay);
      const [y, m] = prevKey.split("-").map(Number);
      const name = new Date(y, m - 1, 1).toLocaleDateString(loc, {
        month: "long",
      });
      return fill(t("vsNamed"), { name });
    }
    if (period === "year") {
      return fill(t("vsNamed"), { name: String(prevCursor.getFullYear()) });
    }
    if (period === "day") {
      const name = prevCursor.toLocaleDateString(loc, {
        day: "numeric",
        month: "short",
      });
      return fill(t("vsNamed"), { name });
    }
    if (period === "week") {
      return t("vsLastWeek");
    }
    return "";
  }, [period, prevCursor, locale, startDay, t]);

  const heroIsSpend = period === "day" || period === "week";
  const heroLabel = heroIsSpend
    ? t("chartsOutShort")
    : period === "month"
      ? t("savedThisMonth")
      : period === "year"
        ? t("savedThisYear")
        : t("savedThisRange");

  type ChartBar = {
    key: string;
    expense: number;
    invested: number;
    label: string;
    detailLabel: string;
    weekend?: boolean;
    dayNum?: number;
  };

  const chartBars = useMemo((): ChartBar[] => {
    const loc = locale === "ar" ? "ar" : "en";
    if (
      period === "week" ||
      period === "month" ||
      (period === "range" && !chartByMonth)
    ) {
      const dayKeys =
        period === "month"
          ? (() => {
              const y = cursor.getFullYear();
              const m = cursor.getMonth();
              const daysInMonth = new Date(y, m + 1, 0).getDate();
              return Array.from(
                { length: daysInMonth },
                (_, i) => `${y}-${pad(m + 1)}-${pad(i + 1)}`,
              );
            })()
          : eachIsoDay(from, to);
      const byDay = new Map(days.map((d) => [d.day, d]));
      return dayKeys.map((key) => {
        const date = parseIso(key);
        const weekday = date.getDay();
        const row = byDay.get(key);
        return {
          key,
          expense: row?.expense ?? 0,
          invested: row ? dayInvested(row) : 0,
          label: String(date.getDate()),
          detailLabel: date.toLocaleDateString(loc, {
            weekday: "long",
            day: "numeric",
            month: "short",
          }),
          weekend: weekday === 0 || weekday === 5 || weekday === 6,
          dayNum: date.getDate(),
        };
      });
    }
    if (period === "year" || (period === "range" && chartByMonth)) {
      const monthKeys =
        period === "year"
          ? Array.from(
              { length: 12 },
              (_, i) => `${cursor.getFullYear()}-${pad(i + 1)}`,
            )
          : eachMonthKey(from, to);
      const byMonth = new Map(months.map((m) => [m.key, m]));
      return monthKeys.map((key, i) => {
        const [, m] = key.split("-").map(Number);
        const row = byMonth.get(key);
        return {
          key,
          expense: row?.expense ?? 0,
          invested: row?.invested ?? 0,
          label: String(m),
          detailLabel: monthLabel(key, locale),
          dayNum: i + 1,
        };
      });
    }
    return [];
  }, [period, cursor, days, months, locale, from, to, chartByMonth]);

  const activeBars = useMemo(
    () => chartBars.filter((b) => b.expense > 0.001),
    [chartBars],
  );
  const peakBar = useMemo(
    () =>
      activeBars.length === 0
        ? null
        : activeBars.reduce((best, b) =>
            b.expense > best.expense ? b : best,
          ),
    [activeBars],
  );
  const avgSpend = useMemo(
    () =>
      activeBars.length === 0
        ? 0
        : activeBars.reduce((s, b) => s + b.expense, 0) / activeBars.length,
    [activeBars],
  );
  const maxBar = Math.max(1, ...chartBars.map((b) => b.expense));
  const avgLinePct =
    avgSpend > 0.001 ? Math.min(92, Math.max(10, (avgSpend / maxBar) * 100)) : 0;

  useEffect(() => {
    if (chartBars.length === 0) {
      setSelectedBarKey(null);
      return;
    }
    setSelectedBarKey((prev) => {
      if (prev && chartBars.some((b) => b.key === prev)) return prev;
      const todayIso = isoLocal(new Date());
      if (chartBars.some((b) => b.key === todayIso)) return todayIso;
      if (peakBar) return peakBar.key;
      return chartBars[0].key;
    });
  }, [chartBars, peakBar]);

  const selectedBar =
    chartBars.find((b) => b.key === selectedBarKey) ?? peakBar ?? null;
  const todayIso = isoLocal(new Date());
  const selectedIndex = selectedBar
    ? chartBars.findIndex((b) => b.key === selectedBar.key)
    : -1;

  function selectChartOffset(dir: number) {
    if (chartBars.length === 0 || selectedIndex < 0) return;
    const next = Math.min(
      chartBars.length - 1,
      Math.max(0, selectedIndex + dir),
    );
    setSelectedBarKey(chartBars[next].key);
  }

  function onChartBarClick(key: string) {
    setSelectedBarKey(key);
  }

  function setPeriodMode(next: Period) {
    if (next === "range") {
      if (period === "month" || period === "week" || period === "day") {
        const bounds = rangeFor(
          period === "day" ? "month" : period,
          cursor,
          startDay,
        );
        setRangeFrom(bounds.from);
        setRangeTo(period === "day" ? iso(cursor) : bounds.to);
      } else if (period === "year") {
        setRangeFrom(`${cursor.getFullYear()}-01-01`);
        setRangeTo(`${cursor.getFullYear()}-12-31`);
      }
    }
    setPeriod(next);
  }

  const activeWeek =
    period === "week" ? budgetWeekForDate(cursor, startDay) : null;
  const weekInProgress =
    activeWeek != null &&
    todayIso >= activeWeek.from &&
    todayIso <= activeWeek.to;
  const yearKey = String(cursor.getFullYear());
  const yearSavings = savingsMonths.filter((m) => m.month.startsWith(yearKey));
  const prior = [...savingsMonths].filter((m) => m.month < monthKey).at(-1);
  const monthSavings = savingsMonths.find((m) => m.month === monthKey) ?? {
    month: monthKey,
    broughtForward: prior?.remaining ?? savingsOpening,
    income: 0,
    expense: 0,
    saved: 0,
    remaining: prior?.remaining ?? savingsOpening,
  };
  const maxSaved = Math.max(
    1,
    ...yearSavings.map((m) => Math.abs(m.saved)),
  );

  // Saved = income − Current outflow. Savings-wallet spend must not reduce it.
  const periodSaved =
    period === "month" ? monthSavings.saved : totalIn - outFromCurrent;
  const prevSaved =
    prevIn != null && prevOutCurrent != null
      ? prevIn - prevOutCurrent
      : null;
  const heroAmount = heroIsSpend ? totalOut : periodSaved;
  const heroPrev = heroIsSpend ? prevOut : prevSaved;

  return (
    <PageShell>
      <div>
        <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-tight text-fg">
          {t("navCharts")}
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{t("chartsHint")}</p>
      </div>

      <div className="seg mt-4 grid w-full min-w-0 grid-cols-4">
        {(["day", "week", "month", "year"] as Exclude<Period, "range">[]).map(
          (p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriodMode(p)}
              className={`seg-item min-w-0 px-0.5 text-caption sm:px-1 sm:text-sm ${
                period === p ? "seg-active" : ""
              }`}
              aria-pressed={period === p}
            >
              {p === "day"
                ? t("periodDay")
                : p === "week"
                  ? t("periodWeek")
                  : p === "month"
                    ? t("periodMonth")
                    : t("periodYear")}
            </button>
          ),
        )}
      </div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={() => setPeriodMode("range")}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            period === "range"
              ? "bg-[var(--accent-b-soft)] text-[var(--accent-b-text)]"
              : "text-[var(--muted)] hover:text-[var(--foreground)]"
          }`}
          aria-pressed={period === "range"}
        >
          {t("customRange")}
        </button>
      </div>

      {period === "range" ? (
        <div className="period-range mt-2 space-y-2">
          <DateField
            label={t("fromDate")}
            value={rangeFrom}
            max={rangeTo}
            onChange={setRangeFrom}
          />
          <div className="flex justify-center" aria-hidden>
            <span className="text-sm font-semibold text-[var(--muted)]">↓</span>
          </div>
          <DateField
            label={t("toDate")}
            value={rangeTo}
            min={rangeFrom}
            onChange={setRangeTo}
          />
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            className="icon-btn shrink-0 !min-h-11 !min-w-11 px-3 text-xl sm:px-4"
            onClick={() => setCursor((c) => shift(period, c, -1, startDay))}
            aria-label="prev"
          >
            ‹
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className="truncate text-base font-semibold leading-tight sm:text-lg">
              {periodTitle}
            </p>
            {vsSubtitle ? (
              <p className="mt-0.5 text-xs font-medium text-[var(--muted)]">
                {vsSubtitle}
              </p>
            ) : null}
            {period === "week" && activeWeek ? (
              <p
                className="mt-0.5 text-caption font-medium tabular-nums text-[var(--muted)]"
                dir="ltr"
              >
                {weekRangeLabel(activeWeek.from, activeWeek.to, locale)}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="icon-btn shrink-0 !min-h-11 !min-w-11 px-3 text-xl sm:px-4"
            onClick={() => setCursor((c) => shift(period, c, 1, startDay))}
            aria-label="next"
          >
            ›
          </button>
        </div>
      )}
      {period === "week" && weekInProgress ? (
        <p className="mt-1.5 text-center text-xs text-[var(--muted)]">
          {t("weekSoFar")}
        </p>
      ) : null}
      {period === "month" && startDay !== 1 ? (
        <p className="mt-1.5 text-center text-xs text-[var(--muted)]" dir="ltr">
          {from} → {to}
        </p>
      ) : null}
      {error ? <p className="mt-2 text-neg">{error}</p> : null}

      <section className="surface mt-4 overflow-hidden rounded-card p-4">
        {hideAggregates ? (
          <p className="text-sm text-muted">{t("aggregatesAdminOnly")}</p>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-[var(--muted)]">{heroLabel}</p>
                <p
                  className={`mt-1 text-[1.85rem] font-bold leading-none tracking-tight tabular-nums ${
                    heroIsSpend || periodSaved < 0
                      ? "text-neg"
                      : "text-[var(--foreground)]"
                  }`}
                >
                  <Money
                    amount={heroAmount}
                    currency={currency}
                    locale={locale}
                    extraSign={heroIsSpend ? "−" : undefined}
                  />
                </p>
                {period === "month" && periodSaved < 0 ? (
                  <p className="mt-1.5 text-xs text-[var(--muted)]">
                    {t("usedFromSavings")}
                  </p>
                ) : null}
                {heroIsSpend && vsSubtitle ? (
                  <p className="mt-1.5 text-xs text-[var(--muted)]">
                    {vsSubtitle}
                  </p>
                ) : null}
              </div>
              {heroPrev != null ? (
                <TrendChip
                  current={heroAmount}
                  previous={heroPrev}
                  kind={heroIsSpend ? "out" : "saved"}
                  t={t}
                />
              ) : null}
            </div>

            {heroIsSpend && showOutSplit ? (
              <OutflowSourceSplit
                fromCurrent={outFromCurrent}
                fromSavings={outFromSavings}
                total={totalOut}
                currency={currency}
                locale={locale}
                t={t}
                savingsHref={savingsLogHref}
              />
            ) : null}

            <div
              className={`mt-4 grid gap-2.5 ${
                heroIsSpend ? "grid-cols-1" : "grid-cols-2"
              }`}
            >
              <div className="rounded-control bg-[var(--panel-soft)] px-3 py-2.5">
                <p className="text-xs text-[var(--muted)]">{t("chartsInShort")}</p>
                <p className="mt-0.5 text-lg font-semibold leading-tight tabular-nums text-pos">
                  <Money amount={totalIn} currency={currency} locale={locale} />
                </p>
                {prevIn != null ? (
                  <div className="mt-1.5">
                    <TrendChip
                      current={totalIn}
                      previous={prevIn}
                      kind="in"
                      t={t}
                    />
                  </div>
                ) : null}
              </div>
              {!heroIsSpend ? (
                <div className="rounded-control bg-[var(--panel-soft)] px-3 py-2.5">
                  <p className="text-xs text-[var(--muted)]">
                    {t("chartsOutShort")}
                  </p>
                  <p className="mt-0.5 text-lg font-semibold leading-tight tabular-nums text-neg">
                    <Money
                      amount={totalOut}
                      currency={currency}
                      locale={locale}
                    />
                  </p>
                  {prevOut != null ? (
                    <div className="mt-1.5">
                      <TrendChip
                        current={totalOut}
                        previous={prevOut}
                        kind="out"
                        t={t}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {!heroIsSpend && showOutSplit ? (
              <OutflowSourceSplit
                fromCurrent={outFromCurrent}
                fromSavings={outFromSavings}
                total={totalOut}
                currency={currency}
                locale={locale}
                t={t}
                savingsHref={savingsLogHref}
              />
            ) : null}

            <SpendInvestSplit
              spent={totalSpent}
              invested={totalInvested}
              total={totalOut}
              currency={currency}
              locale={locale}
              t={t}
            />

            {period === "month" ? (
              <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line pt-3 text-xs">
                <p className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="truncate text-[var(--muted)]" dir="auto">
                    {t("broughtFromBefore")}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    <Money
                      amount={monthSavings.broughtForward}
                      currency={currency}
                      locale={locale}
                    />
                  </span>
                </p>
                <p className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="truncate text-[var(--muted)]" dir="auto">
                    {t("goesToNextMonth")}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    <Money
                      amount={monthSavings.remaining}
                      currency={currency}
                      locale={locale}
                    />
                  </span>
                </p>
              </div>
            ) : null}
          </>
        )}
      </section>

      {period === "year" && !hideAggregates ? (
        <section className="surface mt-3 overflow-hidden rounded-control">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <h2 className="text-sm font-semibold">{t("savedByMonth")}</h2>
          </div>
          {yearSavings.length === 0 ? (
            <p className="border-t border-line px-3.5 py-3 text-sm text-muted">
              {t("noPeriodData")}
            </p>
          ) : (
            <div className="divide-y divide-line border-t border-line">
              {yearSavings.map((row) => (
                <button
                  key={row.month}
                  type="button"
                  className="flex w-full items-center gap-3 px-3.5 py-2 text-start transition hover:bg-[var(--panel-soft)] active:scale-[0.99]"
                  onClick={() => {
                    const [y, m] = row.month.split("-").map(Number);
                    setCursor(new Date(y, m - 1, 1));
                    setPeriod("month");
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate font-medium">
                        {monthLabel(row.month, locale)}
                      </span>
                      <span
                        className={`shrink-0 tabular-nums ${
                          row.saved < 0 ? "text-neg" : "text-pos"
                        }`}
                      >
                        <Money
                          amount={row.saved}
                          currency={currency}
                          locale={locale}
                        />
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel">
                      <div
                        className={`h-full rounded-full ${
                          row.saved < 0 ? "bg-neg" : "bg-pos"
                        }`}
                        style={{
                          width: `${(Math.abs(row.saved) / maxSaved) * 100}%`,
                        }}
                      />
                    </div>
                  </div>
                  <span className="shrink-0 text-caption tabular-nums text-[var(--muted)]">
                    <Money
                      amount={row.remaining}
                      currency={currency}
                      locale={locale}
                    />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {period !== "day" ? (
        <section className="surface spend-chart mt-4 overflow-hidden rounded-card p-4">
            {chartBars.length === 0 ? (
              <p className="text-[var(--muted)]">{t("noPeriodData")}</p>
            ) : (
              <>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                        {selectedBar
                          ? (() => {
                              const loc = locale === "ar" ? "ar" : "en";
                              if (chartByMonth) return selectedBar.detailLabel;
                              const d = parseIso(selectedBar.key);
                              return d.toLocaleDateString(loc, {
                                day: "numeric",
                                month: "short",
                              });
                            })()
                          : chartByMonth
                            ? t("spendByMonth")
                            : t("spendByDay")}
                      </p>
                      {selectedBar?.key === todayIso ? (
                        <span className="rounded-full bg-[var(--accent-b-soft)] px-2 py-0.5 text-caption font-semibold text-[var(--accent-b-text)]">
                          {t("today")}
                        </span>
                      ) : null}
                      {selectedBar &&
                      peakBar?.key === selectedBar.key &&
                      selectedBar.expense > 0.001 ? (
                        <span className="rounded-full bg-[var(--accent-b-soft)] px-2 py-0.5 text-caption font-semibold text-[var(--accent-b-text)]">
                          {t("peakBadge")}
                        </span>
                      ) : null}
                    </div>
                    <p
                      className={`mt-1.5 text-[1.75rem] font-bold leading-none tracking-tight tabular-nums ${
                        (selectedBar?.expense ?? 0) > 0.001
                          ? "text-neg"
                          : "text-[var(--foreground)]"
                      }`}
                    >
                      {hideAggregates ? (
                        "••••"
                      ) : (
                        <Money
                          amount={selectedBar?.expense ?? 0}
                          currency={currency}
                          locale={locale}
                        />
                      )}
                    </p>
                    {!hideAggregates && selectedBar ? (
                      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--muted)]">
                        <span>
                          {t("chartsSpentShort")}{" "}
                          <span className="font-semibold tabular-nums text-[var(--foreground)]">
                            <Money
                              amount={Math.max(
                                0,
                                selectedBar.expense - selectedBar.invested,
                              )}
                              currency={currency}
                              locale={locale}
                            />
                          </span>
                        </span>
                        <span>
                          {t("chartsInvestedShort")}{" "}
                          <span className="font-semibold tabular-nums text-[var(--foreground)]">
                            <Money
                              amount={selectedBar.invested}
                              currency={currency}
                              locale={locale}
                            />
                          </span>
                        </span>
                      </p>
                    ) : null}
                  </div>

                  {!hideAggregates ? (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        className="icon-btn px-3 text-lg"
                        disabled={selectedIndex <= 0}
                        onClick={() => selectChartOffset(-1)}
                        aria-label="prev"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        className="icon-btn px-3 text-lg"
                        disabled={
                          selectedIndex < 0 ||
                          selectedIndex >= chartBars.length - 1
                        }
                        onClick={() => selectChartOffset(1)}
                        aria-label="next"
                      >
                        ›
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="spend-chart-well mt-4 rounded-control px-2 pb-2 pt-3">
                  <div className="relative h-36">
                    <div className="pointer-events-none absolute inset-x-1 bottom-0 h-px bg-[var(--input-border)] opacity-70" />
                    {avgLinePct > 0 && !hideAggregates ? (
                      <div
                        className="pointer-events-none absolute inset-x-1 z-[1] flex items-center gap-1.5"
                        style={{ bottom: `${avgLinePct}%` }}
                      >
                        <span className="h-px flex-1 border-t border-dashed border-[var(--accent-b)] opacity-40" />
                        <span className="rounded-full bg-[var(--panel-soft)] px-2 py-0.5 text-caption font-semibold text-[var(--accent-b-text)]">
                          {t("avgSpend")}
                        </span>
                      </div>
                    ) : null}

                    <div
                      className={`absolute inset-0 flex items-end px-0.5 ${
                        chartByMonth ? "gap-1.5" : "gap-[3px]"
                      }`}
                    >
                      {chartBars.map((b) => {
                        const selected = b.key === selectedBarKey;
                        const hasSpend = b.expense > 0.001;
                        const isToday = b.key === todayIso;
                        const pct = hideAggregates
                          ? 18
                          : hasSpend
                            ? Math.max(12, (b.expense / maxBar) * 100)
                            : 5;
                        const isPeak = peakBar?.key === b.key && hasSpend;
                        return (
                          <button
                            key={b.key}
                            type="button"
                            aria-pressed={selected}
                            aria-label={b.detailLabel}
                            onClick={() => onChartBarClick(b.key)}
                            className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
                          >
                            {isToday ? (
                              <span className="pointer-events-none absolute inset-x-[15%] bottom-0 top-0 rounded-md bg-[var(--accent-b)] opacity-[0.07]" />
                            ) : null}
                            <span
                              className={`spend-bar relative z-[1] flex w-full flex-col-reverse overflow-hidden ${
                                chartByMonth
                                  ? "max-w-[2rem]"
                                  : "max-w-[24px]"
                              } ${
                                selected
                                  ? "spend-bar-selected"
                                  : isPeak
                                    ? "spend-bar-peak"
                                    : hasSpend
                                      ? b.weekend
                                        ? "spend-bar-weekend"
                                        : "spend-bar-active"
                                      : "spend-bar-empty"
                              }`}
                              style={{ height: `${pct}%` }}
                            >
                              {hasSpend ? (
                                <>
                                  <span
                                    className="spend-bar-spend min-h-0 w-full"
                                    style={{
                                      flexGrow: Math.max(
                                        0,
                                        b.expense - b.invested,
                                      ),
                                      flexBasis: 0,
                                    }}
                                  />
                                  {b.invested > 0.001 ? (
                                    <span
                                      className="spend-bar-invest min-h-0 w-full"
                                      style={{
                                        flexGrow: b.invested,
                                        flexBasis: 0,
                                      }}
                                    />
                                  ) : null}
                                </>
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className={`mt-2 flex ${
                      chartByMonth ? "gap-1.5" : "gap-[3px]"
                    }`}
                  >
                    {chartBars.map((b, i) => {
                      const selected = b.key === selectedBarKey;
                      const n = chartBars.length;
                      // Fixed ticks only — never reveal extra labels on select
                      // (that caused flicker / overlap on mobile).
                      const showLabel = chartByMonth
                        ? n <= 12
                          ? true
                          : i === 0 ||
                            i === n - 1 ||
                            (b.dayNum != null && b.dayNum % 2 === 1)
                        : period === "week"
                          ? true
                          : period === "month"
                            ? b.dayNum === 1 ||
                              b.dayNum === n ||
                              (b.dayNum != null &&
                                (b.dayNum === 8 ||
                                  b.dayNum === 15 ||
                                  b.dayNum === 22))
                            : i === 0 ||
                              i === n - 1 ||
                              i % (n > 45 ? 7 : 5) === 0;
                      return (
                        <button
                          key={`lbl-${b.key}`}
                          type="button"
                          tabIndex={-1}
                          aria-hidden
                          onClick={() => onChartBarClick(b.key)}
                          className={`min-w-0 flex-1 text-center leading-none tabular-nums ${
                            "text-caption"
                          } ${
                            !showLabel
                              ? "invisible"
                              : selected
                                ? "font-semibold text-[var(--foreground)]"
                                : "text-[var(--muted)]"
                          }`}
                        >
                          {b.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!hideAggregates ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 text-caption text-[var(--muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full bg-[var(--accent-b)]"
                        aria-hidden
                      />
                      {t("spendBarLegend")}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full bg-[#d97706]"
                        aria-hidden
                      />
                      {t("investBarLegend")}
                    </span>
                  </div>
                ) : null}

                <div className="mt-3 flex items-center justify-between gap-2 px-0.5 text-center text-xs">
                  <button
                    type="button"
                    className="min-w-0 flex-1 rounded-tile py-1.5 transition active:scale-[0.98]"
                    onClick={() => {
                      if (peakBar) onChartBarClick(peakBar.key);
                    }}
                  >
                    <span className="text-[var(--muted)]">{t("peakStat")}: </span>
                    <span className="font-semibold tabular-nums">
                      {hideAggregates
                        ? "••••"
                        : peakBar
                          ? Math.round(peakBar.expense).toLocaleString(
                              locale === "ar" ? "ar" : "en",
                            )
                          : "—"}
                    </span>
                  </button>
                  <span className="text-[var(--muted)]" aria-hidden>
                    ·
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="text-[var(--muted)]">{t("avgStat")}: </span>
                    <span className="font-semibold tabular-nums">
                      {hideAggregates
                        ? "••••"
                        : Math.round(avgSpend).toLocaleString(
                            locale === "ar" ? "ar" : "en",
                          )}
                    </span>
                  </div>
                  <span className="text-[var(--muted)]" aria-hidden>
                    ·
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="text-[var(--muted)]">
                      {chartByMonth ? t("monthsStat") : t("daysStat")}:{" "}
                    </span>
                    <span className="font-semibold tabular-nums">
                      {hideAggregates ? "••••" : activeBars.length}
                    </span>
                  </div>
                </div>
              </>
            )}
        </section>
      ) : null}

      {period === "month" &&
      (periodIncome || cashWithdrawals || savingsLogHref) ? (
        <section className="mt-5">
          <div className="mb-2 flex items-end justify-between gap-3 px-0.5">
            <div>
              <h2 className="text-base font-bold tracking-tight text-[var(--foreground)]">
                {t("analyticsMoneyActivity")}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                {t("analyticsMoneyActivityHint")}
              </p>
            </div>
          </div>

          <div className="surface divide-y divide-line overflow-hidden rounded-card">
            {periodIncome ? (
              <Link
                href={`/income?period=${encodeURIComponent(monthKey)}`}
                className="group flex min-h-[4.75rem] items-center gap-3 px-4 py-3 transition hover:bg-[var(--panel-soft)] active:bg-[var(--panel-soft)]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-tint-green text-lg font-bold text-pos">
                  +
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-semibold text-[var(--foreground)]">
                    {t("incomeLogTitle")}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                    {periodIncome.count === 1
                      ? t("incomeLogCountOne")
                      : fill(t("incomeLogCount"), {
                          n: String(periodIncome.count),
                        })}
                  </p>
                </div>
                <div className="shrink-0 text-end">
                  <p className="text-base font-bold tabular-nums text-pos">
                    <Money
                      amount={periodIncome.total}
                      currency={currency}
                      locale={locale}
                    />
                  </p>
                  <p className="mt-0.5 text-caption font-semibold text-pos opacity-80">
                    {t("incomeLogOpenDetails")}
                  </p>
                </div>
                <span
                  className="shrink-0 text-xl text-[var(--muted)] transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
                  aria-hidden
                >
                  ›
                </span>
              </Link>
            ) : null}

            {active?.kind === "PERSONAL" && cashWithdrawals ? (
              <Link
                href={`/cash-withdrawals?period=${encodeURIComponent(monthKey)}`}
                className="group flex min-h-[4.75rem] items-center gap-3 px-4 py-3 transition hover:bg-[var(--panel-soft)] active:bg-[var(--panel-soft)]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-[var(--accent-b-soft)] text-lg font-bold text-[var(--accent-b-text)]">
                  −
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-semibold text-[var(--foreground)]">
                    {t("cashWithdrawalsTitle")}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                    {cashWithdrawals.count === 1
                      ? t("cashWithdrawalsCountOne")
                      : fill(t("cashWithdrawalsCount"), {
                          n: String(cashWithdrawals.count),
                        })}
                  </p>
                </div>
                <div className="shrink-0 text-end">
                  <p className="text-base font-bold tabular-nums text-[var(--foreground)]">
                    <Money
                      amount={cashWithdrawals.total}
                      currency={currency}
                      locale={locale}
                    />
                  </p>
                  <p className="mt-0.5 text-caption font-semibold text-[var(--accent-b-text)]">
                    {t("cashWithdrawalsOpenDetails")}
                  </p>
                </div>
                <span
                  className="shrink-0 text-xl text-[var(--muted)] transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
                  aria-hidden
                >
                  ›
                </span>
              </Link>
            ) : null}

            {savingsLogHref ? (
              <Link
                href={savingsLogHref}
                className="group flex min-h-[4.75rem] items-center gap-3 px-4 py-3 transition hover:bg-[var(--panel-soft)] active:bg-[var(--panel-soft)]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-tint-amber text-lg font-bold text-warn">
                  −
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-semibold text-[var(--foreground)]">
                    {t("savingsSpendLog")}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[var(--muted)]">
                    {t("savingsSpendLogHint")}
                  </p>
                </div>
                <div className="shrink-0 text-end">
                  <p className="text-base font-bold tabular-nums text-fg">
                    <Money
                      amount={outFromSavings}
                      currency={currency}
                      locale={locale}
                    />
                  </p>
                  <p className="mt-0.5 text-caption font-semibold text-warn">
                    {t("savingsSpendOpenDetails")}
                  </p>
                </div>
                <span
                  className="shrink-0 text-xl text-[var(--muted)] transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
                  aria-hidden
                >
                  ›
                </span>
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}

      <div className="mt-6">
        <h2 className="text-lg font-bold tracking-tight">{t("spendExplorer")}</h2>
        <p className="mt-0.5 text-sm text-[var(--muted)]">{t("pickGroupsHint")}</p>
      </div>

      {cats.length > 0 ? (
        <section className="surface mt-3 overflow-hidden rounded-card">
          <div className="border-b border-line px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => pickTop(3)}
                disabled={cats.length === 0}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                  selectionActive &&
                  selectedGroups.length === Math.min(3, cats.length) &&
                  cats.slice(0, 3).every((c) => selectedSet.has(catKey(c)))
                    ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                    : "bg-[var(--panel-soft)] text-[var(--foreground)]"
                }`}
              >
                {t("topThreeGroups")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedGroups(cats.map(catKey));
                }}
                disabled={cats.length === 0}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                  selectionActive && selectedGroups.length === cats.length
                    ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                    : "bg-[var(--panel-soft)] text-[var(--foreground)]"
                }`}
              >
                {t("selectAllGroups")}
              </button>
              <button
                type="button"
                aria-pressed={excludeCommitments}
                onClick={() => setExcludeCommitments((v) => !v)}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                  excludeCommitments
                    ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                    : "bg-[var(--panel-soft)] text-[var(--foreground)]"
                }`}
                title={t("withoutCommitmentsHint")}
              >
                {t("withoutCommitments")}
              </button>
              {selectionActive ? (
                <button
                  type="button"
                  onClick={() => setSelectedGroups([])}
                  className="ms-auto rounded-full px-3 py-1.5 text-sm font-semibold text-neg"
                >
                  {t("clearSelection")}
                </button>
              ) : null}
            </div>
            {excludeCommitments ? (
              <p className="mt-2 text-xs leading-snug text-[var(--muted)]">
                {t("withoutCommitmentsHint")}
              </p>
            ) : null}

            <div className="mt-3 grid grid-cols-2 gap-2">
              {cats.map((c) => {
                const key = catKey(c);
                const on = selectedSet.has(key);
                const shareBase =
                  selectionActive && on && selectedTotal > 0
                    ? selectedTotal
                    : totalOut;
                const pct =
                  shareBase > 0 ? Math.round((c.total / shareBase) * 100) : 0;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleGroup(key)}
                    aria-pressed={on}
                    className={`relative flex min-h-[5.25rem] flex-col rounded-control border p-3 text-start transition ${
                      on
                        ? "border-transparent bg-[var(--panel-soft)]"
                        : "border-[var(--input-border)] bg-[var(--surface-bg)]"
                    }`}
                    style={
                      on
                        ? { boxShadow: `0 0 0 2px ${c.color}` }
                        : undefined
                    }
                  >
                    <span className="flex items-start justify-between gap-1.5">
                      <span className="line-clamp-2 min-w-0 text-sm font-bold leading-snug">
                        {c.emoji ? `${c.emoji} ` : ""}
                        {categoryLabel(c, locale, t)}
                      </span>
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-caption font-bold ${
                          on
                            ? "text-white"
                            : "border border-[var(--input-border)] text-transparent"
                        }`}
                        style={on ? { background: c.color } : undefined}
                        aria-hidden
                      >
                        ✓
                      </span>
                    </span>
                    <span className="mt-auto pt-2">
                      <span className="block text-sm font-semibold tabular-nums">
                        {hideAggregates ? (
                          "••••"
                        ) : (
                          <Money
                            amount={c.total}
                            currency={currency}
                            locale={locale}
                          />
                        )}
                      </span>
                      {!hideAggregates && pct > 0 ? (
                        <span className="mt-0.5 block text-caption text-[var(--muted)]">
                          {selectionActive && on
                            ? t("ofSelection", { pct: String(pct) })
                            : t("ofPeriod", { pct: String(pct) })}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="px-4 py-4">
            {selectionActive ? (
              <div className="rounded-control bg-[var(--panel-soft)] px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-[var(--muted)]">
                        {t("nGroupsSelected", {
                          n: String(selectedGroups.length),
                        })}
                      </p>
                      <p className="mt-0.5 text-sm font-medium">
                        {t("selectedSpend")}
                      </p>
                      <p className="mt-1 text-3xl font-bold tracking-tight text-neg">
                        {hideAggregates ? (
                          "••••"
                        ) : (
                          <Money
                            amount={selectedTotal}
                            currency={currency}
                            locale={locale}
                          />
                        )}
                      </p>
                    </div>
                    {!hideAggregates && totalOut > 0 ? (
                      <ShareRing
                        pct={Math.round((selectedTotal / totalOut) * 100)}
                        label={t("periodShareLabel")}
                      />
                    ) : null}
                  </div>

                  {!hideAggregates && selectedTotal > 0 ? (
                    <div className="mt-3">
                      <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--surface-bg)]">
                        {selectedCats.map((c) => (
                          <div
                            key={catKey(c)}
                            title={categoryLabel(c, locale, t)}
                            style={{
                              width: `${(c.total / selectedTotal) * 100}%`,
                              background: c.color,
                            }}
                          />
                        ))}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                        {selectedCats.map((c) => (
                          <button
                            key={catKey(c)}
                            type="button"
                            onClick={() => unselectGroup(catKey(c))}
                            className="inline-flex max-w-full items-center gap-1.5 text-xs font-medium"
                          >
                            <span
                              className="inline-block h-2 w-2 shrink-0 rounded-full"
                              style={{ background: c.color }}
                              aria-hidden
                            />
                            <span className="min-w-0 truncate">
                              {categoryLabel(c, locale, t)}
                            </span>
                            <span className="shrink-0 text-[var(--muted)]">
                              {Math.round((c.total / selectedTotal) * 100)}%
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {!hideAggregates &&
                  selectedCats.some(
                    (c) => (c.children?.length ?? 0) > 0,
                  ) ? (
                    <div className="mt-4 space-y-2.5">
                      <p className="text-xs font-medium text-[var(--muted)]">
                        {t("selectionBreakdown")}
                      </p>
                      {[...selectedCats]
                        .sort((a, b) => b.total - a.total)
                        .map((group) => {
                          const kids = group.children ?? [];
                          const gKey = catKey(group);
                          const groupShare =
                            selectedTotal > 0
                              ? Math.round((group.total / selectedTotal) * 100)
                              : 0;
                          const expanded = expandedSubs.includes(gKey);
                          const visible = expanded ? kids : kids.slice(0, 4);
                          const maxKid = Math.max(
                            1,
                            ...kids.map((k) => k.total),
                          );
                          const hasRealSubs = kids.some(
                            (k) => k.categoryId !== group.categoryId,
                          );

                          return (
                            <div
                              key={gKey}
                              className="overflow-hidden rounded-control bg-[var(--surface-bg)]"
                            >
                              <div className="flex items-stretch">
                                <span
                                  className="w-1.5 shrink-0"
                                  style={{ background: group.color }}
                                  aria-hidden
                                />
                                <div className="min-w-0 flex-1 px-3 py-2.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-bold">
                                        {group.emoji ? `${group.emoji} ` : ""}
                                        {categoryLabel(group, locale, t)}
                                      </p>
                                      <p className="mt-0.5 text-xs text-[var(--muted)]">
                                        {fill(t("ofSelection"), {
                                          pct: String(groupShare),
                                        })}
                                      </p>
                                    </div>
                                    <p className="shrink-0 text-sm font-semibold tabular-nums text-neg">
                                      <Money
                                        amount={group.total}
                                        currency={currency}
                                        locale={locale}
                                      />
                                    </p>
                                  </div>

                                  {kids.length === 0 || !hasRealSubs ? (
                                    <p className="mt-2 text-xs text-[var(--muted)]">
                                      {t("allInGroupDirect")}
                                    </p>
                                  ) : (
                                    <ul className="mt-2.5 space-y-1.5">
                                      {visible.map((kid) => {
                                        const direct =
                                          kid.categoryId === group.categoryId;
                                        const pct =
                                          group.total > 0
                                            ? Math.round(
                                                (kid.total / group.total) * 100,
                                              )
                                            : 0;
                                        const barPct = Math.max(
                                          6,
                                          Math.round(
                                            (kid.total / maxKid) * 100,
                                          ),
                                        );
                                        const label = direct
                                          ? t("subcategoryDirect")
                                          : categoryLabel(kid, locale, t);
                                        const logHref = kid.categoryId
                                          ? `/analytics/category-log?${new URLSearchParams(
                                              {
                                                cats:
                                                  group.categoryId ||
                                                  kid.categoryId,
                                                from,
                                                to,
                                                ...(direct
                                                  ? {}
                                                  : {
                                                      leaf: kid.categoryId,
                                                    }),
                                                ...(excludeCommitments
                                                  ? {
                                                      excludeCommitments: "1",
                                                    }
                                                  : {}),
                                              },
                                            ).toString()}`
                                          : null;
                                        const row = (
                                          <>
                                            <span className="flex min-w-0 items-center gap-1.5">
                                              {kid.emoji && !direct ? (
                                                <span
                                                  className="shrink-0 text-xs"
                                                  aria-hidden
                                                >
                                                  {kid.emoji}
                                                </span>
                                              ) : (
                                                <span
                                                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                                                  style={{
                                                    background: group.color,
                                                    opacity: direct ? 0.45 : 1,
                                                  }}
                                                  aria-hidden
                                                />
                                              )}
                                              <span className="min-w-0 truncate text-xs font-medium">
                                                {label}
                                              </span>
                                            </span>
                                            <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                                              <span className="text-xs font-semibold">
                                                <Money
                                                  amount={kid.total}
                                                  currency={currency}
                                                  locale={locale}
                                                />
                                              </span>
                                              <span className="text-caption text-[var(--muted)]">
                                                {fill(t("ofThisGroup"), {
                                                  pct: String(pct),
                                                })}
                                              </span>
                                            </span>
                                            <span
                                              className="col-span-2 mt-0.5 h-1 overflow-hidden rounded-full bg-[var(--panel-soft)]"
                                              aria-hidden
                                            >
                                              <span
                                                className="block h-full rounded-full"
                                                style={{
                                                  width: `${barPct}%`,
                                                  background: group.color,
                                                  opacity: 0.85,
                                                }}
                                              />
                                            </span>
                                          </>
                                        );
                                        return (
                                          <li key={kid.categoryId}>
                                            {logHref ? (
                                              <Link
                                                href={logHref}
                                                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 rounded-tile px-1 py-1 transition hover:bg-[var(--panel-soft)] active:scale-[0.99]"
                                              >
                                                {row}
                                              </Link>
                                            ) : (
                                              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 px-1 py-1">
                                                {row}
                                              </div>
                                            )}
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}

                                  {hasRealSubs && kids.length > 4 ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedSubs((prev) =>
                                          expanded
                                            ? prev.filter((k) => k !== gKey)
                                            : [...prev, gKey],
                                        )
                                      }
                                      className="mt-2 text-xs font-semibold text-[var(--muted)] underline-offset-2 hover:underline"
                                    >
                                      {expanded
                                        ? t("showLessSubs")
                                        : fill(t("showAllSubs"), {
                                            n: String(kids.length),
                                          })}
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  ) : null}

                  {selectedCats.some((c) => c.categoryId) ? (
                    <Link
                      href={`/analytics/category-log?${new URLSearchParams({
                        cats: selectedCats
                          .map((c) => c.categoryId)
                          .filter(Boolean)
                          .join(","),
                        from,
                        to,
                        ...(excludeCommitments
                          ? { excludeCommitments: "1" }
                          : {}),
                      }).toString()}`}
                      className="mt-3 flex w-full items-center justify-center rounded-control bg-[var(--accent-a)] px-4 py-3 text-base font-bold text-[var(--accent-a-fg)] transition hover:opacity-95 active:scale-[0.99]"
                    >
                      {t("seeLogs")}
                    </Link>
                  ) : null}
              </div>
            ) : (
              <p className="text-sm text-[var(--muted)]">{t("pickGroupsEmpty")}</p>
            )}
          </div>
        </section>
      ) : null}

      {active?.kind === "HOUSE" ? (
        <>
          <h2 className="mt-8 text-xl font-semibold">{t("whoRecorded")}</h2>
          <Hint>{t("whoRecordedHint")}</Hint>
          <ul className="mt-3 space-y-2">
            {members.map((m) => (
              <li
                key={`${m.name}-${m.type}`}
                className="list-row flex justify-between"
              >
                <span>
                  {labelFor(m.name, t)} ·{" "}
                  {m.type === "EXPENSE" ? t("paidVerb") : t("receivedVerb")}
                </span>
                <span className="font-semibold">
                  {hideAggregates ? (
                    "••••"
                  ) : (
                    <Money
                      amount={m.total}
                      currency={currency}
                      locale={locale}
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <BottomNav />
    </PageShell>
  );
}
