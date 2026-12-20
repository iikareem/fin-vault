export type Alert = {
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
export type Schedule = {
  cinemas: Record<string, string>;
  alerts: Alert[];
  now: { day: string; time: string };
};
export const path = "/helpers/vox";
export type Status = "watching" | "sent" | "expired";
export function status(a: Alert, now: Schedule["now"]): Status {
  if (a.booking) return "sent";
  return a.day < now.day || (a.day === now.day && a.end <= now.time)
    ? "expired"
    : "watching";
}
export function displayDate(day: string, ar: boolean) {
  return new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
    day: "numeric",
    month: "short",
    weekday: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(day));
}

export function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
export function nextDay(day: string) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
