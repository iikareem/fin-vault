"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import { SettingsPage } from "@/components/settings/SettingsChrome";
import { BottomSheet } from "@/components/BottomSheet";
import { DateField } from "@/components/DateField";
import { api } from "@/lib/api";
import { ensurePushSubscription } from "@/lib/push";
import {
  HelperEmpty,
  HelperHero,
  HelperRow,
  HelperStatus,
} from "../HelperBits";
import { displayDay } from "../helper-ui";

type Item = {
  id: string;
  label: string;
  expiresOn: string;
  leadDays: number;
  notified: boolean;
  expired: boolean;
};
type Data = { now: { day: string }; items: Item[] };
const path = "/helpers/expiries";

function nextDay(day: string) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export default function ExpiryReminders() {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const toast = useToast();
  const { confirm } = useConfirm();
  const [data, setData] = useState<Data>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState("");
  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      const result = await api<Data>(path);
      if (request.current === id) {
        setData(result);
        setFailed(false);
      }
    } catch {
      if (request.current === id) setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!data && !failed)
    return (
      <main aria-busy="true" className="page-shell space-y-4">
        <div className="mt-12 h-8 w-40 rounded-control bg-panel" />
        <div className="h-40 rounded-card bg-surface" />
      </main>
    );

  async function remove(item: Item) {
    if (
      !(await confirm({
        title: ar ? "حذف التذكير؟" : "Remove this reminder?",
        message: item.label,
        tone: "danger",
        confirmLabel: ar ? "حذف" : "Remove",
      }))
    )
      return;
    setRemoving(item.id);
    try {
      await api(path + "/" + item.id, { method: "DELETE" });
      setData((prev) =>
        prev ? { ...prev, items: prev.items.filter((row) => row.id !== item.id) } : prev,
      );
      toast.success(ar ? "تم الحذف" : "Reminder removed");
    } catch {
      toast.error(t("couldNotSave"));
    } finally {
      setRemoving("");
    }
  }

  return (
    <SettingsPage
      title={ar ? "تذكير الانتهاء" : "Expiry Reminder"}
      back={{ href: "/profile/helpers", label: t("helpers") }}
    >
      <HelperHero
        title={ar ? "اسم قصير وتاريخ" : "A short label and a date"}
        hint={
          ar
            ? "لا نحفظ تفاصيل المستند. التذكير مرة واحدة قبل التاريخ، الساعة 9 صباحًا بتوقيت القاهرة."
            : "No document details are stored. One reminder before the date, at 9:00 Cairo time."
        }
        action={ar ? "تذكير جديد" : "New reminder"}
        onAction={() => setOpen(true)}
        disabled={!data}
        tone="bg-gradient-to-br from-[#92400e] to-[#451a03]"
      />
      <HelperStatus
        failed={failed}
        failLabel={ar ? "تعذّر تحديث التذكيرات." : "Couldn’t refresh reminders."}
        retryLabel={ar ? "أعد المحاولة" : "Retry"}
        onRetry={load}
      />
      {data && !data.items.length && (
        <HelperEmpty
          title={ar ? "لا توجد تواريخ بعد" : "No expiry dates yet"}
          hint={
            ar
              ? "أضف اسمًا قصيرًا مثل «الجواز» وتاريخ الانتهاء."
              : "Add a short label such as “Passport” and the expiry date."
          }
        />
      )}
      {data?.items.map((item) => (
        <HelperRow
          key={item.id}
          title={item.label}
          meta={
            <>
              {displayDay(item.expiresOn, ar)}
              {" · "}
              {item.leadDays} {ar ? "أيام قبلها" : "days before"}
            </>
          }
          status={
            item.expired
              ? ar
                ? "انتهى"
                : "Expired"
              : item.notified
                ? ar
                  ? "تم التذكير"
                  : "Reminded"
                : ar
                  ? "قيد المتابعة"
                  : "Watching"
          }
          statusClass={
            item.expired
              ? "bg-panel text-muted"
              : item.notified
                ? "bg-pos-soft text-pos"
                : "bg-tint-sky text-[var(--accent-b-text)]"
          }
          onRemove={() => remove(item)}
          removeLabel={ar ? "حذف" : "Remove"}
          removing={removing === item.id}
        />
      ))}
      {open && data && (
        <ExpiryForm
          today={data.now.day}
          close={() => setOpen(false)}
          saved={() => {
            setOpen(false);
            toast.success(ar ? "تم حفظ التذكير" : "Reminder saved");
            void load();
          }}
        />
      )}
    </SettingsPage>
  );
}

function ExpiryForm({
  today,
  close,
  saved,
}: {
  today: string;
  close: () => void;
  saved: () => void;
}) {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const min = nextDay(today);
  const [label, setLabel] = useState("");
  const [expiresOn, setExpiresOn] = useState(min);
  const [leadDays, setLeadDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await ensurePushSubscription();
      if (result !== "ok") {
        setError(
          result === "denied"
            ? t("notifyPermissionDenied")
            : result === "unsupported"
              ? t("notifyUnsupported") + " " + t("notifyIosHomeHint")
              : t("notifySetupFailed"),
        );
        return;
      }
      await api(path, {
        method: "POST",
        body: JSON.stringify({
          label: label.trim(),
          expiresOn,
          leadDays,
        }),
      });
      saved();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <BottomSheet
      open
      onClose={close}
      lockDismiss={busy}
      title={ar ? "تذكير انتهاء جديد" : "New expiry reminder"}
      footer={
        <>
          {error && (
            <p role="alert" className="mb-2 text-sm text-neg">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <button type="button" className="min-h-12 px-3 text-sm font-bold" onClick={close}>
              {ar ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="submit"
              form="expiry-reminder"
              disabled={busy || !label.trim()}
              className="min-h-12 flex-1 rounded-control bg-[var(--accent-b)] font-bold text-[var(--accent-b-fg)] disabled:opacity-60"
            >
              {busy ? t("saving") : ar ? "حفظ التذكير" : "Save reminder"}
            </button>
          </div>
        </>
      }
    >
      <form id="expiry-reminder" onSubmit={submit} className="grid gap-4 text-sm font-bold">
        <label>
          {ar ? "الاسم القصير" : "Short label"}
          <input
            className="field mt-1.5 text-base! font-normal!"
            maxLength={40}
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <DateField
          label={ar ? "تاريخ الانتهاء" : "Expiry date"}
          value={expiresOn}
          min={min}
          onChange={setExpiresOn}
        />
        <label>
          {ar ? "التذكير قبل (أيام)" : "Remind me (days before)"}
          <input
            className="field mt-1.5 text-base! font-normal!"
            type="number"
            min={1}
            max={30}
            required
            value={leadDays}
            onChange={(e) => setLeadDays(Number(e.target.value))}
          />
        </label>
      </form>
    </BottomSheet>
  );
}
