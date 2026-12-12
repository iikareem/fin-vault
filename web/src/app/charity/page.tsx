"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, money, parseAmount, todayISO } from "@/lib/api";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { useI18n } from "@/components/I18nProvider";
import { useBooks } from "@/components/BooksProvider";
import { labelFor, personLabel } from "@/lib/i18n";
import { householdPath } from "@/lib/space";
import { Hint } from "@/components/Hint";
import { DateField } from "@/components/DateField";
import { useCalendarClock } from "@/hooks/useCalendarClock";
import { shiftMonthKey } from "@/lib/calendar";
import {
  isCashWallet,
  isCurrentWallet,
  isSavingsWallet,
  sortCashWallets,
} from "@/lib/wallets";

type Account = { id: string; name: string };

type MemberTotal = {
  userId: string;
  name: string;
  nameAr?: string | null;
  total: number;
};
type Gift = {
  id: string;
  amount: number;
  occurredOn: string;
  note: string;
  member: { id: string; name: string; nameAr?: string | null };
};
type CharityTypeRow = {
  id: string;
  name: string;
  color: string;
  monthlyGoal: number;
  total: number;
  paid: boolean;
  byMember: MemberTotal[];
  gifts: Gift[];
};
type MonthData = {
  month: string;
  familyTotal: number;
  types: CharityTypeRow[];
};

