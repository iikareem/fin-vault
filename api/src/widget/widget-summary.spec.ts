import {
  addDays,
  buildWidgetSummary,
  type WidgetBill,
  type WidgetInput,
} from './widget-summary';

const today = '2026-12-10';

/** 20,000 in, 5,000 to save, 9,000 spent before today, 1,800 unpaid, 15 days left. */
function input(over: Partial<WidgetInput> = {}): WidgetInput {
  return {
    now: new Date('2026-12-10T10:00:00.000Z'),
    today,
    periodTo: '2026-12-24',
    locale: 'en',
    currency: 'EGP',
    webOrigin: 'https://vault.example/',
    income: 20000,
    saveTarget: 5000,
    outflow: 9120,
    everydayByDay: { [today]: 120 },
    bills: [bill({ amount: 1800, dueOn: '2026-12-20' })],
    ...over,
  };
}

function bill(over: Partial<WidgetBill> = {}): WidgetBill {
  return {
    id: 'b1',
    name: 'Internet',
    amount: 450,
    dueOn: '2026-12-12',
    fromSavings: false,
    ...over,
  };
}

describe('buildWidgetSummary', () => {
  it('shows what is left of today’s allowance', () => {
    const s = buildWidgetSummary(input());
    expect(s).toMatchObject({
      version: 1,
      updated_at: '2026-12-10T10:00:00.000Z',
      locale: 'en',
      title: 'Safe to spend',
      main: {
        value: 160,
        unit: 'left today',
        format: 'currency',
        currency: 'EGP',
        goal: 280,
      },
      status: { level: 'ok', message: 'On track' },
      open_url: 'https://vault.example/add',
    });
  });

  it('does not move when a bill is paid today', () => {
    const before = buildWidgetSummary(input());
    // 1,800 leaves the unpaid list and joins the outflow.
    const after = buildWidgetSummary(input({ outflow: 10920, bills: [] }));
    expect(after.main).toEqual(before.main);
  });

  it('does not subtract bills charged to Savings, but still lists them', () => {
    const s = buildWidgetSummary(
      input({ bills: [bill({ amount: 1800, fromSavings: true })] }),
    );
    expect(s.main.goal).toBe(400);
    expect(s.items).toHaveLength(1);
  });

  it('counts today as the last remaining day', () => {
    const s = buildWidgetSummary(input({ periodTo: today }));
    expect(s.main.goal).toBe(4200);
  });

  it('goes negative and warns when today’s allowance is exceeded', () => {
    const s = buildWidgetSummary(
      input({ outflow: 9320, everydayByDay: { [today]: 320 } }),
    );
    expect(s.main.value).toBe(-40);
    expect(s.status).toEqual({
      level: 'warning',
      message: 'Over today’s allowance',
    });
  });

  it('is critical when the month is overspent, including by today’s spending', () => {
    const earlier = buildWidgetSummary(input({ outflow: 15120 }));
    expect(earlier.main).toMatchObject({ value: -120, goal: 0 });
    expect(earlier.status?.level).toBe('critical');

    const todayOnly = buildWidgetSummary(
      input({ outflow: 14000, everydayByDay: { [today]: 5000 } }),
    );
    expect(todayOnly.status?.level).toBe('critical');
  });

  it('asks for income instead of inventing a number', () => {
    const s = buildWidgetSummary(
      input({ income: 0, outflow: 0, everydayByDay: {}, bills: [] }),
    );
    expect(s.main).toMatchObject({ value: 0, goal: null });
    expect(s.status).toEqual({
      level: 'warning',
      message: 'Log income to see your daily amount',
    });
    expect(s.change).toBeNull();
    expect(s.items).toEqual([]);
    expect(s.trend).toHaveLength(7);
    expect(s.trend.every((p) => p.value === 0)).toBe(true);
  });

  it('returns seven trend days, oldest first, filling gaps with 0', () => {
    const s = buildWidgetSummary(
      input({ everydayByDay: { '2026-12-04': 50.555, [today]: 120 } }),
    );
    expect(s.trend.map((p) => p.date)).toEqual([
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
    ]);
    expect(s.trend.map((p) => p.value)).toEqual([50.56, 0, 0, 0, 0, 0, 120]);
  });

  it('compares full weeks and leaves today out', () => {
    const days = { '2026-12-03': 90, '2026-12-02': 80, [today]: 9999 };
    expect(buildWidgetSummary(input({ everydayByDay: days })).change).toEqual({
      percent: 12.5,
      label: 'vs previous 7 days',
      good: false,
    });
    const down = { '2026-12-09': 50, '2026-11-26': 100 };
    expect(
      buildWidgetSummary(input({ everydayByDay: down })).change,
    ).toMatchObject({ percent: -50, good: true });
  });

  it('lists bills overdue or due within 3 days, soonest first, at most 5', () => {
    const s = buildWidgetSummary(
      input({
        bills: [
          bill({ id: 'far', dueOn: '2026-12-14' }),
          bill({ id: 'd3', dueOn: '2026-12-13' }),
          bill({ id: 'd1', dueOn: '2026-12-11' }),
          bill({ id: 'd0', dueOn: today, amount: 1234.5 }),
          bill({ id: 'late', dueOn: '2026-12-08' }),
        ],
      }),
    );
    expect(s.items.map((i) => [i.id, i.status, i.subtitle])).toEqual([
      ['late', 'critical', '450 EGP · Overdue'],
      ['d0', 'warning', '1,234.5 EGP · Today'],
      ['d1', 'warning', '450 EGP · Tomorrow'],
      ['d3', 'ok', '450 EGP · In 3 days'],
    ]);
    expect(s.items[0].url).toBe('https://vault.example/commitments');
    expect(s.status).toEqual({ level: 'warning', message: '1 bill overdue' });

    const many = Array.from({ length: 9 }, (_, i) => bill({ id: `x${i}` }));
    expect(buildWidgetSummary(input({ bills: many })).items).toHaveLength(5);
  });

  it.each(['en', 'ar'] as const)(
    'keeps %s text within the limits',
    (locale) => {
      const len = (s: string | null) => [...(s ?? '')].length;
      const name = '🏠'.repeat(40);
      const cases = [
        input({ locale }),
        input({ locale, income: 0 }),
        input({ locale, outflow: 99999 }),
        input({ locale, outflow: 9900, everydayByDay: { [today]: 900 } }),
        input({
          locale,
          income: 1e9,
          everydayByDay: { '2026-12-09': 1, '2026-11-27': 2 },
          bills: Array.from({ length: 120 }, (_, i) =>
            bill({ id: `${i}`, name, amount: 9999999.99, dueOn: '2026-12-01' }),
          ),
        }),
      ];
      for (const s of cases.map(buildWidgetSummary)) {
        expect(len(s.title)).toBeLessThanOrEqual(20);
        expect(len(s.main.unit)).toBeLessThanOrEqual(12);
        expect(len(s.change?.label ?? '')).toBeLessThanOrEqual(20);
        expect(len(s.status?.message ?? '')).toBeLessThanOrEqual(40);
        for (const item of s.items) {
          expect(len(item.title)).toBeLessThanOrEqual(30);
          expect(len(item.subtitle)).toBeLessThanOrEqual(30);
          expect(item.title).not.toContain('\uFFFD');
        }
      }
    },
  );

  it('answers in Arabic for Arabic accounts', () => {
    const s = buildWidgetSummary(input({ locale: 'ar' }));
    expect(s.locale).toBe('ar');
    expect(s.title).toBe('المتاح للصرف');
  });
});

it('addDays crosses month and year ends', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
});
