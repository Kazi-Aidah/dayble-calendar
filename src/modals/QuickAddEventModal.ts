import { App, Modal, Notice, moment } from 'obsidian';
import type DaybleCalendarPlugin from '../plugin';
import type DaybleCalendarView from '../CalendarView';
import type { DaybleEvent } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import { randomId } from '../utils';
import StorageFolderNotSetModal from './StorageFolderNotSetModal';

// matches DURATION_PRESETS labels like 1h30m :: formatDuration
function formatDuration(totalMinutes: number): string {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h && m) return `${h}h${m}m`;
    if (h) return `${h}h`;
    return `${m}m`;
}

function createCustomTimeInput(parent: HTMLElement, initialValue: string, format: '12h' | '24h') {
    const wrap = parent.createDiv({ cls: 'dayble-custom-time-input' });

    const hInput = wrap.createEl('input', { type: 'text', cls: 'dayble-time-segment', attr: { maxlength: '2', placeholder: '00' } });
    wrap.createSpan({ cls: 'dayble-time-separator', text: ':' });
    const mInput = wrap.createEl('input', { type: 'text', cls: 'dayble-time-segment', attr: { maxlength: '2', placeholder: '00' } });

    let ampmInput: HTMLInputElement | null = null;
    if (format === '12h') {
        ampmInput = wrap.createEl('input', { type: 'text', cls: 'dayble-time-segment dayble-time-segment-ampm', attr: { readonly: 'true', value: 'AM' } });
    }

    const setValue = (val: string) => {
        if (!val) {
            hInput.value = '';
            mInput.value = '';
            if (ampmInput) ampmInput.value = 'AM';
            return;
        }
        const parts = val.split(':');
        let h = parseInt(parts[0] || '0', 10);
        const m = parseInt(parts[1] || '0', 10);

        if (format === '12h') {
            const isPM = h >= 12;
            if (ampmInput) {
                ampmInput.value = isPM ? 'PM' : 'AM';
            }
            h = h % 12 || 12;
            hInput.value = String(h).padStart(2, '0');
        } else {
            hInput.value = String(h).padStart(2, '0');
        }
        mInput.value = String(m).padStart(2, '0');
    };

    if (initialValue) setValue(initialValue);

    const getValue = () => {
        if (!hInput.value && !mInput.value) return undefined;
        let h = parseInt(hInput.value || '0', 10);
        const m = parseInt(mInput.value || '0', 10);

        if (format === '12h') {
            const isPM = ampmInput?.value === 'PM';
            if (isPM && h < 12) h += 12;
            if (!isPM && h === 12) h = 0;
        }

        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };

    const setupSegment = (el: HTMLInputElement, max: number, min: number = 0) => {
        el.onfocus = () => el.select();
        el.oninput = () => {
            el.value = el.value.replace(/[^\d]/g, '');
            if (el.value.length === 2) {
                if (el === hInput) mInput.focus();
                else if (el === mInput && ampmInput) ampmInput.focus();
            }
        };
        el.onblur = () => {
            if (el.value === '') return;
            let v = parseInt(el.value, 10);
            if (isNaN(v)) v = min;
            if (v > max) v = max;
            if (v < min) v = min;
            el.value = String(v).padStart(2, '0');
        };
        el.onkeydown = (e) => {
            if (e.key === 'ArrowRight' && el === hInput) { e.preventDefault(); mInput.focus(); }
            if (e.key === 'ArrowRight' && el === mInput && ampmInput) { e.preventDefault(); ampmInput.focus(); }
            if (e.key === 'ArrowLeft' && el === mInput) { e.preventDefault(); hInput.focus(); }
            if (e.key === 'ArrowLeft' && el === ampmInput) { e.preventDefault(); mInput.focus(); }

            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                let v = parseInt(el.value, 10);
                if (isNaN(v)) v = 0;
                if (e.key === 'ArrowUp') v++; else v--;
                if (v > max) v = min;
                if (v < min) v = max;
                el.value = String(v).padStart(2, '0');
                el.select();
            }

            if (e.key === 'Backspace' && el.value === '' && el === mInput) { e.preventDefault(); hInput.focus(); }
            if (e.key === 'Backspace' && el === ampmInput) { e.preventDefault(); mInput.focus(); }
        };
    };

    setupSegment(hInput, format === '12h' ? 12 : 23, format === '12h' ? 1 : 0);
    setupSegment(mInput, 59);

    if (ampmInput) {
        ampmInput.onfocus = () => ampmInput?.select();
        // Tapping/clicking the segment flips between AM and PM
        ampmInput.onclick = () => {
            if (!ampmInput) return;
            ampmInput.value = ampmInput.value === 'AM' ? 'PM' : 'AM';
            ampmInput.select();
        };
        ampmInput.onkeydown = (e) => {
            if (!ampmInput) return;
            if (e.key === 'ArrowLeft') { e.preventDefault(); mInput.focus(); }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === ' ') {
                e.preventDefault();
                ampmInput.value = ampmInput.value === 'AM' ? 'PM' : 'AM';
                ampmInput?.select();
            }
            if (e.key.toLowerCase() === 'a') {
                e.preventDefault();
                ampmInput.value = 'AM';
                ampmInput?.select();
            }
            if (e.key.toLowerCase() === 'p') {
                e.preventDefault();
                ampmInput.value = 'PM';
                ampmInput?.select();
            }
        };
    }

    setValue(initialValue);

    return { getValue, setValue };
}

