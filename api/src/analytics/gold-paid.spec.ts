import { goldPaidAmount, goldPaidDay } from './gold-paid';

describe('gold paid analytics', () => {
  it('uses the purchase date when the piece has one', () => {
    expect(
      goldPaidDay({
        acquiredOn: new Date('2026-11-30T00:00:00.000Z'),
        createdAt: new Date('2026-12-21T18:00:00.000Z'),
      }),
    ).toBe('2026-11-30');
  });

  it('falls back to the day the piece was added', () => {
    expect(
      goldPaidDay({
        acquiredOn: null,
        createdAt: new Date('2026-12-21T18:00:00.000Z'),
      }),
    ).toBe('2026-12-21');
  });

  it('ignores missing or non-positive paid amounts', () => {
    expect(goldPaidAmount(null)).toBe(0);
    expect(goldPaidAmount(0)).toBe(0);
    expect(goldPaidAmount('1250.456')).toBe(1250.46);
  });
});
