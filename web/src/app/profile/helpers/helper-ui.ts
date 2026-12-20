export function displayDay(day: string, ar: boolean) {
  return new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(day));
}

export function formatQuote(value: number | null | undefined, ar: boolean) {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(ar ? "ar-EG" : "en-EG", {
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatWhen(iso: string | null | undefined, ar: boolean) {
  if (!iso) return ar ? "غير معروف" : "Unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  }).format(date);
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function upcomingBillingDate(today: string, billingDay: number) {
  const [year, month] = today.split("-").map(Number);
  const thisDay = Math.min(Math.max(1, billingDay), daysInMonth(year, month));
  const thisMonth = `${year}-${pad2(month)}-${pad2(thisDay)}`;
  if (thisMonth >= today) return thisMonth;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextDay = Math.min(
    Math.max(1, billingDay),
    daysInMonth(nextYear, nextMonth),
  );
  return `${nextYear}-${pad2(nextMonth)}-${pad2(nextDay)}`;
}

export const chip = (selected: boolean) =>
  "min-h-11 rounded-tile px-2 text-body-sm font-bold " +
  (selected
    ? "bg-[var(--accent-b)] text-[var(--accent-b-fg)]"
    : "bg-panel text-fg ring-1 ring-inset ring-line");
