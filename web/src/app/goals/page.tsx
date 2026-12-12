"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, parseAmount, money } from "@/lib/api";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { Money } from "@/components/Money";
import { useI18n } from "@/components/I18nProvider";
import { useBooks } from "@/components/BooksProvider";
import { householdPath } from "@/lib/space";
import { Hint } from "@/components/Hint";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import { fill } from "@/lib/i18n";

type Goal = {
  id: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  remaining: number;
  pct: number;
  note: string;
  color: string;
  archived?: boolean;
  boughtAt?: string | null;
};

type GoalsSummary = {
  savingsBalance: number;
  currentBalance: number;
  allocated: number;
  free: number;
  totalTarget: number;
  goals: Goal[];
  bought: Goal[];
};

type ActionMode = "allocate" | "release" | "edit" | null;

const ACCENT_COLORS = [
  "#0f766e",
  "#0369a1",
  "#7c3aed",
  "#b45309",
  "#be123c",
  "#15803d",
];

function ProgressBar({ pct, color }: { pct: number; color: string }) {
  const width = Math.min(100, Math.max(0, pct));
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--panel-soft)]">
      <div
        className="h-full rounded-full transition-[width] duration-500 ease-out"
        style={{
          width: `${width}%`,
          background: `linear-gradient(90deg, ${color}cc, ${color})`,
        }}
      />
    </div>
  );
}

