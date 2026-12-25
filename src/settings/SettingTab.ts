import { App, PluginSettingTab, Setting, SliderComponent, Notice, setIcon, TFolder, Vault, DataAdapter, moment } from 'obsidian';
import type { DaybleSettings, EventCategory } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import { chooseTextColor, randomId, addTouchDragListeners, formatEventTimeRange } from '../utils';
import ChangelogModal from '../modals/ChangelogModal';
import ConfirmModal from '../modals/ConfirmModal';
import FolderSuggestModal from '../modals/FolderSuggestModal';
import IconPickerModal from '../modals/IconPickerModal';
import type DaybleCalendarPlugin from '../plugin';
import type EventStyleSettingsModal from './EventStyleSettingsModal';
import ColorSwatchesModal from '../modals/ColorSwatchesModal';
import DurationPresetsModal from '../modals/DurationPresetsModal';
import CommandVisibilityModal from '../modals/CommandVisibilityModal';
import ViewVisibilityModal from '../modals/ViewVisibilityModal';

type EventStyleSettingsModalCtor = typeof EventStyleSettingsModal;

const ICON_PLACEMENT_OPTIONS: Array<{ value: NonNullable<DaybleSettings['iconPlacement']>; label: string }> = [
    { value: 'left-top', label: 'Left top' },
    { value: 'left', label: 'Left center' },
    { value: 'left-bottom', label: 'Left bottom' },
    { value: 'right-top', label: 'Right top' },
    { value: 'right', label: 'Right center' },
    { value: 'right-bottom', label: 'Right bottom' },
    { value: 'top-left', label: 'Top left' },
    { value: 'top', label: 'Top center' },
    { value: 'top-right', label: 'Top right' },
    { value: 'bottom-left', label: 'Bottom left' },
    { value: 'bottom', label: 'Bottom center' },
    { value: 'bottom-right', label: 'Bottom right' },
    { value: 'hidden', label: 'Hidden' }
];

const ICON_PLACEMENT_OVERRIDE_OPTIONS = [
    { value: 'inherit', label: 'Same as global' },
    ...ICON_PLACEMENT_OPTIONS
];

const ALIGN_OPTIONS = [
    { value: 'left', label: 'Left' },
    { value: 'center', label: 'Center' },
    { value: 'right', label: 'Right' },
    { value: 'center-left', label: 'Center-left' }
];

const ALIGN_OVERRIDE_OPTIONS = [
    { value: 'inherit', label: 'Same as global' },
    ...ALIGN_OPTIONS
];

const SHAPE_OPTIONS = [
    { value: 'square', label: 'Sharp' },
    { value: 'round', label: 'Round' },
    { value: 'squircle', label: 'Squircle' },
    { value: 'scoop', label: 'Scoop' },
    { value: 'bevel', label: 'Bevel' },
    { value: 'notch', label: 'Notch' }
];

const SHAPE_OVERRIDE_OPTIONS = [
    { value: 'inherit', label: 'Same as global' },
    ...SHAPE_OPTIONS
];

type SettingsTabId = 'general' | 'appearance' | 'event-styles' | 'data';

const SETTINGS_TABS: Array<{ id: SettingsTabId; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'event-styles', label: 'Event Styles' },
    { id: 'data', label: 'Data' }
];

const APPEARANCE_SECTION_TITLE_KEYS: Record<string, string> = {
    'Background & border': 'background-border',
    Icon: 'icon',
    Date: 'date',
    'Title & description': 'title-description',
    'Radius and shape': 'radius-shape',
    'Size & spacing': 'size-spacing',
    'Completed events': 'completed-events',
    'Past dates': 'past-dates'
};

const GENERAL_SECTION_TITLE_KEYS: Record<string, string> = {
    Basics: 'basics',
    Views: 'views',
    'Date formats': 'date-formats',
    Mobile: 'mobile',
    'Extra Features': 'extra-features'
};

interface SettingsSearchEntry {
    tab: SettingsTabId;
    tabLabel: string;
    name: string;
    description: string;
    sectionTitle: string | null;
    context: string;
    kind: 'setting' | 'section' | 'heading' | 'category';
    categoryId?: string;
}

export default class DaybleSettingTab extends PluginSettingTab {
    plugin: DaybleCalendarPlugin;
    EventStyleSettingsModal?: EventStyleSettingsModalCtor;
    _activeTab: SettingsTabId = 'general';
    _searchIndex?: SettingsSearchEntry[];
    _stylingOverrideOpen = { styling: false, day: false, week: false, agenda: false, list: false, timeline: false };
    _generalSectionOpen: Record<string, boolean> = {
        basics: true,
        views: false,
        'date-formats': false,
        mobile: false,
        'extra-features': false
    };
    _appearanceSectionOpen: Record<string, boolean> = {
        'background-border': false,
        icon: false,
        date: false,
        'title-description': false,
        'radius-shape': false,
        'size-spacing': false,
        'completed-events': false,
        'past-dates': false
    };

