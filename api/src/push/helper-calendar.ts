import { CAIRO_TZ, cairoDayKey } from './cairo';

export const REMINDER_HOUR = '09:00';

export type CairoClock = { day: string; time: string };

export function cairoClock(now = new Date()): CairoClock {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: CAIRO_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  return { day: cairoDayKey(now), time };
}

export function daysInUtcMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampMonthDay(year: number, month: number, day: number) {
  return Math.min(Math.max(1, Math.trunc(day)), daysInUtcMonth(year, month));
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export function monthlyRenewalOn(
  year: number,
  month: number,
  originalDay: number,
) {
  return `${year}-${pad2(month)}-${pad2(clampMonthDay(year, month, originalDay))}`;
}

export function addCalendarDays(day: string, delta: number) {
  const [year, month, date] = day.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + delta));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

export function upcomingMonthlyRenewal(today: string, originalDay: number) {
  const [year, month] = today.split('-').map(Number);
  const thisMonth = monthlyRenewalOn(year, month, originalDay);
  if (thisMonth >= today) return thisMonth;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return monthlyRenewalOn(nextYear, nextMonth, originalDay);
}

/** Next monthly renewal that is not before the user's first chosen date. */
export function nextSubscriptionRenewal(
  today: string,
  originalDay: number,
  firstRenewsOn: string,
) {
  const floor = today > firstRenewsOn ? today : firstRenewsOn;
  const candidate = upcomingMonthlyRenewal(floor, originalDay);
  if (candidate >= firstRenewsOn) return candidate;
  return upcomingMonthlyRenewal(addCalendarDays(candidate, 1), originalDay);
}

/**
 * UTC instant for a Cairo wall-clock day and HH:MM.
 * Iterates from a UTC guess so DST offsets stay correct.
 */
export function cairoWallTime(day: string, time: string) {
  const want = `${day}T${time}`;
  let utc = Date.parse(`${day}T${time}:00.000Z`);
  for (let i = 0; i < 6; i += 1) {
    const clock = cairoClock(new Date(utc));
    const got = `${clock.day}T${clock.time}`;
    if (got === want) return new Date(utc);
    utc += Date.parse(`${want}:00.000Z`) - Date.parse(`${got}:00.000Z`);
  }
  return new Date(utc);
}

export function reminderStartAt(eventOn: string, leadDays: number) {
  return cairoWallTime(addCalendarDays(eventOn, -leadDays), REMINDER_HOUR);
}

export function reminderExpiresAt(eventOn: string) {
  return cairoWallTime(eventOn, '00:00');
}

export function reminderDue(input: {
  now: Date;
  eventOn: string;
  leadDays: number;
}) {
  const clock = cairoClock(input.now);
  if (clock.day >= input.eventOn) return false;
  const startDay = addCalendarDays(input.eventOn, -input.leadDays);
  if (clock.day < startDay) return false;
  if (clock.day === startDay && clock.time < REMINDER_HOUR) return false;
  return true;
}
