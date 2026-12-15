"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Badge, EmptyState, IconTile } from "@/components/ui";
import { txTone, type Tone } from "@/lib/tx-tone";
import { api, apiBlob, apiForm, parseAmount } from "@/lib/api";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { Money } from "@/components/Money";
import { useI18n } from "@/components/I18nProvider";
import { useBooks } from "@/components/BooksProvider";
import {
  labelFor,
  categoryLabel,
  categoryParts,
  personLabel,
  fill,
  type MessageKey,
} from "@/lib/i18n";
import { CategoryPicker } from "@/components/CategoryPicker";
import { AttachmentField } from "@/components/AttachmentField";
import { useCalendarClock } from "@/hooks/useCalendarClock";
import { formatItemDate, isoLocal } from "@/lib/calendar";
import { householdPath } from "@/lib/space";
import { DateField } from "@/components/DateField";
import { ItemTime } from "@/components/ItemTime";
import {
  HIDDEN_EXPENSE_CATEGORIES,
  HIDDEN_INCOME_CATEGORIES,
} from "@/lib/category-visibility";
import {
  isLikelyOffline,
  isOfflineNetworkError,
  loadAddSnapshot,
} from "@/lib/offline-queue";
import { isCurrentWallet, isSavingsWallet } from "@/lib/wallets";
import type { AttachmentMeta } from "@/lib/attachments";
import { isImageMime } from "@/lib/attachments";

type Tx = {
  id: string;
  type: "INCOME" | "EXPENSE" | "REIMBURSEMENT" | "TRACK";
  amount: number;
  note: string;
  createdAt?: string;
  travelId?: string | null;
  travel?: { id: string; name: string } | null;
  attachment?: AttachmentMeta | null;
  category: {
    id?: string;
    name: string;
    nameAr?: string | null;
    color?: string | null;
  };
  categoryId?: string;
  user: { name: string; nameAr?: string | null };
  account?: { id?: string; name: string; type?: string } | null;
};
type Claim = {
  id: string;
  amount: number;
  remaining: number;
  note: string;
  status: string;
  memberId: string;
  member: { name: string; nameAr?: string | null };
  category: { name: string; nameAr?: string | null };
  categoryId: string;
  createdAt?: string;
};
type Gift = {
  id: string;
  amount: number;
  note: string;
  memberId: string;
  member: { name: string; nameAr?: string | null };
  type: { name: string };
  createdAt?: string;
};
type DayLog = {
  date: string;
  income: number;
  expense: number;
  txs: Tx[];
  claims: Claim[];
  gifts: Gift[];
};
type Category = {
  id: string;
  name: string;
  nameAr?: string | null;
  kind: string;
  parentId?: string | null;
  color?: string | null;
};

function shiftDay(day: string, dir: number) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + dir);
  return isoLocal(d);
}

