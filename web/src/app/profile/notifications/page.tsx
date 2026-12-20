"use client";

import { useEffect, useState } from "react";
import { Hint } from "@/components/Hint";
import { useBooks } from "@/components/BooksProvider";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";
import {
  PrefToggle,
  SettingsCard,
  SettingsPage,
} from "@/components/settings/SettingsChrome";
import { api } from "@/lib/api";
import { fill } from "@/lib/i18n";
import {
  dropPushSubscription,
  ensurePushSubscription,
  isStandalonePwa,
  pushSupported,
  sendTestPush,
} from "@/lib/push";

export default function NotificationsSettingsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const { notifyBillDue, notifyDailyLog, setPreferences, displayName } =
    useBooks();
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");
  const [supported, setSupported] = useState(true);
  const [standalone, setStandalone] = useState(true);

  useEffect(() => {
    setSupported(pushSupported());
    setStandalone(isStandalonePwa());
  }, []);

  async function enableDevice() {
    const result = await ensurePushSubscription();
    if (result === "ok") return true;
    if (result === "denied") setError(t("notifyPermissionDenied"));
    else if (result === "unsupported") setError(t("notifyUnsupported"));
    else setError(t("notifySetupFailed"));
    return false;
  }

  async function onToggle(
    key: "notifyBillDue" | "notifyDailyLog",
    value: boolean,
  ) {
    if (busyKey) return;
    setBusyKey(key);
    setError("");
    try {
      if (value) {
        const ok = await enableDevice();
        if (!ok) return;
      }
      await setPreferences({ [key]: value });
      const nextBill = key === "notifyBillDue" ? value : notifyBillDue;
      const nextDaily = key === "notifyDailyLog" ? value : notifyDailyLog;
      if (!nextBill && !nextDaily) {
        // Movie alerts and Daily Helper tools share this device subscription.
        const helpers = await api<{ active: boolean }>("/helpers/status").catch(
          () => null,
        );
        if (helpers && !helpers.active) await dropPushSubscription();
      }
      toast.success(t("prefsSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusyKey("");
    }
  }

  async function onTest(seconds?: 5 | 10) {
    if (busyKey) return;
    setBusyKey(seconds ? `test-${seconds}` : "test");
    setError("");
    try {
      const ok = await enableDevice();
      if (!ok) return;
      await sendTestPush(seconds);
      if (seconds) {
        toast.info(fill(t("notifyTestScheduled"), { n: String(seconds) }));
      } else {
        toast.success(t("notifyTestSent"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusyKey("");
    }
  }

  const testDisabled = !!busyKey || !supported;

  return (
    <SettingsPage title={t("notifySection")} hint={t("notifySectionHint")}>
      {error ? (
        <p className="rounded-control bg-[var(--soft-red)] px-4 py-3 text-sm text-neg">
          {error}
        </p>
      ) : null}

      {!supported ? (
        <Hint>{t("notifyUnsupported")}</Hint>
      ) : !standalone ? (
        <Hint>{t("notifyIosHomeHint")}</Hint>
      ) : (
        <Hint>{t("notifyReadyHint")}</Hint>
      )}

      <SettingsCard>
        <div className="flex items-center justify-between gap-3 rounded-control bg-[var(--panel-soft)] px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-body-sm font-bold text-fg" dir="auto">
              {displayName}
            </p>
            <p className="text-caption text-muted">{t("notifyStatusForYou")}</p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-caption font-extrabold ${
              notifyBillDue || notifyDailyLog
                ? "bg-[color-mix(in_srgb,var(--accent-b)_18%,transparent)] text-[var(--accent-b)]"
                : "bg-[color-mix(in_srgb,var(--muted)_16%,transparent)] text-muted"
            }`}
          >
            {notifyBillDue || notifyDailyLog ? t("prefOn") : t("prefOff")}
          </span>
        </div>
        <div className="space-y-2">
          <PrefToggle
            checked={notifyBillDue}
            disabled={!!busyKey || !supported}
            onChange={(v) => void onToggle("notifyBillDue", v)}
            label={t("notifyBillDuePref")}
            hint={t("notifyBillDueHint")}
          />
          <PrefToggle
            checked={notifyDailyLog}
            disabled={!!busyKey || !supported}
            onChange={(v) => void onToggle("notifyDailyLog", v)}
            label={t("notifyDailyLogPref")}
            hint={t("notifyDailyLogHint")}
          />
        </div>
      </SettingsCard>

      <SettingsCard>
        <span className="block text-body font-bold text-fg">
          {t("notifySendTest")}
        </span>
        <p className="text-caption text-muted">{t("notifyTestHint")}</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={testDisabled}
            onClick={() => void onTest(5)}
            className="flex min-h-12 items-center justify-center rounded-control bg-[var(--accent-b)] px-3 text-body-sm font-bold text-[var(--accent-b-fg)] disabled:opacity-60"
          >
            {busyKey === "test-5" ? t("saving") : t("notifyTestIn5")}
          </button>
          <button
            type="button"
            disabled={testDisabled}
            onClick={() => void onTest(10)}
            className="flex min-h-12 items-center justify-center rounded-control bg-panel px-3 text-body-sm font-bold text-fg ring-1 ring-line disabled:opacity-60"
          >
            {busyKey === "test-10" ? t("saving") : t("notifyTestIn10")}
          </button>
        </div>
        <button
          type="button"
          disabled={testDisabled}
          onClick={() => void onTest()}
          className="flex min-h-11 w-full items-center justify-center rounded-control text-body-sm font-semibold text-[var(--accent-b)] disabled:opacity-60"
        >
          {busyKey === "test" ? t("saving") : t("notifySendNow")}
        </button>
      </SettingsCard>
    </SettingsPage>
  );
}
