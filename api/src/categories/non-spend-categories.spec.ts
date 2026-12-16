import {
  NON_PERIOD_CASH_FLOW_CATEGORY_NAMES,
  NON_PERIOD_INCOME_CATEGORY_NAMES,
  NON_SPEND_CATEGORY_NAMES,
  isNonPeriodIncomeCategory,
  nonPeriodCashFlowCategoryFilter,
  nonSpendCategoryFilter,
} from './non-spend-categories';

describe('non-spend / non-period loan categories', () => {
  it('treats outside lend/repay as non-spend', () => {
    expect(NON_SPEND_CATEGORY_NAMES).toEqual(
      expect.arrayContaining(['Outside loan', 'Loan repaid']),
    );
    expect(nonSpendCategoryFilter.name.notIn).toEqual(
      expect.arrayContaining(['Outside loan', 'Loan repaid']),
    );
  });

  it('treats loan collect/receive as non-period income', () => {
    expect(NON_PERIOD_INCOME_CATEGORY_NAMES).toEqual(
      expect.arrayContaining(['Loan collected', 'Loan received']),
    );
    expect(isNonPeriodIncomeCategory('Loan collected')).toBe(true);
    expect(isNonPeriodIncomeCategory('Salary')).toBe(false);
  });

  it('excludes all outside-loan cash moves from cash-flow math', () => {
    expect(NON_PERIOD_CASH_FLOW_CATEGORY_NAMES).toEqual(
      expect.arrayContaining([
        'Outside loan',
        'Loan repaid',
        'Loan collected',
        'Loan received',
        'Wallet transfer',
      ]),
    );
    expect(nonPeriodCashFlowCategoryFilter.name.notIn).toEqual(
      expect.arrayContaining(['Outside loan', 'Loan collected']),
    );
  });
});