    constructor(app: App, plugin: DaybleCalendarPlugin, EventStyleSettingsModal?: EventStyleSettingsModalCtor) {
        super(app, plugin);
        this.plugin = plugin;
        this.EventStyleSettingsModal = EventStyleSettingsModal;
    }
    private renderSettingsSearch(containerEl: HTMLElement): void {
        const searchWrap = containerEl.createDiv({ cls: 'dayble-settings-search' });
        const searchContainer = searchWrap.createDiv({ cls: 'search-input-container' });
        const input = searchContainer.createEl('input', {
            attr: {
                enterkeyhint: 'search',
                type: 'search',
                spellcheck: 'false',
                placeholder: 'Search plugin settings…',
                'aria-label': 'Search plugin settings',
                autocomplete: 'off'
            }
        });
        const resultsEl = searchWrap.createDiv({
            cls: 'dayble-settings-search-results',
            attr: { role: 'listbox' }
        });

        const hideResults = () => {
            resultsEl.removeClass('is-visible');
            resultsEl.empty();
        };
        const clearButton = searchContainer.createDiv({ cls: 'search-input-clear-button' });
        clearButton.addEventListener('click', () => {
            input.value = '';
            hideResults();
            input.focus();
        });

        const runSearch = () => {
            const query = input.value.trim().toLowerCase();
            if (!query) {
                hideResults();
                return;
            }
            const terms = query.split(/\s+/).filter(Boolean);
            const index = this.buildSearchIndex();
            const matches = index.map(entry => {
                const name = entry.name.toLowerCase();
                const description = entry.description.toLowerCase();
                const context = entry.context.toLowerCase();
                const haystack = `${name} ${description} ${context} ${entry.tabLabel.toLowerCase()}`;
                if (!terms.every(term => haystack.includes(term))) return null;
                let score = 0;
                if (name === query) score += 100;
                else if (name.startsWith(query)) score += 70;
                else if (name.includes(query)) score += 50;
                else if (terms.every(term => name.includes(term))) score += 40;
                if (context.includes(query)) score += 10;
                if (description.includes(query)) score += 5;
                return { entry, score };
            }).filter((match): match is { entry: SettingsSearchEntry; score: number } => match !== null)
                .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
                .slice(0, 20);

            resultsEl.empty();
            if (matches.length === 0) {
                resultsEl.createDiv({ cls: 'dayble-settings-search-empty', text: 'No matching settings.' });
            } else {
                matches.forEach(({ entry }) => {
                    const result = resultsEl.createDiv({
                        cls: 'dayble-settings-search-result',
                        attr: { role: 'option', tabindex: '0' }
                    });
                    result.createSpan({ cls: 'dayble-settings-search-result-name', text: entry.name });
                    result.createSpan({ cls: 'dayble-settings-search-result-context', text: entry.context });
                    const choose = () => {
                        hideResults();
                        input.value = '';
                        this.navigateToSearchEntry(entry);
                    };
                    result.addEventListener('click', choose);
                    result.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            choose();
                        }
                    });
                });
            }
            resultsEl.addClass('is-visible');
        };

        input.addEventListener('input', runSearch);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                input.value = '';
                hideResults();
                input.blur();
            } else if (e.key === 'Enter') {
                const first = resultsEl.querySelector<HTMLElement>('.dayble-settings-search-result');
                if (first) {
                    e.preventDefault();
                    first.click();
                }
            }
        });
    }

    private buildSearchIndex(): SettingsSearchEntry[] {
        if (this._searchIndex) return this._searchIndex;
        const entries: SettingsSearchEntry[] = [];
        const seen = new Set<string>();
        const addEntry = (entry: SettingsSearchEntry) => {
            const key = `${entry.tab}|${entry.kind}|${entry.name}|${entry.sectionTitle ?? ''}|${entry.categoryId ?? ''}`;
            if (seen.has(key)) return;
            seen.add(key);
            entries.push(entry);
        };

        SETTINGS_TABS.forEach(tab => {
            const probe = new DaybleSettingTab(this.app, this.plugin, this.EventStyleSettingsModal);
            probe._activeTab = tab.id;
            probe.display();
            const root = probe.containerEl;

            root.querySelectorAll<HTMLElement>('details').forEach(details => {
                const title = details.querySelector(':scope > summary .dayble-override-title')?.textContent?.trim();
                if (!title) return;
                const description = details.querySelector(':scope > summary .dayble-override-desc')?.textContent?.trim() || '';
                const parentDetails = details.parentElement?.closest<HTMLElement>('details');
                const parentTitle = parentDetails?.querySelector(':scope > summary .dayble-override-title')?.textContent?.trim();
                addEntry({
                    tab: tab.id,
                    tabLabel: tab.label,
                    name: title,
                    description,
                    sectionTitle: title,
                    context: parentTitle ? `${tab.label} · ${parentTitle}` : tab.label,
                    kind: 'section'
                });
            });

            root.querySelectorAll<HTMLElement>('.setting-item.setting-item-heading').forEach(heading => {
                const name = heading.querySelector('.setting-item-name')?.textContent?.trim();
                if (!name) return;
                const details = heading.closest<HTMLElement>('details');
                const sectionTitle = details?.querySelector(':scope > summary .dayble-override-title')?.textContent?.trim() || null;
                addEntry({
                    tab: tab.id,
                    tabLabel: tab.label,
                    name,
                    description: heading.querySelector('.setting-item-description')?.textContent?.trim() || '',
                    sectionTitle,
                    context: sectionTitle ? `${tab.label} · ${sectionTitle}` : tab.label,
                    kind: 'heading'
                });
            });

            root.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)').forEach(row => {
                const name = row.querySelector('.setting-item-name')?.textContent?.trim();
                if (!name) return;
                const details = row.closest<HTMLElement>('details');
                const sectionTitle = details?.querySelector(':scope > summary .dayble-override-title')?.textContent?.trim() || null;
                let headingContext: string | null = null;
                if (!sectionTitle) {
                    let prev = row.previousElementSibling;
                    while (prev) {
                        if (prev.classList.contains('setting-item-heading')) {
                            headingContext = prev.querySelector('.setting-item-name')?.textContent?.trim() || null;
                            break;
                        }
                        prev = prev.previousElementSibling;
                    }
                }
                addEntry({
                    tab: tab.id,
                    tabLabel: tab.label,
                    name,
                    description: row.querySelector('.setting-item-description')?.textContent?.trim() || '',
                    sectionTitle,
                    context: sectionTitle
                        ? `${tab.label} · ${sectionTitle}`
                        : headingContext ? `${tab.label} · ${headingContext}` : tab.label,
                    kind: 'setting'
                });
            });
        });

        (this.plugin.settings.eventCategories || []).forEach(category => {
            const name = (category.name || 'Untitled style').trim();
            addEntry({
                tab: 'event-styles',
                tabLabel: 'Event Styles',
                name,
                description: 'Event style',
                sectionTitle: null,
                context: 'Event Styles',
                kind: 'category',
                categoryId: category.id
            });
        });

        this._searchIndex = entries;
        return entries;
    }

    private openSectionsForSearchEntry(entry: SettingsSearchEntry): void {
        const section = entry.sectionTitle || entry.name;
        if (section === 'Styling overrides' || section === 'Day styling' || section === 'Week styling' || section === 'Agenda styling' || section === 'List styling' || section === 'Timeline styling') {
            this._stylingOverrideOpen.styling = true;
            if (section === 'Day styling') this._stylingOverrideOpen.day = true;
            if (section === 'Week styling') this._stylingOverrideOpen.week = true;
            if (section === 'Agenda styling') this._stylingOverrideOpen.agenda = true;
            if (section === 'List styling') this._stylingOverrideOpen.list = true;
            if (section === 'Timeline styling') this._stylingOverrideOpen.timeline = true;
            return;
        }
        const generalKey = GENERAL_SECTION_TITLE_KEYS[section];
        if (generalKey) {
            this._generalSectionOpen[generalKey] = true;
            return;
        }
        const appearanceKey = APPEARANCE_SECTION_TITLE_KEYS[section];
        if (appearanceKey) {
            this._appearanceSectionOpen[appearanceKey] = true;
        }
    }

    private findSearchTarget(entry: SettingsSearchEntry): HTMLElement | null {
        if (entry.kind === 'category' && entry.categoryId) {
            return Array.from(this.containerEl.querySelectorAll<HTMLElement>('.dayble-settings-style-row'))
                .find(row => row.dataset.id === entry.categoryId) ?? null;
        }
        if (entry.kind === 'section') {
            const title = Array.from(this.containerEl.querySelectorAll<HTMLElement>('.dayble-override-title'))
                .find(el => el.textContent?.trim() === entry.name);
            return title?.closest<HTMLElement>('summary') ?? null;
        }
        if (entry.kind === 'heading') {
            const matches = Array.from(this.containerEl.querySelectorAll<HTMLElement>('.setting-item.setting-item-heading .setting-item-name'))
                .filter(el => el.textContent?.trim() === entry.name);
            const name = entry.sectionTitle
                ? matches.find(el => el.closest('details')?.querySelector(':scope > summary .dayble-override-title')?.textContent?.trim() === entry.sectionTitle)
                : matches[0];
            return name?.closest<HTMLElement>('.setting-item') ?? null;
        }
        const rows = Array.from(this.containerEl.querySelectorAll<HTMLElement>('.setting-item:not(.setting-item-heading)'));
        return rows.find(row => {
            if (row.querySelector('.setting-item-name')?.textContent?.trim() !== entry.name) return false;
            if (!entry.sectionTitle) return true;
            const sectionTitle = row.closest('details')?.querySelector(':scope > summary .dayble-override-title')?.textContent?.trim() || null;
            return sectionTitle === entry.sectionTitle;
        }) ?? null;
    }

    private navigateToSearchEntry(entry: SettingsSearchEntry): void {
        this._activeTab = entry.tab;
        this.openSectionsForSearchEntry(entry);
        this.display();
        const win = this.containerEl.ownerDocument.defaultView ?? window;
        win.requestAnimationFrame(() => {
            const target = this.findSearchTarget(entry);
            if (!target) return;
            target.scrollIntoView({ block: 'center', behavior: 'smooth' });
            target.classList.add('dayble-settings-search-target');
            win.setTimeout(() => {
                target.classList.remove('dayble-settings-search-target');
            }, 1600);
        });
    }

    display(): void {
        const scrollPos = this.containerEl.scrollTop;
        const { containerEl } = this;
        containerEl.empty();
        containerEl.addClass('dayble-settings-content');
        this._searchIndex = undefined;

        // --- TABS ---
        const tabContainer = containerEl.createDiv();
        tabContainer.addClass('act-tabs-container');

        const tabs = SETTINGS_TABS;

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

        this.renderSettingsSearch(containerEl);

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
            .setDesc('Folder for monthly event files.')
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

        const weekendSetting = new Setting(containerEl)
            .setName('Weekend days')
            .setDesc('Days of the week shown as weekends.');
        const weekendWrap = weekendSetting.controlEl.createDiv({
            cls: 'dayble-weekend-days',
            attr: { role: 'group', 'aria-label': 'Weekend days' }
        });
        const weekendLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const selectedWeekends = new Set(
            (this.plugin.settings.weekendDays ?? DEFAULT_SETTINGS.weekendDays ?? [0, 6])
                .filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
        );
        weekendLabels.forEach((label, day) => {
            const btn = weekendWrap.createEl('button', {
                cls: 'dayble-weekend-day-btn',
                text: label,
                attr: {
                    type: 'button',
                    'aria-pressed': String(selectedWeekends.has(day)),
                    'aria-label': `${label} as weekend`
                }
            });
            if (selectedWeekends.has(day)) btn.addClass('is-active');
            btn.onclick = async () => {
                if (selectedWeekends.has(day)) selectedWeekends.delete(day);
                else selectedWeekends.add(day);
                this.plugin.settings.weekendDays = [0, 1, 2, 3, 4, 5, 6].filter(d => selectedWeekends.has(d));
                const active = selectedWeekends.has(day);
                btn.setAttr('aria-pressed', String(active));
                if (active) btn.addClass('is-active');
                else btn.removeClass('is-active');
                await this.plugin.saveSettings();
                const view = this.plugin.getCalendarView();
                await view?.render();
            };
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
            .setDesc('Use 5-minute intervals in day and 3-day views.')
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
            .setDesc('Open the calendar instead of a blank new tab.')
            .addToggle(t => {
                t.setValue(!!this.plugin.settings.replaceHomepageWithSidecards)
                    .onChange(async v => {
                        this.plugin.settings.replaceHomepageWithSidecards = v;
                        await this.plugin.saveSettings();
                    });
            });

        const dateFormatHeading = new Setting(containerEl).setName('Date formats').setHeading();
        dateFormatHeading.descEl.createSpan({ text: 'For more syntax, refer to ' });
        dateFormatHeading.descEl.createEl('a', {
            text: 'Format reference',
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
            threeDayTitleSetting.descEl.createSpan({ text: '3 Day title: ' });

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
            threeDayDateSetting.descEl.createSpan({ text: '3 Day date: ' });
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
            dayTitleSetting.descEl.createSpan({ text: 'Day title: ' });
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
            agendaTitleSetting.descEl.createSpan({ text: 'Agenda title: ' });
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
            agendaDateSetting.descEl.createSpan({ text: 'Agenda date: ' });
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

        const defaultEventTimeFormat = DEFAULT_SETTINGS.eventTimeFormat || 'h:mma';
        const timeFormatExample = (format: string) =>
            formatEventTimeRange('15:00-18:30', format || defaultEventTimeFormat);

        const showTimeDescSetting = new Setting(containerEl)
            .setName('Show time as description')
            .setDesc('Display event times as description.');
        showTimeDescSetting.addToggle(t => {
            t.setValue(this.plugin.settings.showEventTimeAsDescription ?? false)
                .onChange(async v => {
                    this.plugin.settings.showEventTimeAsDescription = v;
                    await this.plugin.saveSettings();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
        });

        const eventTimeFormatSetting = new Setting(containerEl)
            .setName('Time as description format');
        const updateEventTimeFormatDesc = (val: string) => {
            eventTimeFormatSetting.descEl.empty();
            eventTimeFormatSetting.descEl.createSpan({ text: 'Example: ' });
            const span = eventTimeFormatSetting.descEl.createSpan({
                text: timeFormatExample(val)
            });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };
        updateEventTimeFormatDesc(this.plugin.settings.eventTimeFormat || defaultEventTimeFormat);
        eventTimeFormatSetting.addText(t => {
            t.setValue(this.plugin.settings.eventTimeFormat || defaultEventTimeFormat)
                .setPlaceholder(defaultEventTimeFormat)
                .onChange(async v => {
                    this.plugin.settings.eventTimeFormat = v;
                    await this.plugin.saveSettings();
                    updateEventTimeFormatDesc(v);
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
        })
        .addExtraButton(b => {
            b.setIcon('reset')
                .setTooltip('Reset to default')
                .onClick(async () => {
                    this.plugin.settings.eventTimeFormat = defaultEventTimeFormat;
                    await this.plugin.saveSettings();
                    this.display();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
        });

        new Setting(containerEl).setName('Context menu').setHeading();

        new Setting(containerEl)
            .setName('Show copy event text option')
            .setDesc('Show copy event text in the event context menu.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.showCopyTextOption ?? false)
                    .onChange(async v => {
                        this.plugin.settings.showCopyTextOption = v;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName('Only show pinned events in month view')
            .setDesc('Show only pinned events in month view.')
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
            .setDesc('Show only pinned events in week view.')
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
            .setDesc('Show only pinned events in agenda view.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.onlyShowPinnedEventsAgenda ?? false)
                    .onChange(async v => {
                        this.plugin.settings.onlyShowPinnedEventsAgenda = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Only show pinned events in list view')
            .setDesc('Show only pinned events in list view.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.onlyShowPinnedEventsList ?? false)
                    .onChange(async v => {
                        this.plugin.settings.onlyShowPinnedEventsList = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Only show pinned events in timeline view')
            .setDesc('Show only pinned events in timeline view.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.onlyShowPinnedEventsTimeline ?? false)
                    .onChange(async v => {
                        this.plugin.settings.onlyShowPinnedEventsTimeline = v;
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
            .setDesc('Place holder toggle left, right, or hidden.')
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
            .setDesc('Show current time line in day views.')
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
            .setDesc('Auto-scroll to current time on open.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.scrollToCurrentTime ?? true)
                    .onChange(async v => {
                        this.plugin.settings.scrollToCurrentTime = v;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName('Day split view')
            .setDesc('Split day view into morning and afternoon.')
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
            .setDesc('Use quick add when clicking a day to add an event.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.quickAddForNewEvents ?? false)
                    .onChange(async v => {
                        this.plugin.settings.quickAddForNewEvents = v;
                        await this.plugin.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName('Duration presets')
            .setDesc('Edit event duration dropdown options.')
            .addButton(b => {
                b.setButtonText('Edit presets')
                    .onClick(() => {
                        new DurationPresetsModal(this.app, this.plugin).open();
                    });
            });

        new Setting(containerEl)
            .setName('Prefill current time on today click')
            .setDesc('Prefill start time with current time.')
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
            .setName('Open Daily Notes on date click')
            .setDesc('Open a Daily Notes note when clicking a date.')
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
            .setDesc('Disable touch drag and selection on mobile.')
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
            mobileDayFormatSetting.descEl.createSpan({ text: 'Mobile format: ' });
            const span = mobileDayFormatSetting.descEl.createSpan({ text: fmt ? moment().format(fmt) : '' });
            span.setCssStyles({ fontWeight: 'bold', color: 'var(--color-accent)' });
        };

        new Setting(containerEl)
            .setName('Two-column grid on mobile')
            .setDesc('Use a 2-column month/week grid on mobile.')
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
            .setDesc('Show weekly notes in week view.')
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
            .setName('Save calendar image to folder')
            .setDesc('Folder for calendar images saved from the header ellipsis menu.')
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

        // ---- Edit commands modal ----
        new Setting(containerEl)
            .setName('Display commands')
            .setDesc('Choose which commands show in the palette.')
            .addButton(b => {
                b.setButtonText('Edit commands')
                    .onClick(() => {
                        try {
                            new CommandVisibilityModal(this.app, this.plugin).open();
                        } catch (e) {
                            console.error('Dayble Calendar: failed to open command visibility modal', e);
                        }
                    });
            });

        new Setting(containerEl)
            .setName('Visible view types')
            .setDesc('Choose which views show in the view dropdown.')
            .addButton(b => {
                b.setButtonText('Edit views')
                    .onClick(() => {
                        try {
                            new ViewVisibilityModal(this.app, this.plugin).open();
                        } catch (e) {
                            console.error('Dayble Calendar: failed to open view visibility modal', e);
                        }
                    });
            });

        new Setting(containerEl)
            .setName('Default agenda filter')
            .setDesc('Events shown by the agenda view.')
            .addDropdown(d => {
                d.addOption('all', 'Show all')
                    .addOption('today', 'Today only')
                    .addOption('upcoming', 'Upcoming')
                    .setValue(this.plugin.settings.agendaFilter ?? 'all')
                    .onChange(async v => {
                        this.plugin.settings.agendaFilter = v as DaybleSettings['agendaFilter'];
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        // Group General settings into collapsible sections.
        const generalRows = new Map<string, HTMLElement>();
        Array.from(containerEl.children).forEach((child) => {
            const el = child as HTMLElement;
            if (!el.classList.contains('setting-item') || el.classList.contains('setting-item-heading')) return;
            const name = el.querySelector('.setting-item-name')?.textContent?.trim();
            if (name && !generalRows.has(name)) generalRows.set(name, el);
        });

        const createGeneralSection = (key: string, title: string, description: string, defaultOpen: boolean) => {
            const details = containerEl.createEl('details', {
                cls: 'dayble-override-section dayble-appearance-section dayble-general-section'
            });
            if (this._generalSectionOpen[key] ?? defaultOpen) details.open = true;
            details.addEventListener('toggle', () => {
                this._generalSectionOpen[key] = details.open;
            });
            const summary = details.createEl('summary', { cls: 'dayble-override-summary' });
            const textWrap = summary.createDiv({ cls: 'dayble-override-summary-text' });
            const titleEl = textWrap.createSpan({ cls: 'dayble-override-title', text: title });
            titleEl.setAttribute('role', 'heading');
            titleEl.setAttribute('aria-level', '3');
            const descEl = textWrap.createSpan({ cls: 'dayble-override-desc', text: description });
            const chevron = summary.createSpan({ cls: 'dayble-override-chevron' });
            setIcon(chevron, 'chevron-right');
            const body = details.createDiv({ cls: 'dayble-override-body dayble-appearance-section-body dayble-general-section-body' });
            return { details, body, descEl };
        };

        type GeneralGroupItem = string | { heading: string; settings: string[] };
        const createGeneralSubheading = (parent: HTMLElement, title: string) => {
            const heading = new Setting(parent).setName(title).setHeading();
            heading.settingEl.addClass('dayble-general-subheading');
        };

        const generalGroups: Array<{
            key: string;
            title: string;
            description: string;
            defaultOpen: boolean;
            items: GeneralGroupItem[];
        }> = [
            {
                key: 'basics',
                title: 'Basics',
                description: 'Core calendar behavior and storage.',
                defaultOpen: true,
                items: [
                    'Latest release notes',
                    'Storage folder',
                    'Week start day',
                    'Weekend days',
                    'Time format',
                    'Replace new tab with calendar'
                ]
            },
            {
                key: 'views',
                title: 'Views',
                description: 'Visible views and view-specific options.',
                defaultOpen: false,
                items: [
                    'Visible view types',
                    {
                        heading: 'Week view',
                        settings: [
                            'Enable weekly notes'
                        ]
                    },
                    {
                        heading: 'Day view',
                        settings: [
                            'Enable 5 minute intervals',
                            'Show current time line',
                            'Scroll to current time in day view',
                            'Day split view'
                        ]
                    },
                    {
                        heading: 'Agenda view',
                        settings: [
                            'Default agenda filter'
                        ]
                    },
                    {
                        heading: 'Pinned filters',
                        settings: [
                            'Only show pinned events in month view',
                            'Only show pinned events in week view',
                            'Only show pinned events in agenda view',
                            'Only show pinned events in list view',
                            'Only show pinned events in timeline view'
                        ]
                    }
                ]
            },
            {
                key: 'date-formats',
                title: 'Date formats',
                description: 'For more syntax, refer to ',
                defaultOpen: false,
                items: [
                    'Week title',
                    '3-day title',
                    '3-day dates',
                    'Day title',
                    'Agenda title',
                    'Agenda dates',
                    'Show time as description',
                    'Time as description format'
                ]
            },
            {
                key: 'mobile',
                title: 'Mobile',
                description: 'Options for the mobile layout.',
                defaultOpen: false,
                items: [
                    'Two-column grid on mobile',
                    'Mobile day number format'
                ]
            },
            {
                key: 'extra-features',
                title: 'Extra Features',
                description: 'Additional tools and misc options.',
                defaultOpen: false,
                items: [
                    'Display commands',
                    'Holder placement',
                    {
                        heading: 'Event creation',
                        settings: [
                            'Quick add for new events',
                            'Duration presets',
                            'Prefill current time on today click'
                        ]
                    },
                    {
                        heading: 'Sounds',
                        settings: [
                            'Sound on mark complete',
                            'Day view: sound on switching to next event'
                        ]
                    },
                    {
                        heading: 'Other',
                        settings: [
                            'Show copy event text option',
                            'Open Daily Notes on date click',
                            'Disable touch support',
                            'Save calendar image to folder'
                        ]
                    }
                ]
            }
        ];

        generalGroups.forEach(group => {
            const section = createGeneralSection(group.key, group.title, group.description, group.defaultOpen);
            const appendSetting = (settingName: string) => {
                const row = generalRows.get(settingName);
                if (row) section.body.appendChild(row);
            };
            group.items.forEach(item => {
                if (typeof item === 'string') {
                    appendSetting(item);
                    return;
                }
                createGeneralSubheading(section.body, item.heading);
                item.settings.forEach(appendSetting);
            });
            if (group.key === 'date-formats') {
                section.descEl.createEl('a', {
                    text: 'Format reference',
                    href: 'https://momentjs.com/docs/#/displaying/format/',
                    attr: { target: '_blank', rel: 'noopener' }
                });
            }
        });

        const obsoleteGeneralHeadings = new Set(['Date formats', 'Context menu', 'Sounds', 'Interface']);
        Array.from(containerEl.children).forEach((child) => {
            const heading = child as HTMLElement;
            if (!heading.classList.contains('setting-item') || !heading.classList.contains('setting-item-heading')) return;
            const name = heading.querySelector('.setting-item-name')?.textContent?.trim();
            if (name && obsoleteGeneralHeadings.has(name)) heading.remove();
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
        eventDesc.setCssStyles({ fontSize: `${this.plugin.settings.eventDescFontSize ?? 0.85}em`, opacity: String(this.plugin.settings.eventDescOpacity ?? 0.8) });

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

            eventDesc.setCssStyles({ fontSize: `${settings.eventDescFontSize ?? 0.85}em`, opacity: String(settings.eventDescOpacity ?? 0.8) });
            eventDesc.style.setProperty('text-align', finalDescAlign === 'center-left' ? 'left' : finalDescAlign, 'important');

            if (titleAlign === 'center' || titleAlign === 'center-left') {
                eventBox.setCssStyles({ justifyContent: 'center' });
            } else if (titleAlign === 'right') {
                eventBox.setCssStyles({ justifyContent: 'flex-end' });
            } else {
                eventBox.setCssStyles({ justifyContent: 'flex-start' });
            }

            const placement = settings.iconPlacement ?? 'left';
            const iconsHidden = placement === 'none' || placement === 'hidden';
            eventIcon.setCssStyles({ display: iconsHidden ? 'none' : 'block' });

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

        // Adds a slider for a view override; reset clears the override so it inherits the global value.
        const addSliderWithInherit = (
            parent: HTMLElement,
            name: string,
            desc: string,
            limits: [number, number, number],
            override: number | undefined,
            globalValue: number,
            onChange: (v: number | undefined) => void | Promise<void>
        ) => {
            let slider: SliderComponent;
            new Setting(parent)
                .setName(name)
                .setDesc(desc)
                .addSlider(s => {
                    slider = s;
                    s.setLimits(limits[0], limits[1], limits[2])
                        .setValue(override ?? globalValue)
                        .onChange(v => { void onChange(v); })
                        .setDynamicTooltip();
                })
                .addExtraButton(b => {
                    b.setIcon('rotate-ccw')
                        .setTooltip('Use global value')
                        .onClick(() => {
                            slider.setValue(globalValue);
                            void onChange(undefined);
                        });
                });
        };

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
            const setting = new Setting(containerEl)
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
            return setting;
        };

        new Setting(containerEl)
            .setName('Default event color')
            .setDesc('Default color when no color is set.')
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
            .setDesc('Show detailed tooltips on hover.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.tooltipEnabled ?? false)
                    .onChange(async v => {
                        this.plugin.settings.tooltipEnabled = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl).setName('Background & border').setHeading();

        addSliderWithReset(
            'Event background opacity',
            'Background transparency.',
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
            'Border thickness (0-5px).',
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
            'Border color opacity (0-1).',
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
                ICON_PLACEMENT_OPTIONS.forEach(option => { d.addOption(option.value, option.label); });
                d.setValue(this.plugin.settings.iconPlacement ?? 'left')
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
            'Event icon size',
            'Event icon size (8-32px).',
            [8, 32, 1],
            this.plugin.settings.eventIconSize ?? DEFAULT_SETTINGS.eventIconSize,
            DEFAULT_SETTINGS.eventIconSize,
            v => {
                this.plugin.settings.eventIconSize = v;
                void this.plugin.saveSettings().then(async () => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        addSliderWithReset(
            'Icon gap',
            'Icon-to-text spacing (0-24px).',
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

        new Setting(containerEl)
            .setName('Date alignment')
            .setDesc('Alignment of day numbers in day cells.')
            .addDropdown(d => {
                d.addOption('left', 'Left')
                    .addOption('center', 'Center')
                    .addOption('right', 'Right')
                    .setValue(this.plugin.settings.dayNumberAlign ?? 'left')
                    .onChange(async v => {
                        this.plugin.settings.dayNumberAlign = v as 'left' | 'center' | 'right';
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        addSliderWithReset(
            'Day number opacity',
            'Day number opacity (0-1).',
            [0.1, 1, 0.05],
            this.plugin.settings.dayNumberOpacity ?? DEFAULT_SETTINGS.dayNumberOpacity,
            DEFAULT_SETTINGS.dayNumberOpacity,
            v => {
                this.plugin.settings.dayNumberOpacity = v;
                void this.plugin.saveSettings();
            }
        );

        new Setting(containerEl).setName('Title & description').setHeading();

        new Setting(containerEl)
            .setName('Event title alignment')
            .setDesc('Alignment of event titles.')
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
            .setDesc('Alignment of event descriptions.')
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
            'Title font size in em.',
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
            'Description font size in em.',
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

        addSliderWithReset(
            'Event description opacity',
            'Opacity of event descriptions.',
            [0.1, 1, 0.05],
            this.plugin.settings.eventDescOpacity ?? DEFAULT_SETTINGS.eventDescOpacity,
            DEFAULT_SETTINGS.eventDescOpacity,
            v => {
                this.plugin.settings.eventDescOpacity = v;
                void this.plugin.saveSettings().then(() => {
                    updateEventPreview();
                    const view = this.plugin.getCalendarView();
                    void view?.render();
                });
            }
        );

        new Setting(containerEl).setName('Radius and shape').setHeading();

        addSliderWithReset(
            'Event border radius',
            'Event corner radius in px.',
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
            .setDesc('Corner shape of events.')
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
            'Day cell corner radius in px.',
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
            .setDesc('Corner shape of day cells.')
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

        new Setting(containerEl).setName('Size & spacing').setHeading();

        addSliderWithReset(
            'Event vertical padding',
            'Vertical padding inside events.',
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
            'Horizontal padding inside events.',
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

        addSliderWithReset(
            'Day cell vertical padding',
            'Vertical padding inside day cells.',
            [0, 24, 1],
            this.plugin.settings.dayCellPaddingVertical ?? this.plugin.settings.dayCellPadding ?? DEFAULT_SETTINGS.dayCellPaddingVertical,
            DEFAULT_SETTINGS.dayCellPaddingVertical,
            v => {
                this.plugin.settings.dayCellPaddingVertical = v;
                void this.plugin.saveSettings().then(async () => {
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        addSliderWithReset(
            'Day cell horizontal padding',
            'Horizontal padding inside day cells.',
            [0, 24, 1],
            this.plugin.settings.dayCellPaddingHorizontal ?? this.plugin.settings.dayCellPadding ?? DEFAULT_SETTINGS.dayCellPaddingHorizontal,
            DEFAULT_SETTINGS.dayCellPaddingHorizontal,
            v => {
                this.plugin.settings.dayCellPaddingHorizontal = v;
                void this.plugin.saveSettings().then(async () => {
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        const legacyDayCellHeight = (this.plugin.settings.dayCellMaxHeight ?? 0) > 0
            ? this.plugin.settings.dayCellMaxHeight
            : DEFAULT_SETTINGS.dayCellHeight;

        let dayCellHeightSetting: Setting | undefined;
        const updateDayCellHeightDimmed = () => {
            const isFixed = (this.plugin.settings.dayCellHeightMode ?? 'fixed') === 'fixed';
            dayCellHeightSetting?.settingEl.toggleClass('dayble-setting-dimmed', !isFixed);
        };

        new Setting(containerEl)
            .setName('Day cell height mode')
            .setDesc('Fixed heights scroll extra events; adjust lets events grow the day cell.')
            .addDropdown(d => {
                d.addOption('fixed', 'Fixed height')
                    .addOption('auto', 'Events adjust day cell height')
                    .setValue(this.plugin.settings.dayCellHeightMode ?? 'fixed')
                    .onChange(async v => {
                        this.plugin.settings.dayCellHeightMode = v as 'fixed' | 'auto';
                        await this.plugin.saveSettings();
                        updateDayCellHeightDimmed();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        dayCellHeightSetting = addSliderWithReset(
            'Day cell height',
            'Height for fixed month view day cells; events scroll inside.',
            [60, 400, 5],
            this.plugin.settings.dayCellHeight ?? legacyDayCellHeight ?? 160,
            DEFAULT_SETTINGS.dayCellHeight ?? 160,
            v => {
                this.plugin.settings.dayCellHeight = v;
                void this.plugin.saveSettings().then(async () => {
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );
        updateDayCellHeightDimmed();

        addSliderWithReset(
            'Day cell min width',
            'Minimum width for day cells; 0 fits the view, above 0 scrolls horizontally.',
            [0, 400, 5],
            this.plugin.settings.dayCellMinWidth ?? DEFAULT_SETTINGS.dayCellMinWidth,
            DEFAULT_SETTINGS.dayCellMinWidth,
            v => {
                this.plugin.settings.dayCellMinWidth = v;
                void this.plugin.saveSettings().then(async () => {
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            }
        );

        new Setting(containerEl).setName('Completed events').setHeading();

        new Setting(containerEl)
            .setName('Completed event display')
            .setDesc('How completed events appear.')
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
            'Opacity of completed events.',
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
            .setDesc('Only animate events for today.')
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

        new Setting(containerEl).setName('Past dates').setHeading();

        new Setting(containerEl)
            .setName('Hide events')
            .setDesc('Hide events in past date cells.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.pastDateHideEvents ?? false)
                    .onChange(async v => {
                        this.plugin.settings.pastDateHideEvents = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Apply to')
            .setDesc('Views where past styling applies.')
            .addDropdown(d => {
                d.addOption('months', 'Month view only')
                    .addOption('weeks', 'Week view only')
                    .addOption('both', 'Both month and week views')
                    .setValue(this.plugin.settings.pastDateScope ?? 'months')
                    .onChange(async v => {
                        this.plugin.settings.pastDateScope = v as 'months' | 'weeks' | 'both';
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        addSliderWithReset(
            'Past Events Opacity',
            'Opacity of past events and dates.',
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

        const showImageHeading = new Setting(containerEl).setName('Display images on past days').setHeading();
        showImageHeading.settingEl.addClass('dayble-subsection-heading');

        new Setting(containerEl)
            .setName('Show image on past days')
            .setDesc('Show an image in past date cells.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.pastDateShowImage ?? false)
                    .onChange(async v => {
                        this.plugin.settings.pastDateShowImage = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Daily Notes image property')
            .setDesc('Frontmatter property in Daily Notes containing an image.')
            .addText(t => {
                t.setPlaceholder('e.g. image');
                t.setValue(this.plugin.settings.pastDateImageProperty ?? '');
                t.onChange(v => {
                    this.plugin.settings.pastDateImageProperty = v.trim();
                    void this.plugin.saveSettings().then(async () => {
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
                });
            });

        new Setting(containerEl)
            .setName('Past date image placement')
            .setDesc('Where the image appears in the day cell.')
            .addDropdown(d => {
                d.addOption('inline-top', 'Inline (above date)')
                    .addOption('inline', 'Inline (under date)')
                    .addOption('top-left', 'Top left overlay')
                    .addOption('top-right', 'Top right overlay')
                    .addOption('bottom-left', 'Bottom left overlay')
                    .addOption('bottom-right', 'Bottom right overlay')
                    .setValue(this.plugin.settings.pastDateImagePlacement ?? 'inline')
                    .onChange(async v => {
                        this.plugin.settings.pastDateImagePlacement = v as NonNullable<DaybleSettings['pastDateImagePlacement']>;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        new Setting(containerEl)
            .setName('Past date image fit')
            .setDesc('Cover crops the image to the max height; Contain scales the whole image to fit.')
            .addDropdown(d => {
                d.addOption('cover', 'Cover (crop to height)')
                    .addOption('contain', 'Contain (fit whole image)')
                    .setValue(this.plugin.settings.pastDateImageFit ?? 'cover')
                    .onChange(async v => {
                        this.plugin.settings.pastDateImageFit = v as 'cover' | 'contain';
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        addSliderWithReset(
            'Past date image max height',
            'Maximum height of past date images.',
            [20, 400, 4],
            typeof this.plugin.settings.pastDateImageMaxHeight === 'number' ? this.plugin.settings.pastDateImageMaxHeight : (DEFAULT_SETTINGS.pastDateImageMaxHeight ?? 80),
            DEFAULT_SETTINGS.pastDateImageMaxHeight ?? 80,
            async v => {
                this.plugin.settings.pastDateImageMaxHeight = v;
                await this.plugin.saveSettings();
                const view = this.plugin.getCalendarView();
                await view?.render();
            }
        );

        new Setting(containerEl)
            .setName('Show add image button')
            .setDesc('Show the button for adding an image when none is set.')
            .addToggle(t => {
                t.setValue(this.plugin.settings.pastDateShowAddButton ?? true)
                    .onChange(async v => {
                        this.plugin.settings.pastDateShowAddButton = v;
                        await this.plugin.saveSettings();
                        const view = this.plugin.getCalendarView();
                        await view?.render();
                    });
            });

        const resetViewOverrides = (scope: 'day' | 'week' | 'agenda' | 'list' | 'timeline' | 'all') => {
            const s = this.plugin.settings;
            if (scope === 'day' || scope === 'all') {
                s.dayIconPlacement = 'inherit';
                s.dayTitleAlign = 'inherit';
                s.dayDescAlign = 'inherit';
                s.dayIconGap = undefined;
                s.dayIconSize = undefined;
                s.dayBorderRadius = undefined;
                s.dayShape = undefined;
            }
            if (scope === 'week' || scope === 'all') {
                s.weekIconPlacement = 'inherit';
                s.weekTitleAlign = 'inherit';
                s.weekDescAlign = 'inherit';
                s.weekIconGap = undefined;
                s.weekIconSize = undefined;
                s.weekBorderRadius = undefined;
                s.weekShape = undefined;
            }
            if (scope === 'agenda' || scope === 'all') {
                s.agendaIconPlacement = 'inherit';
                s.agendaTitleAlign = 'inherit';
                s.agendaDescAlign = 'inherit';
                s.agendaIconGap = undefined;
                s.agendaIconSize = undefined;
                s.agendaBorderRadius = undefined;
                s.agendaShape = undefined;
            }
            if (scope === 'list' || scope === 'all') {
                s.listIconPlacement = 'inherit';
                s.listTitleAlign = 'inherit';
                s.listDescAlign = 'inherit';
                s.listIconGap = undefined;
                s.listIconSize = undefined;
                s.listBorderRadius = undefined;
                s.listShape = undefined;
            }
            if (scope === 'timeline' || scope === 'all') {
                s.timelineIconPlacement = 'inherit';
                s.timelineTitleAlign = 'inherit';
                s.timelineDescAlign = 'inherit';
                s.timelineIconGap = undefined;
                s.timelineIconSize = undefined;
                s.timelineBorderRadius = undefined;
                s.timelineShape = undefined;
            }
            void this.plugin.saveSettings().then(async () => {
                const view = this.plugin.getCalendarView();
                await view?.render();
                this.display();
            });
        };

        const addOverrideDropdown = (
            parent: HTMLElement,
            name: string,
            desc: string,
            options: Array<{ value: string; label: string }>,
            value: string,
            onChange: (v: string) => void | Promise<void>
        ) => {
            new Setting(parent)
                .setName(name)
                .setDesc(desc)
                .addDropdown(d => {
                    options.forEach(option => { d.addOption(option.value, option.label); });
                    d.setValue(value).onChange(v => { void onChange(v); });
                });
        };

        const createOverrideDetails = (
            parent: HTMLElement,
            key: 'styling' | 'day' | 'week' | 'agenda' | 'list' | 'timeline',
            title: string,
            description: string,
            largeTitle: boolean,
            resetScope: 'day' | 'week' | 'agenda' | 'list' | 'timeline' | 'all'
        ) => {
            const details = parent.createEl('details', {
                cls: key === 'styling' ? 'dayble-styling-overrides' : 'dayble-override-section'
            });
            if (this._stylingOverrideOpen[key]) details.open = true;
            details.addEventListener('toggle', () => {
                this._stylingOverrideOpen[key] = details.open;
            });
            const summary = details.createEl('summary', { cls: 'dayble-override-summary' });
            const textWrap = summary.createDiv({ cls: 'dayble-override-summary-text' });
            const titleEl = textWrap.createSpan({
                cls: `dayble-override-title${largeTitle ? ' dayble-styling-overrides-title' : ''}`,
                text: title
            });
            titleEl.setAttribute('role', 'heading');
            titleEl.setAttribute('aria-level', largeTitle ? '2' : '3');
            const descEl = textWrap.createSpan({ cls: 'dayble-override-desc', text: description });
            descEl.setAttribute('title', description);
            const resetBtn = summary.createEl('button', {
                cls: 'dayble-override-reset clickable-icon',
                attr: {
                    type: 'button',
                    'aria-label': `Reset ${title} to global defaults`,
                    title: `Reset ${title} to global defaults`
                }
            });
            setIcon(resetBtn, 'rotate-ccw');
            resetBtn.onclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                resetViewOverrides(resetScope);
            };
            const chevron = summary.createSpan({ cls: 'dayble-override-chevron' });
            setIcon(chevron, 'chevron-right');
            return details;
        };

        const stylingDetails = createOverrideDetails(
            containerEl,
            'styling',
            'Styling overrides',
            'Per-view styling; unset options inherit global settings.',
            true,
            'all'
        );
        const stylingBody = stylingDetails.createDiv({ cls: 'dayble-override-body dayble-styling-overrides-body' });

        const renderViewOverrides = (scope: 'day' | 'week' | 'agenda' | 'list' | 'timeline') => {
            const s = this.plugin.settings;
            const isDay = scope === 'day';
            const isWeek = scope === 'week';
            const isAgenda = scope === 'agenda';
            const isList = scope === 'list';
            const isTimeline = scope === 'timeline';
            const viewName = isTimeline ? 'Timeline' : isDay ? 'Day and 3 Day' : isWeek ? 'Week' : isAgenda ? 'Agenda' : 'List';
            const sectionTitle = `${viewName} styling`;
            const sectionDescription = isDay
                ? 'Overrides for events in Day and 3 Day views.'
                : isWeek
                    ? 'Overrides for events in Week view.'
                    : isAgenda
                        ? 'Overrides for events in the Agenda view.'
                        : isList
                            ? 'Overrides for events in the List view.'
                            : 'Overrides for events in the Timeline view.';
            const section = createOverrideDetails(
                stylingBody,
                scope,
                sectionTitle,
                sectionDescription,
                false,
                scope
            );
            const body = section.createDiv({ cls: 'dayble-override-body' });
            const commit = (apply: () => void) => {
                apply();
                void this.plugin.saveSettings().then(async () => {
                    const view = this.plugin.getCalendarView();
                    await view?.render();
                });
            };
            addOverrideDropdown(
                body,
                'Icon placement',
                `Event icon position for ${viewName} views.`,
                ICON_PLACEMENT_OVERRIDE_OPTIONS,
                (isDay ? s.dayIconPlacement : isWeek ? s.weekIconPlacement : isAgenda ? s.agendaIconPlacement : isList ? s.listIconPlacement : s.timelineIconPlacement) ?? 'inherit',
                v => commit(() => {
                    if (isDay) s.dayIconPlacement = v as DaybleSettings['dayIconPlacement'];
                    else if (isWeek) s.weekIconPlacement = v as DaybleSettings['weekIconPlacement'];
                    else if (isAgenda) s.agendaIconPlacement = v as DaybleSettings['agendaIconPlacement'];
                    else if (isList) s.listIconPlacement = v as DaybleSettings['listIconPlacement'];
                    else s.timelineIconPlacement = v as DaybleSettings['timelineIconPlacement'];
                })
            );
            addSliderWithInherit(
                body,
                'Icon gap',
                'Icon-to-text spacing.',
                [0, 24, 1],
                isDay ? s.dayIconGap : isWeek ? s.weekIconGap : isAgenda ? s.agendaIconGap : isList ? s.listIconGap : s.timelineIconGap,
                s.eventIconGap ?? DEFAULT_SETTINGS.eventIconGap,
                v => commit(() => {
                    if (isDay) s.dayIconGap = v;
                    else if (isWeek) s.weekIconGap = v;
                    else if (isAgenda) s.agendaIconGap = v;
                    else if (isList) s.listIconGap = v;
                    else s.timelineIconGap = v;
                })
            );
            addSliderWithInherit(
                body,
                'Icon size',
                `Icon size for ${viewName} views.`,
                [8, 32, 1],
                isDay ? s.dayIconSize : isWeek ? s.weekIconSize : isAgenda ? s.agendaIconSize : isList ? s.listIconSize : s.timelineIconSize,
                s.eventIconSize ?? DEFAULT_SETTINGS.eventIconSize,
                v => commit(() => {
                    if (isDay) s.dayIconSize = v;
                    else if (isWeek) s.weekIconSize = v;
                    else if (isAgenda) s.agendaIconSize = v;
                    else if (isList) s.listIconSize = v;
                    else s.timelineIconSize = v;
                })
            );
            addOverrideDropdown(
                body,
                'Title alignment',
                'Title alignment.',
                ALIGN_OVERRIDE_OPTIONS,
                (isDay ? s.dayTitleAlign : isWeek ? s.weekTitleAlign : isAgenda ? s.agendaTitleAlign : isList ? s.listTitleAlign : s.timelineTitleAlign) ?? 'inherit',
                v => commit(() => {
                    if (isDay) s.dayTitleAlign = v as DaybleSettings['dayTitleAlign'];
                    else if (isWeek) s.weekTitleAlign = v as DaybleSettings['weekTitleAlign'];
                    else if (isAgenda) s.agendaTitleAlign = v as DaybleSettings['agendaTitleAlign'];
                    else if (isList) s.listTitleAlign = v as DaybleSettings['listTitleAlign'];
                    else s.timelineTitleAlign = v as DaybleSettings['timelineTitleAlign'];
                })
            );
            addOverrideDropdown(
                body,
                'Description alignment',
                'Description alignment.',
                ALIGN_OVERRIDE_OPTIONS,
                (isDay ? s.dayDescAlign : isWeek ? s.weekDescAlign : isAgenda ? s.agendaDescAlign : isList ? s.listDescAlign : s.timelineDescAlign) ?? 'inherit',
                v => commit(() => {
                    if (isDay) s.dayDescAlign = v as DaybleSettings['dayDescAlign'];
                    else if (isWeek) s.weekDescAlign = v as DaybleSettings['weekDescAlign'];
                    else if (isAgenda) s.agendaDescAlign = v as DaybleSettings['agendaDescAlign'];
                    else if (isList) s.listDescAlign = v as DaybleSettings['listDescAlign'];
                    else s.timelineDescAlign = v as DaybleSettings['timelineDescAlign'];
                })
            );
            addSliderWithInherit(
                body,
                'Border radius',
                `Event corner radius for ${viewName} views.`,
                [0, 24, 1],
                isDay ? s.dayBorderRadius : isWeek ? s.weekBorderRadius : isAgenda ? s.agendaBorderRadius : isList ? s.listBorderRadius : s.timelineBorderRadius,
                s.eventBorderRadius ?? DEFAULT_SETTINGS.eventBorderRadius,
                v => commit(() => {
                    if (isDay) s.dayBorderRadius = v;
                    else if (isWeek) s.weekBorderRadius = v;
                    else if (isAgenda) s.agendaBorderRadius = v;
                    else if (isList) s.listBorderRadius = v;
                    else s.timelineBorderRadius = v;
                })
            );
            addOverrideDropdown(
                body,
                'Shape',
                `Event corner shape for ${viewName} views.`,
                SHAPE_OVERRIDE_OPTIONS,
                (isDay ? s.dayShape : isWeek ? s.weekShape : isAgenda ? s.agendaShape : isList ? s.listShape : s.timelineShape) ?? 'inherit',
                v => commit(() => {
                    const shape = v === 'inherit' ? undefined : v as NonNullable<DaybleSettings['dayShape']>;
                    if (isDay) s.dayShape = shape;
                    else if (isWeek) s.weekShape = shape;
                    else if (isAgenda) s.agendaShape = shape;
                    else if (isList) s.listShape = shape;
                    else s.timelineShape = shape;
                })
            );
        };

        renderViewOverrides('day');
        renderViewOverrides('week');
        renderViewOverrides('agenda');
        renderViewOverrides('list');
        renderViewOverrides('timeline');

        // Make the remaining Appearance groups collapsible and folded by default.
        const wrapAppearanceSection = (headingName: string, key: string) => {
            const heading = Array.from(containerEl.children).find((el) =>
                el.classList.contains('setting-item')
                && el.classList.contains('setting-item-heading')
                && el.querySelector('.setting-item-name')?.textContent === headingName
            ) as HTMLElement | undefined;
            if (!heading) return;
            const details = containerEl.createEl('details', {
                cls: `dayble-override-section dayble-appearance-section${key === 'background-border' ? ' dayble-first-appearance-section' : ''}`
            });
            containerEl.insertBefore(details, heading);
            if (this._appearanceSectionOpen[key] ?? false) details.open = true;
            details.addEventListener('toggle', () => {
                this._appearanceSectionOpen[key] = details.open;
            });
            const summary = details.createEl('summary', { cls: 'dayble-override-summary' });
            const textWrap = summary.createDiv({ cls: 'dayble-override-summary-text' });
            const titleEl = textWrap.createSpan({ cls: 'dayble-override-title', text: headingName });
            titleEl.setAttribute('role', 'heading');
            titleEl.setAttribute('aria-level', '3');
            const chevron = summary.createSpan({ cls: 'dayble-override-chevron' });
            setIcon(chevron, 'chevron-right');
            heading.remove();
            const body = details.createDiv({ cls: 'dayble-override-body dayble-appearance-section-body' });
            while (details.nextElementSibling) {
                const next = details.nextElementSibling as HTMLElement;
                if (
                    (next.classList.contains('setting-item-heading') && !next.classList.contains('dayble-subsection-heading'))
                    || next.classList.contains('dayble-styling-overrides')
                    || next.classList.contains('dayble-appearance-section')
                ) {
                    break;
                }
                body.appendChild(next);
            }
        };
        wrapAppearanceSection('Background & border', 'background-border');
        wrapAppearanceSection('Icon', 'icon');
        wrapAppearanceSection('Date', 'date');
        wrapAppearanceSection('Title & description', 'title-description');
        wrapAppearanceSection('Radius and shape', 'radius-shape');
        wrapAppearanceSection('Size & spacing', 'size-spacing');
        wrapAppearanceSection('Completed events', 'completed-events');
        wrapAppearanceSection('Past dates', 'past-dates');

        } // end appearance tab

        if (this._activeTab === 'event-styles') {

        // Color Swatches - opens modal
        new Setting(containerEl)
            .setName('Color swatches')
            .setDesc('Add, edit, and preview color swatches.')
            .addButton(b => {
                b.setButtonText('Edit swatches')
                    .setCta()
                    .onClick(() => {
                        new ColorSwatchesModal(this.app, this.plugin).open();
                    });
            });

        const stylesHeading = new Setting(containerEl).setName('Event styles').setDesc('Manage styles, triggers, and states.').setHeading();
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

                    const doc = wrap.ownerDocument;
                    const ghost = doc.body.createDiv({ cls: 'drag-reorder-ghost' });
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

                        const target = doc.elementFromPoint(currentX, currentY);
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
                        doc.removeEventListener('mousemove', onMouseMove);
                        doc.removeEventListener('mouseup', onMouseUp);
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

                    doc.addEventListener('mousemove', onMouseMove);
                    doc.addEventListener('mouseup', onMouseUp);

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
            .setDesc('Export settings and events as JSON.')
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
            .setDesc('Import settings and events from JSON.')
            .addButton(b => {
                b.setButtonText('Import data')
                 .onClick(() => {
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
                                return;
                            }
                            void (async () => {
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
            .setDesc('Reset plugin settings to defaults.')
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
            .setDesc('Permanently delete all event files.')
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
