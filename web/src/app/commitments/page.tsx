"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api, parseAmount, todayISO } from "@/lib/api";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { Money } from "@/components/Money";
import { useI18n } from "@/components/I18nProvider";
import { useBooks } from "@/components/BooksProvider";
import { useToast } from "@/components/Toast";
import { householdPath } from "@/lib/space";
import { Hint } from "@/components/Hint";
import { ItemDate } from "@/components/ItemDate";
import { CategoryPicker } from "@/components/CategoryPicker";
import {
  isCashWallet,
  isCurrentWallet,
  sortCashWallets,
} from "@/lib/wallets";
import { fill, categoryLabel, type MessageKey } from "@/lib/i18n";
import { HIDDEN_EXPENSE_CATEGORIES } from "@/lib/category-visibility";
import { useCalendarClock } from "@/hooks/useCalendarClock";
import { budgetMonthRange, shiftBudgetMonthKey } from "@/lib/calendar";

type Account = { id: string; name: string; type?: string };
type Category = {
  id: string;
  name: string;
  nameAr?: string | null;
  kind: "EXPENSE" | "INCOME" | "PEER";
  parentId?: string | null;
  color?: string | null;
  emoji?: string | null;
};

type SubStatus =
  | "paid"
  | "skipped"
  | "due"
  | "upcoming"
  | "overdue"
  | "scheduled";
type SubKind = "SUBSCRIPTION" | "INSTALLMENT" | "CHARITY" | "OTHER";

const KIND_OPTIONS: SubKind[] = [
  "SUBSCRIPTION",
  "INSTALLMENT",
  "CHARITY",
  "OTHER",
];

type Subscription = {
  id: string;
  name: string;
  amount: number;
  billingDay: number;
  kind: SubKind;
  totalInstallments: number | null;
  installmentsPaid: number;
  remainingInstallments: number | null;
  startPeriodKey: string;
  categoryId: string;
  accountId: string;
  note: string;
  color: string;
  active: boolean;
  dueOn: string;
  status: SubStatus;
  category: {
    id: string;
    name: string;
    nameAr?: string | null;
    color: string;
    emoji?: string | null;
  };
  account: { id: string; name: string };
  payment: {
    id: string;
    periodKey: string;
    amount: number;
    paidOn: string;
    transactionId: string;
  } | null;
  skip: {
    id: string;
    periodKey: string;
    createdAt: string;
  } | null;
};

function stillNeedsInstallmentPayment(s: Subscription) {
  return (
    s.kind === "INSTALLMENT" &&
    !s.active &&
    s.totalInstallments != null &&
    s.installmentsPaid < s.totalInstallments
  );
}

type SubsSummary = {
  periodKey: string;
  periodFrom: string;
  periodTo: string;
  monthlyTotal: number;
  paidCount: number;
  unpaidCount: number;
  paidAmount: number;
  dueAmount: number;
  subscriptions: Subscription[];
};

const ACCENT_COLORS = [
  "#4f46e5",
  "#0369a1",
  "#0f766e",
  "#b45309",
  "#be123c",
  "#7c3aed",
];

function ProgressRing({
  paid,
  total,
  color,
  shortCaption,
  caption,
}: {
  paid: number;
  total: number;
  color: string;
  shortCaption: string;
  caption: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative h-[5.75rem] w-[5.75rem] shrink-0">
        <svg viewBox="0 0 88 88" className="h-full w-full -rotate-90" aria-hidden>
          <circle
            cx="44"
            cy="44"
            r={r}
            fill="none"
            stroke="var(--panel-soft)"
            strokeWidth="9"
          />
          <circle
            cx="44"
            cy="44"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-lg font-bold tabular-nums leading-none text-[var(--foreground)]">
            {shortCaption}
          </span>
        </div>
      </div>
      <p className="max-w-[14rem] text-center text-sm font-semibold leading-snug text-[var(--muted)]">
        {caption}
      </p>
    </div>
  );
}

function kindLabel(kind: SubKind, t: (key: MessageKey) => string) {
  if (kind === "INSTALLMENT") return t("subsKindInstallment");
  if (kind === "CHARITY") return t("subsKindCharity");
  if (kind === "OTHER") return t("subsKindOther");
  return t("subsKindSubscription");
}

function monthLabel(key: string, locale: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(
    locale === "ar" ? "ar" : "en",
    { month: "long", year: "numeric" },
  );
}

function shortDayMonth(iso: string, locale: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(
    locale === "ar" ? "ar" : "en",
    { day: "numeric", month: "short" },
  );
}

/** Human label for a budget period key (respects payday start day). */
function periodLabel(key: string, startDay: number, locale: string) {
  if (startDay <= 1) return monthLabel(key, locale);
  const { from, to } = budgetMonthRange(key, startDay);
  return `${shortDayMonth(from, locale)} – ${shortDayMonth(to, locale)}`;
}

function periodOptionsAround(center: string, before = 18, after = 12) {
  const keys: string[] = [];
  for (let i = -before; i <= after; i += 1) {
    keys.push(shiftBudgetMonthKey(center, i));
  }
  return keys;
}

/**
 * Budget-period month control.
 * Uses visible arrows + a real select (no invisible overlay) so iOS can’t
 * pick the neighboring month by mistake.
 */
