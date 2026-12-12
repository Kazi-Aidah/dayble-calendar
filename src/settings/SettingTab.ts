import { App, PluginSettingTab, Setting, SliderComponent, Notice, setIcon, TFolder, Vault, DataAdapter, moment } from 'obsidian';
import type { DaybleSettings, EventCategory } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import { chooseTextColor, randomId, addTouchDragListeners } from '../utils';
import { VIEW_TYPE } from '../constants';
import ChangelogModal from '../modals/ChangelogModal';
import ConfirmModal from '../modals/ConfirmModal';
import FolderSuggestModal from '../modals/FolderSuggestModal';
import IconPickerModal from '../modals/IconPickerModal';
import type DaybleCalendarPlugin from '../plugin';
import type EventStyleSettingsModal from './EventStyleSettingsModal';
import ColorSwatchesModal from '../modals/ColorSwatchesModal';
import DurationPresetsModal from '../modals/DurationPresetsModal';
import CommandVisibilityModal from '../modals/CommandVisibilityModal';

type EventStyleSettingsModalCtor = typeof EventStyleSettingsModal;

export default class DaybleSettingTab extends PluginSettingTab {
    plugin: DaybleCalendarPlugin;
    EventStyleSettingsModal?: EventStyleSettingsModalCtor;
    _activeTab = 'general';

