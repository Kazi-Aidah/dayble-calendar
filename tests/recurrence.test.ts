import { test } from 'node:test';
import assert from 'node:assert/strict';
import moment from 'moment';
import { matchesRecurrence, expandRecurrenceDates, normalizeRecurrence, describeRecurrence } from '../src/recurrence';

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

test('monthly and yearly recurrences respect intervals', () => {
    const start = day('2026-01-15');
    const monthly = { type: 'monthly' as const, interval: 2, monthlyMode: 'date' as const, monthDate: 15 };
    assert.equal(matchesRecurrence(monthly, day('2026-02-15'), start), false);
    assert.equal(matchesRecurrence(monthly, day('2026-03-15'), start), true);
    assert.equal(matchesRecurrence(monthly, day('2026-05-15'), start), true);

    const yearly = { type: 'yearly' as const, interval: 2, month: 7, monthDate: 4 };
    const yStart = day('2026-07-04');
    assert.equal(matchesRecurrence(yearly, day('2027-07-04'), yStart), false);
    assert.equal(matchesRecurrence(yearly, day('2028-07-04'), yStart), true);
    assert.equal(matchesRecurrence(yearly, day('2028-08-04'), yStart), false);
});

test('monthly dates clamp to the last day of shorter months', () => {
    const start = day('2026-01-31');
    const rec = { type: 'monthly' as const, monthlyMode: 'date' as const, monthDate: 31 };
    assert.equal(matchesRecurrence(rec, day('2026-02-28'), start), true);
    assert.equal(matchesRecurrence(rec, day('2026-02-27'), start), false);
    assert.equal(matchesRecurrence(rec, day('2026-04-30'), start), true);
    assert.equal(matchesRecurrence(rec, day('2026-03-31'), start), true);
});

test('yearly month/day are stored independently of the anchor and leap days clamp', () => {
    const start = day('2026-01-01');
    const rec = { type: 'yearly' as const, month: 7, monthDate: 4 };
    assert.equal(matchesRecurrence(rec, day('2026-07-04'), start), true);
    assert.equal(matchesRecurrence(rec, day('2026-01-04'), start), false);

    const leap = { type: 'yearly' as const, month: 2, monthDate: 29 };
    assert.equal(matchesRecurrence(leap, day('2027-02-28'), day('2024-02-29')), true);
    assert.equal(matchesRecurrence(leap, day('2028-02-29'), day('2024-02-29')), true);
});

test('occurrences never match before their start date or after their end date', () => {
    const start = day('2026-01-07'); // Wednesday
    const weekly = { type: 'weekly' as const, daysOfWeek: [1, 3] };
    assert.equal(matchesRecurrence(weekly, day('2026-01-05'), start), false); // Monday before start
    assert.equal(matchesRecurrence(weekly, day('2026-01-07'), start), true);

    const bounded = { type: 'daily' as const, endDate: '2026-01-09' };
    assert.equal(matchesRecurrence(bounded, day('2026-01-09'), start), true);
    assert.equal(matchesRecurrence(bounded, day('2026-01-10'), start), false);
});

test('expansion skips exception dates and clamps to range and end date', () => {
    const start = day('2026-01-01');
    const rec = {
        type: 'daily' as const,
        interval: 1,
        endDate: '2026-01-10',
        exceptions: ['2026-01-03', '2026-01-07']
    };
    const dates = expandRecurrenceDates(
        rec,
        start,
        day('2025-12-25'),
        day('2026-01-20')
    );
    assert.deepEqual(dates, [
        '2026-01-01', '2026-01-02', '2026-01-04', '2026-01-05', '2026-01-06',
        '2026-01-08', '2026-01-09', '2026-01-10'
    ]);
});

test('normalize repairs malformed intervals, days, dates and exceptions', () => {
    const rec = normalizeRecurrence({
        type: 'weekly',
        interval: 0,
        daysOfWeek: [7, -1, 2, 2, 1.5],
        endDate: 'not-a-date',
        exceptions: ['2026-01-02', 'bad', '2026-01-02']
    }, '2026-01-01');
    assert.equal(rec.interval, 1);
    assert.deepEqual(rec.daysOfWeek, [2]);
    assert.equal(rec.endDate, undefined);
    assert.deepEqual(rec.exceptions, ['2026-01-02']);
    assert.equal(rec.startDate, '2026-01-01');
    assert.deepEqual(normalizeRecurrence({ type: 'none' }), { type: 'none' });
    assert.equal(normalizeRecurrence({ type: 'yearly', interval: -4, month: 99, monthDate: 0 }).month, 12);
});

test('describe recurrence produces readable summaries', () => {
    assert.equal(describeRecurrence({ type: 'none' }), 'Never repeats');
    assert.equal(describeRecurrence({ type: 'daily', interval: 3 }), 'Every 3 days');
    assert.equal(describeRecurrence({ type: 'weekly', daysOfWeek: [1, 3] }), 'Every week on Mon, Wed');
    assert.equal(describeRecurrence({ type: 'monthly', interval: 2, monthlyMode: 'date', monthDate: 15, endDate: '2026-12-31' }), 'Every 2 months on day 15 until 2026-12-31');
    assert.equal(describeRecurrence({ type: 'yearly', month: 7, monthDate: 4 }), 'Every year on July 4');
});
