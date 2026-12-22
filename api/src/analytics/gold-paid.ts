import { isoFromDbDate } from '../common/calendar';

/** Calendar day a gold piece counts on: purchase date, else the day it was added. */
export function goldPaidDay(holding: {
  acquiredOn: Date | null;
  createdAt: Date;
}): string {
  return isoFromDbDate(holding.acquiredOn ?? holding.createdAt);
}

export function goldPaidAmount(paidAmount: unknown): number {
  const amount = Number(paidAmount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100) / 100;
}