export default function CharityPage() {
  const { t, locale } = useI18n();
  const cal = useCalendarClock();
  const { house, setKind, active } = useBooks();
  const isAdmin = house?.role === "ADMIN";
  const currency = house?.currency ?? "EGP";
  const [month, setMonth] = useState(cal.monthKey);
  const [data, setData] = useState<MonthData | null>(null);
  const [typeId, setTypeId] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(todayISO());
  const [note, setNote] = useState("");
  const [newType, setNewType] = useState("");
  const [goals, setGoals] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");

  useEffect(() => {
    setMonth(cal.monthKey);
  }, [cal.monthKey]);

  useEffect(() => {
    setOccurredOn(cal.today);
  }, [cal.today]);

  function load(hid: string, m: string) {
    return api<MonthData>(householdPath(hid, `/charity?month=${m}`)).then(
      (res) => {
        setData(res);
        setGoals(
          Object.fromEntries(
            res.types.map((row) => [row.id, String(row.monthlyGoal || "")]),
          ),
        );
        if (res.types[0] && !typeId) setTypeId(res.types[0].id);
      },
    );
  }

  useEffect(() => {
    if (!house) return;
    setKind("HOUSE");
    load(house.householdId, month).catch((e) => setError(e.message));
    if (house.role === "ADMIN") {
      api<Account[]>(householdPath(house.householdId, "/accounts"))
        .then((list) => {
          const cash = sortCashWallets(list.filter(isCashWallet));
          setAccounts(cash);
          const current = cash.find(isCurrentWallet) ?? cash[0];
          if (current) setAccountId(current.id);
        })
        .catch((e) => setError(e.message));
    }
  }, [house?.householdId, house?.role, month]);

  async function contribute(e: FormEvent) {
    e.preventDefault();
    if (!house) return;
    setBusy(true);
    setError("");
    try {
      await api(householdPath(house.householdId, "/charity/gifts"), {
        method: "POST",
        body: JSON.stringify({
          typeId,
          amount: parseAmount(amount),
          occurredOn,
          note,
          ...(isAdmin
            ? { fromHouse: true, accountId }
            : {}),
        }),
      });
      setAmount("");
      setNote("");
      await load(house.householdId, month);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  async function saveGoal(id: string) {
    if (!house) return;
    setError("");
    try {
      await api(householdPath(house.householdId, `/charity/types/${id}`), {
        method: "PATCH",
        body: JSON.stringify({ monthlyGoal: Number(goals[id] || 0) }),
      });
      await load(house.householdId, month);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    }
  }

  async function createType(name: string) {
    if (!house || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api(householdPath(house.householdId, "/charity/types"), {
        method: "POST",
        body: JSON.stringify({ name: name.trim() }),
      });
      setNewType("");
      await load(house.householdId, month);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  async function addType(e: FormEvent) {
    e.preventDefault();
    await createType(newType);
  }

  function addKnownType(name: string) {
    void createType(name);
  }

  if (active?.kind === "PERSONAL") {
    return (
      <PageShell>
        <p className="text-muted">{t("charityHint")}</p>
        <BottomNav />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <h1 className="page-title">🕌 {t("charityTitle")}</h1>
      <p className="mt-2 text-muted">{t("charityHint")}</p>

      <div className="mt-4 flex items-center justify-between gap-3">
        <button
          type="button"
          className="rounded-control bg-white px-4 py-3 text-xl font-bold shadow-sm"
          onClick={() => setMonth((m) => shiftMonthKey(m, -1))}
        >
          ‹
        </button>
        <div className="min-w-0 flex-1">
          <DateField
            type="month"
            align="center"
            value={month}
            onChange={setMonth}
          />
        </div>
        <button
          type="button"
          className="rounded-control bg-white px-4 py-3 text-xl font-bold shadow-sm"
          onClick={() => setMonth((m) => shiftMonthKey(m, 1))}
        >
          ›
        </button>
      </div>
      <Hint>{t("charityMonthHint")}</Hint>

      {error ? <p className="mt-3 text-neg">{error}</p> : null}

      <p className="mt-4 rounded-control bg-[var(--accent-b)] px-4 py-3 text-lg font-semibold text-[var(--accent-b-fg)]">
        {t("charityFamilyTotal")}:{" "}
        {data ? money(data.familyTotal, currency, locale) : "…"}
      </p>
      <Hint>{t("charityTotalHint")}</Hint>

      <form
        onSubmit={contribute}
        className="mt-5 space-y-3 rounded-card bg-white p-4 shadow-sm"
      >
        <h2 className="text-xl font-semibold">
          🤲 {isAdmin ? t("charityFromHouse") : t("charityIPaid")}
        </h2>
        <Hint>{isAdmin ? t("charityFromHouseHint") : t("charityPayHint")}</Hint>
        <label className="block">
          <span className="text-muted">{t("forWhat")}</span>
          <select
            className="mt-1 w-full rounded-control border border-line px-3 py-3 text-lg"
            value={typeId}
            onChange={(e) => setTypeId(e.target.value)}
            required
          >
            {data?.types.map((row) => (
              <option key={row.id} value={row.id}>
                {labelFor(row.name, t)}
              </option>
            ))}
          </select>
          <Hint>{t("charityTypeHint")}</Hint>
        </label>
        {isAdmin ? (
          <div>
            <p className="mb-1 font-medium">{t("pickWalletSpend")}</p>
            <div className="grid grid-cols-2 gap-2">
              {accounts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAccountId(a.id)}
                  className={`rounded-control px-3 py-3 text-lg font-bold ${
                    accountId === a.id
                      ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)] shadow"
                      : "bg-panel text-fg"
                  }`}
                >
                  {isSavingsWallet(a)
                    ? `💰 ${t("savingsWallet")}`
                    : `💵 ${t("currentWallet")}`}
                </button>
              ))}
            </div>
            <Hint>{t("charityWalletHint")}</Hint>
          </div>
        ) : null}
        <label className="block">
          <span className="text-muted">{t("amount")}</span>
          <input
            inputMode="decimal"
            dir="ltr"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="amount-input mt-1 w-full rounded-control border border-line px-3 py-3 text-lg"
          />
          <Hint>{t("amountHint")}</Hint>
        </label>
        <div>
          <span className="text-muted">{t("day")}</span>
          <DateField
            className="mt-1"
            value={occurredOn}
            onChange={setOccurredOn}
          />
          <Hint>{t("dayHint")}</Hint>
        </div>
        <label className="block">
          <span className="text-muted">{t("noteOptional")}</span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 w-full rounded-control border border-line px-3 py-3 text-lg"
          />
          <Hint>{t("noteHint")}</Hint>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="flex min-h-14 w-full items-center justify-center rounded-control bg-[var(--accent-b)] text-lg font-semibold text-[var(--accent-b-fg)]"
        >
          {busy ? t("saving") : t("save")}
        </button>
      </form>

      <ul className="mt-6 space-y-4">
        {data?.types.map((row) => {
          const goal = row.monthlyGoal;
          const max = Math.max(goal, row.total, 1);
          return (
            <li key={row.id} className="rounded-card bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xl font-semibold">
                  {labelFor(row.name, t)}
                </h2>
                <span
                  className={`rounded-full px-3 py-1 text-sm font-bold ${
                    row.paid
                      ? "bg-pos-soft text-pos"
                      : "bg-warn-soft text-warn"
                  }`}
                >
                  {row.paid ? t("charityPaid") : t("charityNotPaid")}
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold">
                {money(row.total, currency, locale)}
                {goal > 0 ? (
                  <span className="text-base font-normal text-muted">
                    {" "}
                    / {money(goal, currency, locale)}
                  </span>
                ) : null}
              </p>
              <div className="mt-2 h-3 overflow-hidden rounded-full bg-panel">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, (row.total / max) * 100)}%`,
                    background: row.color,
                  }}
                />
              </div>
              {isAdmin ? (
                <>
                <label className="mt-3 flex items-end gap-2">
                  <span className="flex-1">
                    <span className="text-sm text-muted">
                      {t("charityGoal")}
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={goals[row.id] ?? ""}
                      onChange={(e) =>
                        setGoals((g) => ({ ...g, [row.id]: e.target.value }))
                      }
                      className="mt-1 w-full rounded-control border border-line px-3 py-2"
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => saveGoal(row.id)}
                    className="rounded-control bg-[var(--accent-b)] px-4 py-2 font-semibold text-[var(--accent-b-fg)]"
                  >
                    {t("save")}
                  </button>
                </label>
                <Hint>{t("charityGoalHint")}</Hint>
                </>
              ) : (
                <p className="mt-2 text-sm text-muted">
                  {goal > 0 ? t("charityGoal") : t("charityNoGoal")}
                </p>
              )}

              <h3 className="mt-4 font-semibold">{t("charityWhoPaid")}</h3>
              {row.byMember.length === 0 ? (
                <p className="text-muted">{t("charityNotPaid")}</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {row.byMember.map((m) => (
                    <li key={m.userId} className="flex justify-between">
                      <span>
                        {m.userId === "house"
                          ? labelFor("House", t)
                          : personLabel(m, locale)}
                      </span>
                      <span className="font-semibold">
                        {money(m.total, currency, locale)}
                      </span>
                    </li>
                  ))}
                  <li className="flex justify-between border-t border-line pt-1 font-bold">
                    <span>{t("charityFamilyTotal")}</span>
                    <span>{money(row.total, currency, locale)}</span>
                  </li>
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {isAdmin ? (
        <div className="mt-6 space-y-3 rounded-card bg-white p-4 shadow-sm">
          <h2 className="text-xl font-semibold">{t("charityAddWhenNeeded")}</h2>
          <Hint>{t("charityAddTypeHint")}</Hint>
          <div className="grid grid-cols-3 gap-2">
            {(["Zakat", "Orphans", "Sadaqah"] as const)
              .filter((name) => !data?.types.some((row) => row.name === name))
              .map((name) => (
                <button
                  key={name}
                  type="button"
                  disabled={busy}
                  onClick={() => addKnownType(name)}
                  className="min-h-14 rounded-control bg-[var(--accent-b)] px-2 text-lg font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
                >
                  {labelFor(name, t)}
                </button>
              ))}
          </div>
          <form onSubmit={addType} className="space-y-3">
            <label className="block">
              <span className="text-muted">{t("charityTypeName")}</span>
              <input
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                className="mt-1 w-full rounded-control border border-line px-3 py-3 text-lg"
                placeholder={t("charityAddType")}
              />
            </label>
            <button
              type="submit"
              disabled={busy || !newType.trim()}
              className="flex min-h-12 w-full items-center justify-center rounded-control bg-[var(--accent-b)] font-semibold text-[var(--accent-b-fg)] disabled:opacity-60"
            >
              {t("save")}
            </button>
          </form>
        </div>
      ) : null}
      <BottomNav />
    </PageShell>
  );
}
