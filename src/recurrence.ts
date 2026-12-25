import type { Moment } from 'moment';
import type { EventRecurrence } from './types';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isValidDateString(value: string | undefined): value is string {
    if (!value || !DATE_RE.test(value)) return false;
    const [, y, m, d] = DATE_RE.exec(value) || [];
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const test = new Date(year, month - 1, day);
    return test.getFullYear() === year && test.getMonth() === month - 1 && test.getDate() === day;
}

function dateStringToMoment(base: Moment, value: string | undefined): Moment | null {
    if (!isValidDateString(value)) return null;
    const match = DATE_RE.exec(value);
    if (!match) return null;
    const parsed = base.clone()
        .year(Number(match[1]))
        .month(Number(match[2]) - 1)
        .date(Number(match[3]))
        .startOf('day');
    return parsed.isValid() ? parsed : null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    let num: number;
    if (typeof value === 'number') num = value;
    else if (typeof value === 'string') num = parseInt(value, 10);
    else return fallback;
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.floor(num)));
}

export function sanitizeDaysOfWeek(days: unknown): number[] {
    if (!Array.isArray(days)) return [];
    const result = new Set<number>();
    days.forEach(day => {
        let num: number;
        if (typeof day === 'number') num = day;
        else if (typeof day === 'string') num = parseInt(day, 10);
        else return;
        if (Number.isInteger(num) && num >= 0 && num <= 6) result.add(num);
    });
    return Array.from(result).sort((a, b) => a - b);
}

/**
 * Returns a clean, safe copy of a recurrence rule. Malformed legacy data is
 * repaired rather than trusted, so expansion can never loop or crash on it.
 */
export function normalizeRecurrence(rec: EventRecurrence | undefined | null, anchorDate?: string): EventRecurrence {
    if (!rec || rec.type === 'none' || !['daily', 'weekly', 'monthly', 'yearly'].includes(rec.type)) {
        return { type: 'none' };
    }

    const out: EventRecurrence = { ...rec };
    out.interval = clampInt(rec.interval, 1, 999, 1);

    const startDate = isValidDateString(rec.startDate) ? rec.startDate : (isValidDateString(anchorDate) ? anchorDate : undefined);
    if (startDate) out.startDate = startDate;
    else delete out.startDate;

    if (isValidDateString(rec.endDate)) {
        out.endDate = rec.endDate;
        if (out.startDate && out.endDate < out.startDate) out.endDate = out.startDate;
    } else {
        delete out.endDate;
    }

    const exceptions = Array.isArray(rec.exceptions)
        ? Array.from(new Set(rec.exceptions.filter(isValidDateString))).sort()
        : [];
    if (exceptions.length > 0) out.exceptions = exceptions;
    else delete out.exceptions;

    if (out.type === 'weekly') {
        const days = sanitizeDaysOfWeek(rec.daysOfWeek);
        if (days.length > 0) out.daysOfWeek = days;
        else delete out.daysOfWeek;
        delete out.monthlyMode;
        delete out.monthDate;
        delete out.month;
    } else if (out.type === 'monthly') {
        const mode = rec.monthlyMode === 'days' || rec.monthlyMode === 'date' ? rec.monthlyMode : undefined;
        if (mode) out.monthlyMode = mode;
        else delete out.monthlyMode;
        const days = sanitizeDaysOfWeek(rec.daysOfWeek);
        if (days.length > 0) out.daysOfWeek = days;
        else delete out.daysOfWeek;
        if (rec.monthDate !== undefined) out.monthDate = clampInt(rec.monthDate, 1, 31, 1);
        else delete out.monthDate;
        delete out.month;
    } else if (out.type === 'yearly') {
        if (rec.month !== undefined) out.month = clampInt(rec.month, 1, 12, 1);
        else delete out.month;
        if (rec.monthDate !== undefined) out.monthDate = clampInt(rec.monthDate, 1, 31, 1);
        else delete out.monthDate;
        delete out.daysOfWeek;
        delete out.monthlyMode;
    } else {
        delete out.daysOfWeek;
        delete out.monthlyMode;
        delete out.monthDate;
        delete out.month;
    }

    return out;
}

/**
 * Pure recurrence matching: does `date` belong to the series described by `rec`
 * which starts at `start`? Kept dependency-free (moment objects are passed in)
 * so it can be unit tested without Obsidian.
 *
 * End dates on the rule are inclusive. Monthly/yearly dates that don't exist
 * in a short month (for example the 31st in February) fall back to the last
 * day of that month rather than silently skipping the occurrence.
 */
