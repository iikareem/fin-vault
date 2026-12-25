/** Pure calculation and wording for the iPhone widget contract (version 1). */

export type WidgetLocale = 'en' | 'ar';
export type WidgetLevel = 'ok' | 'warning' | 'critical';

export type WidgetBill = {
  id: string;
  name: string;
  amount: number;
  /** YYYY-MM-DD */
  dueOn: string;
  /** Savings spending never reduces the everyday allowance. */
  fromSavings: boolean;
};

export type WidgetInput = {
  now: Date;
  /** Account's calendar day, YYYY-MM-DD. */
  today: string;
  /** Last day of the budget month, YYYY-MM-DD. */
  periodTo: string;
  locale: WidgetLocale;
  currency: string;
  webOrigin: string;
  /** Budget month to date. */
  income: number;
  saveTarget: number;
  /** Budget month to date from Current, including paid bills and today. */
  outflow: number;
  /** Outflow from Current without paid bills, by day, for the last 15 days. */
  everydayByDay: Record<string, number>;
  /** Unpaid bills of this budget month; skipped and scheduled ones left out. */
  bills: WidgetBill[];
};

export type WidgetSummary = {
  version: 1;
  updated_at: string;
  locale: WidgetLocale;
  title: string;
  main: {
    value: number;
    unit: string;
    format: 'number' | 'currency' | 'percent';
    currency: string | null;
    goal: number | null;
  };
  change: { percent: number; label: string; good: boolean } | null;
  status: { level: WidgetLevel; message: string } | null;
  trend: { date: string; value: number }[];
  items: {
    id: string;
    title: string;
    subtitle: string | null;
    status: WidgetLevel;
    url: string;
  }[];
  open_url: string;
};

const DAY_MS = 86_400_000;
const TREND_DAYS = 7;
const BILL_WINDOW_DAYS = 3;
const MAX_ITEMS = 5;

const COPY = {
  en: {
    title: 'Safe to spend',
    unit: 'left today',
    change: 'vs previous 7 days',
    noIncome: 'Log income to see your daily amount',
    overMonth: 'Over this month’s plan',
    overToday: 'Over today’s allowance',
    onTrack: 'On track',
    billsOverdue: (n: number) =>
      n === 1 ? '1 bill overdue' : `${n} bills overdue`,
    overdue: 'Overdue',
    today: 'Today',
    tomorrow: 'Tomorrow',
    inDays: (n: number) => `In ${n} days`,
  },
  ar: {
    title: 'المتاح للصرف',
    unit: 'متبقي اليوم',
    change: 'عن الأسبوع السابق',
    noIncome: 'سجّل دخلك لعرض المتاح يوميًا',
    overMonth: 'تجاوزت خطة هذا الشهر',
    overToday: 'تجاوزت المتاح لليوم',
    onTrack: 'أنت ضمن الخطة',
    billsOverdue: (n: number) => `فواتير متأخرة: ${n}`,
    overdue: 'متأخرة',
    today: 'اليوم',
    tomorrow: 'غدًا',
    inDays: (n: number) => (n === 2 ? 'بعد يومين' : `بعد ${n} أيام`),
  },
};

function utc(day: string) {
  return Date.parse(`${day}T00:00:00.000Z`);
}

export function addDays(day: string, days: number) {
  return new Date(utc(day) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

function round(n: number, digits: number) {
  const f = 10 ** digits;
  // `+ 0` turns -0 into 0.
  return Math.round((n + Number.EPSILON) * f) / f + 0;
}

/** Cuts by code point so emoji are never split. */
function clip(text: string, max: number) {
  const chars = [...text.trim()];
  return chars.length <= max
    ? chars.join('')
    : `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
}

export function buildWidgetSummary(input: WidgetInput): WidgetSummary {
  const copy = COPY[input.locale];
  const { today } = input;
  const origin = input.webOrigin.replace(/\/+$/, '');
  const spentOn = (day: string) => input.everydayByDay[day] ?? 0;
  /** Seven days ending on `last`. */
  const week = (last: string) =>
    Array.from({ length: TREND_DAYS }, (_, i) =>
      addDays(last, i - TREND_DAYS + 1),
    );
  const total = (days: string[]) => days.reduce((s, d) => s + spentOn(d), 0);

  const spentToday = spentOn(today);
  const reserved = input.bills
    .filter((b) => !b.fromSavings)
    .reduce((s, b) => s + b.amount, 0);
  // Today's everyday spending is added back so the allowance holds all day.
  const pool =
    input.income - input.saveTarget - (input.outflow - spentToday) - reserved;
  const daysLeft = Math.max(1, daysBetween(today, input.periodTo) + 1);
  const hasIncome = input.income > 0;
  const goal = round(Math.max(0, pool / daysLeft), 2);
  const value = hasIncome ? round(goal - spentToday, 2) : 0;

  const overdue = input.bills.filter((b) => b.dueOn < today).length;
  const status = ((): WidgetSummary['status'] => {
    if (!hasIncome) return { level: 'warning', message: copy.noIncome };
    if (round(pool - spentToday, 2) < 0) {
      return { level: 'critical', message: copy.overMonth };
    }
    if (overdue > 0) {
      return { level: 'warning', message: copy.billsOverdue(overdue) };
    }
    if (value < 0) return { level: 'warning', message: copy.overToday };
    return { level: 'ok', message: copy.onTrack };
  })();

  const lastWeek = total(week(addDays(today, -1)));
  const weekBefore = total(week(addDays(today, -1 - TREND_DAYS)));
  const percent =
    weekBefore > 0 ? round(((lastWeek - weekBefore) / weekBefore) * 100, 1) : 0;

  const amount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const items = input.bills
    .map((bill) => ({ bill, days: daysBetween(today, bill.dueOn) }))
    .filter(({ days }) => days <= BILL_WINDOW_DAYS)
    .sort((a, b) => a.days - b.days || b.bill.amount - a.bill.amount)
    .slice(0, MAX_ITEMS)
    .map(({ bill, days }) => {
      const when =
        days < 0
          ? copy.overdue
          : days === 0
            ? copy.today
            : days === 1
              ? copy.tomorrow
              : copy.inDays(days);
      const level: WidgetLevel =
        days < 0 ? 'critical' : days <= 1 ? 'warning' : 'ok';
      return {
        id: bill.id,
        title: clip(bill.name, 30),
        subtitle: clip(
          `${amount.format(bill.amount)} ${input.currency} · ${when}`,
          30,
        ),
        status: level,
        url: `${origin}/commitments`,
      };
    });

  return {
    version: 1,
    updated_at: input.now.toISOString(),
    locale: input.locale,
    title: copy.title,
    main: {
      value,
      unit: copy.unit,
      format: 'currency',
      currency: input.currency,
      goal: hasIncome ? goal : null,
    },
    change:
      weekBefore > 0
        ? { percent, label: copy.change, good: percent <= 0 }
        : null,
    status,
    trend: week(today).map((date) => ({
      date,
      value: round(spentOn(date), 2),
    })),
    items,
    open_url: `${origin}/add`,
  };
}
