import { describe, expect, it } from 'vitest';
import { daysLeft, endText, endingSoon, justEnded, lastMonths, moneyByMonth, real, type Business } from './shared';

const now = Date.parse('2026-12-31T06:00:00Z');
const biz = (expiresAt?: string, status = 'Active', more: Partial<Business> = {}) => ({ history: [], subscription: { plan: 'Starter', status, expiresAt }, ...more }) as unknown as Business;

describe('platform helpers', () => {
  it('counts the days left', () => {
    expect(daysLeft(biz('2026-12-31T17:59:59Z'), now)).toBe(0);
    expect(daysLeft(biz('2027-01-03T17:59:59Z'), now)).toBe(3);
    expect(daysLeft(biz('2026-12-30T17:59:59Z'), now)).toBe(-1);
    expect(daysLeft(biz(), now)).toBeNull();
    expect([endText(0), endText(1), endText(-2)]).toEqual(['Ends today', 'Ends in 1 day', 'Ended 2 days ago']);
    expect(endText(0, true)).toBe('Ended today');
  });
  it('lists only running plans as ending soon, and only recent expiries as just ended', () => {
    expect(endingSoon(biz('2027-01-07T07:00:00Z'), now)).toBe(true);
    expect(endingSoon(biz('2027-01-09T07:00:00Z'), now)).toBe(false);
    expect(endingSoon(biz('2027-01-02T07:00:00Z', 'Suspended'), now)).toBe(false);
    expect(justEnded(biz('2026-12-20T07:00:00Z', 'Expired'), now)).toBe(true);
    expect(justEnded(biz('2026-10-20T07:00:00Z', 'Expired'), now)).toBe(false);
  });
  it('leaves demo businesses out and adds money up by Bhutan month', () => {
    const list = [biz(undefined, 'Active', { history: [{ id: '1', at: '2026-11-30T19:00:00Z', event: '', amount: 10.1 }, { id: '2', at: '2026-12-02T00:00:00Z', event: '', amount: 20.2 }] }), biz(undefined, 'Active', { isDemo: true })];
    expect(real(list, false)).toHaveLength(1);
    expect(moneyByMonth(list)).toEqual({ '2026-12': 30.3 });
    expect(lastMonths(2, '2027-01-05').map((m) => m.key)).toEqual(['2026-12', '2027-01']);
  });
});
