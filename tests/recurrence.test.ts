import { test } from 'node:test';
import assert from 'node:assert/strict';
import moment from 'moment';
import { matchesRecurrence } from '../src/recurrence';

const day = (s: string) => moment(s, 'YYYY-MM-DD');

test('daily recurrence respects interval and start date', () => {
    const rec = { type: 'daily' as const, interval: 2 };
    const start = day('2026-01-01');
    assert.equal(matchesRecurrence(rec, day('2026-01-01'), start), true);
    assert.equal(matchesRecurrence(rec, day('2026-01-02'), start), false);
    assert.equal(matchesRecurrence(rec, day('2026-01-03'), start), true);
    assert.equal(matchesRecurrence(rec, day('2025-12-31'), start), false);
});

test('weekly recurrence matches selected weekdays and interval', () => {
    const start = day('2026-01-05'); // Monday
    const rec = { type: 'weekly' as const, interval: 1, daysOfWeek: [1, 3] };
    assert.equal(matchesRecurrence(rec, day('2026-01-05'), start), true);
    assert.equal(matchesRecurrence(rec, day('2026-01-07'), start), true);
    assert.equal(matchesRecurrence(rec, day('2026-01-06'), start), false);

    const biweekly = { type: 'weekly' as const, interval: 2, daysOfWeek: [1] };
    assert.equal(matchesRecurrence(biweekly, day('2026-01-12'), start), false);
    assert.equal(matchesRecurrence(biweekly, day('2026-01-19'), start), true);
});

test('weekly recurrence without days repeats on anchor weekday', () => {
    const start = day('2026-01-05'); // Monday
    const rec = { type: 'weekly' as const };
    assert.equal(matchesRecurrence(rec, day('2026-01-12'), start), true);
    assert.equal(matchesRecurrence(rec, day('2026-01-13'), start), false);
});

test('monthly recurrence supports date mode and weekday mode', () => {
    const start = day('2026-01-15');
    const byDate = { type: 'monthly' as const, monthlyMode: 'date' as const, monthDate: 15 };
    assert.equal(matchesRecurrence(byDate, day('2026-02-15'), start), true);
    assert.equal(matchesRecurrence(byDate, day('2026-02-16'), start), false);

    const byDays = { type: 'monthly' as const, monthlyMode: 'days' as const, daysOfWeek: [1] };
    assert.equal(matchesRecurrence(byDays, day('2026-02-02'), start), true); // Monday
    assert.equal(matchesRecurrence(byDays, day('2026-02-03'), start), false);
});

test('yearly recurrence matches month and day', () => {
    const start = day('2026-07-04');
    const rec = { type: 'yearly' as const };
    assert.equal(matchesRecurrence(rec, day('2027-07-04'), start), true);
    assert.equal(matchesRecurrence(rec, day('2027-07-05'), start), false);
});

test('none recurrence never matches', () => {
    assert.equal(matchesRecurrence({ type: 'none' }, day('2026-01-01'), day('2026-01-01')), false);
});
