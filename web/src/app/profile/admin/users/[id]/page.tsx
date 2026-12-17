"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { BottomNav } from "@/components/BottomNav";
import { PageShell } from "@/components/PageShell";
import { BottomSheet } from "@/components/BottomSheet";
import { useBooks } from "@/components/BooksProvider";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";
import { SettingsCard } from "@/components/settings/SettingsChrome";
import { ColumnChart, formatBytes } from "@/components/admin/AdminCharts";
import { api } from "@/lib/api";
import { fill, personLabel, type MessageKey } from "@/lib/i18n";

type Detail = {
  id: string;
  name: string;
  nameAr: string;
  email: string;
  relation: string;
  locale: string;
  theme: string;
  currency: string;
  notifications: { billDue: boolean; dailyLog: boolean; devices: number };
  createdAt: string;
  lastLoginAt: string | null;
  lastSeenAt: string | null;
  lastEntryAt: string | null;
  lastActiveAt: string | null;
  isAppAdmin: boolean;
  isYou: boolean;
  households: {
    id: string;
    name: string;
    kind: "PERSONAL" | "HOUSE";
    role: "ADMIN" | "MEMBER";
    members: number;
  }[];
  counts: {
    entries: number;
    receipts: number;
    receiptBytes: number;
    claims: number;
    covers: number;
    peerLoans: number;
    payouts: number;
    charity: number;
    gold: number;
    outsideLoans: number;
    goals: number;
    commitments: number;
    travels: number;
  };
  monthly: { key: string; entries: number }[];
};

type Action = "wipe" | "delete";

const COUNT_ROWS: {
  key: keyof Detail["counts"];
  label: MessageKey;
  icon: string;
}[] = [
  { key: "entries", label: "adminCntEntries", icon: "🧾" },
  { key: "receipts", label: "adminCntReceipts", icon: "📎" },
  { key: "commitments", label: "adminCntCommitments", icon: "📅" },
  { key: "goals", label: "adminCntGoals", icon: "🎯" },
  { key: "travels", label: "adminCntTravels", icon: "✈️" },
  { key: "gold", label: "adminCntGold", icon: "🪙" },
  { key: "outsideLoans", label: "adminCntOutside", icon: "🤝" },
  { key: "claims", label: "adminCntClaims", icon: "🧺" },
  { key: "covers", label: "adminCntCovers", icon: "🛡️" },
  { key: "peerLoans", label: "adminCntLoans", icon: "🔁" },
  { key: "payouts", label: "adminCntPayouts", icon: "💸" },
  { key: "charity", label: "adminCntCharity", icon: "💚" },
];

function relativeAgo(iso: string | null, t: (k: MessageKey) => string) {
  if (!iso) return t("activityNeverAgo");
  const mins = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(mins) || mins < 1) return t("activityJustNow");
  if (mins < 60) return fill(t("activityMinutesAgo"), { n: String(mins) });
  const hours = Math.floor(mins / 60);
  if (hours < 48) return fill(t("activityHoursAgo"), { n: String(hours) });
  return fill(t("activityDaysAgo"), { n: String(Math.floor(hours / 24)) });
}

