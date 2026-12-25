import { App, Modal, Notice, moment } from 'obsidian';
import type { EventRecurrence } from './types';
import { normalizeRecurrence } from './recurrence';

export default class EventRepeatModal extends Modal {
    recurrence: EventRecurrence;
    onSave: (recurrence: EventRecurrence) => void;
    onCancel?: () => void;
    currentDate: string;
    isSaved: boolean = false;

    constructor(app: App, recurrence: EventRecurrence | undefined, currentDate: string, onSave: (recurrence: EventRecurrence) => void, onCancel?: () => void) {
        super(app);
        const copy = recurrence ? JSON.parse(JSON.stringify(recurrence)) as EventRecurrence : { type: 'none' as const };
        this.recurrence = copy.type === 'none' ? copy : normalizeRecurrence(copy, currentDate);
        if (!this.recurrence.startDate) this.recurrence.startDate = currentDate;
        this.currentDate = currentDate;
        this.onSave = onSave;
        this.onCancel = onCancel;
    }

    onClose() {
        if (!this.isSaved) {
            this.isSaved = true;
            this.onCancel?.();
        }
        this.contentEl.empty();
    }

    // Validates and fills in sensible defaults, then saves the rule.
    private saveRecurrence(): boolean {
        const rec = this.recurrence;
        if (rec.type === 'none') {
            this.isSaved = true;
            this.onSave({ type: 'none' });
            return true;
        }

        const anchorStr = rec.startDate || this.currentDate || moment().format('YYYY-MM-DD');
        const anchor = moment(anchorStr, 'YYYY-MM-DD', true);
        if (!anchor.isValid()) {
            new Notice('Choose a valid repeat start date.');
            return false;
        }
        if (rec.endDate) {
            const end = moment(rec.endDate, 'YYYY-MM-DD', true);
            if (!end.isValid() || end.isBefore(anchor, 'day')) {
                new Notice('Repeat end date must be on or after the start date.');
                return false;
            }
        }

        const normalized = normalizeRecurrence(rec, anchorStr);
        normalized.startDate = anchorStr;

        if (normalized.type === 'weekly' && (!normalized.daysOfWeek || normalized.daysOfWeek.length === 0)) {
            normalized.daysOfWeek = [anchor.day()];
        }
        if (normalized.type === 'monthly') {
            normalized.monthlyMode = normalized.monthlyMode || 'date';
            if (normalized.monthlyMode === 'days') {
                if (!normalized.daysOfWeek || normalized.daysOfWeek.length === 0) {
                    new Notice('Select at least one weekday for this monthly repeat.');
                    return false;
                }
            } else if (!normalized.monthDate) {
                normalized.monthDate = anchor.date();
            }
        }
        if (normalized.type === 'yearly') {
            if (!normalized.month) normalized.month = anchor.month() + 1;
            if (!normalized.monthDate) normalized.monthDate = anchor.date();
        }

        this.isSaved = true;
        this.onSave(normalized);
        return true;
    }

    private createIntervalRow(parent: HTMLElement, unitSingular: string, unitPlural: string): void {
        const row = parent.createDiv({ cls: 'db-modal-row dayble-repeat-interval-row' });
        row.createSpan({ text: 'Repeat every ' });
        const input = row.createEl('input', {
            type: 'number',
            value: String(this.recurrence.interval || 1),
            cls: 'db-input dayble-repeat-interval-input',
            attr: { min: '1', max: '999', step: '1' }
        });
        const unitLabel = row.createSpan({ text: ` ${unitSingular}` });
        const commit = () => {
            const parsed = parseInt(input.value, 10);
            const value = Number.isFinite(parsed) ? Math.min(999, Math.max(1, parsed)) : 1;
            this.recurrence.interval = value;
            unitLabel.textContent = value === 1 ? ` ${unitSingular}` : ` ${unitPlural}`;
        };
        input.oninput = commit;
        input.onchange = () => {
            commit();
            input.value = String(this.recurrence.interval || 1);
        };
    }

