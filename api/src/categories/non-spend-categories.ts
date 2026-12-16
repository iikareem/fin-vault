/**
 * Categories that move (or leave) wallet cash but are not real spending.
 * Still appear in history; excluded from spend totals / charts.
 */
export const NON_SPEND_CATEGORY_NAMES = [
  'Wallet transfer',
  'Cash withdrawal',
  'Outside loan',
  'Loan repaid',
] as const;

/** Income categories that are loan cash-ins, not period earnings. */
export const NON_PERIOD_INCOME_CATEGORY_NAMES = [
  'Loan collected',
  'Loan received',
] as const;

/**
 * Excluded from cash-flow / saved / period income+outflow math.
 * Wallet transfers and outside-loan cash moves are debt tracking, not earnings or spend.
 */
export const NON_PERIOD_CASH_FLOW_CATEGORY_NAMES = [
  'Wallet transfer',
  'Outside loan',
  'Loan repaid',
  'Loan collected',
  'Loan received',
] as const;

export const nonSpendCategoryFilter = {
  name: { notIn: [...NON_SPEND_CATEGORY_NAMES] },
};

export const nonPeriodCashFlowCategoryFilter = {
  name: { notIn: [...NON_PERIOD_CASH_FLOW_CATEGORY_NAMES] },
};

export const nonPeriodIncomeCategoryFilter = {
  name: {
    notIn: [
      'Wallet transfer',
      ...NON_PERIOD_INCOME_CATEGORY_NAMES,
    ],
  },
};

export function isNonPeriodIncomeCategory(name?: string | null): boolean {
  return !!name &&
    (NON_PERIOD_INCOME_CATEGORY_NAMES as readonly string[]).includes(name);
}