function PeriodMonthPicker({
  value,
  onChange,
  locale,
  startDay,
  choices,
  currentKey,
  thisPeriodLabel,
  withArrows = true,
}: {
  value: string;
  onChange: (key: string) => void;
  locale: "ar" | "en";
  startDay: number;
  choices: string[];
  currentKey?: string;
  thisPeriodLabel?: string;
  withArrows?: boolean;
}) {
  const options = choices.includes(value)
    ? choices
    : periodOptionsAround(value);
  const title = periodLabel(value, startDay, locale);

  const isCurrent = Boolean(currentKey && value === currentKey);

  return (
    <div className="w-full space-y-2">
      <section className="surface rounded-card px-2 py-3">
        <div className="flex items-center gap-1">
          {withArrows ? (
            <button
              type="button"
              aria-label="Previous period"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-[var(--foreground)] transition hover:bg-[var(--panel-soft)]"
              onClick={() => onChange(shiftBudgetMonthKey(value, -1))}
            >
              ‹
            </button>
          ) : null}
          <div className="min-w-0 flex-1 py-1 text-center">
            <p className="truncate text-base font-bold tabular-nums text-[var(--foreground)]">
              {title}
            </p>
          </div>
          {withArrows ? (
            <button
              type="button"
              aria-label="Next period"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-[var(--foreground)] transition hover:bg-[var(--panel-soft)]"
              onClick={() => onChange(shiftBudgetMonthKey(value, 1))}
            >
              ›
            </button>
          ) : null}
        </div>
        {currentKey && thisPeriodLabel ? (
          <div className="mt-2 flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (!isCurrent) onChange(currentKey);
              }}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
                isCurrent
                  ? "pointer-events-none bg-[var(--panel-soft)] text-[var(--muted)]"
                  : "bg-[var(--accent-b-soft)] text-[var(--accent-b-text)]"
              }`}
            >
              {thisPeriodLabel}
            </button>
          </div>
        ) : null}
      </section>
      <select
        className="field w-full !rounded-control text-sm"
        value={value}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value);
        }}
        aria-label={title}
      >
        {options.map((key) => (
          <option key={key} value={key}>
            {periodLabel(key, startDay, locale)}
            {currentKey && key === currentKey && thisPeriodLabel
              ? ` · ${thisPeriodLabel}`
              : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Prefer the matching seeded category for each commitment kind. */
function categoryIdForKind(kind: SubKind, cats: Category[]): string | undefined {
  const preferred: Record<SubKind, string[]> = {
    SUBSCRIPTION: ["Subscriptions"],
    CHARITY: ["Charity & sadaqah", "Charity"],
    INSTALLMENT: ["Installments"],
    OTHER: ["Other"],
  };
  for (const name of preferred[kind]) {
    const hit = cats.find(
      (c) =>
        c.kind === "EXPENSE" &&
        !HIDDEN_EXPENSE_CATEGORIES.has(c.name) &&
        (c.name === name || c.name.toLowerCase() === name.toLowerCase()),
    );
    if (hit) return hit.id;
  }
  return undefined;
}

export default function SubscriptionsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { personal, setKind, budgetMonthStartDay } = useBooks();
  const currency = personal?.currency ?? "EGP";
  const hid = personal?.householdId ?? "";
  const cal = useCalendarClock(budgetMonthStartDay);

  const [period, setPeriod] = useState(cal.monthKey);
  const [data, setData] = useState<SubsSummary | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [billingDay, setBillingDay] = useState(1);
  const [kind, setKindForm] = useState<SubKind>("SUBSCRIPTION");
  const [totalInstallments, setTotalInstallments] = useState("");
  const [startPeriodKey, setStartPeriodKey] = useState(cal.monthKey);
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [note, setNote] = useState("");
  const [color, setColor] = useState(ACCENT_COLORS[0]);
  const [showAdd, setShowAdd] = useState(false);

  const [confirmPayId, setConfirmPayId] = useState("");
  const [payAccountId, setPayAccountId] = useState("");
  const [payingId, setPayingId] = useState("");
  const [unpayingId, setUnpayingId] = useState("");
  const [confirmUnpayId, setConfirmUnpayId] = useState("");
  const [confirmSkipId, setConfirmSkipId] = useState("");
  const [skippingId, setSkippingId] = useState("");
  const [unskippingId, setUnskippingId] = useState("");
  const [editId, setEditId] = useState("");
  const [editName, setEditName] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDay, setEditDay] = useState(1);
  const [editKind, setEditKind] = useState<SubKind>("SUBSCRIPTION");
  const [editTotalInstallments, setEditTotalInstallments] = useState("");
  const [editStartPeriodKey, setEditStartPeriodKey] = useState(cal.monthKey);
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editAccountId, setEditAccountId] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editColor, setEditColor] = useState(ACCENT_COLORS[0]);
  const [deletingId, setDeletingId] = useState("");
  const [togglingId, setTogglingId] = useState("");

  const startMonthChoices = useMemo(
    () => periodOptionsAround(cal.monthKey),
    [cal.monthKey],
  );
  const expenseCats = useMemo(
    () =>
      categories.filter(
        (c) => c.kind === "EXPENSE" && !HIDDEN_EXPENSE_CATEGORIES.has(c.name),
      ),
    [categories],
  );

  function applyKindCategory(
    nextKind: SubKind,
    setCat: (id: string) => void,
    cats: Category[] = categories,
  ) {
    const id = categoryIdForKind(nextKind, cats);
    if (id) setCat(id);
  }

  function selectAddKind(next: SubKind) {
    setKindForm(next);
    applyKindCategory(next, setCategoryId);
    if (next !== "INSTALLMENT") setTotalInstallments("");
  }

  function selectEditKind(next: SubKind) {
    setEditKind(next);
    applyKindCategory(next, setEditCategoryId);
    if (next !== "INSTALLMENT") setEditTotalInstallments("");
  }

  function load(householdId: string, periodKey: string) {
    const asOf = todayISO();
    return Promise.all([
      api<SubsSummary>(
        householdPath(
          householdId,
          `/subscriptions?period=${periodKey}&asOf=${asOf}`,
        ),
      ),
      api<Account[]>(householdPath(householdId, "/accounts")),
      api<Category[]>(householdPath(householdId, "/categories")),
    ]).then(([summary, list, cats]) => {
      setData(summary);
      const cash = sortCashWallets(list.filter(isCashWallet));
      setAccounts(cash);
      setCategories(cats);
      const current = cash.find(isCurrentWallet) ?? cash[0];
      if (current) {
        setAccountId((prev) => prev || current.id);
      }
      setCategoryId((prev) => {
        if (prev) return prev;
        return (
          categoryIdForKind("SUBSCRIPTION", cats) ||
          cats.find(
            (c) =>
              c.kind === "EXPENSE" && !HIDDEN_EXPENSE_CATEGORIES.has(c.name),
          )?.id ||
          ""
        );
      });
    });
  }

  useEffect(() => {
    // Sync when payday setting loads/changes — don't yank browsing on clock ticks.
    setPeriod(cal.monthKey);
    setStartPeriodKey(cal.monthKey);
  }, [budgetMonthStartDay, personal?.householdId]);

  useEffect(() => {
    if (!personal) return;
    setKind("PERSONAL");
    load(personal.householdId, period).catch((e) => setError(e.message));
  }, [personal?.householdId, period]);

  const unpaid = useMemo(
    () =>
      (data?.subscriptions ?? [])
        .filter(
          (s) =>
            s.status !== "paid" &&
            s.status !== "skipped" &&
            s.status !== "scheduled" &&
            (s.active || stillNeedsInstallmentPayment(s)),
        )
        .sort((a, b) => {
          const rank = (s: SubStatus) =>
            s === "overdue" ? 0 : s === "due" ? 1 : 2;
          return rank(a.status) - rank(b.status) || a.dueOn.localeCompare(b.dueOn);
        }),
    [data],
  );
  const scheduled = useMemo(
    () =>
      (data?.subscriptions ?? []).filter(
        (s) => s.active && s.status === "scheduled",
      ),
    [data],
  );
  const paid = useMemo(
    () =>
      (data?.subscriptions ?? []).filter((s) => s.status === "paid"),
    [data],
  );
  const skipped = useMemo(
    () =>
      (data?.subscriptions ?? []).filter((s) => s.status === "skipped"),
    [data],
  );
  const closedInstallments = useMemo(
    () =>
      (data?.subscriptions ?? []).filter(
        (s) =>
          !s.active &&
          s.kind === "INSTALLMENT" &&
          s.status !== "paid" &&
          s.status !== "skipped" &&
          !stillNeedsInstallmentPayment(s),
      ),
    [data],
  );

  function statusLabel(status: SubStatus) {
    if (status === "paid") return t("subsStatusPaid");
    if (status === "skipped") return t("subsStatusSkipped");
    if (status === "overdue") return t("subsStatusOverdue");
    if (status === "due") return t("subsStatusDue");
    if (status === "scheduled") return t("subsStatusScheduled");
    return t("subsStatusUpcoming");
  }

  function dayChip(
    value: string | null | undefined,
    tone: "paid" | "due" | "overdue" | "default" = "default",
  ) {
    if (!value) return null;
    return (
      <ItemDate
        value={value}
        locale={locale}
        todayLabel={t("today")}
        yesterdayLabel={t("yesterday")}
        tone={tone}
      />
    );
  }

  function withPeriod(path: string) {
    const sep = path.includes("?") ? "&" : "?";
    return `${path}${sep}period=${encodeURIComponent(period)}&asOf=${encodeURIComponent(todayISO())}`;
  }

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    if (!personal) return;
    const amt = parseAmount(amount);
    if (!name.trim()) {
      setError(t("subsNameHint"));
      return;
    }
    if (!(amt > 0)) {
      setError(t("subsAmountHint"));
      return;
    }
    if (!categoryId || !accountId) {
      setError(t("subsPickWalletCat"));
      return;
    }
    const monthsRaw = totalInstallments.trim();
    const installments =
      kind === "INSTALLMENT" && monthsRaw
        ? Math.trunc(Number(monthsRaw))
        : undefined;
    if (
      kind === "INSTALLMENT" &&
      monthsRaw &&
      !(installments && installments >= 1)
    ) {
      setError(t("subsInstallmentsHint"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await api<SubsSummary>(
        withPeriod(householdPath(personal.householdId, "/subscriptions")),
        {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            amount: amt,
            billingDay,
            kind,
            startPeriodKey,
            ...(kind === "INSTALLMENT" && installments
              ? { totalInstallments: installments }
              : {}),
            categoryId,
            accountId,
            note: note.trim() || undefined,
            color,
          }),
        },
      );
      setData(next);
      setName("");
      setAmount("");
      setNote("");
      setKindForm("SUBSCRIPTION");
      setTotalInstallments("");
      setStartPeriodKey(cal.monthKey);
      applyKindCategory("SUBSCRIPTION", setCategoryId);
      setShowAdd(false);
      setColor(
        ACCENT_COLORS[(next.subscriptions.length || 0) % ACCENT_COLORS.length],
      );
      toast.success(t("actionSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  function openPay(sub: Subscription) {
    setConfirmPayId(sub.id);
    setConfirmUnpayId("");
    setConfirmSkipId("");
    setPayAccountId(sub.accountId || accountId);
    setError("");
  }

  function openSkip(sub: Subscription) {
    setConfirmSkipId(sub.id);
    setConfirmPayId("");
    setConfirmUnpayId("");
    setError("");
  }

  async function confirmPay(id: string) {
    if (!personal) return;
    setPayingId(id);
    setError("");
    try {
      const next = await api<SubsSummary>(
        householdPath(personal.householdId, `/subscriptions/${id}/pay`),
        {
          method: "POST",
          body: JSON.stringify({
            accountId: payAccountId || undefined,
            periodKey: period,
            ...(period === cal.monthKey ? { occurredOn: todayISO() } : {}),
          }),
        },
      );
      setData(next);
      setConfirmPayId("");
      toast.success(t("actionDone"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setPayingId("");
    }
  }

  async function confirmUnpay(id: string) {
    if (!personal) return;
    setUnpayingId(id);
    setError("");
    try {
      const next = await api<SubsSummary>(
        householdPath(personal.householdId, `/subscriptions/${id}/unpay`),
        {
          method: "POST",
          body: JSON.stringify({ periodKey: period }),
        },
      );
      setData(next);
      setConfirmUnpayId("");
      toast.success(t("actionDone"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setUnpayingId("");
    }
  }

  async function confirmSkip(id: string) {
    if (!personal) return;
    setSkippingId(id);
    setError("");
    try {
      const next = await api<SubsSummary>(
        householdPath(personal.householdId, `/subscriptions/${id}/skip`),
        {
          method: "POST",
          body: JSON.stringify({ periodKey: period }),
        },
      );
      setData(next);
      setConfirmSkipId("");
      toast.success(t("actionDone"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setSkippingId("");
    }
  }

  async function confirmUnskip(id: string) {
    if (!personal) return;
    setUnskippingId(id);
    setError("");
    try {
      const next = await api<SubsSummary>(
        householdPath(personal.householdId, `/subscriptions/${id}/unskip`),
        {
          method: "POST",
          body: JSON.stringify({ periodKey: period }),
        },
      );
      setData(next);
      toast.success(t("actionDone"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setUnskippingId("");
    }
  }

  function openEdit(sub: Subscription) {
    setEditId(sub.id);
    setEditName(sub.name);
    setEditAmount(String(sub.amount));
    setEditDay(sub.billingDay);
    setEditKind(sub.kind ?? "SUBSCRIPTION");
    setEditTotalInstallments(
      sub.totalInstallments != null ? String(sub.totalInstallments) : "",
    );
    setEditStartPeriodKey(sub.startPeriodKey || period);
    setEditCategoryId(sub.categoryId);
    setEditAccountId(sub.accountId);
    setEditNote(sub.note);
    setEditColor(sub.color);
    setConfirmPayId("");
    setConfirmSkipId("");
    setError("");
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!personal || !editId) return;
    const amt = parseAmount(editAmount);
    if (!editName.trim() || !(amt > 0)) {
      setError(t("subsAmountHint"));
      return;
    }
    const monthsRaw = editTotalInstallments.trim();
    const installments =
      editKind === "INSTALLMENT" && monthsRaw
        ? Math.trunc(Number(monthsRaw))
        : null;
    if (
      editKind === "INSTALLMENT" &&
      monthsRaw &&
      !(installments && installments >= 1)
    ) {
      setError(t("subsInstallmentsHint"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await api<SubsSummary>(
        withPeriod(
          householdPath(personal.householdId, `/subscriptions/${editId}`),
        ),
        {
          method: "PATCH",
          body: JSON.stringify({
            name: editName.trim(),
            amount: amt,
            billingDay: editDay,
            kind: editKind,
            startPeriodKey: editStartPeriodKey,
            totalInstallments: editKind === "INSTALLMENT" ? installments : null,
            categoryId: editCategoryId,
            accountId: editAccountId,
            note: editNote.trim(),
            color: editColor,
          }),
        },
      );
      setData(next);
      setEditId("");
      toast.success(t("actionSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  async function setInstallmentActive(id: string, active: boolean) {
    if (!personal) return;
    setTogglingId(id);
    setError("");
    try {
      const next = await api<SubsSummary>(
        withPeriod(
          householdPath(personal.householdId, `/subscriptions/${id}`),
        ),
        {
          method: "PATCH",
          body: JSON.stringify({ active }),
        },
      );
      setData(next);
      setConfirmPayId("");
      setConfirmUnpayId("");
      setConfirmSkipId("");
      toast.success(t("actionDone"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setTogglingId("");
    }
  }

  async function onDelete(id: string) {
    if (!personal) return;
    setDeletingId(id);
    setError("");
    try {
      const next = await api<SubsSummary>(
        withPeriod(
          householdPath(personal.householdId, `/subscriptions/${id}`),
        ),
        { method: "DELETE" },
      );
      setData(next);
      if (editId === id) setEditId("");
      toast.success(t("actionDeleted"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setDeletingId("");
    }
  }

  if (!personal) {
    return (
      <PageShell>
        <p className="page-title">{t("navSubs")}</p>
        <Hint>{t("pleaseLogin")}</Hint>
        <BottomNav />
      </PageShell>
    );
  }

  const paidN = data?.paidCount ?? 0;
  const unpaidN = data?.unpaidCount ?? 0;
  const total = paidN + unpaidN;
  const accent = "var(--accent-b, #0369a1)";

  function installmentProgress(sub: Subscription) {
    if (sub.kind !== "INSTALLMENT") return null;
    if (sub.totalInstallments != null) {
      const left = sub.remainingInstallments ?? 0;
      if (left <= 0) {
        return fill(t("subsInstallmentsLeft"), {
          n: "0",
          total: String(sub.totalInstallments),
        });
      }
      if (left === 1) {
        return t("subsInstallmentDone");
      }
      return fill(t("subsInstallmentsLeft"), {
        n: String(left),
        total: String(sub.totalInstallments),
      });
    }
    if (sub.installmentsPaid > 0) {
      return `${sub.installmentsPaid} · ${t("subsInstallmentOpen")}`;
    }
    return t("subsInstallmentOpen");
  }

  return (
    <PageShell>
      <Link
        href="/tools"
        className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[var(--accent-b-text)]"
      >
        ← {t("toolsTitle")}
      </Link>

      <header className="mt-1">
        <h1 className="page-title">{t("navSubs")}</h1>
        <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
          {t("subsPageHint")}
        </p>
      </header>

      <div className="mt-4">
        <PeriodMonthPicker
          value={period}
          onChange={setPeriod}
          locale={locale}
          startDay={budgetMonthStartDay}
          choices={startMonthChoices}
          currentKey={cal.monthKey}
          thisPeriodLabel={t("subsThisPeriod")}
        />
      </div>

      {error ? (
        <p className="mt-3 rounded-control bg-neg-soft px-4 py-3 text-sm text-neg">
          {error}
        </p>
      ) : null}

      {data ? (
        <section className="surface mt-4 overflow-hidden rounded-card p-4">
          <div className="flex justify-center">
            <ProgressRing
              paid={paidN}
              total={total}
              color={accent}
              shortCaption={fill(t("subsPaidOfShort"), {
                paid: String(paidN),
                total: String(total),
              })}
              caption={fill(t("subsPaidOf"), {
                paid: String(paidN),
                total: String(total),
              })}
            />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-control bg-[var(--panel-soft)] px-2 py-2.5">
              <p className="text-caption font-medium uppercase tracking-wide text-[var(--muted)]">
                {t("subsMonthly")}
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--foreground)]">
                <Money amount={data.monthlyTotal} currency={currency} locale={locale} />
              </p>
            </div>
            <div className="rounded-control bg-[var(--soft-emerald)] px-2 py-2.5">
              <p className="text-caption font-medium uppercase tracking-wide text-pos">
                {t("subsPaidAmount")}
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-pos">
                <Money amount={data.paidAmount} currency={currency} locale={locale} />
              </p>
            </div>
            <div className="rounded-control bg-[var(--soft-amber)] px-2 py-2.5">
              <p className="text-caption font-medium uppercase tracking-wide text-warn">
                {t("subsStillDue")}
              </p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-warn">
                <Money amount={data.dueAmount} currency={currency} locale={locale} />
              </p>
            </div>
          </div>
        </section>
      ) : (
        <p className="mt-4 text-sm text-[var(--muted)]">{t("saving")}</p>
      )}

      <button
        type="button"
        onClick={() => {
          setShowAdd((v) => {
            if (!v) setStartPeriodKey(period);
            return !v;
          });
        }}
        className="mt-4 flex min-h-12 w-full items-center justify-center rounded-control bg-[var(--accent-b)] text-base font-semibold text-[var(--accent-b-fg)] shadow-sm"
      >
        {showAdd ? t("subsCancel") : `＋ ${t("subsAdd")}`}
      </button>

      {showAdd ? (
        <form onSubmit={onAdd} className="surface mt-3 space-y-3 rounded-card p-4">
          <div>
            <p className="mb-1.5 text-sm font-medium">{t("subsKind")}</p>
            <div className="seg grid grid-cols-2 gap-1 sm:grid-cols-4">
              {KIND_OPTIONS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => selectAddKind(k)}
                  className={`seg-item ${kind === k ? "seg-active" : ""}`}
                  aria-pressed={kind === k}
                >
                  {kindLabel(k, t)}
                </button>
              ))}
            </div>
          </div>
          <label className="block text-sm font-medium">
            {t("subsName")}
            <input
              className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("subsNamePlaceholder")}
              maxLength={80}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium">
              {t("subsAmount")}
              <input
                className="amount-input mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium">
              {t("subsBillingDay")}
              <select
                className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5"
                value={billingDay}
                onChange={(e) => setBillingDay(Number(e.target.value))}
              >
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    {fill(t("subsDayN"), { n: String(d) })}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <p className="mb-1 text-sm font-medium">{t("subsStartMonth")}</p>
            <PeriodMonthPicker
              value={startPeriodKey}
              onChange={setStartPeriodKey}
              locale={locale}
              startDay={budgetMonthStartDay}
              choices={startMonthChoices}
              currentKey={cal.monthKey}
              thisPeriodLabel={t("subsThisPeriod")}
            />
            <Hint>{t("subsStartMonthHint")}</Hint>
          </div>
          {kind === "INSTALLMENT" ? (
            <label className="block text-sm font-medium">
              {t("subsTotalInstallments")}
              <input
                className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5"
                inputMode="numeric"
                value={totalInstallments}
                onChange={(e) => setTotalInstallments(e.target.value)}
                min={1}
                max={360}
              />
              <Hint>{t("subsInstallmentsHint")}</Hint>
            </label>
          ) : null}
          {expenseCats.length > 0 ? (
            <div>
              <p className="mb-1 text-sm font-medium">{t("subsCategory")}</p>
              <CategoryPicker
                categories={expenseCats}
                value={categoryId}
                onChange={setCategoryId}
              />
            </div>
          ) : null}
          <label className="block text-sm font-medium">
            {t("subsWallet")}
            <select
              className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            {t("subsNote")}
            <input
              className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
            />
          </label>
          <div>
            <p className="mb-1.5 text-sm font-medium">{t("subsColor")}</p>
            <div className="flex flex-wrap gap-2">
              {ACCENT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`h-8 w-8 rounded-full ${
                    color === c ? "ring-2 ring-offset-2 ring-[var(--input-border)]" : ""
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="flex min-h-12 w-full items-center justify-center rounded-card bg-[var(--accent-b,#0369a1)] text-base font-semibold text-white disabled:opacity-60"
          >
            {busy ? t("saving") : t("subsSave")}
          </button>
        </form>
      ) : null}

      {unpaid.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {t("subsNeedsAttention")}
          </h2>
          <ul className="mt-2 space-y-2">
            {unpaid.map((sub) => (
              <li
                key={sub.id}
                className="surface overflow-hidden rounded-card"
              >
                <div className="min-w-0 flex-1 p-3.5">
                    <div className="flex items-start gap-3">
                      <span
                        className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500"
                        aria-hidden
                      />
                      <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-semibold">
                            {sub.name}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[var(--muted)]">
                            <span>{statusLabel(sub.status)}</span>
                            {dayChip(
                              sub.dueOn,
                              sub.status === "overdue"
                                ? "overdue"
                                : sub.status === "due"
                                  ? "due"
                                  : "default",
                            )}
                            <span>
                              ·{" "}
                              {sub.kind === "INSTALLMENT" &&
                              installmentProgress(sub)
                                ? installmentProgress(sub)
                                : kindLabel(sub.kind ?? "SUBSCRIPTION", t)}
                            </span>
                          </p>
                        </div>
                        <p className="shrink-0 text-base font-bold tabular-nums text-warn">
                          <Money
                            amount={sub.amount}
                            currency={currency}
                            locale={locale}
                          />
                        </p>
                      </div>
                    </div>

                    {confirmPayId === sub.id ? (
                      <div className="mt-3 space-y-2 rounded-control bg-[var(--panel-soft)] p-3">
                        <p className="text-sm leading-relaxed">
                          {fill(t("subsPayConfirm"), {
                            name: sub.name,
                            amount: String(sub.amount),
                          })}
                        </p>
                        <Hint>{t("subsPayWarn")}</Hint>
                        {accounts.length > 1 ? (
                          <label className="block text-sm font-medium">
                            {t("subsWallet")}
                            <select
                              className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                              value={payAccountId}
                              onChange={(e) => setPayAccountId(e.target.value)}
                            >
                              {accounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={payingId === sub.id}
                            onClick={() => confirmPay(sub.id)}
                            className="flex min-h-11 flex-1 items-center justify-center rounded-control bg-[var(--accent-b)] text-sm font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
                          >
                            {payingId === sub.id
                              ? t("saving")
                              : t("subsConfirmPay")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmPayId("")}
                            className="min-h-11 rounded-control px-4 text-sm font-semibold text-[var(--muted)]"
                          >
                            {t("subsCancel")}
                          </button>
                        </div>
                      </div>
                    ) : confirmSkipId === sub.id ? (
                      <div className="mt-3 space-y-2 rounded-control bg-[var(--panel-soft)] p-3">
                        <p className="text-sm leading-relaxed">
                          {t("subsSkipConfirm")}
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={skippingId === sub.id}
                            onClick={() => confirmSkip(sub.id)}
                            className="flex min-h-11 flex-1 items-center justify-center rounded-control bg-[var(--accent-b)] text-sm font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
                          >
                            {skippingId === sub.id
                              ? t("saving")
                              : t("subsConfirmSkip")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmSkipId("")}
                            className="min-h-11 rounded-control px-4 text-sm font-semibold text-[var(--muted)]"
                          >
                            {t("subsCancel")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openPay(sub)}
                          className="min-h-10 rounded-control bg-[var(--accent-b)] px-4 text-sm font-semibold text-[var(--accent-b-fg)]"
                        >
                          {t("subsMarkPaid")}
                        </button>
                        <button
                          type="button"
                          onClick={() => openSkip(sub)}
                          className="min-h-10 rounded-control bg-[var(--panel-soft)] px-3 text-sm font-semibold"
                        >
                          {t("subsSkip")}
                        </button>
                        {sub.kind === "INSTALLMENT" ? (
                          <button
                            type="button"
                            disabled={togglingId === sub.id}
                            onClick={() => setInstallmentActive(sub.id, false)}
                            className="min-h-10 rounded-control bg-[var(--panel-soft)] px-3 text-sm font-semibold disabled:opacity-60"
                          >
                            {togglingId === sub.id
                              ? t("saving")
                              : t("subsCloseInstallment")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => openEdit(sub)}
                          className="min-h-10 rounded-control bg-[var(--panel-soft)] px-3 text-sm font-semibold"
                        >
                          {t("subsEdit")}
                        </button>
                      </div>
                    )}

                    {editId === sub.id ? (
                      <form
                        onSubmit={saveEdit}
                        className="mt-3 space-y-2 border-t border-[var(--border)] pt-3"
                      >
                        <div className="seg grid grid-cols-2 gap-1 sm:grid-cols-4">
                          {KIND_OPTIONS.map((k) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => selectEditKind(k)}
                              className={`seg-item ${editKind === k ? "seg-active" : ""}`}
                              aria-pressed={editKind === k}
                            >
                              {kindLabel(k, t)}
                            </button>
                          ))}
                        </div>
                        <input
                          className="w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            className="amount-input w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                            inputMode="decimal"
                            value={editAmount}
                            onChange={(e) => setEditAmount(e.target.value)}
                          />
                          <select
                            className="w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                            value={editDay}
                            onChange={(e) => setEditDay(Number(e.target.value))}
                          >
                            {Array.from({ length: 28 }, (_, i) => i + 1).map(
                              (d) => (
                                <option key={d} value={d}>
                                  {fill(t("subsDayN"), { n: String(d) })}
                                </option>
                              ),
                            )}
                          </select>
                        </div>
                        {editKind === "INSTALLMENT" ? (
                          <label className="block text-sm font-medium">
                            {t("subsTotalInstallments")}
                            <input
                              className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                              inputMode="numeric"
                              value={editTotalInstallments}
                              onChange={(e) =>
                                setEditTotalInstallments(e.target.value)
                              }
                              placeholder={t("subsTotalInstallments")}
                            />
                            <Hint>{t("subsInstallmentsHint")}</Hint>
                          </label>
                        ) : null}
                        <div>
                          <p className="mb-1 text-sm font-medium">
                            {t("subsStartMonth")}
                          </p>
                          <PeriodMonthPicker
                            value={editStartPeriodKey}
                            onChange={setEditStartPeriodKey}
                            locale={locale}
                            startDay={budgetMonthStartDay}
                            choices={periodOptionsAround(editStartPeriodKey)}
                            currentKey={cal.monthKey}
                            thisPeriodLabel={t("subsThisPeriod")}
                          />
                        </div>
                        {expenseCats.length > 0 ? (
                          <CategoryPicker
                            categories={expenseCats}
                            value={editCategoryId}
                            onChange={setEditCategoryId}
                          />
                        ) : null}
                        <select
                          className="w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                          value={editAccountId}
                          onChange={(e) => setEditAccountId(e.target.value)}
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                        <input
                          className="w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder={t("subsNote")}
                        />
                        <div className="flex flex-wrap gap-2">
                          {ACCENT_COLORS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setEditColor(c)}
                              className={`h-7 w-7 rounded-full ${
                                editColor === c
                                  ? "ring-2 ring-offset-2 ring-[var(--input-border)]"
                                  : ""
                              }`}
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            disabled={busy}
                            className="min-h-10 rounded-control bg-[var(--accent-b)] px-4 text-sm font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
                          >
                            {t("subsSave")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditId("")}
                            className="min-h-10 rounded-control px-3 text-sm font-semibold text-[var(--muted)]"
                          >
                            {t("subsCancel")}
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === sub.id}
                            onClick={() => onDelete(sub.id)}
                            className="min-h-10 rounded-control px-3 text-sm font-semibold text-neg"
                          >
                            {deletingId === sub.id
                              ? t("saving")
                              : t("subsDelete")}
                          </button>
                        </div>
                      </form>
                    ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {scheduled.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {t("subsStatusScheduled")}
          </h2>
          <ul className="mt-2 space-y-2">
            {scheduled.map((sub) => (
              <li
                key={sub.id}
                className="surface overflow-hidden rounded-card"
              >
                <div className="flex items-stretch gap-0">
                  <div
                    className="w-1.5 shrink-0"
                    style={{ backgroundColor: sub.color }}
                  />
                  <div className="min-w-0 flex-1 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-base font-semibold">
                          {sub.category.emoji ? `${sub.category.emoji} ` : ""}
                          {sub.name}
                        </p>
                        <p className="mt-0.5 text-sm text-[var(--muted)]">
                          {kindLabel(sub.kind ?? "SUBSCRIPTION", t)} ·{" "}
                          {categoryLabel(sub.category, locale, t)}
                        </p>
                        <p className="mt-1 text-xs font-medium text-[var(--accent-b-text)]">
                          {fill(t("subsStartsIn"), {
                            month: periodLabel(
                              sub.startPeriodKey,
                              budgetMonthStartDay,
                              locale,
                            ),
                          })}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-semibold tabular-nums">
                        <Money
                          amount={sub.amount}
                          currency={currency}
                          locale={locale}
                        />
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(sub)}
                        className="min-h-10 rounded-control bg-[var(--panel-soft)] px-3 text-sm font-semibold"
                      >
                        {t("subsEdit")}
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {skipped.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {t("subsSkippedSection")}
          </h2>
          <ul className="mt-2 space-y-2">
            {skipped.map((sub) => (
              <li
                key={sub.id}
                className="surface overflow-hidden rounded-card"
              >
                <div className="min-w-0 flex-1 p-3.5">
                  <div className="flex items-start gap-3">
                    <span
                      className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-stone-400"
                      aria-hidden
                    />
                    <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold">
                          {sub.name}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[var(--muted)]">
                          <span>{t("subsStatusSkipped")}</span>
                          {sub.kind === "INSTALLMENT" &&
                          installmentProgress(sub) ? (
                            <span>· {installmentProgress(sub)}</span>
                          ) : (
                            <span>
                              · {kindLabel(sub.kind ?? "SUBSCRIPTION", t)}
                            </span>
                          )}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-bold tabular-nums text-[var(--muted)] line-through">
                        <Money
                          amount={sub.amount}
                          currency={currency}
                          locale={locale}
                        />
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={unskippingId === sub.id}
                      onClick={() => confirmUnskip(sub.id)}
                      className="min-h-9 rounded-control px-3 text-xs font-semibold text-[var(--muted)] disabled:opacity-60"
                    >
                      {unskippingId === sub.id
                        ? t("saving")
                        : t("subsUndoSkip")}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(sub)}
                      className="min-h-9 rounded-control px-3 text-xs font-semibold text-[var(--muted)]"
                    >
                      {t("subsEdit")}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {paid.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {t("subsPaidSection")}
          </h2>
          <ul className="mt-2 space-y-2">
            {paid.map((sub) => (
              <li
                key={sub.id}
                className="surface overflow-hidden rounded-card"
              >
                <div className="min-w-0 flex-1 p-3.5">
                  <div className="flex items-start gap-3">
                    <span
                      className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-sky-600"
                      aria-hidden
                    />
                    <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold">
                          {sub.name}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[var(--muted)]">
                          <span>{t("subsStatusPaid")}</span>
                          {dayChip(sub.payment?.paidOn, "paid")}
                          {sub.kind === "INSTALLMENT" &&
                          installmentProgress(sub) ? (
                            <span>· {installmentProgress(sub)}</span>
                          ) : null}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-bold tabular-nums text-pos">
                        <Money
                          amount={sub.amount}
                          currency={currency}
                          locale={locale}
                        />
                      </p>
                    </div>
                  </div>
                  {confirmUnpayId === sub.id ? (
                    <div className="mt-3 space-y-2 rounded-control bg-[var(--panel-soft)] p-3">
                      <p className="text-sm">{t("subsUnpayConfirm")}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={unpayingId === sub.id}
                          onClick={() => confirmUnpay(sub.id)}
                          className="min-h-10 rounded-control bg-[var(--accent-b)] px-4 text-sm font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
                        >
                          {unpayingId === sub.id
                            ? t("saving")
                            : t("subsConfirmUnpay")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUnpayId("")}
                          className="min-h-10 rounded-control px-3 text-sm font-semibold text-[var(--muted)]"
                        >
                          {t("subsCancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmUnpayId(sub.id);
                          setConfirmPayId("");
                          setConfirmSkipId("");
                        }}
                        className="min-h-9 rounded-control px-3 text-xs font-semibold text-[var(--muted)]"
                      >
                        {t("subsUndoPay")}
                      </button>
                      {sub.kind === "INSTALLMENT" ? (
                        <button
                          type="button"
                          disabled={togglingId === sub.id}
                          onClick={() => setInstallmentActive(sub.id, false)}
                          className="min-h-9 rounded-control px-3 text-xs font-semibold text-[var(--muted)] disabled:opacity-60"
                        >
                          {togglingId === sub.id
                            ? t("saving")
                            : t("subsCloseInstallment")}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => openEdit(sub)}
                        className="min-h-9 rounded-control px-3 text-xs font-semibold text-[var(--muted)]"
                      >
                        {t("subsEdit")}
                      </button>
                    </div>
                  )}
                  {editId === sub.id ? (
                    <form
                      onSubmit={saveEdit}
                      className="mt-3 space-y-2 border-t border-[var(--border)] pt-3"
                    >
                      <div className="seg grid grid-cols-2 gap-1 sm:grid-cols-4">
                        {KIND_OPTIONS.map((k) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => selectEditKind(k)}
                            className={`seg-item ${editKind === k ? "seg-active" : ""}`}
                            aria-pressed={editKind === k}
                          >
                            {kindLabel(k, t)}
                          </button>
                        ))}
                      </div>
                      <input
                        className="w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          className="amount-input w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                          inputMode="decimal"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                        />
                        <select
                          className="w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                          value={editDay}
                          onChange={(e) => setEditDay(Number(e.target.value))}
                        >
                          {Array.from({ length: 28 }, (_, i) => i + 1).map(
                            (d) => (
                              <option key={d} value={d}>
                                {fill(t("subsDayN"), { n: String(d) })}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                      {editKind === "INSTALLMENT" ? (
                        <label className="block text-sm font-medium">
                          {t("subsTotalInstallments")}
                          <input
                            className="mt-1 w-full rounded-control border border-[var(--border)] bg-[var(--panel)] px-3 py-2"
                            inputMode="numeric"
                            value={editTotalInstallments}
                            onChange={(e) =>
                              setEditTotalInstallments(e.target.value)
                            }
                            placeholder={t("subsTotalInstallments")}
                          />
                          <Hint>{t("subsInstallmentsHint")}</Hint>
                        </label>
                      ) : null}
                      <div>
                        <p className="mb-1 text-sm font-medium">
                          {t("subsStartMonth")}
                        </p>
                        <PeriodMonthPicker
                          value={editStartPeriodKey}
                          onChange={setEditStartPeriodKey}
                          locale={locale}
                          startDay={budgetMonthStartDay}
                          choices={periodOptionsAround(editStartPeriodKey)}
                          currentKey={cal.monthKey}
                          thisPeriodLabel={t("subsThisPeriod")}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={busy}
                          className="min-h-10 rounded-control bg-[var(--accent-b)] px-4 text-sm font-semibold text-[var(--accent-b-fg)]"
                        >
                          {t("subsSave")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditId("")}
                          className="min-h-10 rounded-control px-3 text-sm font-semibold text-[var(--muted)]"
                        >
                          {t("subsCancel")}
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === sub.id}
                          onClick={() => onDelete(sub.id)}
                          className="min-h-10 rounded-control px-3 text-sm font-semibold text-neg"
                        >
                          {t("subsDelete")}
                        </button>
                      </div>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {closedInstallments.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            {t("subsClosedSection")}
          </h2>
          <ul className="mt-2 space-y-2">
            {closedInstallments.map((sub) => (
              <li
                key={sub.id}
                className="surface flex items-stretch overflow-hidden rounded-card opacity-75"
              >
                <div
                  className="w-1.5 shrink-0"
                  style={{ backgroundColor: sub.color }}
                  aria-hidden
                />
                <div className="min-w-0 flex-1 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold">
                        {sub.name}
                      </p>
                      <p className="mt-0.5 text-sm text-[var(--muted)]">
                        {kindLabel(sub.kind, t)} ·{" "}
                        {categoryLabel(sub.category, locale, t)}
                      </p>
                      {installmentProgress(sub) ? (
                        <p className="mt-1 text-xs font-medium text-[var(--muted)]">
                          {installmentProgress(sub)}
                        </p>
                      ) : null}
                    </div>
                    <p className="shrink-0 text-base font-semibold tabular-nums">
                      <Money
                        amount={sub.amount}
                        currency={currency}
                        locale={locale}
                      />
                    </p>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={togglingId === sub.id}
                      onClick={() => setInstallmentActive(sub.id, true)}
                      className="min-h-9 rounded-control bg-[var(--accent-b)] px-3 text-xs font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
                    >
                      {togglingId === sub.id
                        ? t("saving")
                        : t("subsReopenInstallment")}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(sub)}
                      className="min-h-9 rounded-control px-3 text-xs font-semibold text-[var(--muted)]"
                    >
                      {t("subsEdit")}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data &&
      unpaid.length === 0 &&
      paid.length === 0 &&
      scheduled.length === 0 &&
      closedInstallments.length === 0 &&
      !showAdd ? (
        <p className="mt-8 text-center text-sm text-[var(--muted)]">
          {t("subsEmpty")}
        </p>
      ) : null}

      <BottomNav />
    </PageShell>
  );
}
