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
  LeadChips,
} from "../HelperBits";
import { displayDay, upcomingBillingDate } from "../helper-ui";

type Item = {
  id: string;
  name: string;
  renewalDay: number;
  leadDays: number;
  nextRenewal: string;
  notified: boolean;
};
type Prefill = { id: string; name: string; billingDay: number };
type Data = { now: { day: string }; prefill: Prefill[]; items: Item[] };

const path = "/helpers/subscriptions";

export default function SubscriptionReminders() {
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
        message: item.name,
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
      title={ar ? "تذكير الاشتراك" : "Subscription Reminder"}
      back={{ href: "/profile/helpers", label: t("helpers") }}
    >
      <HelperHero
        title={ar ? "قبل التجديد بيوم أو أكثر" : "Ahead of each monthly renewal"}
        hint={
          ar
            ? "إشعار واحد الساعة 9 صباحًا بتوقيت القاهرة. لا يُنشئ قيودًا مالية."
            : "One notice at 9:00 Cairo time. No financial entries are created."
        }
        action={ar ? "تذكير جديد" : "New reminder"}
        onAction={() => setOpen(true)}
        disabled={!data}
        tone="bg-gradient-to-br from-[#4c1d95] to-[#1e1b4b]"
      />
      <HelperStatus
        failed={failed}
        failLabel={ar ? "تعذّر تحديث التذكيرات." : "Couldn’t refresh reminders."}
        retryLabel={ar ? "أعد المحاولة" : "Retry"}
        onRetry={load}
      />
      {data && !data.items.length && (
        <HelperEmpty
          title={ar ? "لا توجد تذكيرات بعد" : "No reminders yet"}
          hint={
            ar
              ? "أضف اسمًا وتاريخ تجديد، أو اختر اشتراكًا محفوظًا."
              : "Add a name and renewal date, or pick a saved subscription."
          }
        />
      )}
      {data?.items.map((item) => (
        <HelperRow
          key={item.id}
          title={item.name}
          meta={
            <>
              {ar ? "اليوم الأصلي" : "Original day"} {item.renewalDay}
              {" · "}
              {ar ? "التالي" : "Next"} {displayDay(item.nextRenewal, ar)}
              {" · "}
              {item.leadDays} {ar ? "أيام قبلها" : "days before"}
            </>
          }
          status={
            item.notified
              ? ar
                ? "تم التذكير"
                : "Reminded"
              : ar
                ? "قيد المتابعة"
                : "Watching"
          }
          statusClass={
            item.notified
              ? "bg-pos-soft text-pos"
              : "bg-tint-sky text-[var(--accent-b-text)]"
          }
          onRemove={() => remove(item)}
          removeLabel={ar ? "حذف" : "Remove"}
          removing={removing === item.id}
        />
      ))}
      {open && data && (
        <ReminderForm
          data={data}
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

function ReminderForm({
  data,
  close,
  saved,
}: {
  data: Data;
  close: () => void;
  saved: () => void;
}) {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const [name, setName] = useState("");
  const [renewsOn, setRenewsOn] = useState(data.now.day);
  const [leadDays, setLeadDays] = useState(3);
  const [subscriptionId, setSubscriptionId] = useState("");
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
          name: name.trim(),
          renewsOn,
          leadDays,
          ...(subscriptionId ? { subscriptionId } : {}),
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
      title={ar ? "تذكير اشتراك جديد" : "New subscription reminder"}
      hint={ar ? "بتوقيت القاهرة • 9:00" : "Cairo time · 9:00"}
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
              form="sub-reminder"
              disabled={busy || !name.trim()}
              className="min-h-12 flex-1 rounded-control bg-[var(--accent-b)] font-bold text-[var(--accent-b-fg)] disabled:opacity-60"
            >
              {busy ? t("saving") : ar ? "حفظ التذكير" : "Save reminder"}
            </button>
          </div>
        </>
      }
    >
      <form id="sub-reminder" onSubmit={submit} className="grid gap-4 text-sm font-bold">
        {data.prefill.length > 0 && (
          <div className="flex gap-2 overflow-x-auto">
            {data.prefill.map((row) => (
              <button
                type="button"
                key={row.id}
                className="min-h-11 max-w-[80%] shrink-0 truncate rounded-full bg-panel px-3 text-caption"
                onClick={() => {
                  setName(row.name);
                  setSubscriptionId(row.id);
                  setRenewsOn(upcomingBillingDate(data.now.day, row.billingDay));
                }}
              >
                {row.name}
              </button>
            ))}
          </div>
        )}
        <label>
          {ar ? "الاسم" : "Name"}
          <input
            className="field mt-1.5 text-base! font-normal!"
            maxLength={80}
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSubscriptionId("");
            }}
          />
        </label>
        <DateField
          label={ar ? "تاريخ التجديد" : "Renewal date"}
          value={renewsOn}
          onChange={setRenewsOn}
        />
        <fieldset>
          <legend className="mb-1.5">
            {ar ? "التذكير قبل (أيام)" : "Remind me (days before)"}
          </legend>
          <LeadChips value={leadDays} options={[1, 3, 7]} onChange={setLeadDays} />
        </fieldset>
      </form>
    </BottomSheet>
  );
}
