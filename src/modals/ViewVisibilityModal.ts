import { App, Modal, Notice, setIcon } from 'obsidian';
import type DaybleCalendarPlugin from '../plugin';
import { CALENDAR_VIEWS } from '../constants';

/** Lets the user hide view types from the calendar view dropdown. */
export default class ViewVisibilityModal extends Modal {
    plugin: DaybleCalendarPlugin;

    constructor(app: App, plugin: DaybleCalendarPlugin) {
        super(app);
        this.plugin = plugin;
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        this.modalEl.addClass('dayble-modal', 'dayble-view-visibility-modal');

        contentEl.createEl('h2', { text: 'Visible views', cls: 'dayble-command-title' });
        contentEl.createEl('p', {
            text: 'Choose which views show in the view dropdown.',
            cls: 'dayble-command-desc'
        });

        const list = contentEl.createDiv({ cls: 'dayble-command-list' });
        const getHidden = () => (Array.isArray(this.plugin.settings.hiddenViews) ? this.plugin.settings.hiddenViews : []);

        CALENDAR_VIEWS.forEach(view => {
            const row = list.createDiv({ cls: 'dayble-command-row' });
            row.createEl('span', { text: view.label });

            const btn = row.createEl('button', { cls: 'dayble-cmd-eye-btn' });
            const render = (hidden: boolean) => {
                btn.empty();
                setIcon(btn, hidden ? 'eye-off' : 'eye');
                btn.setAttribute('aria-label', hidden ? 'Hidden from view dropdown' : 'Visible in view dropdown');
            };
            render(getHidden().includes(view.value));

            btn.addEventListener('click', () => {
                const arr = getHidden().slice();
                const idx = arr.indexOf(view.value);
                if (idx >= 0) {
                    arr.splice(idx, 1);
                } else {
                    const visibleCount = CALENDAR_VIEWS.length - arr.length;
                    if (visibleCount <= 1) {
                        new Notice('At least one view type must remain visible.');
                        return;
                    }
                    arr.push(view.value);
                }
                this.plugin.settings.hiddenViews = arr;
                const current = this.plugin.settings.calendarView;
                if (current && arr.includes(current)) {
                    const nextVisible = CALENDAR_VIEWS.find(v => !arr.includes(v.value));
                    if (nextVisible) {
                        this.plugin.settings.calendarView = nextVisible.value;
                        this.plugin.settings.calendarWeekActive = nextVisible.value === 'Week';
                    }
                }
                void this.plugin.saveSettings().then(async () => {
                    const view = this.plugin.getCalendarView();
                    if (view) await view.render();
                });
                render(arr.includes(view.value));
            });
        });
    }

    onClose(): void {
        this.contentEl.empty();
    }
}