    onOpen() {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass('db-modal');
        const heading = contentEl.createEl('h3', { text: 'Event repeat', cls: 'db-modal-title' });
        heading.setCssProps({ 'margin-bottom': '0px' });

        const container = contentEl.createDiv({ cls: 'dayble-repeat-modal-container' });

        // Start and End dates for recurrence
        const rangeRow = container.createDiv({ cls: 'db-modal-row dayble-repeat-range-row' });
        rangeRow.createSpan({ text: 'From' });
        const startInput = rangeRow.createEl('input', { type: 'date', value: this.recurrence.startDate || this.currentDate, cls: 'db-input' });
        startInput.onchange = () => { this.recurrence.startDate = startInput.value; };

        rangeRow.createSpan({ text: 'To (optional)' });
        const endInput = rangeRow.createEl('input', { type: 'date', value: this.recurrence.endDate || '', cls: 'db-input' });
        endInput.onchange = () => { this.recurrence.endDate = endInput.value || undefined; };

        const options = [
            { label: 'Never repeat', value: 'none' },
            { label: 'Repeat daily', value: 'daily' },
            { label: 'Repeat weekly', value: 'weekly' },
            { label: 'Repeat monthly', value: 'monthly' },
            { label: 'Repeat yearly', value: 'yearly' },
        ];

        const selectEl = container.createEl('select', { cls: 'db-select dayble-repeat-type-select' });
        options.forEach(opt => {
            const o = selectEl.createEl('option', { text: opt.label, value: opt.value });
            if (this.recurrence.type === opt.value) o.selected = true;
        });

        const optionsContainer = container.createDiv({ cls: 'dayble-repeat-options' });

        const renderOptions = () => {
            optionsContainer.empty();
            const type = selectEl.value as EventRecurrence['type'];
            this.recurrence.type = type;

            if (type === 'daily') {
                this.createIntervalRow(optionsContainer, 'day', 'days');
            } else if (type === 'weekly') {
                const anchor = moment(this.recurrence.startDate || this.currentDate, 'YYYY-MM-DD', true);
                const anchorDay = anchor.isValid() ? anchor.day() : moment().day();
                this.recurrence.daysOfWeek = this.recurrence.daysOfWeek || [];
                // A weekly repeat always needs at least one day; start with the anchor weekday.
                if (this.recurrence.daysOfWeek.length === 0) this.recurrence.daysOfWeek = [anchorDay];

                const daysRow = optionsContainer.createDiv({ cls: 'db-modal-row dayble-repeat-days-row' });
                const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
                days.forEach((day, i) => {
                    const btn = daysRow.createEl('button', { text: day, cls: 'db-btn dayble-repeat-day-btn', attr: { type: 'button' } });
                    if (this.recurrence.daysOfWeek?.includes(i)) btn.addClass('mod-cta');
                    btn.onclick = () => {
                        if (this.recurrence.daysOfWeek?.includes(i)) {
                            this.recurrence.daysOfWeek = this.recurrence.daysOfWeek.filter(d => d !== i);
                            btn.removeClass('mod-cta');
                        } else {
                            this.recurrence.daysOfWeek = Array.from(new Set([...(this.recurrence.daysOfWeek || []), i])).sort((a, b) => a - b);
                            btn.addClass('mod-cta');
                        }
                    };
                });
                this.createIntervalRow(optionsContainer, 'week', 'weeks');
            } else if (type === 'monthly') {
                this.recurrence.monthlyMode = this.recurrence.monthlyMode || 'date';
                this.createIntervalRow(optionsContainer, 'month', 'months');

                const rowRadioDays = optionsContainer.createDiv({ cls: 'db-modal-row dayble-repeat-mode-row' });
                const radioDays = rowRadioDays.createEl('input', { type: 'radio', attr: { name: 'dayble-monthly-mode', id: 'dayble-monthly-mode-days' } });
                if (this.recurrence.monthlyMode === 'days') radioDays.checked = true;
                rowRadioDays.createEl('label', { text: 'On days of the week', attr: { for: 'dayble-monthly-mode-days' } });

                const daysRow = optionsContainer.createDiv({ cls: 'db-modal-row dayble-repeat-days-row dayble-repeat-days-indent' });
                const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
                this.recurrence.daysOfWeek = this.recurrence.daysOfWeek || [];
                days.forEach((day, i) => {
                    const btn = daysRow.createEl('button', { text: day, cls: 'db-btn dayble-repeat-day-btn', attr: { type: 'button' } });
                    if (this.recurrence.daysOfWeek?.includes(i)) btn.addClass('mod-cta');
                    btn.onclick = () => {
                        if (this.recurrence.monthlyMode !== 'days') {
                            this.recurrence.monthlyMode = 'days';
                            radioDays.checked = true;
                        }
                        if (this.recurrence.daysOfWeek?.includes(i)) {
                            this.recurrence.daysOfWeek = this.recurrence.daysOfWeek.filter(d => d !== i);
                            btn.removeClass('mod-cta');
                        } else {
                            this.recurrence.daysOfWeek = Array.from(new Set([...(this.recurrence.daysOfWeek || []), i])).sort((a, b) => a - b);
                            btn.addClass('mod-cta');
                        }
                    };
                });

                const rowRadioDate = optionsContainer.createDiv({ cls: 'db-modal-row dayble-repeat-mode-row' });
                const radioDate = rowRadioDate.createEl('input', { type: 'radio', attr: { name: 'dayble-monthly-mode', id: 'dayble-monthly-mode-date' } });
                if (this.recurrence.monthlyMode === 'date') radioDate.checked = true;
                rowRadioDate.createEl('label', { text: 'On day', attr: { for: 'dayble-monthly-mode-date' } });

                const anchor = moment(this.recurrence.startDate || this.currentDate, 'YYYY-MM-DD', true);
                const fallbackDay = anchor.isValid() ? anchor.date() : moment().date();
                const dateInput = rowRadioDate.createEl('input', {
                    type: 'number',
                    value: String(this.recurrence.monthDate || fallbackDay),
                    cls: 'db-input dayble-repeat-date-input',
                    attr: { min: '1', max: '31', step: '1' }
                });
                dateInput.oninput = () => {
                    const parsed = parseInt(dateInput.value, 10);
                    if (Number.isFinite(parsed)) {
                        this.recurrence.monthDate = Math.min(31, Math.max(1, parsed));
                    }
                    this.recurrence.monthlyMode = 'date';
                    radioDate.checked = true;
                };
                dateInput.onchange = () => {
                    dateInput.value = String(this.recurrence.monthDate || fallbackDay);
                };

                radioDays.onchange = () => {
                    if (radioDays.checked) this.recurrence.monthlyMode = 'days';
                };
                radioDate.onchange = () => {
                    if (radioDate.checked) {
                        this.recurrence.monthlyMode = 'date';
                        if (!this.recurrence.monthDate) this.recurrence.monthDate = fallbackDay;
                    }
                };
            } else if (type === 'yearly') {
                this.createIntervalRow(optionsContainer, 'year', 'years');
                const anchor = moment(this.recurrence.startDate || this.currentDate, 'YYYY-MM-DD', true);
                const validAnchor = anchor.isValid() ? anchor : moment();
                const month = this.recurrence.month ? this.recurrence.month - 1 : validAnchor.month();
                const day = this.recurrence.monthDate || validAnchor.date();
                const maxDay = new Date(validAnchor.year(), month + 1, 0).getDate();
                const display = validAnchor.clone().month(month).date(Math.min(day, maxDay)).format('YYYY-MM-DD');

                const row = optionsContainer.createDiv({ cls: 'db-modal-row dayble-repeat-yearly-row' });
                row.createSpan({ text: 'Repeat on ' });
                const dateInput = row.createEl('input', { type: 'date', value: display, cls: 'db-input' });
                const commitYearlyDate = () => {
                    const d = moment(dateInput.value, 'YYYY-MM-DD', true);
                    if (!d.isValid()) return;
                    this.recurrence.month = d.month() + 1;
                    this.recurrence.monthDate = d.date();
                };
                dateInput.onchange = commitYearlyDate;
            }
        };

        selectEl.onchange = renderOptions;
        renderOptions();

        const footer = contentEl.createDiv({ cls: 'db-modal-footer dayble-repeat-footer' });
        const cancelBtn = footer.createEl('button', { text: 'Cancel', cls: 'db-btn', attr: { type: 'button' } });
        cancelBtn.onclick = () => {
            this.close();
        };
        const saveBtn = footer.createEl('button', { text: 'Save', cls: 'mod-cta db-btn', attr: { type: 'button' } });
        saveBtn.onclick = () => {
            if (this.saveRecurrence()) this.close();
        };
    }
}