    constructor(app: App, plugin: DaybleCalendarPlugin, EventStyleSettingsModal?: EventStyleSettingsModalCtor) {
        super(app, plugin);
        this.plugin = plugin;
        this.EventStyleSettingsModal = EventStyleSettingsModal;
    }
    display(): void {
        const scrollPos = this.containerEl.scrollTop;
        const { containerEl } = this;
        containerEl.empty();

        // --- TABS ---
        const tabContainer = containerEl.createDiv();
        tabContainer.addClass('act-tabs-container');

        const tabs = [
            { id: 'general', label: 'General' },
            { id: 'appearance', label: 'Appearance' },
            { id: 'event-styles', label: 'Event Styles' },
            { id: 'data', label: 'Data' },
        ];

        tabs.forEach((tab) => {
            const btn = tabContainer.createEl('button', { text: tab.label });
            btn.addClass('act-tab-button');

            if (this._activeTab === tab.id) {
                btn.addClass('mod-cta');
                btn.addClass('act-tab-active');
            }

            btn.onclick = () => {
                this._activeTab = tab.id;
                this.display();
            };
        });

        if (this._activeTab === 'general') {

        new Setting(containerEl)
            .setName('Latest release notes')
            .setDesc('View the most recent plugin release notes.')
            .addButton(b => {
                b.setButtonText('Open changelog')
                    .onClick(() => {
                        new ChangelogModal(this.app, this.plugin).open();
                    });
            });

        new Setting(containerEl)
            .setName('Storage folder')
            .setDesc('Folder to store calendar events. Data is stored in monthly JSON files.')
            .addButton(b => {
                b.setButtonText(this.plugin.settings.entriesFolder?.trim() ? this.plugin.settings.entriesFolder : 'Unset')
                    .onClick(() => {
                        const folders = this.app.vault.getAllLoadedFiles()
                            .filter((f): f is TFolder => f instanceof TFolder)
                            .map(f => f.path)
                            .sort();
                        const suggest = new FolderSuggestModal(this.app, folders, async (folder) => {
                            await this.plugin.onStorageFolderChange(folder || '');
                            b.setButtonText(this.plugin.settings.entriesFolder?.trim() ? this.plugin.settings.entriesFolder : 'Unset');
                        });
                        suggest.setPlaceholder('Select storage folder...');
                        suggest.open();
                    });
            });

        new Setting(containerEl)
            .setName('Week start day')
            .setDesc('First day of the week')
            .addDropdown(d => {
                d.addOption('0', 'Sunday')
                    .addOption('1', 'Monday')
                    .addOption('2', 'Tuesday')
                    .addOption('3', 'Wednesday')
                    .addOption('4', 'Thursday')
                    .addOption('5', 'Friday')
                    .addOption('6', 'Saturday')
                    .setValue(String(this.plugin.settings.weekStartDay))
                    .onChange(async v => {
                        this.plugin.settings.weekStartDay = parseInt(v, 10);
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Time format')
            .setDesc('Display times in 24h or 12h format')
            .addDropdown(d => {
                d.addOption('system', 'System')
                    .addOption('24h', '24-hour')
                    .addOption('12h', '12-hour')
                    .setValue(this.plugin.settings.timeFormat ?? 'system')
                    .onChange(v => {
                        this.plugin.settings.timeFormat = v as "24h" | "12h" | "system" | undefined;
                        void this.plugin.saveSettings().then(async () => {
                            const view = this.plugin.getCalendarView();
                            await view?.render();
                        });
                    });
            });

        new Setting(containerEl)
            .setName('Enable 5 minute intervals')
            .setDesc('Use 5-minute intervals in the day and 3-day views instead of 15-minute intervals.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.enableFiveMinIntervals ?? true)
                    .onChange(async v => {
                        this.plugin.settings.enableFiveMinIntervals = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Replace new tab with calendar')
            .setDesc('Automatically open the dayble calendar instead of the default empty new tab.')
            .addToggle(t => {
                t.setValue(!!this.plugin.settings.replaceHomepageWithSidecards)
                    .onChange(async v => {
                        this.plugin.settings.replaceHomepageWithSidecards = v;
                        await this.plugin.saveSettings();
                    });
            });

        const dateFormatHeading = new Setting(containerEl).setName('Date formats').setHeading();
        dateFormatHeading.descEl.createSpan({ text: 'Customize how dates appear in different views. ' });
        dateFormatHeading.descEl.createEl('a', {
            text: 'Check here for more syntax.',
            href: 'https://momentjs.com/docs/#/displaying/format/'
        });

        // Build dynamic examples using the user's local time
        const now = moment();
        const startOfWeek = now.clone().startOf('week');
        const endOfWeek   = now.clone().endOf('week');

        new Setting(containerEl)
            .setName('Week title')
            .setDesc('Format for the week view title.')
            .addDropdown(d => {
                d.addOption('month_year', now.format('MMMM YYYY'))
                    .addOption('week_number', `Week ${now.week()}`)
                    .addOption('full_range', `${startOfWeek.format('MMMM D')} to ${endOfWeek.format('MMMM D')}`)
                    .addOption('short_range', `${startOfWeek.format('MMM D')} to ${endOfWeek.format('MMM D')}`)
                    .addOption('d_mmmm_rangeto', `${startOfWeek.format('D MMMM')} to ${endOfWeek.format('D MMMM')}`)
                    .addOption('d_mmm_rangeto', `${startOfWeek.format('D MMM')} to ${endOfWeek.format('D MMM')}`)
                    .addOption('full_range_hyphen', `${startOfWeek.format('MMMM D')} - ${endOfWeek.format('MMMM D')}`)
                    .addOption('short_range_hyphen', `${startOfWeek.format('MMM D')} - ${endOfWeek.format('MMM D')}`)
                    .addOption('d_mmmm_range', `${startOfWeek.format('D MMMM')} - ${endOfWeek.format('D MMMM')}`)
                    .addOption('d_mmm_range', `${startOfWeek.format('D MMM')} - ${endOfWeek.format('D MMM')}`)
                    .setValue(this.plugin.settings.weekTitleFormat || 'month_year')
                    .onChange(async v => {
                        this.plugin.settings.weekTitleFormat = v as DaybleSettings['weekTitleFormat'];
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            })
            .addExtraButton(b => {
                b.setIcon('reset')
                    .setTooltip('Reset to default')
                    .onClick(async () => {
                        this.plugin.settings.weekTitleFormat = 'month_year';
                        await this.plugin.saveSettings();
                        this.display();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        const threeDayTitleSetting = new Setting(containerEl)
            .setName('3-day title')
            .setDesc('Format for the 3-day view title.');

        const update3DayTitleDesc = (val: string) => {
            threeDayTitleSetting.descEl.empty();
            threeDayTitleSetting.descEl.createSpan({ text: 'Your current format for 3-day view: ' });

            let label = '';
            const d = moment();
            const d2 = moment().add(2, 'days');
            if (val === 'month_year') label = d.format('MMMM YYYY');
            else if (val === 'full_range') label = `${d.format('MMMM D')} to ${d2.format('MMMM D')}`;
            else if (val === 'short_range') label = `${d.format('MMM D')} to ${d2.format('MMM D')}`;
            else if (val === 'd_mmmm_rangeto') label = `${d.format('D MMMM')} to ${d2.format('D MMMM')}`;
            else if (val === 'd_mmm_rangeto') label = `${d.format('D MMM')} to ${d2.format('D MMM')}`;
            else if (val === 'full_range_hyphen') label = `${d.format('MMMM D')} - ${d2.format('MMMM D')}`;
            else if (val === 'short_range_hyphen') label = `${d.format('MMM D')} - ${d2.format('MMM D')}`;
            else if (val === 'd_mmmm_range') label = `${d.format('D MMMM')} - ${d2.format('D MMMM')}`;
            else if (val === 'd_mmm_range') label = `${d.format('D MMM')} - ${d2.format('D MMM')}`;

            const span = threeDayTitleSetting.descEl.createSpan({ text: label });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };
        update3DayTitleDesc(this.plugin.settings.threeDayTitleFormat || 'full_range');

        threeDayTitleSetting.addDropdown(d => {
            const d1 = moment();
            const d2 = moment().add(2, 'days');
            d.addOption('month_year', d1.format('MMMM YYYY'))
             .addOption('full_range', `${d1.format('MMMM D')} to ${d2.format('MMMM D')}`)
             .addOption('short_range', `${d1.format('MMM D')} to ${d2.format('MMM D')}`)
             .addOption('d_mmmm_rangeto', `${d1.format('D MMMM')} to ${d2.format('D MMMM')}`)
             .addOption('d_mmm_rangeto', `${d1.format('D MMM')} to ${d2.format('D MMM')}`)
             .addOption('full_range_hyphen', `${d1.format('MMMM D')} - ${d2.format('MMMM D')}`)
             .addOption('short_range_hyphen', `${d1.format('MMM D')} - ${d2.format('MMM D')}`)
             .addOption('d_mmmm_range', `${d1.format('D MMMM')} - ${d2.format('D MMMM')}`)
             .addOption('d_mmm_range', `${d1.format('D MMM')} - ${d2.format('D MMM')}`)
             .setValue(this.plugin.settings.threeDayTitleFormat || 'full_range')
             .onChange(async v => {
                 this.plugin.settings.threeDayTitleFormat = v as DaybleSettings['threeDayTitleFormat'];
                 await this.plugin.saveSettings();
                 update3DayTitleDesc(v);
                 const view = this.plugin.getCalendarView();
                 await view?.render();
             });
        })
        .addExtraButton(b => {
            b.setIcon('reset')
                .setTooltip('Reset to default')
                .onClick(async () => {
                    this.plugin.settings.threeDayTitleFormat = 'full_range';
                    await this.plugin.saveSettings();
                    this.display();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
        });

        const threeDayDateSetting = new Setting(containerEl)
            .setName('3-day dates');

        const update3DayDateDesc = (val: string) => {
            threeDayDateSetting.descEl.empty();
            threeDayDateSetting.descEl.createSpan({ text: 'Your current format for 3-day dates: ' });
            const span = threeDayDateSetting.descEl.createSpan({ text: moment().format(val || 'ddd D') });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };
        update3DayDateDesc(this.plugin.settings.threeDayDateFormat || 'ddd D');

        threeDayDateSetting.addText(t => {
                t.setValue(this.plugin.settings.threeDayDateFormat || 'ddd D')
                    .setPlaceholder('Enter date format')
                    .onChange(async v => {
                        this.plugin.settings.threeDayDateFormat = v;
                        await this.plugin.saveSettings();
                        update3DayDateDesc(v);
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            })
            .addExtraButton(b => {
                b.setIcon('reset')
                    .setTooltip('Reset to default')
                    .onClick(async () => {
                        this.plugin.settings.threeDayDateFormat = 'ddd D';
                        await this.plugin.saveSettings();
                        this.display();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        const dayTitleSetting = new Setting(containerEl)
            .setName('Day title');

        const updateDayTitleDesc = (val: string) => {
            dayTitleSetting.descEl.empty();
            dayTitleSetting.descEl.createSpan({ text: 'Your current format for Day View: ' });
            const span = dayTitleSetting.descEl.createSpan({ text: moment().format(val || 'dddd, D MMMM') });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };
        updateDayTitleDesc(this.plugin.settings.dayTitleFormat || 'dddd, D MMMM');

        dayTitleSetting.addText(t => {
                t.setValue(this.plugin.settings.dayTitleFormat || 'dddd, D MMMM')
                    .setPlaceholder('Dddd, d mmmm')
                    .onChange(async v => {
                        this.plugin.settings.dayTitleFormat = v;
                        await this.plugin.saveSettings();
                        updateDayTitleDesc(v);
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            })
            .addExtraButton(b => {
                b.setIcon('reset')
                    .setTooltip('Reset to default')
                    .onClick(async () => {
                        this.plugin.settings.dayTitleFormat = 'dddd, D MMMM';
                        await this.plugin.saveSettings();
                        this.display();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        const agendaTitleSetting = new Setting(containerEl)
            .setName('Agenda title');

        const updateAgendaTitleDesc = (val: string) => {
            agendaTitleSetting.descEl.empty();
            agendaTitleSetting.descEl.createSpan({ text: 'Your current format for Agenda View: ' });
            const span = agendaTitleSetting.descEl.createSpan({ text: moment().format(val || 'MMMM YYYY') });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };
        updateAgendaTitleDesc(this.plugin.settings.agendaTitleFormat || 'MMMM YYYY');

        agendaTitleSetting.addText(t => {
                t.setValue(this.plugin.settings.agendaTitleFormat || 'MMMM YYYY')
                    .setPlaceholder('Mmmm yyyy')
                    .onChange(async v => {
                        this.plugin.settings.agendaTitleFormat = v;
                        await this.plugin.saveSettings();
                        updateAgendaTitleDesc(v);
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            })
            .addExtraButton(b => {
                b.setIcon('reset')
                    .setTooltip('Reset to default')
                    .onClick(async () => {
                        this.plugin.settings.agendaTitleFormat = 'MMMM YYYY';
                        await this.plugin.saveSettings();
                        this.display();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        const agendaDateSetting = new Setting(containerEl)
            .setName('Agenda dates');

        const updateAgendaDateDesc = (val: string) => {
            agendaDateSetting.descEl.empty();
            agendaDateSetting.descEl.createSpan({ text: 'Your current format for Agenda Date: ' });
            const span = agendaDateSetting.descEl.createSpan({ text: moment().format(val || 'dddd, D MMMM') });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };
        updateAgendaDateDesc(this.plugin.settings.agendaDateFormat || 'dddd, D MMMM');

        agendaDateSetting.addText(t => {
                t.setValue(this.plugin.settings.agendaDateFormat || 'dddd, D MMMM')
                    .setPlaceholder('Dddd, d mmmm')
                    .onChange(async v => {
                        this.plugin.settings.agendaDateFormat = v;
                        await this.plugin.saveSettings();
                        updateAgendaDateDesc(v);
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            })
            .addExtraButton(b => {
                b.setIcon('reset')
                    .setTooltip('Reset to default')
                    .onClick(async () => {
                        this.plugin.settings.agendaDateFormat = 'dddd, D MMMM';
                        await this.plugin.saveSettings();
                        this.display();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        // new Setting(containerEl).setName('Day mode').setHeading();

        new Setting(containerEl).setName('Context menu').setHeading();

        new Setting(containerEl)
            .setName('Show copy text option')
            .setDesc('Show copy text in the event context menu to copy title and description')
            .addToggle(t => {
                t.setValue(this.plugin.settings.showCopyTextOption ?? false)
                    .onChange(async v => {
                        this.plugin.settings.showCopyTextOption = v;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName('Only show pinned events in month view')
            .setDesc('Shows only pinned events in month view. All events still appear in day & agenda views')
            .addToggle(t => {
                t.setValue(this.plugin.settings.onlyShowPinnedEventsMonth ?? false)
                    .onChange(async v => {
                        this.plugin.settings.onlyShowPinnedEventsMonth = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Only show pinned events in week view')
            .setDesc('Shows only pinned events in week view. All events still appear in day & agenda views')
            .addToggle(t => {
                t.setValue(this.plugin.settings.onlyShowPinnedEventsWeek ?? false)
                    .onChange(async v => {
                        this.plugin.settings.onlyShowPinnedEventsWeek = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Only show pinned events in agenda view')
            .setDesc('Shows only pinned events in agenda view. All events still appear in day view')
            .addToggle(t => {
                t.setValue(this.plugin.settings.onlyShowPinnedEventsAgenda ?? false)
                    .onChange(async v => {
                        this.plugin.settings.onlyShowPinnedEventsAgenda = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl).setName('Sounds').setHeading();

        const markCompleteSetting = new Setting(containerEl);
        markCompleteSetting.setName('Sound on mark complete');
        markCompleteSetting.addButton(b => {
            const lbl = (() => {
                const v = this.plugin.settings.soundMarkComplete || '';
                if (!v) return 'Select file';
                if (v.startsWith('data:')) return this.plugin.settings.soundMarkCompleteName || 'Custom audio';
                const parts = v.split('/');
                return parts[parts.length - 1] || 'Select file';
            })();
            b.setButtonText(lbl);
            b.buttonEl.setCssProps({
                'max-width': '220px',
                'text-overflow': 'ellipsis',
                'overflow': 'hidden',
                'white-space': 'nowrap',
            });
            b.buttonEl.title = lbl;
            b.onClick(() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = 'audio/*';
                input.onchange = () => {
                    const file = input.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = async () => {
                        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                        this.plugin.settings.soundMarkComplete = dataUrl;
                        this.plugin.settings.soundMarkCompleteName = file.name || '';
                        await this.plugin.saveSettings();
                        this.display();
                    };
                    reader.readAsDataURL(file);
                };
                input.click();
            });
        }).addButton(b => {
            b.setButtonText('Reset').onClick(async () => {
                this.plugin.settings.soundMarkComplete = '';
                this.plugin.settings.soundMarkCompleteName = '';
                await this.plugin.saveSettings();
                this.display();
            });
        });

        const nextEventSetting = new Setting(containerEl);
        nextEventSetting.setName('Day view: sound on switching to next event');
        nextEventSetting.addButton(b => {
            const lbl = (() => {
                const v = this.plugin.settings.soundNextEvent || '';
                if (!v) return 'Select file';
                if (v.startsWith('data:')) return this.plugin.settings.soundNextEventName || 'Custom audio';
                const parts = v.split('/');
                return parts[parts.length - 1] || 'Select file';
            })();
            b.setButtonText(lbl);
            b.buttonEl.setCssProps({
                'max-width': '220px',
                'text-overflow': 'ellipsis',
                'overflow': 'hidden',
                'white-space': 'nowrap',
            });
            b.buttonEl.title = lbl;
            b.onClick(() => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = 'audio/*';
                input.onchange = () => {
                    const file = input.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = async () => {
                        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                        this.plugin.settings.soundNextEvent = dataUrl;
                        this.plugin.settings.soundNextEventName = file.name || '';
                        await this.plugin.saveSettings();
                        this.display();
                    };
                    reader.readAsDataURL(file);
                };
                input.click();
            });
        }).addButton(b => {
            b.setButtonText('Reset').onClick(async () => {
                this.plugin.settings.soundNextEvent = '';
                this.plugin.settings.soundNextEventName = '';
                await this.plugin.saveSettings();
                this.display();
            });
        });

        new Setting(containerEl).setName('Interface').setHeading();

        new Setting(containerEl)
            .setName('Holder placement')
            .setDesc('Place the holder toggle (left, right, or hidden)')
            .addDropdown(d => {
                d.addOption('left', 'Left')
                 .addOption('right', 'Right')
                 .addOption('hidden', 'Hidden')
                 .setValue(this.plugin.settings.holderPlacement ?? 'left')
                 .onChange(v => {
                    this.plugin.settings.holderPlacement = v as "left" | "right" | "hidden" | undefined;
                    void this.plugin.saveSettings().then(() => {
                        const view = this.plugin.getCalendarView();
                        if (view) {
                            view.containerEl.empty();
                            void view.onOpen();
                        }
                    });
                 });
            });

        new Setting(containerEl)
            .setName('Show current time line')
            .setDesc('Show a current time indicator in day and 3-day view.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.showCurrentTimeLine ?? true)
                    .onChange(async v => {
                        this.plugin.settings.showCurrentTimeLine = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Scroll to current time in day view')
            .setDesc('Automatically scroll to the current time when opening day or 3-day view.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.scrollToCurrentTime ?? true)
                    .onChange(async v => {
                        this.plugin.settings.scrollToCurrentTime = v;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName('Day split view')
            .setDesc('Split the day view into morning and afternoon columns on desktop.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.todayModalSplitView ?? true)
                    .onChange(async v => {
                        this.plugin.settings.todayModalSplitView = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Quick add for new events')
            .setDesc('When clicking a day to create an event, open the quick add modal instead of the full editor. The add event commands and buttons still open the full editor.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.quickAddForNewEvents ?? false)
                    .onChange(async v => {
                        this.plugin.settings.quickAddForNewEvents = v;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName('Duration presets')
            .setDesc('Customize the duration options shown in the event duration dropdown.')
            .addButton(b => {
                b.setButtonText('Edit presets')
                    .onClick(() => {
                        new DurationPresetsModal(this.app, this.plugin).open();
                    });
            });

        new Setting(containerEl)
            .setName('Prefill current time on today click')
            .setDesc('When clicking today\'s cell to add a new event, prefill the start time with the current time.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.prefillStartTimeOnTodayClick ?? false)
                    .onChange(async v => {
                        this.plugin.settings.prefillStartTimeOnTodayClick = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        if (view) await view.render();
                    });
            });

        new Setting(containerEl)
            .setName('Open daily note on date click')
            .setDesc('Clicking a date number in month or week view opens that day\'s daily note in a new tab.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.openDailyNoteOnDateClick ?? true)
                    .onChange(async v => {
                        this.plugin.settings.openDailyNoteOnDateClick = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Disable touch support')
            .setDesc('Disable touch interactions (drag, long-press, selection) on mobile. Use only mouse/tap events.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.disableTouchSupport ?? false)
                    .onChange(async v => {
                        this.plugin.settings.disableTouchSupport = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        if (view) {
                            await view.loadAllEntries();
                            await view.render();
                        }
                    });
            });

        // --- Mobile two-column layout (only ever active when .is-mobile is present) ---
        let mobileDayFormatSetting: Setting | undefined;
        const updateMobileFormatPreview = (val?: string) => {
            if (mobileDayFormatSetting === undefined) return;
            const fmt = val ?? this.plugin.settings.mobileDayDateFormat ?? 'ddd D';
            mobileDayFormatSetting.descEl.empty();
            mobileDayFormatSetting.descEl.createSpan({ text: 'Moment.js format for day numbers in the mobile two-column grid. Your current format: ' });
            const span = mobileDayFormatSetting.descEl.createSpan({ text: fmt ? moment().format(fmt) : '' });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };

        new Setting(containerEl)
            .setName('Two-column grid on mobile')
            .setDesc('Forces the month/week grid into 2 columns instead of 7 on mobile (.is-mobile) or very narrow screens (700px and below). The SUN/MON header row is hidden and the weekday moves onto each date (e.g. "SUN 1").')
            .addToggle(t => {
                t.setValue(this.plugin.settings.mobileTwoColumnGrid ?? false)
                    .onChange(async v => {
                        this.plugin.settings.mobileTwoColumnGrid = v;
                        await this.plugin.saveSettings();
                        mobileDayFormatSetting?.settingEl.toggle(v);
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        mobileDayFormatSetting = new Setting(containerEl)
            .setName('Mobile day number format');
        updateMobileFormatPreview();
        mobileDayFormatSetting
            .addText(t => {
                t.setValue(this.plugin.settings.mobileDayDateFormat || 'ddd D')
                    .setPlaceholder('Enter date format')
                    .onChange(async v => {
                        this.plugin.settings.mobileDayDateFormat = v;
                        await this.plugin.saveSettings();
                        updateMobileFormatPreview(v);
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            })
            .addExtraButton(b => {
                b.setIcon('reset')
                    .setTooltip('Reset to default')
                    .onClick(async () => {
                        this.plugin.settings.mobileDayDateFormat = 'ddd D';
                        await this.plugin.saveSettings();
                        updateMobileFormatPreview('ddd D');
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });
        if (!this.plugin.settings.mobileTwoColumnGrid) {
            mobileDayFormatSetting.settingEl.hide();
        }

        new Setting(containerEl)
            .setName('Enable weekly notes')
            .setDesc('Show a notes section below the calendar in weekly view')
            .addToggle(t => {
                t.setValue(this.plugin.settings.weeklyNotesEnabled ?? true)
                    .onChange(v => {
                        this.plugin.settings.weeklyNotesEnabled = v;
                        void this.plugin.saveSettings().then(async () => {
                            const view = this.plugin.getCalendarView();
                            await view?.render();
                        });
                    });
            });

        new Setting(containerEl)
            .setName('Copy calendar as Markdown')
            .setDesc('Enable a header button to copy the current calendar view as a Markdown table.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.showCopyCalendarIcon ?? false)
                    .onChange(async value => {
                        this.plugin.settings.showCopyCalendarIcon = value;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        if (view && view.updateCopyCalendarButtonVisibility) {
                            view.updateCopyCalendarButtonVisibility();
                        }
                    });
            });

        new Setting(containerEl)
            .setName('Save view as image')
            .setDesc('Enable a header button to save the current calendar view as an image.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.showSaveImageIcon ?? false)
                    .onChange(async value => {
                        this.plugin.settings.showSaveImageIcon = value;
                        await this.plugin.saveSettings();

                        if (value) {
                            imageFolderSetting.settingEl.show();
                        } else {
                            imageFolderSetting.settingEl.hide();
                        }

                        const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
                        for (const leaf of leaves) {
                            const view = leaf.view as { updateCopyCalendarButtonVisibility?: () => void };
                            if (view.updateCopyCalendarButtonVisibility) {
                                view.updateCopyCalendarButtonVisibility();
                            }
                        }
                    });
            });

        const imageFolderSetting = new Setting(containerEl)
            .setName('Save image folder')
            .setDesc('The folder where the calendar image will be saved.')
            .addButton(b => {
                b.setButtonText(this.plugin.settings.saveImageFolder?.trim() ? this.plugin.settings.saveImageFolder : 'Root')
                    .onClick(() => {
                        const folders = this.app.vault.getAllLoadedFiles()
                            .filter((f): f is TFolder => f instanceof TFolder)
                            .map(f => f.path)
                            .sort();
                        if (!folders.includes('')) folders.unshift('');
                        new FolderSuggestModal(this.app, folders, async (folder) => {
                            this.plugin.settings.saveImageFolder = folder;
                            await this.plugin.saveSettings();
                            b.setButtonText(folder?.trim() ? folder : 'Root');
                        }).open();
                    });
            });

        // Initial visibility
        if (!this.plugin.settings.showSaveImageIcon) {
            imageFolderSetting.settingEl.hide();
        }

        // ---- Edit commands modal ----
        new Setting(containerEl)
            .setName('Display commands')
            .setDesc('Choose which plugin commands are visible in the command palette.')
            .addButton(b => {
                b.setButtonText('Edit commands')
                    .onClick(() => {
                        try {
                            new CommandVisibilityModal(this.app, this.plugin).open();
                        } catch (_) {}
                    });
            });

        } // end general tab

        if (this._activeTab === 'appearance') {

        new Setting(containerEl).setName('Event appearance').setHeading();

        const previewContainer = containerEl.createDiv({ cls: 'dayble-event-preview-container' });
        previewContainer.setCssStyles({
            margin: '10px 0',
            padding: '10px',
            borderRadius: 'var(--setting-items-radius)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: 'var(--background-primary-alt)'
        });

        const eventBox = previewContainer.createDiv({ cls: 'dayble-event-item' });
        eventBox.setCssStyles({
            padding: '4px 8px',
            display: 'flex',
            alignItems: 'center',
            flexShrink: '0'
        });

        const eventIcon = eventBox.createDiv({ cls: 'dayble-event-icon' });
        setIcon(eventIcon, 'clock');

        const eventTextContainer = eventBox.createDiv({ cls: 'dayble-event-text-container' });
        eventTextContainer.setCssStyles({
            display: 'flex',
            flexDirection: 'column',
            flexGrow: '1',
            minWidth: '0'
        });

        const eventTitle = eventTextContainer.createDiv({ text: 'Customize me :D', cls: 'dayble-event-title' });
        eventTitle.setCssStyles({ fontSize: `${this.plugin.settings.eventTitleFontSize ?? 0.9}em`, fontWeight: '600' });

        const eventDesc = eventTextContainer.createDiv({ text: 'I\'m the event description!', cls: 'dayble-event-desc' });
        eventDesc.setCssStyles({ fontSize: `${this.plugin.settings.eventDescFontSize ?? 0.85}em`, opacity: '0.8' });

        const updateEventPreview = () => {
            const settings = this.plugin.settings;
            const defaultColorName = settings.defaultEventColorName;
            const swatches = [
                ...(settings.swatches || []),
                ...(settings.userCustomSwatches || []).map((s: { name: string, color: string, textColor?: string }, idx: number) => ({ ...s, name: s.name || `custom-${idx}` }))
            ];

            const selectedSwatch = swatches.find((s: { name: string }) => s.name === defaultColorName);

            const opacity = settings.eventBgOpacity ?? 1;
            const borderOpacity = settings.eventBorderOpacity ?? 1;
            const borderWidth = settings.eventBorderWidth ?? 2;
            const borderRadius = settings.eventBorderRadius ?? 6;
            const titleAlign = settings.eventTitleAlign ?? 'left';
            const descAlign = settings.eventDescAlign ?? 'left';
            const verticalPadding = settings.eventVerticalPadding ?? 8;
            const horizontalPadding = settings.eventHorizontalPadding ?? 12;
            const iconGap = settings.eventIconGap ?? 6;

            let finalDescAlign = descAlign;
            if (titleAlign === 'center-left' && descAlign === 'center-left') {
                finalDescAlign = titleAlign;
            }

            // The preview mirrors what real events do (see createEventItem): a coloured
            // event gets the background opacity on its fill and the text colour carrying
            // the border opacity; an uncolored one keeps the theme background/border.
            // The element itself is never dimmed — putting opacity on the whole box
            // swallows border opacity changes and mutes the text.
            if (selectedSwatch) {
                const bg = (selectedSwatch as { color: string }).color;
                const text = (selectedSwatch as { textColor?: string }).textColor || '#ffffff';
                eventBox.setCssStyles({
                    backgroundColor: `rgba(from ${bg} r g b / ${opacity})`,
                    color: text,
                    border: `${borderWidth}px solid rgba(from ${text} r g b / ${borderOpacity})`,
                    opacity: '1'
                });
            } else {
                eventBox.setCssStyles({
                    backgroundColor: 'var(--background-primary)',
                    color: 'var(--text-normal)',
                    border: `${borderWidth}px solid var(--background-modifier-border)`,
                    opacity: '1'
                });
            }

            eventBox.setCssStyles({
                borderRadius: `${borderRadius}px`,
                paddingTop: `${verticalPadding}px`,
                paddingBottom: `${verticalPadding}px`,
                paddingLeft: `${horizontalPadding}px`,
                paddingRight: `${horizontalPadding}px`
            });
            eventBox.setCssProps({ 'corner-shape': settings.eventShape ?? 'round' });
            // pinned inline so the gap slider always shows in the preview, regardless of CSS
            eventBox.style.setProperty('gap', `${iconGap}px`, 'important');

            eventTitle.setCssStyles({ fontSize: `${settings.eventTitleFontSize ?? 0.9}em`, fontWeight: '600' });
            eventTitle.style.setProperty('text-align', titleAlign === 'center-left' ? 'left' : titleAlign, 'important');

            eventDesc.setCssStyles({ fontSize: `${settings.eventDescFontSize ?? 0.85}em`, opacity: '0.8' });
            eventDesc.style.setProperty('text-align', finalDescAlign === 'center-left' ? 'left' : finalDescAlign, 'important');

            if (titleAlign === 'center' || titleAlign === 'center-left') {
                eventBox.setCssStyles({ justifyContent: 'center' });
            } else if (titleAlign === 'right') {
                eventBox.setCssStyles({ justifyContent: 'flex-end' });
            } else {
                eventBox.setCssStyles({ justifyContent: 'flex-start' });
            }

            const placement = settings.iconPlacement ?? 'left';
            eventIcon.setCssStyles({ display: placement === 'none' ? 'none' : 'block' });

            Array.from(eventBox.classList).forEach(cls => {
                if (cls.startsWith('dayble-icon-placement-')) {
                    eventBox.classList.remove(cls);
                }
            });

            const isSidePlacement = placement.startsWith('left') || placement.startsWith('right');
            // Vertical alignment of the icon against the card, set from JS so it never
            // has to be expressed as a CSS rule
            const sideAlign = placement.endsWith('-top') ? 'flex-start' : placement.endsWith('-bottom') ? 'flex-end' : 'center';

            if (isSidePlacement) {
                eventBox.addClass(`dayble-icon-placement-${placement}`);
                eventBox.setCssStyles({ flexDirection: 'row', alignItems: sideAlign });
                if (placement.startsWith('right')) {
                    eventBox.appendChild(eventIcon);
                } else {
                    eventBox.prepend(eventIcon);
                }
            } else if (placement.startsWith('top') || placement.startsWith('bottom')) {
                eventBox.setCssStyles({ flexDirection: 'column' });

                if (placement.startsWith('top')) {
                    eventBox.addClass('dayble-icon-placement-top');
                    eventBox.prepend(eventIcon);
                } else {
                    eventBox.addClass('dayble-icon-placement-bottom');
                    eventBox.appendChild(eventIcon);
                }

                if (placement.endsWith('-left')) {
                    eventBox.setCssStyles({ alignItems: 'flex-start' });
                } else if (placement.endsWith('-right')) {
                    eventBox.setCssStyles({ alignItems: 'flex-end' });
                } else {
                    eventBox.setCssStyles({ alignItems: 'center' });
                }

                if (titleAlign === 'center' || titleAlign === 'center-left') {
                    eventTextContainer.setCssStyles({ alignItems: 'center' });
                } else if (titleAlign === 'right') {
                    eventTextContainer.setCssStyles({ alignItems: 'flex-end' });
                } else {
                    eventTextContainer.setCssStyles({ alignItems: 'flex-start' });
                }
            } else {
                eventBox.setCssStyles({ flexDirection: 'row', alignItems: 'center' });
                eventBox.prepend(eventIcon);
            }

            if (!placement.startsWith('top')) {
                eventTextContainer.setCssStyles({ alignItems: 'stretch' });
            }

            // Center-left mirrors CalendarView: a line that fits shrinks to its content
            // and is centred by its auto margins, and a line that no longer fits is
            // capped by max-width and reads as left-aligned — no measuring, no observer.
            //
            // A side icon eats into the row, so the icon's footprint is mirrored onto
            // the opposite side to keep that centring region symmetric about the card's
            // centre, and the lines reach back across the reserve so long text keeps
            // the full width it would have without the balancing.
            const centerTitle = titleAlign === 'center-left';
            const centerDesc = finalDescAlign === 'center-left';
            const leftIcon = placement.startsWith('left');
            let reserve = '0px';

            const iconWidth = isSidePlacement ? eventIcon.getBoundingClientRect().width : 0;
            if (iconWidth > 0 && (centerTitle || centerDesc)) {
                reserve = `${Math.ceil(iconWidth + iconGap)}px`;
                // border-box so the reserve is carved out of the container's width
                // instead of being added on top of it
                eventTextContainer.style.setProperty('box-sizing', 'border-box');
                eventTextContainer.style.setProperty(leftIcon ? 'padding-right' : 'padding-left', reserve);
            } else {
                eventTextContainer.style.removeProperty('box-sizing');
                eventTextContainer.style.removeProperty('padding-right');
                eventTextContainer.style.removeProperty('padding-left');
            }

            const pinCenterLeft = (el: HTMLElement, on: boolean) => {
                if (on) {
                    el.style.setProperty('width', 'max-content', 'important');
                    el.style.setProperty('max-width', `calc(100% + ${reserve})`, 'important');
                    el.style.setProperty('margin-inline', 'auto', 'important');
                } else {
                    el.style.removeProperty('width');
                    el.style.removeProperty('max-width');
                    el.style.removeProperty('margin-inline');
                }
            };
            pinCenterLeft(eventTitle, centerTitle);
            pinCenterLeft(eventDesc, centerDesc);
        };

        updateEventPreview();

        // Adds a slider setting with a reset-to-default button to its right.
        const addSliderWithReset = (
            name: string,
            desc: string,
            limits: [number, number, number],
            value: number,
            defaultValue: number,
            onChange: (v: number) => void | Promise<void>
        ) => {
            let slider: SliderComponent;
            new Setting(containerEl)
                .setName(name)
                .setDesc(desc)
                .addSlider(s => {
                    slider = s;
                    s.setLimits(limits[0], limits[1], limits[2])
                        .setValue(value)
                        .onChange(onChange)
                        .setDynamicTooltip();
                })
                .addExtraButton(b => {
                    b.setIcon('rotate-ccw')
                        .setTooltip('Reset to default')
                        .onClick(() => {
                            slider.setValue(defaultValue);
                            void onChange(defaultValue);
                        });
                });
        };

        new Setting(containerEl)
            .setName('Default event color')
            .setDesc('Default color for events when no category or user color is set.')
            .addDropdown(d => {
                const swatches = [
                    ...(this.plugin.settings.swatches || []),
                    ...(this.plugin.settings.userCustomSwatches || []).map((s: { name: string, color: string, textColor?: string }, idx: number) => ({ ...s, name: s.name || `custom-${idx}` }))
                ];
                d.addOption('', 'No default color');
                swatches.forEach((s: { name: string }) => { d.addOption(s.name, s.name); });
                d.setValue(this.plugin.settings.defaultEventColorName || '');
                d.onChange(v => {
                    void (async () => {
                        this.plugin.settings.defaultEventColorName = v;
                        await this.plugin.saveSettings();
                        applyColorStyles();
                        updateEventPreview();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    })();
                });

                const applyColorStyles = () => {
                    const currentValue = d.getValue();
                    const selectedSwatch = swatches.find((sw: { name: string }) => sw.name === currentValue);

                    if (selectedSwatch) {
                        (d.selectEl).setCssProps({
                            'background-color': `${(selectedSwatch as { color: string }).color} !important`,
                            'color': `${(selectedSwatch as { textColor?: string }).textColor || chooseTextColor((selectedSwatch as { color: string }).color)} !important`
                        });
                    } else {
                        (d.selectEl).style.removeProperty('background-color');
                        (d.selectEl).style.removeProperty('color');
                    }

                    Array.from(d.selectEl.options).forEach(opt => {
                        if (!opt.value) {
                            opt.setCssProps({
                                'background-color': 'var(--background-primary)',
                                'color': 'var(--text-normal)'
                            });
                            return;
                        }
                        const s = swatches.find((sw: { name: string }) => sw.name === opt.value);
                        if (s) {
                            opt.setCssProps({
                                'background-color': (s as { color: string }).color,
                                'color': (s as { textColor?: string }).textColor || chooseTextColor((s as { color: string }).color)
                            });
                        }
                    });
                };
                applyColorStyles();
                (d.selectEl).classList.add('db-select');
                (d.selectEl).addClass('dayble-default-color-select');
            });

        new Setting(containerEl)
            .setName('Event tooltips')
            .setDesc('Show detailed tooltips when hovering over events.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.tooltipEnabled ?? false)
                    .onChange(async v => {
                        this.plugin.settings.tooltipEnabled = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl).setName('Background & Border').setHeading();

        addSliderWithReset(
            'Event background opacity',
            'Controls transparency of event backgrounds.',
            [0, 1, 0.05],
            this.plugin.settings.eventBgOpacity ?? DEFAULT_SETTINGS.eventBgOpacity,
            DEFAULT_SETTINGS.eventBgOpacity,
            v => {
                this.plugin.settings.eventBgOpacity = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        addSliderWithReset(
            'Event border thickness',
            'Controls event border thickness (0-5px)',
            [0, 5, 0.25],
            this.plugin.settings.eventBorderWidth ?? DEFAULT_SETTINGS.eventBorderWidth,
            DEFAULT_SETTINGS.eventBorderWidth,
            v => {
                this.plugin.settings.eventBorderWidth = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        addSliderWithReset(
            'Event border opacity',
            'Controls border color opacity for colored events (0-1)',
            [0, 1, 0.05],
            this.plugin.settings.eventBorderOpacity ?? DEFAULT_SETTINGS.eventBorderOpacity,
            DEFAULT_SETTINGS.eventBorderOpacity,
            v => {
                this.plugin.settings.eventBorderOpacity = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        new Setting(containerEl).setName('Icon').setHeading();

        new Setting(containerEl)
            .setName('Icon placement')
            .setDesc('Position of event icon')
            .addDropdown(d => {
                d.addOption('left-top', 'Left Top')
                    .addOption('left', 'Left Center')
                    .addOption('left-bottom', 'Left Bottom')
                    .addOption('right-top', 'Right Top')
                    .addOption('right', 'Right Center')
                    .addOption('right-bottom', 'Right Bottom')
                    .addOption('none', 'None')
                    .addOption('top', 'Top center')
                    .addOption('top-left', 'Top left')
                    .addOption('top-right', 'Top right')
                    .addOption('bottom', 'Bottom center')
                    .addOption('bottom-left', 'Bottom left')
                    .addOption('bottom-right', 'Bottom right')
                    .setValue(this.plugin.settings.iconPlacement ?? 'left')
                    .onChange(v => {
                        this.plugin.settings.iconPlacement = v as DaybleSettings['iconPlacement'];
                        void this.plugin.saveSettings().then(async () => {
                            updateEventPreview();
                            const view = this.plugin.getCalendarView();
                            await view?.render();
                        });
                    });
            });

        addSliderWithReset(
            'Icon gap',
            'Controls the space between the event icon and its text (0-24px)',
            [0, 24, 1],
            this.plugin.settings.eventIconGap ?? DEFAULT_SETTINGS.eventIconGap,
            DEFAULT_SETTINGS.eventIconGap,
            v => {
                this.plugin.settings.eventIconGap = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        new Setting(containerEl).setName('Date').setHeading();

        addSliderWithReset(
            'Day number opacity',
            'Controls the opacity of day numbers in the calendar (0-1)',
            [0.1, 1, 0.05],
            this.plugin.settings.dayNumberOpacity ?? DEFAULT_SETTINGS.dayNumberOpacity,
            DEFAULT_SETTINGS.dayNumberOpacity,
            v => {
                this.plugin.settings.dayNumberOpacity = v;
                void this.plugin.saveSettings();
            }
        );

        new Setting(containerEl).setName('Title & Description').setHeading();

        new Setting(containerEl)
            .setName('Event title alignment')
            .setDesc('Alignment of event titles. Center-left centres short text and left-aligns long text.')
            .addDropdown(d => {
                d.addOption('left', 'Left')
                    .addOption('center', 'Center')
                    .addOption('right', 'Right')
                    .addOption('center-left', 'Center-left')
                    .setValue(this.plugin.settings.eventTitleAlign ?? 'left')
                    .onChange(v => {
                        this.plugin.settings.eventTitleAlign = v as DaybleSettings['eventTitleAlign'];
                        void this.plugin.saveSettings().then(async () => {
                            updateEventPreview();
                            const view = this.plugin.getCalendarView();
                            await view?.render();
                        });
                    });
            });
        new Setting(containerEl)
            .setName('Event description alignment')
            .setDesc('Alignment of event descriptions. Center-left centres short text and left-aligns long text.')
            .addDropdown(d => {
                d.addOption('left', 'Left')
                    .addOption('center', 'Center')
                    .addOption('right', 'Right')
                    .addOption('center-left', 'Center-left')
                    .setValue(this.plugin.settings.eventDescAlign ?? 'left')
                    .onChange(v => {
                        this.plugin.settings.eventDescAlign = v as DaybleSettings['eventDescAlign'];
                        void this.plugin.saveSettings().then(() => {
                            updateEventPreview();
                            const view = this.plugin.getCalendarView();
                            void view?.render();
                        });
                    });
            });

        addSliderWithReset(
            'Event title font size',
            'Font size of event titles (in em)',
            [0.4, 2, 0.05],
            this.plugin.settings.eventTitleFontSize ?? DEFAULT_SETTINGS.eventTitleFontSize,
            DEFAULT_SETTINGS.eventTitleFontSize,
            v => {
                this.plugin.settings.eventTitleFontSize = v;
                void this.plugin.saveSettings().then(() => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    void view?.render();
                });
            }
        );

        addSliderWithReset(
            'Event description font size',
            'Font size of event descriptions (in em)',
            [0.4, 2, 0.05],
            this.plugin.settings.eventDescFontSize ?? DEFAULT_SETTINGS.eventDescFontSize,
            DEFAULT_SETTINGS.eventDescFontSize,
            v => {
                this.plugin.settings.eventDescFontSize = v;
                void this.plugin.saveSettings().then(() => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    void view?.render();
                });
            }
        );

        new Setting(containerEl).setName('Radius and Shape').setHeading();

        addSliderWithReset(
            'Event border radius',
            'Controls event corner roundness (px)',
            [0, 24, 1],
            this.plugin.settings.eventBorderRadius ?? DEFAULT_SETTINGS.eventBorderRadius,
            DEFAULT_SETTINGS.eventBorderRadius,
            v => {
                this.plugin.settings.eventBorderRadius = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        new Setting(containerEl)
            .setName('Event shape')
            .setDesc('Corner shape of events; radius above sets the depth.')
            .addDropdown(d => {
                d.addOption('square', 'Sharp')
                    .addOption('round', 'Round')
                    .addOption('squircle', 'Squircle')
                    .addOption('scoop', 'Scoop')
                    .addOption('bevel', 'Bevel')
                    .addOption('notch', 'Notch')
                    .setValue(this.plugin.settings.eventShape ?? 'round')
                    .onChange(v => {
                        this.plugin.settings.eventShape = v as DaybleSettings['eventShape'];
                        void this.plugin.saveSettings().then(() => updateEventPreview());
                    });
            });

        addSliderWithReset(
            'Day cell radius',
            'Controls day cell corner roundness (px)',
            [0, 24, 1],
            this.plugin.settings.dayCellRadius ?? DEFAULT_SETTINGS.dayCellRadius,
            DEFAULT_SETTINGS.dayCellRadius,
            v => {
                this.plugin.settings.dayCellRadius = v;
                void this.plugin.saveSettings().then(async () => {
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        new Setting(containerEl)
            .setName('Day cell shape')
            .setDesc('Corner shape of day cells; radius above sets the depth.')
            .addDropdown(d => {
                d.addOption('square', 'Sharp')
                    .addOption('round', 'Round')
                    .addOption('squircle', 'Squircle')
                    .addOption('scoop', 'Scoop')
                    .addOption('bevel', 'Bevel')
                    .addOption('notch', 'Notch')
                    .setValue(this.plugin.settings.dayCellShape ?? 'round')
                    .onChange(v => {
                        this.plugin.settings.dayCellShape = v as DaybleSettings['dayCellShape'];
                        void this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl).setName('Size & Spacing').setHeading();

        addSliderWithReset(
            'Event vertical padding',
            'Controls vertical space inside events (0-12px)',
            [0, 12, 1],
            this.plugin.settings.eventVerticalPadding ?? DEFAULT_SETTINGS.eventVerticalPadding,
            DEFAULT_SETTINGS.eventVerticalPadding,
            v => {
                this.plugin.settings.eventVerticalPadding = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        addSliderWithReset(
            'Event horizontal padding',
            'Controls horizontal space inside events (0-24px)',
            [0, 24, 1],
            this.plugin.settings.eventHorizontalPadding ?? DEFAULT_SETTINGS.eventHorizontalPadding,
            DEFAULT_SETTINGS.eventHorizontalPadding,
            v => {
                this.plugin.settings.eventHorizontalPadding = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        new Setting(containerEl)
            .setName('Max day cell height (px)')
            .setDesc('If set, day cells cap at this height and events scroll vertically')
            .addText(t => {
                t.setPlaceholder('0 (disabled)');
                t.setValue(String(this.plugin.settings.dayCellMaxHeight ?? 0));
                t.onChange(v => {
                    const num = parseInt(v || '0', 10);
                    this.plugin.settings.dayCellMaxHeight = isNaN(num) ? 0 : Math.max(0, num);
                    void this.plugin.saveSettings().then(async () => {
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
                });
                (t.inputEl).type = 'number';
                (t.inputEl).min = '0';
            });

        new Setting(containerEl)
            .setName('Day cell min width (px)')
            .setDesc('If set, day cells will not shrink below this width (useful for horizontal scrolling). 0 to disable.')
            .addText(t => {
                t.setPlaceholder('0 (disabled)');
                t.setValue(String(this.plugin.settings.dayCellMinWidth ?? 0));
                t.onChange(v => {
                    const num = parseInt(v || '0', 10);
                    this.plugin.settings.dayCellMinWidth = isNaN(num) ? 0 : Math.max(0, num);
                    void this.plugin.saveSettings().then(async () => {
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
                });
                (t.inputEl).type = 'number';
                (t.inputEl).min = '0';
            });

        new Setting(containerEl).setName('Completed Events').setHeading();

        new Setting(containerEl)
            .setName('Completed event display')
            .setDesc('How completed events appear. When set to hide, the show/hide completed events command toggles them without changing this setting.')
            .addDropdown(d => {
                d.addOption('none', 'No change')
                    .addOption('strikethrough', 'Strikethrough')
                    .addOption('hide', 'Hide')
                    .addOption('color', 'Change color')
                    .setValue(this.plugin.settings.completeBehavior ?? 'none')
                    .onChange(v => {
                        this.plugin.settings.completeBehavior = v as "none" | "hide" | "strikethrough" | "color" | undefined;
                        this.display(); // Refresh to show/hide color dropdown
                        void this.plugin.saveSettings().then(async () => {
                            const view = this.plugin.getCalendarView();
                            await view?.render();
                        });
                    });
            });

        addSliderWithReset(
            'Completed Events Opacity',
            'Set the opacity for completed events. Set to 1.0 to disable dimming.',
            [0.1, 1, 0.05],
            typeof this.plugin.settings.completeOpacity === 'number' ? this.plugin.settings.completeOpacity : DEFAULT_SETTINGS.completeOpacity,
            DEFAULT_SETTINGS.completeOpacity,
            async v => {
                this.plugin.settings.completeOpacity = v;
                await this.plugin.saveSettings();
                const view = this.plugin.getCalendarView();
                await view?.render();
            }
        );

        if (this.plugin.settings.completeBehavior === 'color') {
            new Setting(containerEl)
                .setName('Change color to')
                .setDesc('Color for completed events')
                .addDropdown(d => {
                    const swatches = [
                        ...(this.plugin.settings.swatches || []),
                        ...(this.plugin.settings.userCustomSwatches || []).map((s: { name: string, color: string, textColor?: string }, idx: number) => ({ ...s, name: s.name || `custom-${idx}` }))
                    ];
                    d.addOption('', 'Default color');
                    swatches.forEach((s: { name: string }) => { d.addOption(s.name, s.name); });
                    d.setValue(this.plugin.settings.completeColor || '');
                    d.onChange(v => {
                        void (async () => {
                            this.plugin.settings.completeColor = v;
                            await this.plugin.saveSettings();
                            applyColorStyles();
                            const view = this.plugin.getCalendarView();
                            await view?.render();
                        })();
                    });

                    const applyColorStyles = () => {
                        const currentValue = d.getValue();
                        const selectedSwatch = swatches.find((sw: { name: string }) => sw.name === currentValue);

                        if (selectedSwatch) {
                            (d.selectEl).setCssProps({
                                'background-color': `${(selectedSwatch as { color: string }).color} !important`,
                                'color': `${(selectedSwatch as { textColor?: string }).textColor || chooseTextColor((selectedSwatch as { color: string }).color)} !important`
                            });
                        } else {
                            (d.selectEl).style.removeProperty('background-color');
                            (d.selectEl).style.removeProperty('color');
                        }

                        Array.from(d.selectEl.options).forEach(opt => {
                            if (!opt.value) return;
                            const s = swatches.find((sw: { name: string }) => sw.name === opt.value);
                            if (s) {
                                opt.setCssProps({
                                    'background-color': (s as { color: string }).color,
                                    'color': (s as { textColor?: string }).textColor || chooseTextColor((s as { color: string }).color)
                                });
                            }
                        });
                    };
                    applyColorStyles();
                    (d.selectEl).classList.add('db-select');
                    (d.selectEl).addClass('dayble-complete-color-select');
                });
        }

        new Setting(containerEl)
            .setName(`Only animate today's events`)
            .setDesc('Stop animation for all events except today')
            .addToggle(t => {
                t.setValue(this.plugin.settings.onlyAnimateToday ?? false)
                    .onChange(v => {
                        this.plugin.settings.onlyAnimateToday = v;
                        void this.plugin.saveSettings().then(async () => {
                            const view = this.plugin.getCalendarView();
                            await view?.render();
                        });
                    });
            });

        new Setting(containerEl).setName('Past Dates').setHeading();

        new Setting(containerEl)
            .setName('Past date behavior')
            .setDesc('Control how past dates appear in the calendar.')
            .addDropdown(d => {
                d.addOption('none', 'No special behavior')
                    .addOption('hide-events', 'Hide events')
                    .addOption('show-image', 'Show an image')
                    .setValue(this.plugin.settings.pastDateBehavior ?? 'none')
                    .onChange(async v => {
                        this.plugin.settings.pastDateBehavior = v as 'none' | 'hide-events' | 'show-image';
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Apply to')
            .setDesc('Which views should past date behavior apply to.')
            .addDropdown(d => {
                d.addOption('months', 'Month view only')
                    .addOption('weeks', 'Week view only')
                    .addOption('both', 'Both month and week views')
                    .setValue(this.plugin.settings.pastDateScope ?? 'both')
                    .onChange(async v => {
                        this.plugin.settings.pastDateScope = v as 'months' | 'weeks' | 'both';
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        addSliderWithReset(
            'Past Events Opacity',
            'Set the opacity for past events and day numbers. Set to 1.0 to disable dimming.',
            [0.1, 1, 0.05],
            typeof this.plugin.settings.dimPastEvents === 'number' ? this.plugin.settings.dimPastEvents : DEFAULT_SETTINGS.dimPastEvents,
            DEFAULT_SETTINGS.dimPastEvents,
            async v => {
                this.plugin.settings.dimPastEvents = v;
                await this.plugin.saveSettings();
                const view = this.plugin.getCalendarView();
                await view?.render();
            }
        );

        } // end appearance tab

        if (this._activeTab === 'event-styles') {

        // Color Swatches - opens modal
        new Setting(containerEl)
            .setName('Color Swatches')
            .setDesc('Add, edit and preview your color swatches.')
            .addButton(b => {
                b.setButtonText('Edit Swatches')
                    .setCta()
                    .onClick(() => {
                        new ColorSwatchesModal(this.app, this.plugin).open();
                    });
            });

        const stylesHeading = new Setting(containerEl).setName('Event styles').setDesc('Manage event styling, triggers, and states in a unified view.').setHeading();
        stylesHeading.settingEl.addClass('dayble-event-styles-heading');
        const stylesWrap = containerEl.createDiv();
        const renderStyles = () => {
            stylesWrap.empty();
            const categories = this.plugin.settings.eventCategories || [];
            const swatches = [
                ...(this.plugin.settings.swatches || []),
                ...(this.plugin.settings.userCustomSwatches || []).map((s: { name: string, color: string, textColor?: string }, idx: number) => ({ ...s, name: s.name || `custom-${idx}` }))
            ];

            categories.forEach((category: EventCategory) => {
                const row = new Setting(stylesWrap);
                row.settingEl.querySelector('.setting-item-name')?.remove();
                row.settingEl.addClass('db-category-row');
                row.settingEl.addClass('dayble-settings-style-row');
                row.settingEl.dataset.id = category.id;
                (row.controlEl).addClass('dayble-flex-gap-8');

                // Drag Handle
                const dragBtn = row.controlEl.createDiv({
                    cls: 'clickable-icon',
                    attr: { 'aria-label': 'Drag to reorder' }
                });
                dragBtn.setCssProps({
                    'cursor': 'grab',
                    'color': 'var(--text-muted)',
                    'flex-shrink': '0',
                    'display': 'flex',
                    'align-items': 'center',
                    'justify-content': 'center',
                    'margin-right': '8px'
                });
                setIcon(dragBtn, 'menu');

                const startCategoryDrag = (startX: number, startY: number) => {
                    const wrap = row.settingEl;
                    const rect = wrap.getBoundingClientRect();
                    const offsetX = startX - rect.left;
                    const offsetY = startY - rect.top;

                    if (navigator.vibrate) navigator.vibrate(50);

                    const ghost = document.body.createDiv({ cls: 'drag-reorder-ghost' });
                    const clone = wrap.cloneNode(true) as HTMLElement;

                    const originalInputs = wrap.querySelectorAll('input, select');
                    const clonedInputs = clone.querySelectorAll('input, select');
                    originalInputs.forEach((el, i) => {
                        if (clonedInputs[i]) {
                            (clonedInputs[i] as HTMLInputElement | HTMLSelectElement).value = (el as HTMLInputElement | HTMLSelectElement).value;
                        }
                    });

                    ghost.appendChild(clone);
                    ghost.setCssProps({
                        'width': `${rect.width}px`,
                        'height': `${rect.height}px`,
                        'left': `${rect.left}px`,
                        'top': `${rect.top}px`,
                        'position': 'fixed',
                        'z-index': '9999',
                        'pointer-events': 'none',
                        'opacity': '0.8',
                        'box-shadow': '0 4px 12px rgba(0, 0, 0, 0.2)',
                        'background-color': 'var(--background-primary)',
                        'border-radius': '4px'
                    });

                    wrap.classList.add('drag-ghost-hidden');
                    ghost.addClass('dayble-drag-ghost');

                    const moveGhost = (currentX: number, currentY: number) => {
                        ghost.setCssProps({
                            'left': `${currentX - offsetX}px`,
                            'top': `${currentY - offsetY}px`
                        });

                        const target = document.elementFromPoint(currentX, currentY);
                        const targetRow = target ? target.closest('.dayble-settings-style-row') : null;

                        if (targetRow && targetRow !== wrap && targetRow.parentNode === stylesWrap) {
                            const targetRect = targetRow.getBoundingClientRect();
                            const isAfter = (currentY - targetRect.top) > (targetRect.height / 2);
                            if (isAfter) {
                                if (targetRow.nextSibling !== wrap) targetRow.parentNode?.insertBefore(wrap, targetRow.nextSibling);
                            } else {
                                if (targetRow !== wrap) targetRow.parentNode?.insertBefore(wrap, targetRow);
                            }
                        }
                    };

                    const endDrag = async () => {
                        document.removeEventListener('mousemove', onMouseMove);
                        document.removeEventListener('mouseup', onMouseUp);
                        ghost.remove();
                        wrap.classList.remove('drag-ghost-hidden');

                        const updatedCategories: EventCategory[] = [];
                        stylesWrap.querySelectorAll('.dayble-settings-style-row').forEach((el) => {
                            const catId = (el as HTMLElement).dataset.id;
                            const cat = this.plugin.settings.eventCategories?.find((c: EventCategory) => c.id === catId);
                            if (cat) updatedCategories.push(cat);
                        });

                        if (updatedCategories.length > 0) {
                            this.plugin.settings.eventCategories = updatedCategories;
                            this.plugin.reorderTriggersGlobally();
                            await this.plugin.saveSettings();
                            renderStyles();
                            const view = this.plugin.getCalendarView();
                            if (view) await view.render();
                        }
                    };

                    const onMouseMove = (moveEvent: MouseEvent) => { moveEvent.preventDefault(); moveGhost(moveEvent.clientX, moveEvent.clientY); };
                    const onMouseUp = () => { void endDrag(); };

                    document.addEventListener('mousemove', onMouseMove);
                    document.addEventListener('mouseup', onMouseUp);

                    return { moveGhost, endDrag };
                };

                let catDragState: ReturnType<typeof startCategoryDrag> | null = null;

                dragBtn.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    startCategoryDrag(e.clientX, e.clientY);
                });

                if (!this.plugin.settings.disableTouchSupport) {
                    addTouchDragListeners(
                        dragBtn,
                        (cx, cy, e) => { e.preventDefault(); e.stopPropagation(); catDragState = startCategoryDrag(cx, cy); },
                        (cx, cy, e) => { e.preventDefault(); catDragState?.moveGhost(cx, cy); },
                        (e) => { e.preventDefault(); void catDragState?.endDrag(); catDragState = null; }
                    );
                }

                // Clickable icon to set icon
                row.addExtraButton(btn => {
                    btn.setIcon(category.icon || 'plus').setTooltip('Change icon').onClick(() => {
                        const picker = new IconPickerModal(this.app, (icon) => {
                            void (async () => {
                                category.icon = icon;
                                await this.plugin.saveSettings();
                                renderStyles();
                            })();
                        }, () => {
                            void (async () => {
                                category.icon = undefined;
                                await this.plugin.saveSettings();
                                renderStyles();
                            })();
                        });
                        void picker.open();
                    });
                });

                // Event category name
                row.addText(t => {
                    t.setValue(category.name).onChange(v => {
                        void (async () => {
                            category.name = v;
                            await this.plugin.saveSettings();
                        })();
                    });
                    (t.inputEl).classList.add('db-input', 'db-category-name');
                });

                // Color list dropdown
                row.addDropdown(d => {
                    d.addOption('', 'No color');
                    swatches.forEach((s: { name: string }) => { d.addOption(s.name, s.name); });

                    d.setValue(category.colorName || '');

                    d.onChange(v => {
                        void (async () => {
                            category.colorName = v || undefined;
                            const s = swatches.find((sw: { name: string }) => sw.name === v);
                            if (s) {
                                category.bgColor = (s as { color: string }).color;
                                category.textColor = (s as { textColor?: string }).textColor || chooseTextColor((s as { color: string }).color);
                            } else {
                                category.bgColor = '#8392a4';
                                category.textColor = '#ffffff';
                            }
                            await this.plugin.saveSettings();
                            applyColorStyles();

                            const view = this.plugin.getCalendarView();
                            if (view) await view.render();
                        })();
                    });

                    const applyColorStyles = () => {
                        const val = d.getValue();
                        const s = swatches.find((sw: { name: string }) => sw.name === val);
                        if (s) {
                            (d.selectEl).setCssProps({
                                'background-color': (s as { color: string }).color,
                                'color': (s as { textColor?: string }).textColor || chooseTextColor((s as { color: string }).color)
                            });
                        } else {
                            (d.selectEl).setCssProps({ 'background-color': '', 'color': '' });
                        }

                        Array.from(d.selectEl.options).forEach(opt => {
                            if (!opt.value) {
                                opt.setCssProps({ 'background-color': 'var(--background-primary)', 'color': 'var(--text-normal)' });
                                return;
                            }
                            const swatch = swatches.find((sw: { name: string }) => sw.name === opt.value);
                            if (swatch) {
                                opt.setCssProps({
                                    'background-color': (swatch as { color: string }).color,
                                    'color': (swatch as { textColor?: string }).textColor || chooseTextColor((swatch as { color: string }).color)
                                });
                            }
                        });
                    };
                    applyColorStyles();
                    (d.selectEl).classList.add('db-select');
                });

                // Copy icon
                row.addExtraButton(btn => {
                    btn.setIcon('copy').setTooltip('Duplicate style').onClick(async () => {
                        const items2 = (this.plugin.settings.eventCategories || []).slice();
                        const copy = { ...category, id: randomId(), name: category.name + ' (copy)' };
                        items2.splice(items2.indexOf(category) + 1, 0, copy);
                        this.plugin.settings.eventCategories = items2;
                        await this.plugin.saveSettings();
                        renderStyles();
                    });
                });

                // Settings icon
                row.addExtraButton(btn => {
                    btn.setIcon('settings').setTooltip('Open style settings').onClick(() => {
                        if (this.EventStyleSettingsModal) {
                            new this.EventStyleSettingsModal(this.app, this.plugin, category, () => {
                                renderStyles();
                                this.display();
                            }).open();
                        }
                    });
                });
            });

            const addStyleBtn = new Setting(stylesWrap);
            addStyleBtn.settingEl.addClass('dayble-transparent-setting');
            addStyleBtn.addButton(b => {
                b.setButtonText('+ add style');
                (b.buttonEl).addClass('mod-cta');
                b.onClick(async () => {
                    const category: EventCategory = {
                        id: randomId(),
                        name: 'New style',
                        bgColor: '#8392a4',
                        textColor: '#ffffff',
                        effect: '',
                        animation: '',
                        animation2: '',
                        icon: undefined
                    };
                    this.plugin.settings.eventCategories.push(category);
                    await this.plugin.saveSettings();
                    renderStyles();
                });
            });
        };
        renderStyles();

        } // end event styles tab

        if (this._activeTab === 'data') {

        new Setting(containerEl).setName('Data management').setHeading();
        new Setting(containerEl)
            .setName('Export data')
            .setDesc('Export all settings and calendar events to a JSON file.')
            .addButton(b => {
                b.setButtonText('Export data')
                 .onClick(async () => {
                    try {
                        const vaultName = (this.app.vault as Vault & { getName: () => string }).getName?.()
                            || (this.app.vault.adapter as DataAdapter & { basePath?: string }).basePath?.split(/[\\/]/).filter(Boolean).pop()
                            || 'Vault';
                        const exportObj: {
                            vaultName: string;
                            exportedAt: string;
                            settings: DaybleSettings;
                            months: Array<{ file: string; data: unknown }>;
                        } = {
                            vaultName,
                            exportedAt: new Date().toISOString(),
                            settings: this.plugin.settings,
                            months: []
                        };
                        const folder = this.plugin.settings.entriesFolder?.trim() || 'DaybleCalendar';
                        let files: string[] = [];
                        try {
                            const listing = await this.app.vault.adapter.list(folder);
                            files = (listing.files || []).filter((f: string) => f.toLowerCase().endsWith('.json'));
                        } catch {
                            files = [];
                        }
                        for (const f of files) {
                            try {
                                const txt = await this.app.vault.adapter.read(f);
                                const data = JSON.parse(txt);
                                exportObj.months.push({ file: f, data });
                            } catch { /* ignore */ }
                        }

                        const fileName = `DaybleExport_${vaultName}_${Date.now()}.json`;
                        const jsonStr = JSON.stringify(exportObj, null, 2);

                        const link = document.createElement('a');
                        const blob = new Blob([jsonStr], { type: 'application/json' });
                        link.href = URL.createObjectURL(blob);
                        link.download = fileName;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                        URL.revokeObjectURL(link.href);

                        new Notice(`Export ready: ${fileName}`);
                    } catch {
                        new Notice('Export failed');
                    }
                 });
            });
        new Setting(containerEl)
            .setName('Import data')
            .setDesc('Import settings and calendar events from a previously exported JSON file.')
            .addButton(b => {
                b.setButtonText('Import data')
                 .onClick(() => {
                    console.log('[Dayble] Import button clicked');
                    setTimeout(() => {
                        const input = document.createElement('input');
                        input.type = 'file';
                        input.accept = '.json';
                        document.body.appendChild(input);
                        input.click();
                        input.addEventListener('change', () => {
                            const file = input.files?.[0];
                            document.body.removeChild(input);
                            if (!file) {
                                console.log('[Dayble] Import: no file selected');
                                return;
                            }
                            console.log('[Dayble] Import: file selected:', file.name);
                            (async () => {
                                try {
                                    const text = await file.text();
                                    const obj = JSON.parse(text);
                                    if (obj?.settings) {
                                        this.plugin.settings = Object.assign({}, DEFAULT_SETTINGS, obj.settings);
                                        await this.plugin.saveSettings();
                                    }
                                    if (Array.isArray(obj?.months)) {
                                        const folder = this.plugin.settings.entriesFolder || 'DaybleCalendar';
                                        try { await this.app.vault.adapter.stat(folder); } catch { try { await this.app.vault.createFolder(folder); } catch { /* */ } }
                                        for (const m of obj.months) {
                                            const path = typeof m.file === 'string' ? m.file : `${folder}/Imported_${Date.now()}.json`;
                                            await this.app.vault.adapter.write(path, JSON.stringify(m.data ?? {}, null, 2));
                                        }
                                    }
                                    const view = this.plugin.getCalendarView();
                                    if (view) { await view.loadAllEntries(); await view.render(); }
                                    new Notice('Import completed');
                                    const pluginManager = (this.plugin.app as App & { plugins: { disablePlugin: (id: string) => Promise<void>; enablePlugin: (id: string) => Promise<void>; } }).plugins;
                                    if (pluginManager) {
                                        await pluginManager.disablePlugin(this.plugin.manifest.id);
                                        await pluginManager.enablePlugin(this.plugin.manifest.id);
                                    }
                                } catch (e) {
                                    console.error('[Dayble] Import failed:', e);
                                    new Notice('Import failed');
                                }
                            })();
                        });
                    }, 0);
                 });
             });

        new Setting(containerEl)
            .setName('Reset all plugin settings')
            .setDesc('Reset all Dayble Calendar settings back to their default values. Events are not affected.')
            .addButton(b => {
                b.setButtonText('Reset settings')
                    .setWarning()
                    .onClick(() => {
                        const modal = new ConfirmModal(this.app, 'Reset all plugin settings to defaults?', async () => {
                            this.plugin.settings = Object.assign({}, DEFAULT_SETTINGS);
                            await this.plugin.saveSettings();
                            new Notice('All settings have been reset to defaults');
                            const pluginManager = (this.plugin.app as App & { plugins: { disablePlugin: (id: string) => Promise<void>; enablePlugin: (id: string) => Promise<void>; } }).plugins;
                            if (pluginManager) {
                                await pluginManager.disablePlugin(this.plugin.manifest.id);
                                await pluginManager.enablePlugin(this.plugin.manifest.id);
                            }
                        }, { danger: true });
                        void modal.open();
                    });
            });

        new Setting(containerEl)
            .setName('Delete all events')
            .setDesc('Permanently delete all calendar event files from your vault. This cannot be undone.')
            .addButton(b => {
                b.setButtonText('Delete events')
                    .setWarning()
                    .onClick(() => {
                        const folder = this.plugin.settings.entriesFolder?.trim() || 'DaybleCalendar';
                        const modal = new ConfirmModal(
                            this.app,
                            'Delete all event files?',
                            async () => {
                                try {
                                    const listing = await this.app.vault.adapter.list(folder);
                                    let deleted = 0;
                                    for (const f of (listing.files || [])) {
                                        if (f.toLowerCase().endsWith('.json')) {
                                            try { await this.app.vault.adapter.remove(f); deleted++; } catch { /* ignore */ }
                                        }
                                    }
                                    const view = this.plugin.getCalendarView();
                                    if (view) await view.render();
                                    new Notice(`Deleted ${deleted} event file(s) from "${folder}"`);
                                } catch {
                                    new Notice(`Could not access folder "${folder}"`);
                                }
                            },
                            {
                                heading: true,
                                danger: true,
                                description: `This will permanently delete all .json files in "${folder}" inside your vault. This cannot be undone.`
                            }
                        );
                        void modal.open();
                    });
            });

        } // end data tab

        // Restore scroll position
        containerEl.scrollTop = scrollPos;
    }
}
