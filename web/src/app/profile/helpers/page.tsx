"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useI18n } from "@/components/I18nProvider";
import {
  SettingsCard,
  SettingsPage,
} from "@/components/settings/SettingsChrome";
import { api } from "@/lib/api";
import { ensurePushSubscription } from "@/lib/push";

type Alert = {
  id: string;
  movie: string;
  cinema: string;
  day: string;
  start: string;
  end: string;
  booking: string | null;
  scheduleUrl: string;
  matchedTime: string | null;
};
type Schedule = {
  cinemas: Record<string, string>;
  alerts: Alert[];
  now: { day: string; time: string };
};
const path = "/helpers/vox";
const field =
  "mt-1 block min-h-12 w-full min-w-0 rounded-control bg-panel px-3 text-base text-fg ring-1 ring-line";

export default function Helpers() {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const [data, setData] = useState<Schedule>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("any");
  const anyTime = ar ? "أي وقت خلال اليوم" : "Any time that day";
  const failure = ar
    ? "تعذّر تحميل التنبيهات. حاول مرة أخرى."
    : "Couldn’t load alerts. Please try again.";

  useEffect(() => {
    let current = true;
    function load() {
      api<Schedule>(path)
        .then((value) => {
          if (current) setData(value);
        })
        .catch(() => {
          if (current) setError(failure);
        });
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      current = false;
      window.removeEventListener("focus", load);
    };
  }, [failure]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (mode === "any") {
      values.start = "00:00";
      values.end = "23:59";
    } else if (mode === "exact") {
      values.end = values.start;
    }
    if (
      !data ||
      values.start > values.end ||
      (values.day === data.now.day && values.end <= data.now.time)
    ) {
      setError(
        ar
          ? "اختر موعدًا قادمًا ضمن نفس اليوم."
          : "Choose a future time or a range within the same day.",
      );
      return;
    }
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
      await api(path, { method: "POST", body: JSON.stringify(values) });
      setData(await api<Schedule>(path));
      form.reset();
      setMode("any");
    } catch {
      setError(t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true);
    setError("");
    try {
      await api(path + "/" + id, { method: "DELETE" });
      setData(await api<Schedule>(path));
    } catch {
      setError(t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsPage title={t("helpers")}>
      <SettingsCard>
        <details open>
          <summary className="cursor-pointer font-bold text-fg">
            🎬 {ar ? "تنبيهات سينمات VOX مصر" : "VOX Egypt alerts"}
          </summary>
          <p className="my-3 text-sm text-muted">
            {ar
              ? "نتحقق كل دقيقتين ونرسل إشعارًا واحدًا عند إتاحة الحجز. كل المواعيد بتوقيت القاهرة."
              : "We check every two minutes and notify you once when booking opens for a matching show. All times are in Cairo time."}
          </p>
          {data && (
            <form onSubmit={save} className="grid gap-4 text-sm font-semibold">
              <label>
                {ar
                  ? "اسم الفيلم أو جزء منه كما يظهر على VOX بالإنجليزية"
                  : "Movie title or keyword from the English VOX site"}
                <input
                  className={field}
                  required
                  maxLength={120}
                  name="movie"
                  dir="auto"
                  placeholder="The Odyssey"
                  pattern=".*[\p{L}\p{N}].*"
                />
              </label>
              <label>
                {ar ? "السينما" : "Cinema"}
                <select className={field} name="cinema">
                  {Object.entries(data.cinemas).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0">
                {ar ? "تاريخ العرض" : "Show date"}
                <input
                  className={field}
                  type="date"
                  name="day"
                  required
                  min={data.now.day}
                />
              </label>
              <label>
                {ar ? "وقت العرض" : "Showtime"}
                <select
                  className={field}
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                >
                  <option value="any">{anyTime}</option>
                  <option value="exact">
                    {ar ? "وقت محدد" : "Exact time"}
                  </option>
                  <option value="range">
                    {ar ? "فترة زمنية" : "Time range"}
                  </option>
                </select>
              </label>
              {mode !== "any" && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="min-w-0">
                    {mode === "range"
                      ? ar
                        ? "من"
                        : "From"
                      : ar
                        ? "الوقت"
                        : "Time"}
                    <input
                      className={field}
                      type="time"
                      required
                      name="start"
                    />
                  </label>
                  {mode === "range" && (
                    <label className="min-w-0">
                      {ar ? "إلى" : "Until"}
                      <input
                        className={field}
                        type="time"
                        required
                        name="end"
                      />
                    </label>
                  )}
                </div>
              )}
              <button
                disabled={busy}
                className="min-h-12 rounded-control bg-[var(--accent-b)] font-bold text-[var(--accent-b-fg)] disabled:opacity-60"
              >
                {busy ? t("saving") : ar ? "إضافة تنبيه" : "Add alert"}
              </button>
            </form>
          )}
        </details>
      </SettingsCard>
      {error && (
        <p role="alert" className="text-sm text-neg">
          {error}
        </p>
      )}
      {data && (
        <SettingsCard>
          <h2 className="font-bold">{ar ? "تنبيهاتي" : "My alerts"}</h2>
          {!data.alerts.length && (
            <p className="text-sm text-muted">
              {ar ? "لا توجد تنبيهات بعد." : "No alerts yet."}
            </p>
          )}
          {data.alerts.map((a) => {
            const expired =
              a.day < data.now.day ||
              (a.day === data.now.day && a.end <= data.now.time);
            return (
              <div key={a.id} className="border-t border-line pt-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <strong className="break-words min-w-0" dir="auto">
                    {a.movie}
                  </strong>
                  <button
                    disabled={busy}
                    className="min-h-10 text-neg"
                    onClick={() => remove(a.id)}
                  >
                    {ar ? "حذف" : "Remove"}
                  </button>
                </div>
                <p>{data.cinemas[a.cinema]}</p>
                <p className="mb-2 text-muted">
                  <bdi>
                    {a.day} ·{" "}
                    {a.start === "00:00" && a.end === "23:59"
                      ? anyTime
                      : a.start === a.end
                        ? a.start
                        : a.start + " – " + a.end}
                  </bdi>
                </p>
                {a.booking ? (
                  <a
                    href={a.scheduleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold underline"
                  >
                    {ar ? "عروض اليوم المحدد على VOX" : "View VOX showtimes for this date"}{" "}
                    ({a.matchedTime}) ↗
                  </a>
                ) : expired ? (
                  ar ? (
                    "انتهى الموعد"
                  ) : (
                    "Expired"
                  )
                ) : ar ? (
                  "قيد المتابعة"
                ) : (
                  "Watching"
                )}
              </div>
            );
          })}
        </SettingsCard>
      )}
    </SettingsPage>
  );
}
