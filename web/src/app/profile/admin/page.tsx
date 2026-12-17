"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useBooks } from "@/components/BooksProvider";
import { useI18n } from "@/components/I18nProvider";
import {
  SettingsCard,
  SettingsPage,
} from "@/components/settings/SettingsChrome";
import {
  BarList,
  ColumnChart,
  KpiTile,
  formatBytes,
  type BarPoint,
} from "@/components/admin/AdminCharts";
import { api } from "@/lib/api";
import { fill, personLabel, type MessageKey } from "@/lib/i18n";

type Period = "week" | "month" | "quarter";

type Overview = {
  period: Period;
  periodStart: string;
  periodEnd: string;
  users: {
    total: number;
    newInPeriod: number;
    activeDay: number;
    activeWeek: number;
    activeMonth: number;
    loggingInPeriod: number;
  };
  entries: {
    inPeriod: number;
    previousPeriod: number;
    allTime: number;
    personal: number;
    house: number;
    withReceipt: number;
    byType: Record<string, number>;
    byHour: number[];
    byWeekday: number[];
  };
  series: { entries: number[]; activeUsers: number[]; signups: number[] };
  households: { personal: number; house: number };
  storage: { receipts: number; bytes: number };
  adoption: Record<
    | "house"
    | "commitments"
    | "goals"
    | "gold"
    | "outsideLoans"
    | "charity"
    | "travel",
    number
  >;
  topUsers: { id: string; name: string; nameAr: string; entries: number }[];
};

type AdminUser = {
  id: string;
  name: string;
  nameAr: string;
  email: string;
  createdAt: string;
  lastActiveAt: string | null;
  entries: number;
  houses: number;
  isAppAdmin: boolean;
  isYou: boolean;
};

const PERIODS: { value: Period; key: MessageKey }[] = [
  { value: "week", key: "adminPeriodWeek" },
  { value: "month", key: "adminPeriodMonth" },
  { value: "quarter", key: "adminPeriodQuarter" },
];

const TYPES = ["EXPENSE", "INCOME", "TRACK", "REIMBURSEMENT"] as const;

const ADOPTION: { key: keyof Overview["adoption"]; label: MessageKey }[] = [
  { key: "house", label: "adminFeatHouse" },
  { key: "commitments", label: "adminFeatCommitments" },
  { key: "goals", label: "adminFeatGoals" },
  { key: "charity", label: "adminFeatCharity" },
  { key: "gold", label: "adminFeatGold" },
  { key: "outsideLoans", label: "adminFeatOutside" },
  { key: "travel", label: "adminFeatTravel" },
];

/** Saturday-first, matching the API's weekday buckets. */
const WEEKDAY_DATES = [1, 2, 3, 4, 5, 6, 7].map(
  (d) => new Date(Date.UTC(2024, 5, d)), // 1 Jun 2024 was a Saturday
);

function relativeAgo(iso: string | null, t: (k: MessageKey) => string) {
  if (!iso) return t("activityNeverAgo");
  const mins = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(mins) || mins < 1) return t("activityJustNow");
  if (mins < 60) return fill(t("activityMinutesAgo"), { n: String(mins) });
  const hours = Math.floor(mins / 60);
  if (hours < 48) return fill(t("activityHoursAgo"), { n: String(hours) });
  return fill(t("activityDaysAgo"), { n: String(Math.floor(hours / 24)) });
}

function freshness(iso: string | null) {
  if (!iso) return "bg-stone-300";
  const h = (Date.now() - Date.parse(iso)) / 3_600_000;
  if (h <= 24) return "bg-emerald-500";
  if (h <= 24 * 7) return "bg-[var(--accent-b)]";
  if (h <= 24 * 14) return "bg-amber-500";
  return "bg-stone-400";
}