export default function AdminUserPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { isAppAdmin, loading: booksLoading, reduceMotion } = useBooks();
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [typed, setTyped] = useState("");
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await api<Detail>(`/admin/users/${id}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("adminUserLoadFailed"));
    }
  }, [id, t]);

  useEffect(() => {
    if (booksLoading) return;
    if (!isAppAdmin) {
      router.replace("/profile");
      return;
    }
    void load();
  }, [booksLoading, isAppAdmin, load, router]);

  const monthFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
        month: "short",
        timeZone: "UTC",
      }),
    [locale],
  );
  const dateFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
        dateStyle: "medium",
      }),
    [locale],
  );

  const closeSheet = () => {
    if (working) return;
    setAction(null);
    setTyped("");
  };

  const run = async () => {
    if (!data || !action) return;
    setWorking(true);
    try {
      await api(
        action === "wipe"
          ? `/admin/users/${data.id}/wipe`
          : `/admin/users/${data.id}`,
        {
          method: action === "wipe" ? "POST" : "DELETE",
          body: JSON.stringify({ confirmEmail: typed.trim() }),
        },
      );
      toast.success(t(action === "wipe" ? "adminWipeDone" : "adminDeleteDone"));
      setAction(null);
      setTyped("");
      if (action === "delete") router.replace("/profile/admin");
      else await load();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("adminUserLoadFailed"),
      );
    } finally {
      setWorking(false);
    }
  };

  const label = data ? personLabel(data, locale) : "";
  const protectedUser = Boolean(data && (data.isYou || data.isAppAdmin));
  const emailMatches =
    data != null &&
    typed.trim().toLowerCase() === data.email.trim().toLowerCase();

  return (
    <PageShell>
      <Link
        href="/profile/admin"
        className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[var(--accent-b-text)]"
      >
        ← {t("adminBackToConsole")}
      </Link>

      {error ? (
        <p className="mt-3 rounded-control bg-[var(--soft-red)] px-4 py-3 text-sm text-neg">
          {error}
        </p>
      ) : null}

      {!data && !error ? (
        <div className="mt-3 space-y-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="surface h-28 animate-pulse rounded-card bg-[var(--panel-soft)]"
            />
          ))}
        </div>
      ) : null}

      {data ? (
        <div className="mt-2 space-y-3.5">
          <header className="surface flex items-center gap-3.5 rounded-card px-4 py-4">
            <span
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-xl font-extrabold"
              style={{
                background: "var(--accent-b-soft)",
                color: "var(--accent-b-text)",
              }}
              aria-hidden
            >
              {(label.trim()[0] || "?").toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="flex flex-wrap items-center gap-2 text-xl font-extrabold leading-tight text-fg">
                <span className="truncate">{label}</span>
                {data.isYou ? (
                  <span className="rounded-full bg-[var(--accent-b-soft)] px-2 py-0.5 text-[0.65rem] font-bold text-[var(--accent-b-text)]">
                    {t("adminYou")}
                  </span>
                ) : data.isAppAdmin ? (
                  <span className="rounded-full bg-[var(--panel-soft)] px-2 py-0.5 text-[0.65rem] font-bold text-[var(--muted)]">
                    {t("adminBadge")}
                  </span>
                ) : null}
              </h1>
              <p className="truncate text-sm text-[var(--muted)]">
                {data.email}
              </p>
              <p className="mt-0.5 text-caption text-[var(--muted)]">
                {fill(t("adminJoined"), {
                  d: dateFmt.format(new Date(data.createdAt)),
                })}{" "}
                · {t("activityLastActive")}{" "}
                <span className="font-semibold text-[var(--foreground)]">
                  {relativeAgo(data.lastActiveAt, t)}
                </span>
              </p>
            </div>
          </header>

          <SettingsCard>
            <ColumnChart
              title={t("adminUserMonthly")}
              points={data.monthly.map((m) => ({
                value: m.entries,
                label: monthFmt.format(new Date(`${m.key}-01T00:00:00Z`)),
              }))}
              summary={fill(t("adminEntriesN"), {
                n: String(data.counts.entries),
              })}
              reduceMotion={reduceMotion}
              height={80}
              tickEvery={1}
            />
          </SettingsCard>

          <SettingsCard>
            <h2 className="text-sm font-bold text-[var(--foreground)]">
              {t("adminUserData")}
            </h2>
            <div className="grid grid-cols-3 gap-2">
              {COUNT_ROWS.map((row) => {
                const n = data.counts[row.key];
                return (
                  <div
                    key={row.key}
                    className={`min-w-0 rounded-control bg-[var(--panel-soft)] px-2.5 py-2.5 ${
                      n ? "" : "opacity-55"
                    }`}
                  >
                    <p className="text-lg font-extrabold tabular-nums text-[var(--foreground)]">
                      <span aria-hidden className="me-1 text-sm">
                        {row.icon}
                      </span>
                      {n}
                    </p>
                    <p className="truncate text-caption text-[var(--muted)]">
                      {t(row.label)}
                    </p>
                  </div>
                );
              })}
            </div>
            {data.counts.receipts ? (
              <p className="text-caption text-[var(--muted)]">
                📎 {formatBytes(data.counts.receiptBytes)}
              </p>
            ) : null}
          </SettingsCard>

          <SettingsCard>
            <h2 className="text-sm font-bold text-[var(--foreground)]">
              {t("adminUserSpaces")}
            </h2>
            <ul className="space-y-2">
              {data.households.map((h) => (
                <li
                  key={h.id}
                  className="flex items-center justify-between gap-3 rounded-control bg-[var(--panel-soft)] px-3 py-2.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-[var(--foreground)]">
                      {h.kind === "PERSONAL" ? "👤" : "🏠"} {h.name}
                    </span>
                    <span className="text-caption text-[var(--muted)]">
                      {h.kind === "PERSONAL"
                        ? t("adminSpacePersonal")
                        : fill(t("adminSpaceHouse"), { n: String(h.members) })}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-[var(--surface-bg)] px-2.5 py-1 text-caption font-semibold text-[var(--muted)]">
                    {t(`adminRole${h.role}` as MessageKey)}
                  </span>
                </li>
              ))}
            </ul>
          </SettingsCard>

          <SettingsCard>
            <h2 className="text-sm font-bold text-[var(--foreground)]">
              {t("adminUserProfile")}
            </h2>
            <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-[var(--muted)]">{t("adminLastSeen")}</dt>
              <dd className="text-end font-medium">
                {relativeAgo(data.lastSeenAt, t)}
              </dd>
              <dt className="text-[var(--muted)]">{t("adminLastLogin")}</dt>
              <dd className="text-end font-medium">
                {relativeAgo(data.lastLoginAt, t)}
              </dd>
              <dt className="text-[var(--muted)]">{t("adminLastEntry")}</dt>
              <dd className="text-end font-medium">
                {relativeAgo(data.lastEntryAt, t)}
              </dd>
              <dt className="text-[var(--muted)]">{t("adminNotifications")}</dt>
              <dd className="text-end font-medium">
                {fill(t("adminNotifySummary"), {
                  a: `${t("adminBillsShort")} ${t(data.notifications.billDue ? "adminOn" : "adminOff")}`,
                  b: `${t("adminDailyShort")} ${t(data.notifications.dailyLog ? "adminOn" : "adminOff")}`,
                  n: String(data.notifications.devices),
                })}
              </dd>
              <dt className="text-[var(--muted)]">⚙️</dt>
              <dd className="text-end font-medium uppercase">
                {data.locale} · {data.currency} · {data.theme}
              </dd>
            </dl>
          </SettingsCard>

          <section className="surface space-y-3 rounded-card border border-[color-mix(in_srgb,var(--neg)_35%,transparent)] p-4">
            <div>
              <h2 className="text-sm font-extrabold text-neg">
                {t("adminDanger")}
              </h2>
              <p className="mt-0.5 text-caption text-[var(--muted)]">
                {protectedUser ? t("adminProtected") : t("adminDangerHint")}
              </p>
            </div>
            {protectedUser ? null : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setAction("wipe")}
                  className="w-full rounded-control bg-[var(--panel-soft)] px-3.5 py-3 text-start transition hover:opacity-95 active:scale-[0.99]"
                >
                  <span className="block text-body font-bold text-neg">
                    🧹 {t("adminWipe")}
                  </span>
                  <span className="mt-0.5 block text-caption text-[var(--muted)]">
                    {t("adminWipeHint")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setAction("delete")}
                  className="w-full rounded-control bg-[var(--soft-red)] px-3.5 py-3 text-start transition hover:opacity-95 active:scale-[0.99]"
                >
                  <span className="block text-body font-bold text-neg">
                    🗑️ {t("adminDelete")}
                  </span>
                  <span className="mt-0.5 block text-caption text-[var(--muted)]">
                    {t("adminDeleteHint")}
                  </span>
                </button>
              </div>
            )}
          </section>
        </div>
      ) : null}

      <BottomSheet
        open={action != null}
        onClose={closeSheet}
        lockDismiss={working}
        title={action === "delete" ? t("adminDelete") : t("adminWipe")}
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={closeSheet}
              disabled={working}
              className="min-h-12 flex-1 rounded-control bg-panel px-4 text-base font-semibold text-[var(--muted)]"
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              onClick={() => void run()}
              disabled={!emailMatches || working}
              className="min-h-12 flex-1 rounded-control bg-red-800 px-4 text-base font-bold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-40"
            >
              {working
                ? t("adminWorking")
                : action === "delete"
                  ? t("adminDelete")
                  : t("adminWipe")}
            </button>
          </div>
        }
      >
        {data ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-[var(--muted)]">
              {action === "delete" ? t("adminDeleteHint") : t("adminWipeHint")}
            </p>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">
                {fill(t("adminConfirmType"), { e: data.email })}
              </span>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                inputMode="email"
                dir="ltr"
                placeholder={data.email}
                className="field w-full rounded-control px-4 py-3 text-base"
              />
            </label>
          </div>
        ) : null}
      </BottomSheet>

      <BottomNav />
    </PageShell>
  );
}
