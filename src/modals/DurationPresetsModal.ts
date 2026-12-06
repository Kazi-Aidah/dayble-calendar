import { App, Modal } from 'obsidian';
import { DEFAULT_SETTINGS } from '../types';
import type DaybleCalendarPlugin from '../plugin';

export interface DurationPreset {
    label: string;
    minutes: number;
}

/** Parse duration strings like "1m", "1h", "20s", "1h30m", "2h25m" into minutes. */
function parseDurationInput(text: string): number | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (!/^(\d+\s*[mhs]\s*)+$/i.test(trimmed)) return null;
    let total = 0;
    const re = /(\d+)\s*([mhs])/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(trimmed)) !== null) {
        const value = parseInt(match[1], 10);
        const unit = match[2].toLowerCase();
        if (unit === 'm') total += value;
        else if (unit === 'h') total += value * 60;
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

/** Format minutes back into a compact "1h 30m" style string for display. */
function formatMinutes(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h && m) return `${h}h ${m}m`;
    if (h) return `${h}h`;
    return `${m}m`;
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
            text: 'Edit the duration options shown in the event duration dropdown. Enter each as a single value like 1m, 1h, 20s, 1h 30m, or 2h 25m.',
            cls: 'dayble-duration-presets-desc'
        });

        // Wrapper constrains height so the list can scroll while the Add row stays pinned at the bottom.
        const wrapper = contentEl.createDiv({ cls: 'dayble-duration-presets-wrapper' });

        this.listEl = wrapper.createDiv({ cls: 'dayble-duration-presets-list' });

        // Add row pinned to the bottom of the wrapper (does not scroll with the list).
        const addRow = wrapper.createDiv({ cls: 'dayble-duration-presets-row dayble-duration-presets-add-row' });

        this.addInput = addRow.createEl('input', {
            type: 'text',
            cls: 'dayble-input dayble-duration-presets-value',
            attr: { placeholder: 'e.g. 2h' }
        });

        const addBtn = addRow.createEl('button', { text: 'Add', cls: 'dayble-btn mod-cta db-btn' });
        addBtn.onclick = () => {
            const minutes = parseDurationInput(this.addInput.value);
            if (minutes === null) return;
            const label = this.addInput.value.trim();
            const next = [...(this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets)];
            next.push({ label, minutes });
            this.plugin.settings.durationPresets = sortPresets(next);
            void this.plugin.saveSettings();
            this.addInput.value = '';
            this.render();
        };

        this.render();

        // Footer
        const footer = contentEl.createDiv({ cls: 'dayble-modal-footer' });
        footer.addClass('db-modal-footer');
        const left = footer.createDiv({ cls: 'dayble-modal-footer-left' });
        left.addClass('db-modal-footer-left');
        const right = footer.createDiv({ cls: 'dayble-modal-footer-right' });
        right.addClass('db-modal-footer-right');

        const resetBtn = left.createEl('button', { text: 'Reset to defaults', cls: 'dayble-btn dayble-cancel db-btn' });
        resetBtn.onclick = async () => {
            this.plugin.settings.durationPresets = [...DEFAULT_SETTINGS.durationPresets];
            await this.plugin.saveSettings();
            this.render();
        };

        const closeBtn = right.createEl('button', { text: 'Done', cls: 'dayble-btn mod-cta db-btn' });
        closeBtn.onclick = () => this.close();
    }

    render(): void {
        this.listEl.empty();
        const presets = [...(this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets)];

        presets.forEach((preset, idx) => {
            const row = this.listEl.createDiv({ cls: 'dayble-duration-presets-row' });

            const input = row.createEl('input', {
                type: 'text',
                cls: 'dayble-input dayble-duration-presets-value',
                attr: { placeholder: 'e.g. 2h 25m' }
            });
            input.value = preset.label;

            input.onchange = () => {
                const v = parseDurationInput(input.value);
                if (v !== null) {
                    preset.label = input.value.trim();
                    preset.minutes = v;
                    this.plugin.settings.durationPresets = sortPresets(presets);
                    void this.plugin.saveSettings();
                } else {
                    input.value = preset.label;
                }
            };

            const delBtn = row.createEl('button', { text: 'Delete', cls: 'dayble-btn dayble-delete db-btn' });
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
