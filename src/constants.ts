export const VIEW_TYPE = 'dayble-calendar-view';
export const SETTINGS_VIEW_TYPE = 'dayble-settings-view';

export const CALENDAR_VIEWS = [
    { value: 'Month', label: 'Month' },
    { value: 'Week', label: 'Week' },
    { value: '3day', label: '3 Day' },
    { value: 'Day', label: 'Day' },
    { value: 'Agenda', label: 'Agenda' },
    { value: 'List', label: 'List' },
    { value: 'Timeline', label: 'Timeline' }
] as const;

export const timeToMinutes = (s: string): number => {
    if (!s) return 0;
    const parts = s.split(':');
    const h = parseInt(parts[0] || '0', 10);
    const m = parseInt(parts[1] || '0', 10);
    return (h * 60) + m;
};
