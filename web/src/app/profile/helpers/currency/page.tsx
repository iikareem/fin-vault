"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import { SettingsPage } from "@/components/settings/SettingsChrome";
import { BottomSheet } from "@/components/BottomSheet";
import { api } from "@/lib/api";
import { ensurePushSubscription } from "@/lib/push";
import {
  HelperEmpty,
  HelperHero,
  HelperRow,
  HelperStatus,
  QuoteBanner,
} from "../HelperBits";
import { chip, formatQuote, formatWhen } from "../helper-ui";

type Item = {
  id: string;
  currency: "USD" | "EUR" | "SAR";
  direction: "AT_OR_ABOVE" | "AT_OR_BELOW";
  targetEgp: number;
  notified: boolean;
  lastQuote: number | null;
};
type Quotes = {
  source: string;
  attribution: string;
  attributionUrl: string;
  unit: string;
  cadence: string;
  rates: Record<"USD" | "EUR" | "SAR", number> | null;
  updatedAt: string | null;
  nextUpdateAt: string | null;
  stale: boolean;
  error: string | null;
};
type Data = { items: Item[]; quotes: Quotes };
const path = "/helpers/currency";

export default function CurrencyWatchPage() {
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
        title: ar ? "حذف المراقبة؟" : "Remove this watch?",
        message: item.currency,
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
      toast.success(ar ? "تم الحذف" : "Watch removed");
    } catch {
      toast.error(t("couldNotSave"));
    } finally {
      setRemoving("");
    }
  }

  const quotes = data?.quotes;
  return (
    <SettingsPage
      title={ar ? "مراقبة العملة" : "Currency Watch"}
      back={{ href: "/profile/helpers", label: t("helpers") }}
    >
      <HelperHero
        title={ar ? "جنيه لكل وحدة" : "Egyptian pounds per unit"}
        hint={
          ar
            ? "أسعار مرجعية يومية وليست سعر صرف لحظي. نتحقق كل 30 دقيقة وننبّه مرة واحدة."
            : "Daily reference rates, not live trading prices. We check every 30 minutes and notify once."
        }
        action={ar ? "مراقبة جديدة" : "New watch"}
        onAction={() => setOpen(true)}
        disabled={!data}
        tone="bg-gradient-to-br from-[#075985] to-[#0c4a6e]"
      />
      <HelperStatus
        failed={failed}
        failLabel={ar ? "تعذّر تحديث الأسعار." : "Couldn’t refresh rates."}
        retryLabel={ar ? "أعد المحاولة" : "Retry"}
        onRetry={load}
      />
      {quotes && (
        <QuoteBanner>
          <p>
            {ar ? "المصدر" : "Source"}: {quotes.source} · {quotes.unit}
          </p>
          <p>
            {ar ? "آخر تحديث" : "Updated"}: {formatWhen(quotes.updatedAt, ar)}
            {quotes.stale ? (ar ? " · قديم أو غير متاح" : " · stale or unavailable") : ""}
          </p>
          <p>{quotes.cadence}</p>
          {quotes.rates ? (
            <p className="font-semibold text-fg">
              USD {formatQuote(quotes.rates.USD, ar)} · EUR{" "}
              {formatQuote(quotes.rates.EUR, ar)} · SAR{" "}
              {formatQuote(quotes.rates.SAR, ar)}
            </p>
          ) : (
            <p>{ar ? "لا يوجد سعر صالح الآن." : "No valid rate is available now."}</p>
          )}
          <p>
            <a
              href={quotes.attributionUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-[var(--accent-b-text)]"
            >
              {quotes.attribution}
            </a>
          </p>
        </QuoteBanner>
      )}
      {data && !data.items.length && (
        <HelperEmpty
          title={ar ? "لا توجد مراقبة بعد" : "No watches yet"}
          hint={
            ar
              ? "اختر العملة والاتجاه والسعر المستهدف."
              : "Choose a currency, direction and target."
          }
        />
      )}
      {data?.items.map((item) => (
        <HelperRow
          key={item.id}
          title={`${item.currency} · ${formatQuote(item.targetEgp, ar)}`}
          meta={
            <>
              {item.direction === "AT_OR_ABOVE"
                ? ar
                  ? "عند أو أعلى من الهدف"
                  : "At or above target"
                : ar
                  ? "عند أو أقل من الهدف"
                  : "At or below target"}
              {item.lastQuote != null
                ? ` · ${ar ? "آخر سعر" : "Last quote"} ${formatQuote(item.lastQuote, ar)}`
                : ""}
            </>
          }
          status={
            item.notified
              ? ar
                ? "تم التنبيه"
                : "Notified"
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
      {open && (
        <WatchForm
          close={() => setOpen(false)}
          saved={() => {
            setOpen(false);
            toast.success(ar ? "تم حفظ المراقبة" : "Watch saved");
            void load();
          }}
        />
      )}
    </SettingsPage>
  );
}

function WatchForm({ close, saved }: { close: () => void; saved: () => void }) {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const [currency, setCurrency] = useState<"USD" | "EUR" | "SAR">("USD");
  const [direction, setDirection] = useState<"AT_OR_ABOVE" | "AT_OR_BELOW">(
    "AT_OR_ABOVE",
  );
  const [targetEgp, setTargetEgp] = useState("");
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
          currency,
          direction,
          targetEgp: Number(targetEgp),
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
      title={ar ? "مراقبة عملة جديدة" : "New currency watch"}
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
              form="fx-watch"
              disabled={busy || !(Number(targetEgp) > 0)}
              className="min-h-12 flex-1 rounded-control bg-[var(--accent-b)] font-bold text-[var(--accent-b-fg)] disabled:opacity-60"
            >
              {busy ? t("saving") : ar ? "حفظ المراقبة" : "Save watch"}
            </button>
          </div>
        </>
      }
    >
      <form id="fx-watch" onSubmit={submit} className="grid gap-4 text-sm font-bold">
        <fieldset>
          <legend className="mb-1.5">{ar ? "العملة" : "Currency"}</legend>
          <div className="grid grid-cols-3 gap-2">
            {(["USD", "EUR", "SAR"] as const).map((code) => (
              <button
                type="button"
                key={code}
                aria-pressed={currency === code}
                className={chip(currency === code)}
                onClick={() => setCurrency(code)}
              >
                {code}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5">{ar ? "الشرط" : "Trigger"}</legend>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={direction === "AT_OR_ABOVE"}
              className={chip(direction === "AT_OR_ABOVE")}
              onClick={() => setDirection("AT_OR_ABOVE")}
            >
              {ar ? "عند أو أعلى" : "At or above"}
            </button>
            <button
              type="button"
              aria-pressed={direction === "AT_OR_BELOW"}
              className={chip(direction === "AT_OR_BELOW")}
              onClick={() => setDirection("AT_OR_BELOW")}
            >
              {ar ? "عند أو أقل" : "At or below"}
            </button>
          </div>
        </fieldset>
        <label>
          {ar ? "الهدف بالجنيه لكل وحدة" : "Target in EGP per unit"}
          <input
            className="field mt-1.5 text-base! font-normal!"
            inputMode="decimal"
            required
            value={targetEgp}
            onChange={(e) => setTargetEgp(e.target.value)}
          />
        </label>
      </form>
    </BottomSheet>
  );
}
