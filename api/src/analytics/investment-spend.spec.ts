import { isInvestmentLabel, isInvestmentSpend } from './investment-spend';

describe('investment spend labels', () => {
  it('matches the Investment category in English and Arabic', () => {
    expect(isInvestmentLabel('Investment')).toBe(true);
    expect(isInvestmentLabel(' استثمار ')).toBe(true);
    expect(isInvestmentLabel('Food')).toBe(false);
  });

  it('treats a child of Investment as invested spend', () => {
    expect(
      isInvestmentSpend({
        name: 'Gold',
        parent: { name: 'Investment', nameAr: 'استثمار' },
      }),
    ).toBe(true);
    expect(
      isInvestmentSpend({
        name: 'Dining & cafés',
        parent: { name: 'Food' },
      }),
    ).toBe(false);
  });

  it('matches a custom category named as gold investment', () => {
    expect(isInvestmentSpend({ name: 'Gold investment' })).toBe(true);
    expect(isInvestmentSpend({ nameAr: 'استثمار ذهب' })).toBe(true);
  });
});