export default function GoalsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const { confirm } = useConfirm();
  const { personal, setKind, active } = useBooks();
  const currency = personal?.currency ?? "EGP";

  const [data, setData] = useState<GoalsSummary | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [color, setColor] = useState(ACCENT_COLORS[0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [buyingId, setBuyingId] = useState("");
  const [actionId, setActionId] = useState("");
  const [actionMode, setActionMode] = useState<ActionMode>(null);
  const [actionAmount, setActionAmount] = useState("");
  const [editName, setEditName] = useState("");
  const [editTarget, setEditTarget] = useState("");
  const [fromSource, setFromSource] = useState<"CURRENT" | "SAVINGS">(
    "CURRENT",
  );
  const [actionBusy, setActionBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [historyFocusId, setHistoryFocusId] = useState("");
  const historyFocusRef = useRef<HTMLLIElement | null>(null);

  function applySummary(next: GoalsSummary) {
    setData({ ...next, bought: next.bought ?? [] });
  }

  useEffect(() => {
    if (!historyFocusId) return;
    historyFocusRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, [historyFocusId, historyOpen]);

  function load(hid: string) {
    return api<GoalsSummary>(householdPath(hid, "/savings-goals")).then(
      applySummary,
    );
  }

  useEffect(() => {
    if (!personal) return;
    setKind("PERSONAL");
    load(personal.householdId).catch((e) => setError(e.message));
  }, [personal?.householdId]);

  function openAction(id: string, mode: Exclude<ActionMode, null>) {
    const goal = data?.goals.find((g) => g.id === id);
    setActionId(id);
    setActionMode(mode);
    setActionAmount("");
    if (mode === "edit" && goal) {
      setEditName(goal.name);
      setEditTarget(String(goal.targetAmount));
    } else if (mode === "release" && goal) {
      setActionAmount(
        goal.savedAmount > 0 ? String(goal.savedAmount) : "",
      );
    } else if (mode === "allocate" && goal) {
      const preferSavings = Boolean(data && data.free > 0.001);
      setFromSource(preferSavings ? "SAVINGS" : "CURRENT");
      const available = preferSavings
        ? (data?.free ?? 0)
        : (data?.currentBalance ?? 0);
      const fill = Math.min(goal.remaining, available);
      if (fill > 0.001) setActionAmount(String(Math.round(fill * 100) / 100));
    } else {
      setFromSource(
        data && data.free > 0.001 && mode === "allocate"
          ? "SAVINGS"
          : "CURRENT",
      );
    }
    setError("");
  }

  function fillRemainingAmount(goal: Goal) {
    const available =
      fromSource === "SAVINGS"
        ? (data?.free ?? 0)
        : (data?.currentBalance ?? 0);
    const fill = Math.min(goal.remaining, available);
    if (fill > 0.001) {
      setActionAmount(String(Math.round(fill * 100) / 100));
    }
  }

  function closeAction() {
    setActionId("");
    setActionMode(null);
    setActionAmount("");
    setEditName("");
    setEditTarget("");
  }

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    if (!personal) return;
    const targetAmt = parseAmount(target);
    if (!name.trim()) {
      setError(t("goalsNameHint"));
      return;
    }
    if (!(targetAmt > 0)) {
      setError(t("goalsTargetHint"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await api<GoalsSummary>(
        householdPath(personal.householdId, "/savings-goals"),
        {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            targetAmount: targetAmt,
            note: note.trim() || undefined,
            color,
          }),
        },
      );
      applySummary(next);
      setName("");
      setTarget("");
      setNote("");
      setShowAdd(false);
      setColor(ACCENT_COLORS[(next.goals.length || 0) % ACCENT_COLORS.length]);
      toast.success(t("actionSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string, fromHistory = false) {
    if (!personal) return;
    const ok = await confirm({
      title: t("confirmDeleteTitle"),
      message: fromHistory ? t("goalsHistoryRemove") : t("confirmDeleteHint"),
      confirmLabel: fromHistory ? t("goalsHistoryRemove") : t("goalsDelete"),
      tone: "danger",
    });
    if (!ok) return;
    setDeletingId(id);
    setError("");
    try {
      const next = await api<GoalsSummary>(
        householdPath(personal.householdId, `/savings-goals/${id}`),
        { method: "DELETE" },
      );
      applySummary(next);
      if (actionId === id) closeAction();
      if (historyFocusId === id) setHistoryFocusId("");
      toast.success(t("actionDeleted"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setDeletingId("");
    }
  }

  function formatBoughtDate(iso: string) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return d.toLocaleDateString(locale === "ar" ? "ar" : "en", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  async function onBuy(id: string) {
    if (!personal) return;
    const ok = await confirm({
      title: t("goalsBuy"),
      message: `${t("goalsBuyConfirm")}\n\n${t("goalsBuyHint")}`,
      confirmLabel: t("goalsBuy"),
      tone: "default",
    });
    if (!ok) return;
    setBuyingId(id);
    setError("");
    try {
      const next = await api<GoalsSummary>(
        householdPath(personal.householdId, `/savings-goals/${id}/buy`),
        { method: "POST", body: JSON.stringify({}) },
      );
      applySummary(next);
      if (actionId === id) closeAction();
      setHistoryOpen(true);
      setHistoryFocusId(id);
      toast.success(t("actionDone"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBuyingId("");
    }
  }

  async function submitAction(e: FormEvent) {
    e.preventDefault();
    if (!personal || !actionId || !actionMode) return;

    if (actionMode === "edit") {
      const targetAmt = parseAmount(editTarget);
      if (!editName.trim()) {
        setError(t("goalsNameHint"));
        return;
      }
      if (!(targetAmt > 0)) {
        setError(t("goalsTargetHint"));
        return;
      }
      setActionBusy(true);
      setError("");
      try {
        const next = await api<GoalsSummary>(
          householdPath(personal.householdId, `/savings-goals/${actionId}`),
          {
            method: "PATCH",
            body: JSON.stringify({
              name: editName.trim(),
              targetAmount: targetAmt,
            }),
          },
        );
        applySummary(next);
        closeAction();
        toast.success(t("actionSaved"));
      } catch (err) {
        setError(err instanceof Error ? err.message : t("couldNotSave"));
      } finally {
        setActionBusy(false);
      }
      return;
    }

    const amount = parseAmount(actionAmount);
    if (!(amount > 0)) {
      setError(t("goalsActionAmount"));
      return;
    }
    setActionBusy(true);
    setError("");
    try {
      const path =
        actionMode === "allocate"
          ? `/savings-goals/${actionId}/allocate`
          : `/savings-goals/${actionId}/release`;
      const body =
        actionMode === "allocate"
          ? { amount, from: fromSource }
          : { amount };
      const next = await api<GoalsSummary>(
        householdPath(personal.householdId, path),
        { method: "POST", body: JSON.stringify(body) },
      );
      applySummary(next);
      closeAction();
      toast.success(t("actionDone"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setActionBusy(false);
    }
  }

  if (active?.kind === "HOUSE" && !personal) {
    return (
      <PageShell>
        <p className="text-[var(--muted)]">{t("goalsHint")}</p>
        <BottomNav />
      </PageShell>
    );
  }

  const allocatedPct =
    data && data.savingsBalance > 0
      ? Math.min(
          100,
          Math.round((data.allocated / data.savingsBalance) * 1000) / 10,
        )
      : 0;

  const bought = data?.bought ?? [];
  const boughtTotal =
    Math.round(bought.reduce((s, g) => s + g.savedAmount, 0) * 100) / 100;

  return (
    <PageShell>
      <Link
        href="/tools"
        className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[var(--accent-b-text)]"
      >
        ← {t("toolsTitle")}
      </Link>

      <header className="mt-1">
        <h1 className="page-title">{t("goalsTitle")}</h1>
        <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
          {t("goalsHint")}
        </p>
      </header>
      {error ? <p className="mt-3 text-neg">{error}</p> : null}

      <section className="mt-4 overflow-hidden rounded-card bg-gradient-to-br from-teal-900 via-teal-800 to-emerald-950 p-5 text-white shadow-lg">
        <p className="mt-0.5 text-[clamp(1.5rem,7.5vw,2.35rem)] font-bold leading-tight tracking-tight">
          {data ? (
            <Money
              amount={data.savingsBalance}
              currency={currency}
              locale={locale}
            />
          ) : (
            "…"
          )}
        </p>

        <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/15">
          <div
            className="h-full rounded-full bg-emerald-300/90 transition-[width] duration-500"
            style={{ width: `${allocatedPct}%` }}
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-control bg-white/12 px-3 py-2.5">
            <p className="text-xs opacity-80">
              {t("goalsAllocated")}:{" "}
              <span className="font-semibold opacity-100">
                {data ? (
                  <Money
                    amount={data.allocated}
                    currency={currency}
                    locale={locale}
                  />
                ) : (
                  "…"
                )}
              </span>
            </p>
          </div>
          <div className="rounded-control bg-white/12 px-3 py-2.5">
            <p className="text-xs opacity-80">
              {t("goalsFree")}:{" "}
              <span className="font-semibold opacity-100">
                {data ? (
                  <Money amount={data.free} currency={currency} locale={locale} />
                ) : (
                  "…"
                )}
              </span>
            </p>
          </div>
        </div>
      </section>

      <button
        type="button"
        onClick={() => setShowAdd((v) => !v)}
        className="mt-4 flex min-h-12 w-full items-center justify-center rounded-control bg-[var(--accent-b)] text-base font-semibold text-[var(--accent-b-fg)] shadow-sm"
      >
        {showAdd ? t("goalsCancel") : `＋ ${t("goalsAdd")}`}
      </button>

      {showAdd ? (
        <form
          onSubmit={onAdd}
          className="surface mt-3 space-y-3 rounded-card p-4"
        >
          <label className="block">
            <span className="mb-1 block font-medium">{t("goalsName")}</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="field w-full rounded-control px-4 py-3 text-lg"
              placeholder={t("goalsNamePlaceholder")}
              dir="auto"
            />
            <Hint>{t("goalsNameHint")}</Hint>
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">{t("goalsTarget")}</span>
            <input
              inputMode="decimal"
              dir="ltr"
              required
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="field amount-input w-full rounded-control px-4 py-4 text-2xl"
              placeholder="50000"
            />
            <Hint>{t("goalsTargetHint")}</Hint>
          </label>
          <div>
            <p className="mb-2 text-sm font-medium text-[var(--muted)]">
              {t("goalsColor")}
            </p>
            <div className="flex flex-wrap gap-2">
              {ACCENT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  onClick={() => setColor(c)}
                  className={`h-9 w-9 rounded-full transition ${
                    color === c
                      ? "ring-2 ring-[var(--foreground)] ring-offset-2 ring-offset-[var(--surface-bg)]"
                      : "opacity-80"
                  }`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block font-medium">{t("noteOptional")}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="field w-full rounded-control px-4 py-3 text-lg"
              dir="auto"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !personal}
            className="flex min-h-12 w-full items-center justify-center rounded-control bg-[var(--accent-b)] text-base font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
          >
            {busy ? t("saving") : t("save")}
          </button>
        </form>
      ) : null}

      <section className="mt-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold text-[var(--foreground)]">
            {t("goalsList")}
          </h2>
          {data && data.goals.length > 0 ? (
            <p className="text-xs font-semibold tabular-nums text-[var(--muted)]">
              {data.goals.length === 1
                ? t("goalsCountOne")
                : fill(t("goalsCount"), { n: String(data.goals.length) })}
            </p>
          ) : null}
        </div>

        {!data ? (
          <p className="mt-3 text-[var(--muted)]">…</p>
        ) : data.goals.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--muted)]">{t("goalsEmpty")}</p>
        ) : (
          <ul className="mt-3 grid grid-cols-2 gap-3">
            {data.goals.map((g) => {
              const done = g.savedAmount + 0.001 >= g.targetAmount;
              const isOpen = actionId === g.id;
              return (
                <li
                  key={g.id}
                  className={`surface overflow-hidden rounded-card ${
                    isOpen ? "col-span-2" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isOpen) {
                        closeAction();
                        return;
                      }
                      if (done) {
                        setActionId(g.id);
                        setActionMode(null);
                        setError("");
                        return;
                      }
                      openAction(g.id, "allocate");
                    }}
                    className="flex w-full flex-col p-3.5 text-start transition hover:bg-[var(--panel-soft)]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: g.color }}
                        aria-hidden
                      />
                      <p
                        className="truncate text-sm font-semibold"
                        dir="auto"
                      >
                        {g.name}
                      </p>
                    </div>
                    <div className="mt-3">
                      <ProgressBar pct={g.pct} color={g.color} />
                    </div>
                    <p className="mt-2 text-xs font-medium tabular-nums text-[var(--muted)]">
                      <Money
                        amount={g.savedAmount}
                        currency={currency}
                        locale={locale}
                      />
                      <span> / </span>
                      <Money
                        amount={g.targetAmount}
                        currency={currency}
                        locale={locale}
                      />
                    </p>
                    {done ? (
                      <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-pos">
                        <span
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-pos-soft"
                          aria-hidden
                        >
                          ✓
                        </span>
                        {t("goalsDone")}
                      </p>
                    ) : null}
                  </button>

                  {isOpen ? (
                    <div className="space-y-3 border-t border-line px-3.5 py-3">
                      <div className="flex flex-wrap gap-2">
                        {done ? (
                          <button
                            type="button"
                            disabled={!!buyingId}
                            onClick={() => void onBuy(g.id)}
                            className="rounded-tile bg-[var(--accent-b)] px-3 py-2 text-sm font-semibold text-[var(--accent-b-fg)] shadow-sm disabled:opacity-60"
                          >
                            {buyingId === g.id
                              ? t("goalsBuying")
                              : `🛍 ${t("goalsBuy")}`}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openAction(g.id, "allocate")}
                            className={`rounded-tile px-3 py-2 text-sm font-semibold ${
                              actionMode === "allocate"
                                ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                                : "bg-[var(--panel-soft)]"
                            }`}
                          >
                            ＋ {t("goalsAddMoney")}
                          </button>
                        )}
                        {done ? (
                          <button
                            type="button"
                            onClick={() => openAction(g.id, "allocate")}
                            className="rounded-tile bg-[var(--panel-soft)] px-3 py-2 text-sm font-semibold"
                          >
                            ＋ {t("goalsAddMoney")}
                          </button>
                        ) : null}
                        {g.savedAmount > 0.001 ? (
                          <button
                            type="button"
                            onClick={() => openAction(g.id, "release")}
                            className={`rounded-tile px-3 py-2 text-sm font-semibold ${
                              actionMode === "release"
                                ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                                : "bg-[var(--panel-soft)]"
                            }`}
                          >
                            ↩ {t("goalsRelease")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => openAction(g.id, "edit")}
                          className={`rounded-tile px-3 py-2 text-sm font-semibold ${
                            actionMode === "edit"
                              ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                              : "bg-[var(--panel-soft)]"
                          }`}
                        >
                          ✎ {t("goalsEdit")}
                        </button>
                        <button
                          type="button"
                          disabled={!!deletingId}
                          onClick={() => void onDelete(g.id)}
                          className="rounded-tile px-3 py-2 text-sm font-semibold text-neg hover:bg-[var(--soft-red)] disabled:opacity-60"
                        >
                          {deletingId === g.id
                            ? t("saving")
                            : t("goalsDelete")}
                        </button>
                      </div>

                      {actionMode ? (
                        <form
                          onSubmit={submitAction}
                          className="space-y-3 rounded-control bg-[var(--panel-soft)] p-3"
                        >
                          <p className="text-sm font-medium">
                            {actionMode === "allocate"
                              ? t("goalsAddMoney")
                              : actionMode === "release"
                                ? t("goalsRelease")
                                : t("goalsEditTitle")}
                          </p>
                          <Hint>
                            {actionMode === "allocate"
                              ? t("goalsAddMoneyHint")
                              : actionMode === "release"
                                ? t("goalsReleaseHint")
                                : t("goalsEditHint")}
                          </Hint>

                          {actionMode === "edit" ? (
                            <>
                              <label className="block">
                                <span className="mb-1 block text-sm font-medium">
                                  {t("goalsName")}
                                </span>
                                <input
                                  required
                                  value={editName}
                                  onChange={(e) =>
                                    setEditName(e.target.value)
                                  }
                                  className="field w-full rounded-control px-4 py-3 text-lg"
                                  dir="auto"
                                />
                              </label>
                              <label className="block">
                                <span className="mb-1 block text-sm font-medium">
                                  {t("goalsTarget")}
                                </span>
                                <input
                                  inputMode="decimal"
                                  dir="ltr"
                                  required
                                  value={editTarget}
                                  onChange={(e) =>
                                    setEditTarget(e.target.value)
                                  }
                                  className="field amount-input w-full rounded-control px-4 py-3 text-xl"
                                />
                                <Hint>{t("goalsTargetHint")}</Hint>
                              </label>
                            </>
                          ) : null}

                          {actionMode === "allocate" ? (
                            <div className="seg grid-cols-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setFromSource("CURRENT");
                                  const available = data?.currentBalance ?? 0;
                                  const next = Math.min(
                                    g.remaining,
                                    available,
                                  );
                                  if (next > 0.001) {
                                    setActionAmount(
                                      String(Math.round(next * 100) / 100),
                                    );
                                  }
                                }}
                                className={`seg-item ${
                                  fromSource === "CURRENT" ? "seg-active" : ""
                                }`}
                                aria-pressed={fromSource === "CURRENT"}
                              >
                                <span className="seg-ico" aria-hidden>
                                  💵
                                </span>
                                {t("goalsFromCurrent")}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setFromSource("SAVINGS");
                                  const available = data?.free ?? 0;
                                  const next = Math.min(
                                    g.remaining,
                                    available,
                                  );
                                  if (next > 0.001) {
                                    setActionAmount(
                                      String(Math.round(next * 100) / 100),
                                    );
                                  }
                                }}
                                className={`seg-item ${
                                  fromSource === "SAVINGS" ? "seg-active" : ""
                                }`}
                                aria-pressed={fromSource === "SAVINGS"}
                              >
                                <span className="seg-ico" aria-hidden>
                                  💰
                                </span>
                                {t("goalsFromSavings")}
                              </button>
                            </div>
                          ) : null}

                          {actionMode === "allocate" ||
                          actionMode === "release" ? (
                            <label className="block">
                              <span className="mb-1 block text-sm font-medium">
                                {t("goalsActionAmount")}
                              </span>
                              <input
                                inputMode="decimal"
                                dir="ltr"
                                required
                                value={actionAmount}
                                onChange={(e) =>
                                  setActionAmount(e.target.value)
                                }
                                className="field amount-input w-full rounded-control px-4 py-3 text-xl"
                                placeholder="1000"
                              />
                              {actionMode === "allocate" &&
                              g.remaining > 0.001 ? (
                                <button
                                  type="button"
                                  className="mt-2 text-sm font-semibold text-[var(--accent-a-text)]"
                                  onClick={() => fillRemainingAmount(g)}
                                >
                                  {t("goalsFillRemaining")} ·{" "}
                                  {money(
                                    Math.min(
                                      g.remaining,
                                      fromSource === "SAVINGS"
                                        ? (data?.free ?? 0)
                                        : (data?.currentBalance ?? 0),
                                    ),
                                    currency,
                                    locale,
                                  )}
                                </button>
                              ) : null}
                              {actionMode === "release" ? (
                                <button
                                  type="button"
                                  className="mt-2 text-sm font-semibold text-[var(--accent-a-text)]"
                                  onClick={() =>
                                    setActionAmount(String(g.savedAmount))
                                  }
                                >
                                  {t("goalsReclaimAll")} ·{" "}
                                  {money(g.savedAmount, currency, locale)}
                                </button>
                              ) : null}
                            </label>
                          ) : null}

                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={actionBusy}
                              className="flex min-h-12 flex-1 items-center justify-center rounded-control bg-[var(--accent-b)] font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
                            >
                              {actionBusy
                                ? t("saving")
                                : actionMode === "edit"
                                  ? t("goalsEditSave")
                                  : t("save")}
                            </button>
                            <button
                              type="button"
                              onClick={closeAction}
                              className="min-h-12 rounded-control bg-[var(--surface-bg)] px-4 font-semibold text-[var(--muted)]"
                            >
                              {t("goalsCancel")}
                            </button>
                          </div>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {bought.length > 0 ? (
        <section className="mt-8 pb-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-3 rounded-control px-1 py-1 text-start"
            aria-expanded={historyOpen}
            aria-label={
              historyOpen ? t("goalsHistoryHide") : t("goalsHistoryShow")
            }
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
                  {t("goalsHistory")}
                </h2>
                <span className="inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-pos-soft px-1.5 text-caption font-bold tabular-nums text-pos">
                  {bought.length}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                {t("goalsHistorySpent")} ·{" "}
                <span className="font-semibold tabular-nums text-[var(--foreground)]">
                  <Money
                    amount={boughtTotal}
                    currency={currency}
                    locale={locale}
                  />
                </span>
              </p>
            </div>
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--panel-soft)] text-[var(--muted)] transition-transform ${
                historyOpen ? "rotate-180" : ""
              }`}
              aria-hidden
            >
              ⌄
            </span>
          </button>

          {historyOpen ? (
            <ul className="mt-3 space-y-2">
              {bought.map((g) => {
                const focused = historyFocusId === g.id;
                return (
                  <li
                    key={g.id}
                    ref={focused ? historyFocusRef : undefined}
                    className={`surface overflow-hidden rounded-card transition ${
                      focused
                        ? "ring-2 ring-[color-mix(in_srgb,var(--pos)_35%,transparent)] ring-offset-2 ring-offset-[var(--surface-bg)]"
                        : ""
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setHistoryFocusId((cur) => (cur === g.id ? "" : g.id))
                      }
                      className="flex w-full items-stretch text-start transition hover:bg-[var(--panel-soft)]"
                    >
                      <div
                        className="w-1.5 shrink-0"
                        style={{ backgroundColor: g.color }}
                        aria-hidden
                      />
                      <div className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-3">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                          style={{ background: `${g.color}18`, color: g.color }}
                          aria-hidden
                        >
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 16 16"
                            fill="none"
                          >
                            <path
                              d="M3.5 8.2 6.4 11l6.1-6.5"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <p
                              className="truncate text-sm font-semibold"
                              dir="auto"
                            >
                              {g.name}
                            </p>
                            <span className="shrink-0 rounded-full bg-pos-soft px-2 py-0.5 text-caption font-bold uppercase tracking-wide text-pos">
                              {t("goalsBoughtBadge")}
                            </span>
                          </div>
                          {g.boughtAt ? (
                            <p className="mt-0.5 text-xs text-[var(--muted)]">
                              {fill(t("goalsBoughtOn"), {
                                date: formatBoughtDate(g.boughtAt),
                              })}
                            </p>
                          ) : null}
                        </div>
                        <p className="shrink-0 text-sm font-bold tabular-nums">
                          <Money
                            amount={g.savedAmount}
                            currency={currency}
                            locale={locale}
                          />
                        </p>
                      </div>
                    </button>

                    {focused ? (
                      <div className="flex items-center justify-between gap-2 border-t border-line bg-[var(--panel-soft)] px-3.5 py-2.5">
                        <p className="text-xs text-[var(--muted)]">
                          {t("goalsHistoryHint")}
                        </p>
                        <button
                          type="button"
                          disabled={!!deletingId}
                          onClick={() => void onDelete(g.id, true)}
                          className="shrink-0 rounded-tile px-3 py-2 text-sm font-semibold text-neg hover:bg-[var(--soft-red)] disabled:opacity-60"
                        >
                          {deletingId === g.id
                            ? t("saving")
                            : t("goalsHistoryRemove")}
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}
      <BottomNav />
    </PageShell>
  );
}