export default function AdminConsolePage() {
  const { t, locale } = useI18n();
  const { isAppAdmin, loading: booksLoading, reduceMotion } = useBooks();
  const router = useRouter();
  const [period, setPeriod] = useState<Period>("month");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  const load = useCallback(
    async (p: Period) => {
      setBusy(true);
      setError("");
      try {
        const [ov, list] = await Promise.all([
          api<Overview>(`/admin/overview?period=${p}`),
          api<AdminUser[]>(`/admin/users`),
        ]);
        setOverview(ov);
        setUsers(list);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : t("activityLoadFailed");
        setError(msg.includes("Admin") ? t("activityForbidden") : msg);
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (booksLoading) return;
    if (!isAppAdmin) {
      router.replace("/profile");
      return;
    }
    void load(period);
  }, [booksLoading, isAppAdmin, load, period, router]);

  const dayFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
        day: "numeric",
        month: "short",
      }),
    [locale],
  );
  const weekdayFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
        weekday: "short",
        timeZone: "UTC",
      }),
    [locale],
  );

  const dayPoints = useCallback(
    (series: number[]): BarPoint[] => {
      if (!overview) return [];
      const start = Date.parse(overview.periodStart);
      return series.map((value, i) => ({
        value,
        label: dayFmt.format(new Date(start + i * 86_400_000)),
      }));
    },
    [overview, dayFmt],
  );

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!users) return [];
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.nameAr.includes(q) ||
        u.email.toLowerCase().includes(q),
    );
  }, [users, query]);

  if (booksLoading || !isAppAdmin) {
    return (
      <SettingsPage title={t("adminTitle")} hint={t("adminHint")}>
        <p className="text-sm text-[var(--muted)]">{t("activityLoading")}</p>
      </SettingsPage>
    );
  }

  const ov = overview;
  const delta = ov ? ov.entries.inPeriod - ov.entries.previousPeriod : 0;
  const deltaPct =
    ov && ov.entries.previousPeriod > 0
      ? Math.round((delta / ov.entries.previousPeriod) * 100)
      : null;
  const peakHour = ov
    ? ov.entries.byHour.indexOf(Math.max(...ov.entries.byHour))
    : 0;
  const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

  return (
    <SettingsPage title={t("adminTitle")} hint={t("adminHint")}>
      {error ? (
        <p className="rounded-control bg-[var(--soft-red)] px-4 py-3 text-sm text-neg">
          {error}
        </p>
      ) : null}

      <SettingsCard>
        <div className="flex items-center gap-2">
          <div
            className="seg min-w-0 flex-1 grid-cols-3"
            role="tablist"
            aria-label={t("adminPeriodLabel")}
          >
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                role="tab"
                aria-selected={period === p.value}
                onClick={() => setPeriod(p.value)}
                className={`seg-item ${period === p.value ? "seg-active" : ""}`}
              >
                {t(p.key)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load(period)}
            disabled={busy}
            className="shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold text-[var(--accent-b-text)] transition hover:bg-[var(--accent-b-soft)] active:scale-[0.98] disabled:opacity-50"
          >
            {t("activityRefresh")}
          </button>
        </div>

        {ov ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <KpiTile
              label={t("adminUsersTotal")}
              value={ov.users.total}
              sub={
                ov.users.newInPeriod
                  ? fill(t("adminNewUsers"), {
                      n: String(ov.users.newInPeriod),
                    })
                  : undefined
              }
              subTone="pos"
            />
            <KpiTile
              label={t("adminActiveToday")}
              value={ov.users.activeDay}
              sub={`${t("adminActiveWeek")}: ${ov.users.activeWeek}`}
            />
            <KpiTile
              label={t("adminActiveMonth")}
              value={ov.users.activeMonth}
              sub={`${Math.round(
                (ov.users.activeMonth / Math.max(1, ov.users.total)) * 100,
              )}%`}
            />
            <KpiTile
              label={t("adminEntries")}
              value={ov.entries.inPeriod}
              sub={
                deltaPct == null
                  ? fill(t("adminAllTime"), { n: String(ov.entries.allTime) })
                  : fill(t("adminVsPrev"), {
                      d: `${deltaPct > 0 ? "+" : ""}${deltaPct}%`,
                    })
              }
              subTone={
                deltaPct == null ? "muted" : deltaPct >= 0 ? "pos" : "neg"
              }
            />
          </div>
        ) : busy ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[5.5rem] animate-pulse rounded-control bg-[var(--panel-soft)]"
              />
            ))}
          </div>
        ) : null}
      </SettingsCard>

      {ov ? (
        <>
          <SettingsCard>
            <ColumnChart
              title={t("adminEntriesTrend")}
              points={dayPoints(ov.series.entries)}
              summary={fill(t("adminAllTime"), {
                n: String(ov.entries.allTime),
              })}
              reduceMotion={reduceMotion}
            />
            <ColumnChart
              title={t("adminActiveTrend")}
              points={dayPoints(ov.series.activeUsers)}
              summary={`${ov.users.loggingInPeriod} / ${ov.users.total}`}
              reduceMotion={reduceMotion}
              height={64}
            />
          </SettingsCard>

          <SettingsCard>
            <ColumnChart
              title={t("adminPeak")}
              points={ov.entries.byHour.map((value, h) => ({
                value,
                label: hourLabel(h),
              }))}
              summary={fill(t("adminPeakHint"), { h: hourLabel(peakHour) })}
              reduceMotion={reduceMotion}
              height={72}
              tickEvery={6}
            />
            <ColumnChart
              title={t("adminWeekdays")}
              points={ov.entries.byWeekday.map((value, i) => ({
                value,
                label: weekdayFmt.format(WEEKDAY_DATES[i]),
              }))}
              summary={String(sum(ov.entries.byWeekday))}
              reduceMotion={reduceMotion}
              height={64}
              tickEvery={1}
            />
          </SettingsCard>

          <SettingsCard>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-sm font-bold text-[var(--foreground)]">
                {t("adminEntryMix")}
              </h2>
              <span className="text-caption text-[var(--muted)]">
                {fill(t("adminWithReceipt"), {
                  n: String(ov.entries.withReceipt),
                })}
              </span>
            </div>
            <BarList
              reduceMotion={reduceMotion}
              max={ov.entries.inPeriod}
              rows={TYPES.map((type) => ({
                key: type,
                label: t(`adminType${type}` as MessageKey),
                value: ov.entries.byType[type] ?? 0,
              }))}
            />
            <p className="text-caption text-[var(--muted)]">
              {fill(t("adminPersonalVsHouse"), {
                p: String(ov.entries.personal),
                h: String(ov.entries.house),
              })}
            </p>
          </SettingsCard>

          <SettingsCard>
            <div>
              <h2 className="text-sm font-bold text-[var(--foreground)]">
                {t("adminAdoption")}
              </h2>
              <p className="mt-0.5 text-caption text-[var(--muted)]">
                {t("adminAdoptionHint")}
              </p>
            </div>
            <BarList
              reduceMotion={reduceMotion}
              max={ov.users.total}
              rows={[...ADOPTION]
                .sort((a, b) => ov.adoption[b.key] - ov.adoption[a.key])
                .map((f) => ({
                  key: f.key,
                  label: t(f.label),
                  value: ov.adoption[f.key],
                  sub: `/ ${ov.users.total}`,
                }))}
            />
          </SettingsCard>

          {ov.topUsers.length ? (
            <SettingsCard>
              <h2 className="text-sm font-bold text-[var(--foreground)]">
                {t("adminTopUsers")}
              </h2>
              <BarList
                reduceMotion={reduceMotion}
                rows={ov.topUsers.map((u) => ({
                  key: u.id,
                  label: (
                    <Link
                      href={`/profile/admin/users/${u.id}`}
                      className="hover:underline"
                    >
                      {personLabel(u, locale)}
                    </Link>
                  ),
                  value: u.entries,
                }))}
              />
            </SettingsCard>
          ) : null}

          <SettingsCard>
            <h2 className="text-sm font-bold text-[var(--foreground)]">
              {t("adminSystem")}
            </h2>
            <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <p className="rounded-control bg-[var(--panel-soft)] px-3 py-2.5 text-[var(--foreground)]">
                🏠{" "}
                {fill(t("adminHouseholds"), {
                  p: String(ov.households.personal),
                  h: String(ov.households.house),
                })}
              </p>
              <p className="rounded-control bg-[var(--panel-soft)] px-3 py-2.5 text-[var(--foreground)]">
                🧾{" "}
                {fill(t("adminStorage"), {
                  n: String(ov.storage.receipts),
                  s: formatBytes(ov.storage.bytes),
                })}
              </p>
            </div>
            <Link
              href="/profile/activity"
              className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[var(--accent-b-text)]"
            >
              📊 {t("adminOpenActivity")} →
            </Link>
          </SettingsCard>
        </>
      ) : null}

      {users ? (
        <SettingsCard>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[var(--foreground)]">
              {t("adminUsers")}
            </h2>
            <span className="text-caption text-[var(--muted)]">
              {fill(t("activitySummaryPeople"), { n: String(users.length) })}
            </span>
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("adminSearch")}
            aria-label={t("adminSearch")}
            className="field w-full rounded-control px-4 py-2.5 text-base"
            dir="auto"
          />
          {filteredUsers.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">{t("adminNoMatch")}</p>
          ) : (
            <ul className="-mx-1 divide-y divide-[var(--input-border)]">
              {filteredUsers.map((u) => {
                const label = personLabel(u, locale);
                return (
                  <li key={u.id}>
                    <Link
                      href={`/profile/admin/users/${u.id}`}
                      className="flex items-center gap-3 rounded-control px-1 py-2.5 transition hover:bg-[var(--panel-soft)]"
                    >
                      <span className="relative shrink-0">
                        <span
                          className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold"
                          style={{
                            background: "var(--accent-b-soft)",
                            color: "var(--accent-b-text)",
                          }}
                          aria-hidden
                        >
                          {(label.trim()[0] || "?").toUpperCase()}
                        </span>
                        <span
                          className={`absolute -bottom-0.5 -end-0.5 h-3 w-3 rounded-full border-2 border-[var(--surface-bg)] ${freshness(u.lastActiveAt)}`}
                          aria-hidden
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-body font-bold text-[var(--foreground)]">
                            {label}
                          </span>
                          {u.isYou ? (
                            <span className="shrink-0 rounded-full bg-[var(--accent-b-soft)] px-2 py-0.5 text-[0.65rem] font-bold text-[var(--accent-b-text)]">
                              {t("adminYou")}
                            </span>
                          ) : u.isAppAdmin ? (
                            <span className="shrink-0 rounded-full bg-[var(--panel-soft)] px-2 py-0.5 text-[0.65rem] font-bold text-[var(--muted)]">
                              {t("adminBadge")}
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate text-caption text-[var(--muted)]">
                          {u.email}
                        </span>
                      </span>
                      <span className="shrink-0 text-end text-caption text-[var(--muted)]">
                        <span className="block font-semibold tabular-nums text-[var(--foreground)]">
                          {fill(t("adminEntriesN"), { n: String(u.entries) })}
                        </span>
                        {relativeAgo(u.lastActiveAt, t)}
                      </span>
                      <span
                        aria-hidden
                        className="text-[var(--muted)] rtl:rotate-180"
                      >
                        ›
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </SettingsCard>
      ) : null}
    </SettingsPage>
  );
}