export function matchesRecurrence(rec: EventRecurrence, date: Moment, start: Moment): boolean {
    if (!rec || rec.type === 'none') return false;
    if (!date.isValid() || !start.isValid()) return false;

    const d = date.clone().startOf('day');
    const s = start.clone().startOf('day');
    if (d.isBefore(s, 'day')) return false;

    const end = dateStringToMoment(s, rec.endDate);
    if (end && d.isAfter(end, 'day')) return false;

    const interval = clampInt(rec.interval, 1, 999, 1);

    if (rec.type === 'daily') {
        const diff = d.diff(s, 'days');
        return diff >= 0 && diff % interval === 0;
    }

    if (rec.type === 'weekly') {
        // Align weeks to Sunday for both dates so locale settings never shift the phase.
        const startWeek = s.clone().subtract(s.day(), 'days');
        const dateWeek = d.clone().subtract(d.day(), 'days');
        const diffWeeks = Math.round(dateWeek.diff(startWeek, 'days') / 7);
        if (diffWeeks < 0 || diffWeeks % interval !== 0) return false;
        const selected = sanitizeDaysOfWeek(rec.daysOfWeek);
        const days = selected.length > 0 ? selected : [s.day()];
        return days.includes(d.day());
    }

    if (rec.type === 'monthly') {
        const diffMonths = (d.year() - s.year()) * 12 + (d.month() - s.month());
        if (diffMonths < 0 || diffMonths % interval !== 0) return false;

        const selected = sanitizeDaysOfWeek(rec.daysOfWeek);
        const requestedDay = rec.monthDate && rec.monthDate >= 1 ? rec.monthDate : s.date();
        const targetDay = Math.min(requestedDay, d.daysInMonth());
        const matchesDate = d.date() === targetDay;
        const matchesDays = selected.length > 0 && selected.includes(d.day());

        if (rec.monthlyMode === 'days') return matchesDays;
        if (rec.monthlyMode === 'date') return matchesDate;
        // Legacy rules without a mode matched either date or weekdays.
        return matchesDays || matchesDate;
    }

    if (rec.type === 'yearly') {
        const diffYears = d.year() - s.year();
        if (diffYears < 0 || diffYears % interval !== 0) return false;
        const month = rec.month && rec.month >= 1 && rec.month <= 12 ? rec.month - 1 : s.month();
        const requestedDay = rec.monthDate && rec.monthDate >= 1 ? rec.monthDate : s.date();
        const maxDay = new Date(d.year(), month + 1, 0).getDate();
        return d.month() === month && d.date() === Math.min(requestedDay, maxDay);
    }

    return false;
}

/**
 * Expands a recurrence rule into matching occurrence dates (inclusive) inside
 * the requested range, skipping exception dates. Returned dates are sorted.
 */
export function expandRecurrenceDates(
    rec: EventRecurrence,
    start: Moment,
    rangeStart: Moment,
    rangeEnd: Moment,
    exceptions?: string[]
): string[] {
    const dates: string[] = [];
    if (!rec || rec.type === 'none' || !start.isValid() || !rangeStart.isValid() || !rangeEnd.isValid()) return dates;

    const startDay = start.clone().startOf('day');
    const from = rangeStart.clone().startOf('day');
    const to = rangeEnd.clone().startOf('day');
    if (from.isAfter(to, 'day')) return dates;

    const recEnd = dateStringToMoment(startDay, rec.endDate);
    const first = startDay.isAfter(from, 'day') ? startDay.clone() : from.clone();
    const last = recEnd && recEnd.isBefore(to, 'day') ? recEnd.clone() : to.clone();
    if (first.isAfter(last, 'day')) return dates;
    if (startDay.isAfter(last, 'day')) return dates;

    const skip = new Set<string>();
    (rec.exceptions || []).forEach(d => { if (isValidDateString(d)) skip.add(d); });
    (exceptions || []).forEach(d => { if (isValidDateString(d)) skip.add(d); });

    const cursor = first.clone();
    // 100 years of daily occurrences is far beyond any real usage and prevents
    // runaway loops if a malformed range is ever passed in.
    const guardLimit = 36600;
    let guard = 0;
    while (cursor.isSameOrBefore(last, 'day') && guard++ < guardLimit) {
        const dateStr = cursor.format('YYYY-MM-DD');
        if (!skip.has(dateStr) && matchesRecurrence(rec, cursor, startDay)) dates.push(dateStr);
        cursor.add(1, 'day');
    }
    return dates;
}

/** Human-readable summary used in the event modal and repeat editor. */
export function describeRecurrence(rec: EventRecurrence | undefined): string {
    if (!rec || rec.type === 'none') return 'Never repeats';
    const interval = clampInt(rec.interval, 1, 999, 1);
    let text = '';

    if (rec.type === 'daily') {
        text = interval === 1 ? 'Every day' : `Every ${interval} days`;
    } else if (rec.type === 'weekly') {
        const days = sanitizeDaysOfWeek(rec.daysOfWeek);
        const dayNames = days.length > 0 ? days.map(d => WEEKDAY_NAMES[d]).join(', ') : '';
        text = interval === 1 ? 'Every week' : `Every ${interval} weeks`;
        if (dayNames) text += ` on ${dayNames}`;
    } else if (rec.type === 'monthly') {
        text = interval === 1 ? 'Every month' : `Every ${interval} months`;
        if (rec.monthlyMode === 'days') {
            const days = sanitizeDaysOfWeek(rec.daysOfWeek);
            if (days.length > 0) text += ` on ${days.map(d => WEEKDAY_NAMES[d]).join(', ')}`;
        } else {
            text += ` on day ${rec.monthDate || 1}`;
        }
    } else if (rec.type === 'yearly') {
        text = interval === 1 ? 'Every year' : `Every ${interval} years`;
        if (rec.month && rec.monthDate) {
            text += ` on ${MONTH_NAMES[rec.month - 1]} ${rec.monthDate}`;
        }
    }

    if (rec.endDate) text += ` until ${rec.endDate}`;
    return text || 'Never repeats';
}
