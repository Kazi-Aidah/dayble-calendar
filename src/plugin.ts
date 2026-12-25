import { Plugin, WorkspaceLeaf, Notice, TFile, requestUrl, moment, normalizePath } from 'obsidian';
import type { DaybleEvent, DaybleSettings } from './types';
import { DEFAULT_SETTINGS } from './types';
import { VIEW_TYPE, SETTINGS_VIEW_TYPE } from './constants';
import { chooseTextColor } from './utils';
import DaybleCalendarView from './CalendarView';
import DaybleSettingTab from './settings/SettingTab';
import DaybleSettingsView from './settings/SettingsView';
import EventStyleSettingsModal from './settings/EventStyleSettingsModal';
import PromptSearchModal from './modals/PromptSearchModal';
import QuickAddEventModal from './modals/QuickAddEventModal';

export interface PrefetchedEntriesFile {
    events: DaybleEvent[];
    weeklyNotes: Record<string, string>;
    holder?: DaybleEvent[];
}

export interface PrefetchedEntries {
    folder: string;
    files: Map<string, PrefetchedEntriesFile>;
    holder: DaybleEvent[] | null;
}

export default class DaybleCalendarPlugin extends Plugin {
    settings: DaybleSettings;
    // Session-only peek: shows completed events while completeBehavior stays 'hide' :: showCompletedEvents
    showCompletedEvents = false;
    private pendingHomepageLeaves = new WeakSet<WorkspaceLeaf>();
    private entriesCache?: PrefetchedEntries;
    private entriesPrefetch?: { folder: string; promise: Promise<PrefetchedEntries | null> };

    getTimeFormat(): '12h' | '24h' {
        const setting = this.settings.timeFormat;
        if (setting === '12h') return '12h';
        if (setting === '24h') return '24h';
        // System or default
        const is12h = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
        if (is12h !== undefined) return is12h ? '12h' : '24h';

        const isMoment12h = moment.localeData().longDateFormat('LT').includes('A');
        return isMoment12h ? '12h' : '24h';
    }

    resolveSoundSrc(src?: string): string {
        const s = String(src || '');
        if (!s) return '';
        if (s.startsWith('data:') || s.startsWith('http://') || s.startsWith('https://')) return s;
        const file = this.app.vault.getFileByPath(s);
        if (file && file instanceof TFile) return this.app.vault.getResourcePath(file);
        return s;
    }

    playSoundMarkComplete(): void {
        const url = this.resolveSoundSrc(this.settings.soundMarkComplete);
        if (!url) return;
        try { const a = new Audio(url); void a.play(); } catch { /* intentional */ }
    }

    playSoundNextEvent(): void {
        const url = this.resolveSoundSrc(this.settings.soundNextEvent);
        if (!url) return;
        try { const a = new Audio(url); void a.play(); } catch { /* intentional */ }
    }

