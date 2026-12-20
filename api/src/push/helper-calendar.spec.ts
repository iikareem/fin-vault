import {
  addCalendarDays,
  cairoClock,
  cairoWallTime,
  clampMonthDay,
  daysInUtcMonth,
  monthlyRenewalOn,
  nextSubscriptionRenewal,
  reminderDue,
  reminderStartAt,
  upcomingMonthlyRenewal,
} from './helper-calendar';

describe('helper calendar', () => {
  it('clamps the original day in short months without forgetting 31', () => {
    expect(daysInUtcMonth(2026, 2)).toBe(28);
    expect(daysInUtcMonth(2028, 2)).toBe(29);
    expect(clampMonthDay(2026, 2, 31)).toBe(28);
    expect(clampMonthDay(2028, 2, 31)).toBe(29);
    expect(monthlyRenewalOn(2026, 2, 31)).toBe('2026-02-28');
    expect(monthlyRenewalOn(2028, 2, 31)).toBe('2028-02-29');
    expect(monthlyRenewalOn(2026, 3, 31)).toBe('2026-03-31');
  });

  it('keeps the original day when choosing the next monthly renewal', () => {
    expect(upcomingMonthlyRenewal('2026-01-31', 31)).toBe('2026-01-31');
    expect(upcomingMonthlyRenewal('2026-02-01', 31)).toBe('2026-02-28');
    expect(upcomingMonthlyRenewal('2026-02-28', 31)).toBe('2026-02-28');
    expect(upcomingMonthlyRenewal('2026-03-01', 31)).toBe('2026-03-31');
    expect(upcomingMonthlyRenewal('2028-02-28', 31)).toBe('2028-02-29');
  });

  it('does not schedule a monthly reminder before the first chosen renewal date', () => {
    expect(nextSubscriptionRenewal('2026-12-20', 31, '2027-03-31')).toBe(
      '2027-03-31',
    );
    expect(nextSubscriptionRenewal('2027-03-31', 31, '2027-03-31')).toBe(
      '2027-03-31',
    );
    expect(nextSubscriptionRenewal('2027-04-01', 31, '2027-03-31')).toBe(
      '2027-04-30',
    );
  });

  it('maps Cairo 9:00 to a real instant across winter, summer and DST edges', () => {
    const winter = cairoWallTime('2026-12-21', '09:00');
    expect(cairoClock(winter)).toEqual({ day: '2026-12-21', time: '09:00' });
    const summer = cairoWallTime('2026-07-15', '09:00');
    expect(cairoClock(summer)).toEqual({ day: '2026-07-15', time: '09:00' });
    expect(cairoClock(reminderStartAt('2026-12-24', 3))).toEqual({
      day: '2026-12-21',
      time: '09:00',
    });
  });

  it('adds calendar days across month and year boundaries', () => {
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addCalendarDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addCalendarDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('uses Cairo clock time around UTC midnight', () => {
    const clock = cairoClock(new Date('2026-12-19T22:30:00.000Z'));
    expect(clock.day).toBe('2026-12-20');
    expect(clock.time).toBe('00:30');
  });

  it('waits until 9:00 Cairo, catches up inside the window, and skips expired events', () => {
    const eventOn = '2026-12-24';
    expect(
      reminderDue({
        now: new Date('2026-12-21T06:59:00.000Z'),
        eventOn,
        leadDays: 3,
      }),
    ).toBe(false);
    expect(
      reminderDue({
        now: new Date('2026-12-21T07:00:00.000Z'),
        eventOn,
        leadDays: 3,
      }),
    ).toBe(true);
    expect(
      reminderDue({
        now: new Date('2026-12-23T18:00:00.000Z'),
        eventOn,
        leadDays: 3,
      }),
    ).toBe(true);
    expect(
      reminderDue({
        now: new Date('2026-12-23T22:00:00.000Z'),
        eventOn,
        leadDays: 3,
      }),
    ).toBe(false);
    expect(
      reminderDue({
        now: new Date('2026-12-20T07:00:00.000Z'),
        eventOn,
        leadDays: 3,
      }),
    ).toBe(false);
  });
});
