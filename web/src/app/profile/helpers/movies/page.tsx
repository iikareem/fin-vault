"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useI18n } from "@/components/I18nProvider";
import { useToast } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  SettingsCard,
  SettingsPage,
} from "@/components/settings/SettingsChrome";
import { api } from "@/lib/api";
import { Tickets } from "../Tickets";
import { AlertForm } from "../AlertForm";
import {
  type Alert,
  type Schedule,
  type Status,
  path,
  displayDate,
  status,
} from "../alerts";

export default function MovieTools() {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const toast = useToast();
  const { confirm } = useConfirm();
  const [data, setData] = useState<Schedule>();
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [draft, setDraft] = useState<Alert | null>();
  const [removing, setRemoving] = useState("");
  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    try {
      const result = await api<Schedule>(path);
      if (request.current === id) {
        setData(result);
        setFailed(false);
      }
    } catch {
      if (request.current === id) setFailed(true);
    }
  }, []);
  const watching = data?.alerts.some((a) => status(a, data.now) === "watching");
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = watching ? window.setInterval(refresh, 120000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [load, watching]);
  if (!data && !failed)
    return (
      <main aria-busy="true" className="page-shell space-y-4">
        <div className="mt-12 h-8 w-32 rounded-control bg-panel" />
        <div className="h-44 rounded-hero bg-[#0e4849]" />
        <div className="h-40 rounded-card bg-surface" />
      </main>
    );
  const labels = {
    all: ar ? "الكل" : "All",
    watching: ar ? "قيد المتابعة" : "Watching",
    sent: ar ? "تم التنبيه" : "Notified",
    expired: ar ? "انتهت" : "Expired",
  };
  const colors = {
    watching: "bg-tint-sky text-[var(--accent-b-text)]",
    sent: "bg-pos-soft text-pos",
    expired: "bg-panel text-muted",
  };
  const removeLabel = ar ? "حذف" : "Remove";
  async function remove(a: Alert) {
    if (
      !(await confirm({
        title: ar ? "حذف التنبيه؟" : "Remove this alert?",
        message: a.movie + " · " + displayDate(a.day, ar),
        tone: "danger",
        confirmLabel: removeLabel,
      }))
    )
      return;
    setRemoving(a.id);
    try {
      await api(path + "/" + a.id, { method: "DELETE" });
      request.current++;
      setData(
        (prev) =>
          prev && {
            ...prev,
            alerts: prev.alerts.filter((item) => item.id !== a.id),
          },
      );
      toast.success(ar ? "تم حذف التنبيه" : "Alert removed");
    } catch {
      toast.error(t("couldNotSave"));
    } finally {
      setRemoving("");
    }
  }
  const priority = { watching: 0, sent: 1, expired: 2 };
  const rows = (
    data ? data.alerts.map((a) => ({ a, state: status(a, data.now) })) : []
  ).sort((x, y) => {
    const byTime = (x.a.day + x.a.start).localeCompare(y.a.day + y.a.start);
    return (
      priority[x.state] - priority[y.state] ||
      (x.state === "watching" ? byTime : -byTime)
    );
  });
  const visible = rows.filter(
    (row) => filter === "all" || row.state === filter,
  );
  return (
    <SettingsPage
      title={t("movieTools")}
      back={{ href: "/profile/helpers", label: t("helpers") }}
    >
      <section className="relative isolate overflow-hidden rounded-hero bg-gradient-to-br from-[#0e4849] to-[#082234] p-5 text-white shadow-md">
        <Tickets />
        <div className="relative w-[69%]">
          <h2 className="text-xl font-extrabold tracking-tight">
            {ar ? "سينمات VOX مصر" : "VOX Egypt"}
          </h2>
          <p className="mt-1.5 text-body-sm leading-relaxed text-[#d6f4ed]">
            {ar
              ? "بنتحقق كل دقيقتين ونبعت لك إشعار واحد أول ما الحجز يفتح."
              : "We check every 2 minutes and notify you once when tickets are available."}
          </p>
        </div>
        <button
          type="button"
          disabled={!data}
          onClick={() => setDraft(null)}
          className="relative mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#b1f5df] px-5 text-sm! font-bold! text-[#083c39] disabled:opacity-60"
        >
          <span aria-hidden className="text-xl">
            +
          </span>
          {ar ? "تنبيه جديد" : "New alert"}
        </button>
      </section>
      {failed && (
        <p role="alert" className="text-sm text-neg">
          {ar ? "تعذّر تحديث التنبيهات." : "Couldn’t refresh alerts."}{" "}
          <button className="min-h-11 font-bold underline" onClick={load}>
            {ar ? "أعد المحاولة" : "Retry"}
          </button>
        </p>
      )}
      {data && (
        <>
          <div className="flex items-center justify-between pt-2">
            <h2 className="font-extrabold">
              {ar ? "تنبيهاتي" : "My alerts"}{" "}
              <span className="text-muted">{rows.length}</span>
            </h2>
            <span className="text-caption text-muted">
              {ar ? "بتوقيت القاهرة" : "Cairo time"}
            </span>
          </div>
          {rows.length > 0 && (
            <div className="grid grid-cols-[0.65fr_1.2fr_1.1fr_1fr] rounded-control bg-panel p-1 ring-1 ring-line">
              {(["all", "watching", "sent", "expired"] as const).map((k) => (
                <button
                  key={k}
                  aria-pressed={filter === k}
                  onClick={() => setFilter(k)}
                  className={
                    "min-h-10 rounded-tile text-body-sm! font-semibold! " +
                    (filter === k
                      ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
                      : "text-muted")
                  }
                >
                  {labels[k]}
                </button>
              ))}
            </div>
          )}
          {!visible.length && (
            <SettingsCard className="text-center">
              <h3 className="font-bold">
                {!rows.length
                  ? ar
                    ? "مستني فيلم إيه؟"
                    : "Which movie are you waiting for?"
                  : ar
                    ? "لا توجد تنبيهات هنا"
                    : "No alerts in this view"}
              </h3>
              {!rows.length ? (
                <p className="text-sm text-muted">
                  {ar
                    ? "اختار الفيلم والسينما واليوم من «تنبيه جديد»."
                    : "Choose New alert to pick a movie, cinema and date."}
                </p>
              ) : (
                <button
                  onClick={() => setFilter("all")}
                  className="min-h-11 font-bold text-[var(--accent-b-text)]"
                >
                  {ar ? "عرض الكل" : "Show all alerts"}
                </button>
              )}
            </SettingsCard>
          )}
          {visible.map(({ a, state }) => (
            <article key={a.id} className="surface rounded-card px-4 pt-4 pb-1">
              <div className="flex items-start justify-between gap-2">
                <h3
                  className="min-w-0 text-base font-extrabold [overflow-wrap:anywhere]"
                  dir="auto"
                >
                  {a.movie}
                </h3>
                <span
                  className={
                    "shrink-0 rounded-full px-2.5 py-1 text-caption font-bold " +
                    colors[state]
                  }
                >
                  {labels[state]}
                </span>
              </div>
              <p className="mt-1 text-body-sm text-muted">
                {data.cinemas[a.cinema]}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm font-semibold">
                <span>{displayDate(a.day, ar)}</span>
                <span aria-hidden className="text-muted">
                  ·
                </span>
                <bdi>
                  {a.matchedTime ||
                    (a.start === "00:00" && a.end === "23:59"
                      ? ar
                        ? "أي وقت"
                        : "Any time"
                      : a.start === a.end
                        ? a.start
                        : a.start + " – " + a.end)}
                </bdi>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 border-t border-dashed border-line text-body-sm font-bold">
                <a
                  href={a.scheduleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center text-[var(--accent-b-text)]"
                >
                  {ar ? "عروض VOX ↗" : "Showtimes ↗"}
                </a>
                <button className="min-h-11" onClick={() => setDraft(a)}>
                  {ar ? "يوم آخر" : "Another date"}
                </button>
                <button
                  disabled={!!removing}
                  aria-label={removeLabel + " " + a.movie}
                  className="ms-auto min-h-11 text-neg"
                  onClick={() => remove(a)}
                >
                  {removing === a.id ? "…" : removeLabel}
                </button>
              </div>
            </article>
          ))}
          {draft !== undefined && (
            <AlertForm
              data={data}
              source={draft}
              close={() => setDraft(undefined)}
              saved={() => {
                setDraft(undefined);
                setFilter("all");
                toast.success(ar ? "تم تفعيل التنبيه" : "Alert saved");
                void load();
              }}
            />
          )}
        </>
      )}
    </SettingsPage>
  );
}
