import { useEffect, useRef, useState, type FormEvent } from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { useI18n } from "@/components/I18nProvider";
import { api } from "@/lib/api";
import { ensurePushSubscription } from "@/lib/push";
import {
  type Alert,
  type Schedule,
  displayDate,
  path,
  normalize,
  nextDay,
} from "./alerts";

export function AlertForm({
  data,
  source,
  close,
  saved,
}: {
  data: Schedule;
  source: Alert | null;
  close: () => void;
  saved: () => void;
}) {
  const { locale, t } = useI18n();
  const ar = locale === "ar";
  const today = data.now.day;
  const tomorrow = nextDay(today);
  const [movie, setMovie] = useState(source?.movie ?? "");
  const [cinema, setCinema] = useState(
    source?.cinema ?? data.alerts[0]?.cinema ?? "",
  );
  const [day, setDay] = useState(
    source && source.day >= today ? nextDay(source.day) : today,
  );
  const [mode, setMode] = useState(
    !source || (source.start === "00:00" && source.end === "23:59")
      ? "any"
      : source.start === source.end
        ? "exact"
        : "range",
  );
  const timeFields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    timeFields.current?.scrollIntoView({ block: "nearest" });
  }, [mode]);
  const [from, setFrom] = useState(source?.start ?? "");
  const [until, setUntil] = useState(source?.end ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const start = mode === "any" ? "00:00" : from;
  const end = mode === "any" ? "23:59" : mode === "exact" ? from : until;
  const duplicate = data.alerts.some(
    (a) =>
      a.day === day &&
      a.cinema === cinema &&
      a.start === start &&
      a.end === end &&
      normalize(a.movie) === normalize(movie),
  );
  const issue = duplicate
    ? ar
      ? "التنبيه ده موجود بالفعل."
      : "You already have this alert."
    : day < today || (day === today && end && end <= data.now.time)
      ? ar
        ? "اختار موعد لسه مجاش."
        : "Choose a time that hasn’t passed in Cairo."
      : mode === "range" && end && end <= start
        ? ar
          ? "وقت النهاية لازم يكون بعد البداية."
          : "Choose an end time after the start."
        : movie && !normalize(movie)
          ? ar
            ? "اكتب حرف أو رقم في اسم الفيلم."
            : "Include a letter or number in the title."
          : "";
  const recent = [...new Set(data.alerts.map((a) => a.movie))].slice(0, 3);
  const modes = {
    any: ar ? "أي وقت" : "Any time",
    exact: ar ? "وقت محدد" : "Exact time",
    range: ar ? "فترة" : "Range",
  };
  const chip = (selected: boolean) =>
    "min-h-11 rounded-tile text-body-sm font-bold " +
    (selected
      ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
      : "bg-panel text-fg ring-1 ring-inset ring-line");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (issue || busy) return;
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
        body: JSON.stringify({ movie: movie.trim(), cinema, day, start, end }),
      });
      saved();
    } catch {
      setError(t("couldNotSave"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <BottomSheet
      open
      panelClassName="bg-[var(--input-bg)]!"
      onClose={close}
      lockDismiss={busy}
      title={ar ? "تنبيه VOX جديد" : "New VOX alert"}
      hint={
        ar
          ? "إشعار واحد عند توفر الحجز • بتوقيت القاهرة"
          : "One notification when tickets are available · Cairo time"
      }
      footer={
        <>
          {(issue || error) && (
            <p role="alert" className="mb-2 text-sm text-neg">
              {issue || error}
            </p>
          )}
          <div className="flex gap-3">
            <button
              type="button"
              disabled={busy}
              className="min-h-12 px-3 text-sm font-bold"
              onClick={close}
            >
              {ar ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="submit"
              form="vox-alert"
              disabled={busy || !!issue}
              className="min-h-12 font-bold! flex-1 rounded-control bg-[var(--accent-b)] text-[var(--accent-b-fg)] disabled:opacity-60"
            >
              {busy ? t("saving") : ar ? "تفعيل التنبيه" : "Create alert"}
            </button>
          </div>
        </>
      }
    >
      <form
        id="vox-alert"
        onSubmit={submit}
        className="grid grid-cols-1 gap-4 text-sm font-bold"
      >
        <div className="min-w-0">
          <label>
            {ar ? "اسم الفيلم" : "Movie title"}
            <input
              className="field mt-1.5 text-base! font-normal!"
              dir="auto"
              required
              maxLength={120}
              placeholder="Avengers Doomsday"
              value={movie}
              onChange={(e) => setMovie(e.target.value)}
            />
          </label>
          <p className="mt-1.5 text-caption font-normal text-muted">
            {ar
              ? "اكتب الاسم أو جزء منه زي ما هو على موقع VOX الإنجليزي."
              : "Use the English VOX title or part of it, like “Doomsday”."}
          </p>
          {!movie && recent.length > 0 && (
            <div className="mt-2 flex gap-2 overflow-x-auto">
              {recent.map((title) => (
                <button
                  type="button"
                  key={title}
                  className="min-h-10 max-w-[80%] shrink-0 truncate rounded-full bg-panel px-3 text-caption"
                  onClick={() => setMovie(title)}
                >
                  {title}
                </button>
              ))}
            </div>
          )}
        </div>
        <label>
          {ar ? "السينما" : "Cinema"}
          <select
            className="field mt-1.5 text-base! font-normal!"
            required
            value={cinema}
            onChange={(e) => setCinema(e.target.value)}
          >
            <option value="" disabled>
              {ar ? "اختار السينما" : "Choose a cinema"}
            </option>
            {Object.entries(data.cinemas).map(([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="min-w-0">
          <legend className="mb-1.5">{ar ? "تاريخ العرض" : "Show date"}</legend>
          <div className="mb-2 grid grid-cols-2 gap-2">
            {[today, tomorrow].map((value, i) => (
              <button
                type="button"
                key={value}
                aria-pressed={day === value}
                className={chip(day === value)}
                onClick={() => setDay(value)}
              >
                {i ? (ar ? "بكرة" : "Tomorrow") : t("today")}
              </button>
            ))}
          </div>
          <label className="field relative flex items-center gap-3 overflow-hidden focus-within:ring-2 focus-within:ring-[var(--input-focus)]">
            <svg
              aria-hidden
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M7 3v4m10-4v4M3 10h18" />
            </svg>
            <span>{displayDate(day, ar)}</span>
            <span className="ms-auto text-caption text-[var(--accent-b-text)]">
              {ar ? "تغيير" : "Change"}
            </span>
            <input
              aria-label={ar ? "تاريخ العرض" : "Show date"}
              type="date"
              min={today}
              required
              value={day}
              className="date-field-input absolute inset-0 h-full w-full cursor-pointer opacity-0"
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  /* Native picker handles the click. */
                }
              }}
              onChange={(e) => {
                if (e.target.value) setDay(e.target.value);
              }}
            />
          </label>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-1.5">{ar ? "وقت العرض" : "Showtime"}</legend>
          <div className="grid grid-cols-3 gap-1">
            {Object.entries(modes).map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={mode === id}
                className={chip(mode === id)}
                onClick={() => setMode(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {mode !== "any" && (
            <div
              ref={timeFields}
              className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2"
            >
              <label className="min-w-0">
                {mode === "range"
                  ? ar
                    ? "من"
                    : "From"
                  : ar
                    ? "الوقت"
                    : "Time"}
                <input
                  type="time"
                  required
                  className="field mt-1 block min-h-12 px-2 text-base!"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              {mode === "range" && (
                <label className="min-w-0">
                  {ar ? "إلى" : "Until"}
                  <input
                    type="time"
                    required
                    className="field mt-1 block min-h-12 px-2 text-base!"
                    value={until}
                    onChange={(e) => setUntil(e.target.value)}
                  />
                </label>
              )}
            </div>
          )}
        </fieldset>
      </form>
    </BottomSheet>
  );
}