interface QuickAddOptions {
    /** Day the event belongs to; defaults to today */
    date?: string;
    /** Prefilled start time (HH:mm) */
    startTime?: string;
    /** End time (HH:mm) used to derive the duration preset */
    endTime?: string;
    /** Create the event pinned */
    pinned?: boolean;
}

export default class QuickAddEventModal extends Modal {
    plugin: DaybleCalendarPlugin;
    private readonly opts: QuickAddOptions;

    constructor(app: App, plugin: DaybleCalendarPlugin, opts: QuickAddOptions = {}) {
        super(app);
        this.plugin = plugin;
        this.opts = opts;
    }

    onOpen() {
        const c = this.contentEl;
        c.empty();

        const todayStr = moment().format('YYYY-MM-DD');
        const targetDate = this.opts.date && moment(this.opts.date, 'YYYY-MM-DD', true).isValid() ? this.opts.date : todayStr;
        const isToday = targetDate === todayStr;
        const dateLabel = isToday ? 'Today' : moment(targetDate).format('MMM D, YYYY');

        c.createEl('h2', { text: `Quick Add Event for ${dateLabel}` });

        const timeFmt = this.plugin.getTimeFormat();

        // Start time row
        const timeRow = c.createDiv({ cls: 'dayble-quick-time-row' });
        timeRow.createEl('label', { text: 'Start time', cls: 'dayble-quick-label' });
        const timeInput = createCustomTimeInput(timeRow, this.opts.startTime ?? '', timeFmt);

        // Task name input
        const nameRow = c.createDiv({ cls: 'dayble-quick-name-row' });
        nameRow.createEl('label', { text: 'Task name', cls: 'dayble-quick-label' });
        const nameInput = nameRow.createEl('input', {
            type: 'text',
            cls: 'dayble-quick-name-input',
            attr: { placeholder: 'Example: call dentist, write report...' }
        });

        // Duration dropdown
        const durRow = c.createDiv({ cls: 'dayble-quick-dur-row' });
        durRow.createEl('label', { text: 'Duration', cls: 'dayble-quick-label' });
        const selectEl = durRow.createEl('select', { cls: 'dayble-quick-dur-select' });
        const presets = this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets;
        for (const preset of presets) {
            selectEl.createEl('option', { value: String(preset.minutes), text: preset.label });
        }
        // Default to 15m when present, otherwise the first preset
        const hasDefault = Array.from(selectEl.options).some(o => o.value === '15');
        if (hasDefault) selectEl.value = '15';
        else if (selectEl.options.length > 0) selectEl.value = selectEl.options[0].value;

        // A caller-selected time range arrives as start/end, so derive its duration
        if (this.opts.startTime && this.opts.endTime) {
            const toMinutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
            let duration = toMinutes(this.opts.endTime) - toMinutes(this.opts.startTime);
            if (duration < 0) duration += 24 * 60; // range crossed midnight
            if (duration > 0) {
                const presets = this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets;
                if (!presets.some(p => p.minutes === duration)) {
                    selectEl.createEl('option', { value: String(duration), text: formatDuration(duration) });
                }
                selectEl.value = String(duration);
            }
        }

        // Footer buttons
        const footer = c.createDiv({ cls: 'dayble-quick-footer' });
        const cancelBtn = footer.createEl('button', { text: 'Cancel', cls: 'dayble-quick-cancel-btn' });
        const saveBtn = footer.createEl('button', { text: 'Add event', cls: 'mod-cta dayble-quick-save-btn' });

        cancelBtn.onclick = () => this.close();

        let isSaving = false;
        const handleSave = async () => {
            if (isSaving) return;
            const startTime = timeInput.getValue() ?? '00:00';

            const taskName = nameInput.value.trim();
            if (!taskName) {
                new Notice('Please enter a task name.');
                nameInput.focus();
                return;
            }

            isSaving = true;
            saveBtn.disabled = true;
            try {
                const durationMinutes = parseInt(selectEl.value, 10);
                const [sh, sm] = startTime.split(':').map(Number);
                const totalMinutes = sh * 60 + sm + durationMinutes;
                const crossesNextDay = totalMinutes >= 24 * 60;
                const endH = Math.floor(totalMinutes / 60) % 24;
                const endM = totalMinutes % 60;
                const endTime = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;

                const nextDay = moment(targetDate).add(1, 'day').format('YYYY-MM-DD');

                const ev: DaybleEvent = {
                    id: randomId(),
                    title: taskName,
                    date: crossesNextDay ? undefined : targetDate,
                    startDate: targetDate,
                    endDate: crossesNextDay ? nextDay : targetDate,
                    time: `${startTime}-${endTime}`,
                };
                // Pin whenever a pinned-only view filter is active, otherwise the event saves
                // correctly but is filtered out of month/week/agenda rendering.
                if (this.opts.pinned || this.plugin.newEventsDefaultPinned()) ev.pinned = true;

                const folder = this.plugin.settings.entriesFolder?.trim();
                if (!folder) {
                    new StorageFolderNotSetModal(this.app).open();
                    return;
                }
                try { await this.app.vault.adapter.stat(folder); }
                catch {
                    new StorageFolderNotSetModal(this.app).open();
                    return;
                }

                // Save the event
                const leaves = this.app.workspace.getLeavesOfType('dayble-calendar-view');
                if (leaves.length) {
                    const view = leaves[0].view as DaybleCalendarView;
                    if (view && typeof view.events !== 'undefined') {
                        view.events.push(ev);
                        if (typeof view.saveAllEntries === 'function') {
                            await view.saveAllEntries();
                        }
                        if (typeof view.render === 'function') {
                            await view.render();
                        }
                        if (view.currentTodayModal) {
                            view.currentTodayModal.events = view.events;
                            void view.currentTodayModal.onOpen();
                        }
                    }
                }

                new Notice(`Event "${taskName}" added for ${isToday ? 'today' : dateLabel}`);
                this.close();
            } finally {
                isSaving = false;
                saveBtn.disabled = false;
            }
        };

        saveBtn.onclick = () => void handleSave();

        nameInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                void handleSave();
            }
        });

        // Auto-focus the name input
        setTimeout(() => nameInput.focus(), 50);
    }

    onClose() {
        this.contentEl.empty();
    }
}
