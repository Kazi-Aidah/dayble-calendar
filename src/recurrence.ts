import type { Moment } from 'moment';
import type { EventRecurrence } from './types';

/**
 * Pure recurrence matching: does `date` belong to the series described by `rec`
 * which starts at `start`? Kept dependency-free (moment objects are passed in)
 * so it can be unit tested without Obsidian.
 */
export function matchesRecurrence(rec: EventRecurrence, date: Moment, start: Moment): boolean {
    if (!rec || rec.type === 'none') return false;

    if (rec.type === 'daily') {
        const diff = date.diff(start, 'days');
        return diff >= 0 && diff % (rec.interval || 1) === 0;
    }

    if (rec.type === 'weekly') {
        const diffWeeks = date.clone().startOf('week').diff(start.clone().startOf('week'), 'weeks');
        if (diffWeeks < 0 || diffWeeks % (rec.interval || 1) !== 0) return false;
        // No days selected: repeat on the anchor's weekday
        const days = (rec.daysOfWeek && rec.daysOfWeek.length > 0) ? rec.daysOfWeek : [start.day()];
        return days.includes(date.day());
    }

    if (rec.type === 'monthly') {
        const days = rec.daysOfWeek || [];
        const matchesDayOfWeek = days.length > 0 && days.includes(date.day());
        const matchesDate = date.date() === (rec.monthDate || start.date());

        if (rec.monthlyMode === 'days') return days.length > 0 ? matchesDayOfWeek : matchesDate;
        if (rec.monthlyMode === 'date') return matchesDate;

        return matchesDayOfWeek || matchesDate;
    }

    if (rec.type === 'yearly') {
        return date.month() === start.month() && date.date() === (rec.monthDate || start.date());
    }

    return false;
}