    // Fetches release info from GitHub - only called when user manually opens ChangelogModal
    // No periodic/background network activity - this is a user-initiated one-time request
    async fetchAllReleases() {
        const allReleases = [];
        let page = 1;
        let hasMorePages = true;
        while (hasMorePages) {
            const url = `https://api.github.com/repos/Kazi-Aidah/dayble-calendar/releases?page=${page}&per_page=100`;
            try {
                const res = await requestUrl({
                    url,
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'User-Agent': 'Obsidian-Dayble-Calendar'
                    }
                });
                const data = res.json ?? (res.text ? JSON.parse(res.text) : null);
                if (!Array.isArray(data) || data.length === 0) {
                    hasMorePages = false;
                } else {
                    allReleases.push(...data);
                    if (data.length < 100) {
                        hasMorePages = false;
                    } else {
                        page++;
                    }
                }
            } catch {
                hasMorePages = false;
            }
        }
        return allReleases;
    }

    getDataFilePath(filename: string): string {
        const folder = this.settings.entriesFolder?.trim() || '';
        if (!folder) return normalizePath(filename);
        return normalizePath(`${folder}/${filename}`);
    }

    /** Start reading calendar entries before a view is opened so spawn is instant. */
    prefetchEntries(): Promise<PrefetchedEntries | null> {
        const folder = this.settings.entriesFolder?.trim() || '';
        if (!folder) return Promise.resolve(null);
        if (this.entriesCache?.folder === folder) return Promise.resolve(this.entriesCache);
        if (this.entriesPrefetch?.folder === folder) return this.entriesPrefetch.promise;

        const promise = this.readEntriesPrefetch(folder).then(data => {
            if (data && this.entriesPrefetch?.promise === promise) this.entriesCache = data;
            return data;
        });
        this.entriesPrefetch = { folder, promise };
        return promise;
    }

    async getPrefetchedEntries(): Promise<PrefetchedEntries | null> {
        const folder = this.settings.entriesFolder?.trim() || '';
        if (!folder) return null;
        if (this.entriesCache?.folder === folder) return this.entriesCache;
        const prefetch = this.entriesPrefetch;
        if (prefetch?.folder === folder) return prefetch.promise;
        return null;
    }

    invalidateEntriesCache(): void {
        this.entriesCache = undefined;
        this.entriesPrefetch = undefined;
    }

    private async readEntriesPrefetch(folder: string): Promise<PrefetchedEntries | null> {
        const holderPromise = (async () => {
            try {
                const holderFile = this.getDataFilePath('holder.json');
                const hjson = await this.app.vault.adapter.read(holderFile);
                const hdata = JSON.parse(hjson);
                return Array.isArray(hdata?.holder) ? hdata.holder as DaybleEvent[] : null;
            } catch {
                return null;
            }
        })();

        let listedFiles: string[];
        try {
            const listed = await this.app.vault.adapter.list(folder);
            listedFiles = listed.files
                .map(fp => fp.split('/').pop() || '')
                .filter(base => /^\d{4}[A-Za-z]+\.json$/.test(base));
        } catch {
            return null;
        }

        const holder = await holderPromise;
        const results = await Promise.all(listedFiles.map(async filename => {
            try {
                const json = await this.app.vault.adapter.read(this.getDataFilePath(filename));
                const data = JSON.parse(json) as { events?: DaybleEvent[]; holder?: DaybleEvent[]; weeklyNotes?: Record<string, string> };
                return { filename, data };
            } catch {
                return null;
            }
        }));

        const files = new Map<string, PrefetchedEntriesFile>();
        for (const result of results) {
            if (!result) continue;
            const { filename, data } = result;
            files.set(filename, {
                events: Array.isArray(data.events) ? data.events : [],
                weeklyNotes: data.weeklyNotes || {},
                holder: Array.isArray(data.holder) ? data.holder : undefined
            });
        }
        return { folder, files, holder };
    }

    async onStorageFolderChange(newFolder: string) {
        this.settings.entriesFolder = newFolder;
        this.invalidateEntriesCache();
        await this.saveSettings();
        await this.ensureEntriesFolder();

        const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
        for (const leaf of leaves) {
            if (leaf.view instanceof DaybleCalendarView) {
                await leaf.view.loadAllEntries();
                await leaf.view.render();
            }
        }

        new Notice(`Storage folder updated to: ${newFolder || 'root'}`);
    }

    reorderTriggersGlobally() {
        const categories = this.settings.eventCategories || [];
        const allTriggers = this.settings.triggers || [];

        const sortedTriggers: NonNullable<DaybleSettings['triggers']> = [];
        for (const cat of categories) {
            const catTriggers = allTriggers.filter(t => t.categoryId === cat.id);
            sortedTriggers.push(...catTriggers);
        }

        // Add any orphan triggers (triggers with a categoryId that no longer exists or is missing)
        const orphanTriggers = allTriggers.filter(t => !categories.some(c => c.id === t.categoryId));
        sortedTriggers.push(...orphanTriggers);

        this.settings.triggers = sortedTriggers;
    }

    async onload() {
        await this.loadSettings();
        this.reorderTriggersGlobally(); // Ensure triggers follow category order from start
        this.applyEventStyleVars();
        void this.prefetchEntries();

        this.registerView(VIEW_TYPE, leaf => new DaybleCalendarView(leaf, this));
        this.registerView(SETTINGS_VIEW_TYPE, leaf => new DaybleSettingsView(leaf, this));

        this.addRibbonIcon('calendar-heart', 'Dayble calendar', () => {
            void this.openDayble();
        });

        // Register commands conditionally based on hiddenCommands setting
        const registerCmd = (cmd: { id: string, name: string, callback?: () => unknown, checkCallback?: (checking: boolean) => boolean }) => {
            if (this.settings.hiddenCommands?.includes(cmd.id)) return;
            if (cmd.checkCallback) {
                this.addCommand({ id: cmd.id, name: cmd.name, checkCallback: cmd.checkCallback });
            } else if (cmd.callback) {
                this.addCommand({ id: cmd.id, name: cmd.name, callback: cmd.callback });
            }
        };

        registerCmd({ id: 'open-calendar', name: 'Open calendar', callback: () => void this.openDayble() });
        registerCmd({ id: 'open-settings-tab', name: 'Open plugin settings as tab', callback: () => void this.openSettingsTab() });
        const registerViewCommand = (viewType: 'Month' | 'Week' | '3day' | 'Day' | 'Agenda' | 'List' | 'Timeline', id: string, name: string) => {
            registerCmd({
                id,
                name,
                checkCallback: (checking) => {
                    if (this.settings.hiddenViews?.includes(viewType)) return false;
                    if (!checking) void this.openViewPreset(viewType);
                    return true;
                }
            });
        };
        registerViewCommand('Month', 'open-monthly-view', 'Open month view');
        registerViewCommand('Week', 'open-weekly-view', 'Open week view');
        registerViewCommand('3day', 'open-3day-view', 'Open 3-day view');
        registerViewCommand('Day', 'open-daily-view', 'Open day view');
        registerViewCommand('Agenda', 'open-agenda-view', 'Open agenda');
        registerViewCommand('List', 'open-list-view', 'Open list view');
        registerViewCommand('Timeline', 'open-timeline-view', 'Open timeline view');
        registerCmd({
            id: 'toggle-pinned-month',
            name: 'Show only pinned events in month view',
            callback: async () => {
                this.settings.onlyShowPinnedEventsMonth = !this.settings.onlyShowPinnedEventsMonth;
                await this.saveSettings();
                const view = this.getCalendarView();
                if (view) {
                    await view.loadAllEntries();
                    try { await view.render(); } catch { /* intentional */ }
                }
            }
        });
        registerCmd({
            id: 'toggle-pinned-week',
            name: 'Show only pinned events in week view',
            callback: async () => {
                this.settings.onlyShowPinnedEventsWeek = !this.settings.onlyShowPinnedEventsWeek;
                await this.saveSettings();
                const view = this.getCalendarView();
                if (view) {
                    await view.loadAllEntries();
                    try { await view.render(); } catch { /* intentional */ }
                }
            }
        });
        registerCmd({
            id: 'toggle-pinned-agenda',
            name: 'Show only pinned events in agenda view',
            callback: async () => {
                this.settings.onlyShowPinnedEventsAgenda = !this.settings.onlyShowPinnedEventsAgenda;
                await this.saveSettings();
                const view = this.getCalendarView();
                if (view) {
                    await view.loadAllEntries();
                    try { await view.render(); } catch { /* intentional */ }
                }
            }
        });
        registerCmd({
            id: 'toggle-pinned-list',
            name: 'Show only pinned events in list view',
            callback: async () => {
                this.settings.onlyShowPinnedEventsList = !this.settings.onlyShowPinnedEventsList;
                await this.saveSettings();
                const view = this.getCalendarView();
                if (view) {
                    await view.loadAllEntries();
                    try { await view.render(); } catch { /* intentional */ }
                }
            }
        });
        registerCmd({
            id: 'toggle-pinned-timeline',
            name: 'Show only pinned events in timeline view',
            callback: async () => {
                this.settings.onlyShowPinnedEventsTimeline = !this.settings.onlyShowPinnedEventsTimeline;
                await this.saveSettings();
                const view = this.getCalendarView();
                if (view) {
                    await view.loadAllEntries();
                    try { await view.render(); } catch { /* intentional */ }
                }
            }
        });
        registerCmd({
            id: 'refresh-calendar',
            name: 'Refresh calendar',
            callback: async () => {
                this.invalidateEntriesCache();
                const view = this.getCalendarView();
                if (view) {
                    await view.loadAllEntries(true);
                    try { await view.render(); } catch { /* intentional */ }
                }
            }
        });
        registerCmd({
            id: 'add-new-event',
            name: 'Add new event',
            callback: async () => {
                await this.openDayble();
                const view = this.getCalendarView();
                if (view) {
                    void view.openEventModal(undefined, moment().format('YYYY-MM-DD'));
                }
            }
        });
        registerCmd({
            id: 'quick-add-event',
            name: 'Quick add event for today',
            callback: () => {
                const modal = new QuickAddEventModal(this.app, this);
                void modal.open();
            }
        });
        // Peek at hidden completed events without touching the display setting :: toggle-completed-events
        registerCmd({
            id: 'toggle-completed-events',
            name: 'Show/Hide completed events',
            checkCallback: (checking) => {
                if ((this.settings.completeBehavior ?? 'none') !== 'hide') return false;
                if (!checking) {
                    this.showCompletedEvents = !this.showCompletedEvents;
                    void this.getCalendarView()?.render();
                }
                return true;
            }
        });
        registerCmd({
            id: 'search-events',
            name: 'Search events',
            callback: async () => {
                await this.openDayble();
                const view = this.getCalendarView();
                if (view) {
                    const modal = new PromptSearchModal(this.app, view);
                    void modal.open();
                }
            }
        });
        registerCmd({ id: 'focus-today', name: 'Focus on today', callback: () => void this.focusToday() });
        registerCmd({
            id: 'show-current-time-line',
            name: 'Show current time line',
            checkCallback: (checking) => {
                const enabled = this.settings.showCurrentTimeLine ?? true;
                if (enabled) return false;
                if (!checking) {
                    this.settings.showCurrentTimeLine = true;
                    void this.saveSettings().then(async () => {
                        const view = this.getCalendarView();
                        if (view) {
                            await view.render();
                        }
                    });
                }
                return true;
            }
        });
        registerCmd({
            id: 'hide-current-time-line',
            name: 'Hide current time line',
            checkCallback: (checking) => {
                const enabled = this.settings.showCurrentTimeLine ?? true;
                if (!enabled) return false;
                if (!checking) {
                    this.settings.showCurrentTimeLine = false;
                    void this.saveSettings().then(async () => {
                        const view = this.getCalendarView();
                        if (view) {
                            await view.render();
                        }
                    });
                }
                return true;
            }
        });
        registerCmd({
            id: 'toggle-holder',
            name: 'Toggle holder',
            callback: async () => {
                const view = this.getCalendarView();
                if (view && view.holderEl) {
                    view.holderEl.classList.toggle('open');
                    this.settings.holderOpen = view.holderEl.classList.contains('open');
                    await this.saveSettings();
                }
            }
        });
        this.addSettingTab(new DaybleSettingTab(this.app, this, EventStyleSettingsModal));

        // Replace new tab with homepage when enabled
        this.registerEvent(
            this.app.workspace.on('active-leaf-change', (leaf: WorkspaceLeaf | null) => {
                if (!this.settings.replaceHomepageWithSidecards) return;
                if (!leaf) return;
                try {
                    const viewType = leaf.view?.getViewType?.();
                    if (viewType === VIEW_TYPE) return;
                    const state = leaf.getViewState?.();
                    if (state?.type === 'empty' && !state?.state?.file && !this.pendingHomepageLeaves.has(leaf)) {
                        this.pendingHomepageLeaves.add(leaf);
                        void this.replaceWithHomepage(leaf).finally(() => {
                            this.pendingHomepageLeaves.delete(leaf);
                        });
                    }
                } catch { /* leaf state may not be accessible */ }
            })
        );

        // Vault work waits until the workspace is ready so onload stays on the fast path.
        this.app.workspace.onLayoutReady(() => {
            void this.ensureEntriesFolder();
        });
    }

    onunload() {
        // Do not detach leaves here to respect user layout
        const props = [
            '--dayble-event-title-font-size',
            '--dayble-event-desc-font-size',
            '--dayble-event-desc-opacity',
            '--dayble-event-icon-gap',
            '--dayble-event-icon-size',
            '--event-horizontal-padding',
            '--dayble-complete-opacity',
            '--dayble-day-number-opacity',
            '--dayble-day-header-justify',
            '--dayble-event-corner-shape',
            '--dayble-day-corner-shape'
        ];
        props.forEach((prop) => document.documentElement.style.removeProperty(prop));
    }

    async loadSettings() {
        const data = await this.loadData();
        this.settings = Object.assign({}, DEFAULT_SETTINGS, data);

        // Legacy 'none' icon placement is now offered as 'hidden' in the UI.
        if (this.settings.iconPlacement === 'none') this.settings.iconPlacement = 'hidden';
        if (this.settings.agendaIconPlacement === 'none') this.settings.agendaIconPlacement = 'hidden';
        if (this.settings.dayIconPlacement === 'none') this.settings.dayIconPlacement = 'hidden';
        if (this.settings.weekIconPlacement === 'none') this.settings.weekIconPlacement = 'hidden';
        if (this.settings.listIconPlacement === 'none') this.settings.listIconPlacement = 'hidden';
        if (this.settings.timelineIconPlacement === 'none') this.settings.timelineIconPlacement = 'hidden';

        // Normalize customizable weekend days (0 = Sunday).
        const weekendDays = Array.isArray(this.settings.weekendDays)
            ? this.settings.weekendDays
            : DEFAULT_SETTINGS.weekendDays ?? [0, 6];
        this.settings.weekendDays = [...new Set(weekendDays)]
            .filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
            .sort((a, b) => a - b);

        // Migration: split onlyShowPinnedEvents into Month and Week settings
        if (data && data.onlyShowPinnedEvents !== undefined) {
            if (data.onlyShowPinnedEventsMonth === undefined) {
                this.settings.onlyShowPinnedEventsMonth = data.onlyShowPinnedEvents;
            }
            if (data.onlyShowPinnedEventsWeek === undefined) {
                this.settings.onlyShowPinnedEventsWeek = data.onlyShowPinnedEvents;
            }
        }

        // Migration: the "Dim" completed-display option was replaced by the completed events opacity slider.
        // Old 'dim' users keep the previous look (default 0.6 opacity); everyone else keeps full opacity.
        let migratedCompleteDim = false;
        if (data && data.completeOpacity === undefined) {
            if ((data.completeBehavior ?? 'dim') === 'dim') {
                this.settings.completeBehavior = 'none';
            } else {
                this.settings.completeOpacity = 1;
            }
            migratedCompleteDim = true;
        }

        // Migration: max day cell height became a constant day cell height.
        let migratedDayCellHeight = false;
        if (data && data.dayCellHeight === undefined && typeof data.dayCellMaxHeight === 'number' && data.dayCellMaxHeight > 0) {
            this.settings.dayCellHeight = data.dayCellMaxHeight;
            migratedDayCellHeight = true;
        }

        // Migration: past date behavior dropdown became separate show-image / hide-events toggles.
        let migratedPastDateBehavior = false;
        if (data && data.pastDateShowImage === undefined && data.pastDateHideEvents === undefined && typeof data.pastDateBehavior === 'string') {
            this.settings.pastDateShowImage = data.pastDateBehavior === 'show-image';
            this.settings.pastDateHideEvents = data.pastDateBehavior === 'hide-events';
            migratedPastDateBehavior = true;
        }

        await this.migrateSettings();

        if (migratedCompleteDim || migratedDayCellHeight || migratedPastDateBehavior) {
            await this.saveSettings();
        }
    }

    async migrateSettings() {
        let modified = false;
        const settings = this.settings;
        const swatches = [
            ...(settings.swatches || []),
            ...(settings.userCustomSwatches || [])
        ];

        if (settings.eventCategories) {
            for (const category of settings.eventCategories) {
                // If it doesn't have a colorName, try to find or create one
                if (!category.colorName && category.bgColor) {
                    let matchingSwatch = swatches.find(s => s.color === category.bgColor && (!s.textColor || s.textColor === category.textColor));

                    if (!matchingSwatch) {
                        const swatchName = `Category: ${category.name}`;
                        let uniqueName = swatchName;
                        let counter = 1;
                        while (swatches.some(s => s.name === uniqueName)) {
                            uniqueName = `${swatchName} ${counter++}`;
                        }

                        const newSwatch = {
                            name: uniqueName,
                            color: category.bgColor,
                            textColor: category.textColor || chooseTextColor(category.bgColor)
                        };
                        if (!settings.userCustomSwatches) settings.userCustomSwatches = [];
                        settings.userCustomSwatches.push(newSwatch);
                        swatches.push(newSwatch);
                        matchingSwatch = newSwatch;
                    }

                    category.colorName = matchingSwatch.name;
                    modified = true;
                }
            }
        }

        // Also check triggers for inline colors
        if (settings.triggers) {
            for (const trigger of settings.triggers) {
                if (!trigger.colorName && trigger.color) {
                    let matchingSwatch = swatches.find(s => s.color === trigger.color && (!s.textColor || s.textColor === trigger.textColor));
                    if (!matchingSwatch) {
                        const swatchName = `Trigger: ${trigger.pattern}`;
                        let uniqueName = swatchName;
                        let counter = 1;
                        while (swatches.some(s => s.name === uniqueName)) {
                            uniqueName = `${swatchName} ${counter++}`;
                        }
                        const newSwatch = {
                            name: uniqueName,
                            color: trigger.color,
                            textColor: trigger.textColor || chooseTextColor(trigger.color)
                        };
                        if (!settings.userCustomSwatches) settings.userCustomSwatches = [];
                        settings.userCustomSwatches.push(newSwatch);
                        swatches.push(newSwatch);
                        matchingSwatch = newSwatch;
                    }
                    trigger.colorName = matchingSwatch.name;
                    modified = true;
                }
            }
        }

        if (modified) {
            await this.saveSettings();
        }
    }

    /**
     * New events must default to pinned whenever any view is filtering to pinned-only
     * events, otherwise they save correctly but are silently dropped at render time
     * (month: CalendarView dayEvents.filter(e => e.pinned)) :: newEventsDefaultPinned
     */
    newEventsDefaultPinned(): boolean {
        const s = this.settings;
        return !!(s.onlyShowPinnedEventsMonth || s.onlyShowPinnedEventsWeek || s.onlyShowPinnedEventsAgenda || s.onlyShowPinnedEventsList || s.onlyShowPinnedEventsTimeline);
    }

    // Global event metric vars live on the root so every view (and inline styles) follow the settings live :: applyEventStyleVars
    applyEventStyleVars() {
        const root = document.documentElement;
        root.style.setProperty('--dayble-event-title-font-size', `${this.settings.eventTitleFontSize ?? 0.9}em`);
        root.style.setProperty('--dayble-event-desc-font-size', `${this.settings.eventDescFontSize ?? 0.85}em`);
        root.style.setProperty('--dayble-event-desc-opacity', String(this.settings.eventDescOpacity ?? 0.8));
        root.style.setProperty('--dayble-event-icon-gap', `${this.settings.eventIconGap ?? 6}px`);
        root.style.setProperty('--dayble-event-icon-size', `${this.settings.eventIconSize ?? 16}px`);
        root.style.setProperty('--event-horizontal-padding', `${this.settings.eventHorizontalPadding ?? 12}px`);
        root.style.setProperty('--dayble-complete-opacity', String(this.settings.completeOpacity ?? 1));
        root.style.setProperty('--dayble-day-number-opacity', String(this.settings.dayNumberOpacity ?? 1));
        const dateAlign = this.settings.dayNumberAlign ?? 'left';
        root.style.setProperty('--dayble-day-header-justify', dateAlign === 'center' ? 'center' : dateAlign === 'right' ? 'flex-end' : 'flex-start');
        root.style.setProperty('--dayble-event-corner-shape', this.settings.eventShape ?? 'round');
        root.style.setProperty('--dayble-day-corner-shape', this.settings.dayCellShape ?? 'round');
    }

    async saveSettings() {
        await this.saveData(this.settings);
        this.applyEventStyleVars();
    }

    async openDayble() {
        const leaf = this.getOrCreateLeaf();
        await leaf.setViewState({ type: VIEW_TYPE, active: true });
        void this.app.workspace.revealLeaf(leaf);
    }

    async openViewPreset(viewType: 'Month' | 'Week' | '3day' | 'Day' | 'Agenda' | 'List' | 'Timeline') {
        await this.openDayble();
        const view = this.getCalendarView();
        if (!view) return;
        this.settings.calendarView = viewType;
        this.settings.calendarWeekActive = viewType === 'Week';
        await this.saveSettings();
        await view.loadAllEntries();
        try { await view.render(); } catch { /* intentional */ }
    }

    async openSettingsTab() {
        const existing = this.app.workspace.getLeavesOfType(SETTINGS_VIEW_TYPE);
        const leaf = existing[0] ?? this.app.workspace.getLeaf('tab');
        await leaf.setViewState({ type: SETTINGS_VIEW_TYPE, active: true });
        void this.app.workspace.revealLeaf(leaf);
    }

    focusToday() {
        const view = this.getCalendarView();
        if (view) view.focusToday();
        else void this.openDayble();
    }

    getCalendarView(): DaybleCalendarView | null {
        const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
        for (const leaf of leaves) {
            if (leaf.view instanceof DaybleCalendarView) return leaf.view;
        }
        return null;
    }

    getOrCreateLeaf(): WorkspaceLeaf {
        const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
        if (leaves.length) return leaves[0];
        try {
            const leaf = this.app.workspace.getLeaf(true);
            if (leaf) return leaf;
        } catch { /* no tab group available */ }
        // Fallback: use the most-recently-active leaf or create one in the right sidebar
        return this.app.workspace.getLeaf(false)
            ?? this.app.workspace.getRightLeaf(false)
            ?? this.app.workspace.getLeaf(true);
    }

    async ensureEntriesFolder() {
        const rawFolder = this.settings.entriesFolder;
        if (!rawFolder || rawFolder.trim() === '') {
            return;
        }
        const folder = normalizePath(rawFolder.trim());
        this.settings.entriesFolder = folder;
        if (this.app.vault.getFolderByPath(folder)) return;
        try {
            await this.app.vault.createFolder(folder);
        } catch {
            // Folder may already exist or the path may be invalid
        }
    }

    private async replaceWithHomepage(leaf: WorkspaceLeaf) {
        try {
            await leaf.setViewState({ type: VIEW_TYPE, active: true });
        } catch { /* leaf may have been detached */ }
    }
}