function isIsoDay(value: string | null): value is string {
  return !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Only allow returning to analytics logs (no open redirects). */
function safeCategoryLogBack(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const path = decodeURIComponent(raw);
    if (
      path.startsWith("/analytics/category-log") ||
      path.startsWith("/analytics/savings-log")
    ) {
      return path;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function walletLabel(
  account: { name: string } | null | undefined,
  t: (key: MessageKey) => string,
) {
  if (!account) return null;
  if (isSavingsWallet(account)) return t("savingsWallet");
  if (isCurrentWallet(account)) return t("currentWallet");
  return labelFor(account.name, t);
}

function toneDotClass(kind: "in" | "out" | "track" | "claim" | "gift") {
  if (kind === "in") return "bg-pos";
  if (kind === "out") return "bg-neg";
  if (kind === "claim") return "bg-warn";
  if (kind === "gift") return "bg-[var(--accent-a)]";
  return "bg-muted";
}

function amountClass(kind: "in" | "out" | "track" | "claim" | "gift") {
  if (kind === "in") return "text-pos";
  if (kind === "out") return "text-neg";
  if (kind === "claim") return "text-warn";
  if (kind === "gift") return "text-[var(--accent-a-text)]";
  return "text-muted";
}

/** Category emoji on a tinted tile; falls back to the old colored dot. */
function RowIcon({
  emoji,
  tone,
  kind,
}: {
  emoji: string | null;
  tone: Tone;
  kind: "in" | "out" | "track" | "claim" | "gift";
}) {
  return (
    <IconTile tone={tone} size={40}>
      {emoji ?? (
        <span className={`h-2.5 w-2.5 rounded-full ${toneDotClass(kind)}`} />
      )}
    </IconTile>
  );
}

function HistoryInner() {
  const { t, locale } = useI18n();
  const cal = useCalendarClock();
  const router = useRouter();
  const search = useSearchParams();
  const { active, userId, house } = useBooks();
  const onParam = search.get("on");
  const backTo = safeCategoryLogBack(search.get("back"));
  const [day, setDay] = useState(() =>
    isIsoDay(onParam) ? onParam : cal.today,
  );
  const [log, setLog] = useState<DayLog | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [openId, setOpenId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [confirmId, setConfirmId] = useState("");
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentRemoved, setAttachmentRemoved] = useState(false);
  const [attachmentPreviewUrl, setAttachmentPreviewUrl] = useState<
    string | null
  >(null);
  const currency = active?.currency ?? "EGP";
  const canEditHouse = active?.kind === "PERSONAL" || active?.role === "ADMIN";
  const hideAggregates = active?.kind === "HOUSE" && house?.role !== "ADMIN";

  function clearAttachmentEdit() {
    setAttachmentFile(null);
    setAttachmentRemoved(false);
    setAttachmentPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }

  async function loadAttachmentPreview(txId: string, meta?: AttachmentMeta | null) {
    if (!active || !meta) {
      setAttachmentPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    if (!isImageMime(meta.mimeType)) {
      setAttachmentPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    try {
      const blob = await apiBlob(
        householdPath(active.householdId, `/transactions/${txId}/attachment`),
      );
      const url = URL.createObjectURL(blob);
      setAttachmentPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch {
      setAttachmentPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }

  async function openAttachment(txId: string) {
    if (!active) return;
    try {
      const blob = await apiBlob(
        householdPath(active.householdId, `/transactions/${txId}/attachment`),
      );
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("couldNotSave"));
    }
  }

  function loadDay(hid: string, on: string) {
    return api<DayLog>(householdPath(hid, `/analytics/day?on=${on}`)).then(
      (dayLog) => {
        setLog(dayLog);
        setOfflineMode(false);
      },
    );
  }

  function loadCategories(hid: string) {
    return api<Category[]>(householdPath(hid, "/categories")).then(
      setCategories,
    );
  }

  // Sync from URL only. Do not snap back to "today" on clock ticks / focus —
  // that made arrow navigation feel broken on other days.
  useEffect(() => {
    if (isIsoDay(onParam)) setDay(onParam);
  }, [onParam]);

  // Categories rarely change — fetch once per household, not on every day flip.
  useEffect(() => {
    if (!active) return;
    loadCategories(active.householdId).catch(async (e) => {
      if (isOfflineNetworkError(e) || isLikelyOffline()) {
        const snap = await loadAddSnapshot(active.householdId);
        if (snap?.categories?.length) {
          setCategories(snap.categories as Category[]);
          return;
        }
      }
      setError(e instanceof Error ? e.message : String(e));
    });
  }, [active?.householdId]);

  useEffect(() => {
    if (!active) return;
    setError("");
    if (isLikelyOffline()) {
      setOfflineMode(true);
      setLog(null);
      setError(t("offlineNeedsNetwork"));
      return;
    }
    loadDay(active.householdId, day).catch((e) => {
      if (isOfflineNetworkError(e) || isLikelyOffline()) {
        setOfflineMode(true);
        setLog(null);
        setError(t("offlineNeedsNetwork"));
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
    });
  }, [active?.householdId, day, t]);

  function goDay(next: string) {
    setDay(next);
    setOpenId("");
    setConfirmId("");
    clearAttachmentEdit();
    setDatePickerOpen(false);
    const params = new URLSearchParams();
    params.set("on", next);
    if (backTo) params.set("back", backTo);
    router.replace(`/history?${params.toString()}`, { scroll: false });
  }

  function startEdit(
    id: string,
    amt: number,
    n: string,
    cat?: string,
    attachment?: AttachmentMeta | null,
  ) {
    if (openId === id) {
      setOpenId("");
      setConfirmId("");
      clearAttachmentEdit();
      return;
    }
    setOpenId(id);
    setConfirmId("");
    setAmount(String(amt));
    setNote(n);
    setCategoryId(cat ?? "");
    setAttachmentFile(null);
    setAttachmentRemoved(false);
    void loadAttachmentPreview(id, attachment);
  }

  async function saveTx(id: string) {
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      await api(householdPath(active.householdId, `/transactions/${id}`), {
        method: "PATCH",
        body: JSON.stringify({
          amount: parseAmount(amount),
          note,
          ...(categoryId ? { categoryId } : {}),
        }),
      });
      if (attachmentFile) {
        const form = new FormData();
        form.append("file", attachmentFile);
        await apiForm(
          householdPath(
            active.householdId,
            `/transactions/${id}/attachment`,
          ),
          form,
        );
      } else if (attachmentRemoved) {
        await api(
          householdPath(
            active.householdId,
            `/transactions/${id}/attachment`,
          ),
          { method: "DELETE" },
        ).catch(() => undefined);
      }
      setOpenId("");
      clearAttachmentEdit();
      await loadDay(active.householdId, day);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  async function saveClaim(id: string) {
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      await api(householdPath(active.householdId, `/claims/${id}`), {
        method: "PATCH",
        body: JSON.stringify({
          amount: parseAmount(amount),
          note,
          ...(categoryId ? { categoryId } : {}),
        }),
      });
      setOpenId("");
      await loadDay(active.householdId, day);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  async function saveGift(id: string) {
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      await api(householdPath(active.householdId, `/charity/gifts/${id}`), {
        method: "PATCH",
        body: JSON.stringify({ amount: parseAmount(amount), note }),
      });
      setOpenId("");
      await loadDay(active.householdId, day);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(path: string) {
    if (!active) return;
    setBusy(true);
    setError("");
    try {
      await api(householdPath(active.householdId, path), { method: "DELETE" });
      setOpenId("");
      setConfirmId("");
      clearAttachmentEdit();
      await loadDay(active.householdId, day);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  const expenseCats = categories.filter(
    (c) => c.kind === "EXPENSE" && !HIDDEN_EXPENSE_CATEGORIES.has(c.name),
  );
  const moveCount =
    (log?.txs.length ?? 0) + (log?.claims.length ?? 0) + (log?.gifts.length ?? 0);
  const empty = !log || moveCount === 0;
  const income = log?.income ?? 0;
  const expense = log?.expense ?? 0;
  const isToday = day === cal.today;
  const yesterday = shiftDay(cal.today, -1);
  const isYesterday = day === yesterday;
  const dayLabel = (() => {
    const [y, m, d] = day.split("-").map(Number);
    if (!y || !m || !d) return formatItemDate(day, locale) || day;
    const date = new Date(y, m - 1, d);
    return date.toLocaleDateString(locale === "ar" ? "ar" : "en", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  })();
  const dayStrip = (() => {
    const days: string[] = [];
    for (let i = -3; i <= 3; i += 1) days.push(shiftDay(day, i));
    return days;
  })();

  const ctaStyle = {
    background: "var(--accent-b)",
    color: "var(--accent-b-fg)",
  };

  return (
    <PageShell>
      {backTo ? (
        <Link
          href={backTo}
          className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--muted)]"
        >
          ← {t("backToCategoryLogs")}
        </Link>
      ) : null}

      <div className={backTo ? "mt-2" : ""}>
        <h1 className="text-[1.65rem] font-extrabold leading-tight tracking-tight text-fg">
          {t("eachDay")}
        </h1>
        <p className="mt-1 text-body-sm text-muted">{t("daysHint")}</p>
      </div>

      <section className="surface mt-4 rounded-card px-2.5 py-3.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={t("pickDayHint")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-panel text-xl text-fg transition hover:opacity-80"
            onClick={() => goDay(shiftDay(day, -1))}
          >
            ‹
          </button>
          <button
            type="button"
            className="min-w-0 flex-1 py-1 text-center"
            onClick={() => setDatePickerOpen((v) => !v)}
          >
            <p className="truncate text-section tabular-nums text-fg">
              {isToday ? t("today") : isYesterday ? t("yesterday") : dayLabel}
            </p>
            {isToday || isYesterday ? (
              <p className="mt-0.5 truncate text-caption font-medium text-muted">
                {dayLabel}
              </p>
            ) : null}
          </button>
          <button
            type="button"
            aria-label={t("pickDayHint")}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-panel text-xl text-fg transition hover:opacity-80"
            onClick={() => goDay(shiftDay(day, 1))}
          >
            ›
          </button>
        </div>

        <div className="-mx-0.5 mt-3 flex gap-1.5 overflow-x-auto px-0.5 pb-0.5">
          {dayStrip.map((d) => {
            const [y, m, dd] = d.split("-").map(Number);
            const date = new Date(y, m - 1, dd);
            const weekday = date.toLocaleDateString(
              locale === "ar" ? "ar" : "en",
              { weekday: "narrow" },
            );
            const selected = d === day;
            const todayChip = d === cal.today;
            return (
              <button
                key={d}
                type="button"
                onClick={() => goDay(d)}
                aria-current={selected ? "date" : undefined}
                className={`flex min-w-[2.85rem] flex-1 flex-col items-center rounded-control px-1.5 py-2 transition active:scale-[0.98] ${
                  selected
                    ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)] shadow-[0_6px_16px_color-mix(in_srgb,var(--accent-b)_30%,transparent)]"
                    : todayChip
                      ? "bg-[var(--accent-b-soft)] text-[var(--accent-b-text)] ring-1 ring-[var(--accent-b)]"
                      : "bg-[var(--panel-soft)] text-[var(--foreground)]"
                }`}
              >
                <span
                  className={`text-caption font-semibold uppercase ${
                    selected ? "opacity-85" : "text-muted"
                  }`}
                >
                  {weekday}
                </span>
                <span className="mt-0.5 text-body font-extrabold tabular-nums">
                  {dd}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex justify-center">
          <button
            type="button"
            onClick={() => {
              if (!isToday) goDay(cal.today);
            }}
            className={`rounded-full px-3.5 py-1.5 text-body-sm font-bold transition ${
              isToday
                ? "pointer-events-none bg-[var(--panel-soft)] text-[var(--muted)]"
                : "bg-[var(--accent-b-soft)] text-[var(--accent-b-text)]"
            }`}
            aria-current={isToday ? "date" : undefined}
          >
            {isToday ? t("today") : t("jumpToday")}
          </button>
        </div>

        {datePickerOpen ? (
          <DateField
            className="mt-3 px-1"
            value={day}
            onChange={(v) => {
              goDay(v);
              setDatePickerOpen(false);
            }}
          />
        ) : null}
      </section>

      {hideAggregates ? (
        <p className="surface mt-4 rounded-card px-4 py-3 text-sm text-muted">
          {t("aggregatesAdminOnly")}
        </p>
      ) : (
        <div className="mt-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="surface rounded-card px-4 py-3.5">
              <p className="flex items-center gap-1.5 text-caption font-semibold text-muted">
                <span className="h-2 w-2 rounded-full bg-pos" aria-hidden />
                {t("in")}
              </p>
              <p className="mt-1 truncate text-2xl font-extrabold tracking-tight tabular-nums text-pos">
                <Money amount={income} currency={currency} locale={locale} />
              </p>
            </div>
            <div className="surface rounded-card px-4 py-3.5">
              <p className="flex items-center gap-1.5 text-caption font-semibold text-muted">
                <span className="h-2 w-2 rounded-full bg-neg" aria-hidden />
                {t("out")}
              </p>
              <p className="mt-1 truncate text-2xl font-extrabold tracking-tight tabular-nums text-neg">
                <Money amount={expense} currency={currency} locale={locale} />
              </p>
            </div>
          </div>
          <p className="mt-2 text-center text-caption font-medium text-muted">
            {fill(isToday ? t("dayMovesToday") : t("dayMoves"), {
              n: String(moveCount),
            })}
          </p>
        </div>
      )}

      {offlineMode ? (
        <p className="mt-3 rounded-xl bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] px-3 py-2 text-sm text-[var(--muted)]">
          {t("offlineNeedsNetwork")}
        </p>
      ) : error ? (
        <p className="mt-3 text-base font-medium text-neg">{error}</p>
      ) : null}

      <div className="mt-5 flex items-baseline justify-between gap-3">
        <h2 className="text-section text-fg">
          {t("movesTitle")}
        </h2>
        {!empty && canEditHouse ? (
          <p className="text-caption font-medium text-muted">
            {t("tapRowToEdit")}
          </p>
        ) : null}
      </div>

      {empty ? (
        <EmptyState className="mt-4" icon="🗓️" title={t("nothingThisDay")} />
      ) : (
        <ul className="mt-3 space-y-2.5">
          {log?.txs.map((tx) => {
            const editing = openId === tx.id;
            const editable = canEditHouse && tx.type !== "REIMBURSEMENT";
            const kind =
              tx.type === "INCOME"
                ? "in"
                : tx.type === "TRACK"
                  ? "track"
                  : "out";
            const wallet = walletLabel(tx.account, t);
            const tripName = tx.travel?.name?.trim() || null;
            const walletOrTrack =
              tx.type === "TRACK" ? t("trackOnlyBadge") : wallet;
            const cat = categoryParts(tx.category, locale, t);
            const tone = txTone({
              type: tx.type,
              categoryName: tx.category.name,
              fromSavings: !!tx.account && isSavingsWallet(tx.account),
            });
            return (
              <li
                key={tx.id}
                className={`surface overflow-hidden rounded-card transition ${
                  editing ? "ring-2 ring-[var(--accent-b)]" : ""
                }`}
              >
                <button
                  type="button"
                  className="w-full px-3.5 py-3.5 text-start"
                  onClick={() =>
                    editable
                      ? startEdit(
                          tx.id,
                          tx.amount,
                          tx.note,
                          tx.categoryId ?? tx.category.id,
                          tx.attachment,
                        )
                      : undefined
                  }
                >
                  <div className="flex items-start gap-3">
                    <RowIcon emoji={cat.emoji} tone={tone} kind={kind} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <p
                              className="min-w-0 truncate text-body font-bold text-fg"
                              dir="auto"
                            >
                              {cat.label}
                            </p>
                            {walletOrTrack ? (
                              <Badge
                                tone={tone === "amber" ? "amber" : "neutral"}
                                className="shrink-0 whitespace-nowrap"
                              >
                                {walletOrTrack}
                              </Badge>
                            ) : null}
                            {tripName ? (
                              <Badge tone="sky">
                                ✈️ {fill(t("travelsDayOnTrip"), { name: tripName })}
                              </Badge>
                            ) : null}
                            {tx.attachment ? (
                              <Badge tone="neutral" className="shrink-0">
                                📎 {t("attachmentHasFile")}
                              </Badge>
                            ) : null}
                          </div>
                          {(() => {
                            const showUser =
                              active?.kind === "HOUSE" &&
                              tx.user.name !== "House";
                            const meta = [
                              showUser ? personLabel(tx.user, locale) : null,
                              tx.note?.trim() || null,
                            ].filter(Boolean);
                            if (meta.length === 0) return null;
                            return (
                              <p
                                className="mt-0.5 truncate text-body-sm text-muted"
                                dir="auto"
                              >
                                {meta.join(" · ")}
                              </p>
                            );
                          })()}
                          <div className="mt-1">
                            <ItemTime value={tx.createdAt} locale={locale} />
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-body font-extrabold tabular-nums ${amountClass(kind)}`}
                        >
                          <Money
                            amount={tx.amount}
                            currency={currency}
                            locale={locale}
                            extraSign={
                              tx.type === "INCOME"
                                ? "+"
                                : tx.type === "TRACK"
                                  ? undefined
                                  : "−"
                            }
                          />
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
                {editing ? (
                  <div className="border-t border-line px-3.5 pb-3.5">
                    <EditFields
                      amount={amount}
                      note={note}
                      categoryId={categoryId}
                      categories={
                        tx.type === "INCOME"
                          ? categories.filter(
                              (c) =>
                                c.kind === "INCOME" &&
                                !HIDDEN_INCOME_CATEGORIES.has(c.name),
                            )
                          : expenseCats
                      }
                      t={t}
                      setAmount={setAmount}
                      setNote={setNote}
                      setCategoryId={setCategoryId}
                      busy={busy}
                      confirm={confirmId === tx.id}
                      ctaStyle={ctaStyle}
                      attachmentFile={attachmentFile}
                      onAttachmentFileChange={(file) => {
                        setAttachmentFile(file);
                        if (file) setAttachmentRemoved(false);
                      }}
                      existingAttachment={
                        attachmentRemoved ? null : tx.attachment
                      }
                      attachmentRemoved={attachmentRemoved}
                      onRemoveExistingAttachment={() => {
                        setAttachmentFile(null);
                        setAttachmentRemoved(true);
                        setAttachmentPreviewUrl((prev) => {
                          if (prev) URL.revokeObjectURL(prev);
                          return null;
                        });
                      }}
                      attachmentPreviewUrl={attachmentPreviewUrl}
                      onOpenAttachment={() => void openAttachment(tx.id)}
                      onSave={() => saveTx(tx.id)}
                      onDelete={() =>
                        confirmId === tx.id
                          ? remove(`/transactions/${tx.id}`)
                          : setConfirmId(tx.id)
                      }
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
          {log?.claims.map((c) => {
            const editing = openId === c.id;
            const mine = c.memberId === userId || canEditHouse;
            return (
              <li
                key={c.id}
                className={`surface overflow-hidden rounded-card transition ${
                  editing ? "ring-2 ring-[var(--warn)]" : ""
                }`}
              >
                <button
                  type="button"
                  className="w-full px-3.5 py-3.5 text-start"
                  onClick={() =>
                    mine && c.remaining > 0.001
                      ? startEdit(c.id, c.amount, c.note, c.categoryId)
                      : undefined
                  }
                >
                  <div className="flex items-start gap-3">
                    <RowIcon
                      emoji={categoryParts(c.category, locale, t).emoji}
                      tone="amber"
                      kind="claim"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p
                            className="truncate text-base font-bold"
                            dir="auto"
                          >
                            {categoryLabel(c.category, locale, t)}
                          </p>
                          <p
                            className="mt-0.5 truncate text-body-sm text-muted"
                            dir="auto"
                          >
                            {[
                              t("pocketThatDay"),
                              personLabel(c.member, locale),
                              c.note || null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          <div className="mt-1">
                            <ItemTime value={c.createdAt} locale={locale} />
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-base font-bold tabular-nums ${amountClass("claim")}`}
                        >
                          <Money
                            amount={c.amount}
                            currency={currency}
                            locale={locale}
                          />
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
                {editing ? (
                  <div className="border-t border-line px-3.5 pb-3.5">
                    <EditFields
                      amount={amount}
                      note={note}
                      categoryId={categoryId}
                      categories={expenseCats}
                      t={t}
                      setAmount={setAmount}
                      setNote={setNote}
                      setCategoryId={setCategoryId}
                      busy={busy}
                      confirm={confirmId === c.id}
                      ctaStyle={ctaStyle}
                      onSave={() => saveClaim(c.id)}
                      onDelete={() =>
                        confirmId === c.id
                          ? remove(`/claims/${c.id}`)
                          : setConfirmId(c.id)
                      }
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
          {log?.gifts.map((g) => {
            const editing = openId === g.id;
            const mine = g.memberId === userId || canEditHouse;
            return (
              <li
                key={g.id}
                className={`surface overflow-hidden rounded-card transition ${
                  editing ? "ring-2 ring-[var(--accent-a)]" : ""
                }`}
              >
                <button
                  type="button"
                  className="w-full px-3.5 py-3.5 text-start"
                  onClick={() =>
                    mine ? startEdit(g.id, g.amount, g.note) : undefined
                  }
                >
                  <div className="flex items-start gap-3">
                    <RowIcon emoji="🤲" tone="green" kind="gift" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p
                            className="truncate text-base font-bold"
                            dir="auto"
                          >
                            {labelFor(g.type.name, t)}
                          </p>
                          <p
                            className="mt-0.5 truncate text-body-sm text-muted"
                            dir="auto"
                          >
                            {[
                              t("charityThatDay"),
                              personLabel(g.member, locale),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          <div className="mt-1">
                            <ItemTime value={g.createdAt} locale={locale} />
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-base font-bold tabular-nums ${amountClass("gift")}`}
                        >
                          <Money
                            amount={g.amount}
                            currency={currency}
                            locale={locale}
                          />
                        </span>
                      </div>
                    </div>
                  </div>
                </button>
                {editing ? (
                  <div className="border-t border-line px-3.5 pb-3.5">
                    <EditFields
                      amount={amount}
                      note={note}
                      categoryId=""
                      categories={[]}
                      t={t}
                      setAmount={setAmount}
                      setNote={setNote}
                      setCategoryId={setCategoryId}
                      busy={busy}
                      confirm={confirmId === g.id}
                      ctaStyle={ctaStyle}
                      onSave={() => saveGift(g.id)}
                      onDelete={() =>
                        confirmId === g.id
                          ? remove(`/charity/gifts/${g.id}`)
                          : setConfirmId(g.id)
                      }
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <BottomNav />
    </PageShell>
  );
}

export default function HistoryPage() {
  return (
    <Suspense fallback={null}>
      <HistoryInner />
    </Suspense>
  );
}

function EditFields({
  amount,
  note,
  categoryId,
  categories,
  t,
  setAmount,
  setNote,
  setCategoryId,
  busy,
  confirm,
  ctaStyle,
  onSave,
  onDelete,
  attachmentFile,
  onAttachmentFileChange,
  existingAttachment,
  attachmentRemoved,
  onRemoveExistingAttachment,
  attachmentPreviewUrl,
  onOpenAttachment,
}: {
  amount: string;
  note: string;
  categoryId: string;
  categories: Category[];
  t: (key: MessageKey) => string;
  setAmount: (v: string) => void;
  setNote: (v: string) => void;
  setCategoryId: (v: string) => void;
  busy: boolean;
  confirm: boolean;
  ctaStyle: { background: string; color: string };
  onSave: () => void;
  onDelete: () => void;
  attachmentFile?: File | null;
  onAttachmentFileChange?: (file: File | null) => void;
  existingAttachment?: AttachmentMeta | null;
  attachmentRemoved?: boolean;
  onRemoveExistingAttachment?: () => void;
  attachmentPreviewUrl?: string | null;
  onOpenAttachment?: () => void;
}) {
  const showAttachment = !!onAttachmentFileChange;
  return (
    <div className="mt-3 space-y-3 pt-3">
      <label className="block">
        <span className="mb-1.5 block text-caption font-semibold text-muted">
          {t("amount")}
        </span>
        <input
          inputMode="decimal"
          dir="ltr"
          className="amount-input field !rounded-card !text-center !text-3xl !font-extrabold"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-label={t("amount")}
        />
      </label>

      {categories.length > 0 ? (
        <CategoryPicker
          categories={categories}
          value={categoryId}
          onChange={setCategoryId}
        />
      ) : null}

      <label className="block">
        <span className="mb-1.5 block text-caption font-semibold text-muted">
          {t("noteOptional")}
        </span>
        <input
          className="field text-base"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("noteOptional")}
        />
      </label>

      {showAttachment ? (
        <AttachmentField
          t={t}
          file={attachmentFile ?? null}
          onFileChange={onAttachmentFileChange}
          existing={existingAttachment}
          removed={attachmentRemoved}
          onRemoveExisting={onRemoveExistingAttachment}
          existingPreviewUrl={attachmentPreviewUrl}
          onOpenExisting={onOpenAttachment}
          disabled={busy}
          compact
        />
      ) : null}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={onDelete}
          className="flex min-h-12 flex-1 items-center justify-center rounded-control bg-neg-soft text-base font-bold text-neg ring-1 ring-[color-mix(in_srgb,var(--neg)_25%,transparent)] disabled:opacity-60"
        >
          {confirm ? t("confirmDelete") : t("deleteItem")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onSave}
          className="flex min-h-12 flex-[1.35] items-center justify-center rounded-control text-base font-bold disabled:opacity-60"
          style={ctaStyle}
        >
          {busy ? t("saving") : t("save")}
        </button>
      </div>
    </div>
  );
}
