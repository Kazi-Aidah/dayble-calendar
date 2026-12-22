import { App, Modal, setIcon } from 'obsidian';
import { DEFAULT_SETTINGS } from '../types';
import type DaybleCalendarPlugin from '../plugin';

export interface DurationPreset {
    label: string;
    minutes: number;
}

/** Parse duration strings like "1m", "1h", "20s", "1h30m", or "2d" into minutes. */
function parseDurationInput(text: string): number | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (!/^(\d+\s*[mhsd]\s*)+$/i.test(trimmed)) return null;
    let total = 0;
    const re = /(\d+)\s*([mhsd])/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(trimmed)) !== null) {
        const value = parseInt(match[1], 10);
        const unit = match[2].toLowerCase();
        if (unit === 'm') total += value;
        else if (unit === 'h') total += value * 60;
        else if (unit === 'd') total += value * 1440;
        else if (unit === 's') total += value / 60;
    }
    const minutes = Math.round(total);
    return minutes > 0 ? minutes : null;
}

/** Sort presets by minutes ascending, dropping duplicate minute values (keeps first). */
function sortPresets(presets: DurationPreset[]): DurationPreset[] {
    const byMinutes = new Map<number, DurationPreset>();
    for (const p of presets) {
        if (!byMinutes.has(p.minutes)) byMinutes.set(p.minutes, p);
    }
    return [...byMinutes.values()].sort((a, b) => a.minutes - b.minutes);
}

function formatDuration(minutes: number): string {
    const days = Math.floor(minutes / 1440);
    const rem = minutes % 1440;
    const hours = Math.floor(rem / 60);
    const mins = rem % 60;
    const parts: string[] = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (mins > 0) parts.push(`${mins}m`);
    return parts.join(' ') || '0m';
}

/** Modal to edit/add/delete duration presets used in the event duration dropdown. */
export default class DurationPresetsModal extends Modal {
    plugin: DaybleCalendarPlugin;

    private listEl: HTMLDivElement;
    private addInput: HTMLInputElement;

    constructor(app: App, plugin: DaybleCalendarPlugin) {
        super(app);
        this.plugin = plugin;
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();

        this.modalEl.addClass('dayble-modal');
        this.modalEl.addClass('dayble-duration-presets-modal');

        contentEl.createEl('h2', { text: 'Duration presets', cls: 'dayble-duration-presets-title' });
        contentEl.createEl('p', {
            text: 'Enter durations like 1h 30m, 45m, or 2d.',
            cls: 'dayble-duration-presets-desc'
        });

        const addRow = contentEl.createDiv({ cls: 'dayble-duration-presets-add' });
        this.addInput = addRow.createEl('input', {
            type: 'text',
            cls: 'dayble-input dayble-duration-presets-add-input',
            attr: {
                placeholder: 'Add duration (e.g. 1h 30m)',
                'aria-label': 'Add duration preset'
            }
        });
        const addBtn = addRow.createEl('button', { text: 'Add', cls: 'mod-cta' });
        const addHint = addRow.createDiv({
            cls: 'dayble-duration-presets-hint',
            attr: { 'aria-live': 'polite' }
        });

        const updateAddState = () => {
            const raw = this.addInput.value.trim();
            if (!raw) {
                addHint.textContent = '';
                addHint.removeClass('is-invalid');
                addBtn.disabled = true;
                return;
            }
            const minutes = parseDurationInput(raw);
            const existing = this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets;
            if (minutes === null) {
                addHint.textContent = 'Invalid duration. Use m, h, d, or s.';
                addHint.addClass('is-invalid');
                addBtn.disabled = true;
                return;
            }
            if (existing.some(p => p.minutes === minutes)) {
                addHint.textContent = 'That duration already exists.';
                addHint.addClass('is-invalid');
                addBtn.disabled = true;
                return;
            }
            addHint.textContent = `Adds ${formatDuration(minutes)}`;
            addHint.removeClass('is-invalid');
            addBtn.disabled = false;
        };

        const addPreset = () => {
            const raw = this.addInput.value.trim();
            const minutes = parseDurationInput(raw);
            if (minutes === null) return;
            const next = [...(this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets)];
            if (next.some(p => p.minutes === minutes)) {
                updateAddState();
                return;
            }
            next.push({ label: raw, minutes });
            this.plugin.settings.durationPresets = sortPresets(next);
            void this.plugin.saveSettings();
            this.addInput.value = '';
            updateAddState();
            this.render();
        };

        addBtn.disabled = true;
        this.addInput.addEventListener('input', updateAddState);
        this.addInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (!addBtn.disabled) addPreset();
            }
        });
        addBtn.onclick = addPreset;

        this.listEl = contentEl.createDiv({ cls: 'dayble-duration-presets-list' });
        this.render();

        // Footer
        const footer = contentEl.createDiv({ cls: 'dayble-modal-footer' });
        footer.addClass('db-modal-footer');
        const left = footer.createDiv({ cls: 'dayble-modal-footer-left' });
        left.addClass('db-modal-footer-left');
        const right = footer.createDiv({ cls: 'dayble-modal-footer-right' });
        right.addClass('db-modal-footer-right');

        const resetBtn = left.createEl('button', { text: 'Reset to defaults', cls: 'mod-warning' });
        resetBtn.onclick = async () => {
            this.plugin.settings.durationPresets = [...DEFAULT_SETTINGS.durationPresets];
            await this.plugin.saveSettings();
            this.render();
        };

        const closeBtn = right.createEl('button', { text: 'Done', cls: 'mod-cta' });
        closeBtn.onclick = () => this.close();
    }

    render(): void {
        this.listEl.empty();
        const presets = [...(this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets)];
        if (presets.length === 0) {
            this.listEl.createDiv({ cls: 'dayble-duration-presets-empty', text: 'No duration presets yet.' });
            return;
        }

        presets.forEach((preset, idx) => {
            const row = this.listEl.createDiv({ cls: 'dayble-duration-presets-row' });

            const input = row.createEl('input', {
                type: 'text',
                cls: 'dayble-input dayble-duration-presets-value',
                attr: {
                    placeholder: 'Example: 2h 25m',
                    'aria-label': `Duration preset ${idx + 1}`
                }
            });
            input.value = preset.label;

            const delBtn = row.createEl('button', {
                cls: 'clickable-icon dayble-duration-presets-delete',
                attr: {
                    type: 'button',
                    'aria-label': `Delete ${formatDuration(preset.minutes)} preset`,
                    title: 'Delete preset'
                }
            });
            setIcon(delBtn, 'trash');

            const commit = () => {
                const raw = input.value.trim();
                const minutes = parseDurationInput(raw);
                const duplicate = minutes !== null && presets.some((p, i) => i !== idx && p.minutes === minutes);
                if (minutes === null || duplicate) {
                    input.value = preset.label;
                    return;
                }
                if (minutes === preset.minutes && raw === preset.label) return;
                preset.label = raw;
                preset.minutes = minutes;
                this.plugin.settings.durationPresets = sortPresets(presets);
                void this.plugin.saveSettings();
                this.render();
            };

            input.addEventListener('change', commit);
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    input.blur();
                }
            });
            delBtn.onclick = async () => {
                presets.splice(idx, 1);
                this.plugin.settings.durationPresets = sortPresets(presets);
                await this.plugin.saveSettings();
                this.render();
            };
        });
    }

    onClose(): void {
        this.contentEl.empty();
    }
}
