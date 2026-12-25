import { ItemView, WorkspaceLeaf, setIcon, setTooltip, Notice, Menu, normalizePath, moment, TFile, TFolder } from 'obsidian';
import * as htmlToImage from 'html-to-image';
import type DaybleCalendarPlugin from './plugin';
import type { DaybleEvent, EventRecurrence, DaybleSettings } from './types';
import { DEFAULT_SETTINGS } from './types';
import { VIEW_TYPE, CALENDAR_VIEWS, timeToMinutes } from './constants';
import { matchesRecurrence as matchRecurrence } from './recurrence';
import { chooseTextColor, hexToRgba, renderMarkdown, resolveNoteFile, formatEventTimeRange, randomId, baseIdOf, parseDateString, formatDateString, addDaysToDateString, diffDaysBetween } from './utils';
import PromptSearchModal from './modals/PromptSearchModal';
import ImageSuggestModal from './modals/ImageSuggestModal';
import StorageFolderNotSetModal from './modals/StorageFolderNotSetModal';
import RepeatDeleteModal from './modals/RepeatDeleteModal';
import QuickAddEventModal from './modals/QuickAddEventModal';
import EventModal from './EventModal';
import TodayModal from './TodayModal';

export default class DaybleCalendarView extends ItemView {
    plugin: DaybleCalendarPlugin;
    rootEl: HTMLElement;
    headerEl: HTMLElement;
    monthTitleEl: HTMLElement;
    navRightEl?: HTMLElement;
    weekHeaderEl: HTMLElement;
    calendarEl: HTMLElement;
    bodyEl: HTMLElement;
    holderEl: HTMLElement;
    gridEl: HTMLElement;
    _longOverlayEl?: HTMLElement;
    _longEls: Map<string, HTMLElement> = new Map();
    currentDate: Date;
    /** Selected day in the List view (YYYY-MM-DD). Defaults to today. */
    listSelectedDate: string;
    private lastRenderedView?: string;
    events: DaybleEvent[] = [];
    holderEvents: DaybleEvent[] = [];
    weeklyNotes: Record<string, string> = {};
    isSelecting = false;
    isDragging = false;
    _suppressClicksUntil = 0;
    selectionStartDate: string | null = null;
    selectionEndDate: string | null = null;
    isResizingHolder = false;
    holderResizeStartX = 0;
    holderResizeStartWidth = 0;
    _boundHolderMouseMove?: (e: MouseEvent) => void;
    _boundHolderMouseUp?: (e: MouseEvent) => void;
    _longRO?: ResizeObserver;
    currentTodayModal?: TodayModal;
    weekToggleBtn?: HTMLElement;
    weeklyNotesEl?: HTMLElement;
    dragId?: string;
    dragDuration?: number;
    dragEl?: HTMLElement;
    dragOffsetY?: number;
    lastScrollTop?: number;
    dayModeTodayModal?: TodayModal;
    _dayModeRO?: ResizeObserver;
    _dayMode3ROs?: ResizeObserver[];
    viewSelectEl: HTMLSelectElement;
    categoryFilterBtn?: HTMLButtonElement;
    _categoryFilterEl?: HTMLElement;
    _boundCategoryFilterOutside?: (e: MouseEvent) => void;
    _boundCategoryFilterKey?: (e: KeyboardEvent) => void;
    copyBtn?: HTMLButtonElement;
    saveImageBtn?: HTMLButtonElement;
    saveTimeout?: number;
    _saveChain: Promise<void> = Promise.resolve();
    _resizeTimeout?: number;
    isResizingWeeklyNotes = false;
    weeklyNotesResizeStartY = 0;
    weeklyNotesResizeStartHeight = 0;
    _boundWeeklyNotesMouseMove?: (e: MouseEvent) => void;
    _boundWeeklyNotesMouseUp?: (e: MouseEvent) => void;
    _dragBeforeHeights?: Map<string, number>;
    _dragElHeight?: number;
    loadingBarEl?: HTMLElement;

    constructor(leaf: WorkspaceLeaf, plugin: DaybleCalendarPlugin) {
        super(leaf);
        this.plugin = plugin;
        this.currentDate = new Date();
        this.listSelectedDate = formatDateString(this.currentDate);
    }

    debouncedSave() {
        if (this.saveTimeout !== undefined) window.clearTimeout(this.saveTimeout);
        this.saveTimeout = window.setTimeout(() => {
            this.saveTimeout = undefined;
            void this.saveAllEntries();
        }, 1000);
    }

    matchesRecurrence(rec: EventRecurrence, date: moment.Moment, start: moment.Moment): boolean {
        return matchRecurrence(rec, date, start);
    }

    /** Categories deselected in the header filter. Empty/undefined means nothing is hidden. */
    hiddenCategoryIds(): Set<string> {
        return new Set(this.plugin.settings.hiddenEventCategories || []);
    }

    /** False when the event belongs to a category the user deselected (uncategorized events always show). */
    isEventVisible(ev: DaybleEvent): boolean {
        const hidden = this.plugin.settings.hiddenEventCategories;
        if (!hidden || hidden.length === 0) return true;
        if (!ev.categoryId) return true;
        return !hidden.includes(ev.categoryId);
    }

    private getEffectiveIconPlacement(isWeekView: boolean): string {
        const settings = this.plugin.settings;
        const scoped = isWeekView ? settings.weekIconPlacement : undefined;
        if (scoped && scoped !== 'inherit') return scoped;
        return settings.iconPlacement || 'left';
    }

    getExpandedEvents(startRange: moment.Moment, endRange: moment.Moment): DaybleEvent[] {
        const expanded: DaybleEvent[] = [];
        // Day-granularity bounds so out-of-view events skip every renderer.
        const rangeStart = startRange.format('YYYY-MM-DD');
        const rangeEnd = endRange.format('YYYY-MM-DD');
        this.events.forEach(ev => {
            if (!this.isEventVisible(ev)) return;
            if (!ev.recurrence || ev.recurrence.type === 'none') {
                const evStart = ev.startDate || ev.date || '';
                const evEnd = ev.endDate || ev.date || '';
                if (evStart && evStart > rangeEnd) return;
                if (evEnd && evEnd < rangeStart) return;
                expanded.push(ev);
                return;
            }
            
            const rec = ev.recurrence;
            const anchorStr = rec.startDate || ev.date || ev.startDate || moment().format('YYYY-MM-DD');
            const recStart = moment(anchorStr);
            if (!recStart.isValid()) return;
            const recEnd = rec.endDate && moment(rec.endDate).isValid() ? moment(rec.endDate) : null;
            
            if (recStart.isAfter(endRange)) return;
            if (recEnd && recEnd.isBefore(startRange)) return;

            const checkStart = moment.max(recStart, startRange.clone().startOf('day'));
            const checkEnd = recEnd ? moment.min(recEnd, endRange.clone().endOf('day')) : endRange.clone().endOf('day');
            
            let limit = 500;
            const checkCur = checkStart.clone();
            
            while (checkCur.isSameOrBefore(checkEnd) && limit-- > 0) {
                const dateStr = checkCur.format('YYYY-MM-DD');
                const isException = !!rec.exceptions && rec.exceptions.includes(dateStr);
                if (this.matchesRecurrence(rec, checkCur, recStart) && !isException) {
                    const occurrence = { ...ev, id: `${ev.id}-${dateStr}`, isOccurrence: true };
                    if (ev.date) occurrence.date = dateStr;
                    if (ev.startDate) {
                        const diff = moment(ev.endDate).diff(moment(ev.startDate), 'days');
                        occurrence.startDate = dateStr;
                        occurrence.endDate = checkCur.clone().add(diff, 'days').format('YYYY-MM-DD');
                    }
                    expanded.push(occurrence);
                }
                checkCur.add(1, 'days');
            }
        });
        return expanded;
    }

    /** Resolves an occurrence back to the base event it was expanded from. */
    baseEventOf(ev: DaybleEvent): DaybleEvent {
        if (!ev.isOccurrence) return ev;
        const baseId = baseIdOf(ev.id);
        return this.events.find(e => e.id === baseId) || this.holderEvents.find(e => e.id === baseId) || ev;
    }

    /**
     * Keeps a recurring series in sync when its event is moved to another date
     * (drag/drop or edit), so the whole series re-anchors to the new date.
     */
    reanchorRecurrence(ev: DaybleEvent, prevStart?: string, sourceId?: string): void {
        const rec = ev.recurrence;
        if (!rec || rec.type === 'none') return;
        const newStart = ev.startDate || ev.date;
        if (!newStart) return;
        if (!prevStart) {
            // Event had no date before (e.g., dragged out of the holder)
            if (rec.startDate) rec.startDate = newStart;
            return;
        }
        if (prevStart === newStart) return;
        // If the dragged id belongs to an occurrence, measure the move from that date
        const occurrenceMatch = /-(\d{4}-\d{2}-\d{2})$/.exec(sourceId || '');
        const from = occurrenceMatch ? occurrenceMatch[1] : prevStart;
        const delta = moment(newStart).diff(moment(from), 'days');
        if (!delta || Number.isNaN(delta)) return;
        if (rec.startDate) rec.startDate = moment(rec.startDate).add(delta, 'days').format('YYYY-MM-DD');
        if (rec.endDate) rec.endDate = moment(rec.endDate).add(delta, 'days').format('YYYY-MM-DD');
    }

    /** Stores an updated event after a drag/drop, re-anchoring its recurrence first. */
    commitEvent(idx: number, updated: DaybleEvent, sourceId?: string): void {
        const prev = this.events[idx];
        this.reanchorRecurrence(updated, prev ? (prev.startDate || prev.date) : undefined, sourceId);
        this.events[idx] = updated;
    }

    /**
     * Deletes an event. For a recurring event opened on a specific occurrence
     * date, asks whether to delete that occurrence, all future repeats, or the
     * entire event.
     */
    async requestDelete(ev: DaybleEvent, occDate?: string): Promise<void> {
        const base = this.baseEventOf(ev);
        const rec = base.recurrence;
        const isRecurring = !!rec && rec.type !== 'none';
        const removeBase = () => {
            this.events = this.events.filter(e => e.id !== base.id);
            this.holderEvents = this.holderEvents.filter(e => e.id !== base.id);
        };

        if (isRecurring && occDate && rec) {
            new RepeatDeleteModal(this.app, occDate, base.title, {
                onDeleteOccurrence: async () => {
                    rec.exceptions = rec.exceptions || [];
                    if (!rec.exceptions.includes(occDate)) rec.exceptions.push(occDate);
                    await this.saveAllEntries();
                    void this.renderHolder();
                    await this.render();
                },
                onDeleteFuture: async () => {
                    const anchor = rec.startDate || base.startDate || base.date || '';
                    const prevDay = moment(occDate).subtract(1, 'day').format('YYYY-MM-DD');
                    if (!anchor || prevDay < anchor) {
                        removeBase();
                    } else {
                        rec.endDate = prevDay;
                    }
                    await this.saveAllEntries();
                    void this.renderHolder();
                    await this.render();
                },
                onDeleteEntire: async () => {
                    removeBase();
                    await this.saveAllEntries();
                    void this.renderHolder();
                    await this.render();
                }
            }).open();
            return;
        }

        removeBase();
        await this.saveAllEntries();
        void this.renderHolder();
        await this.render();
    }

    getViewType() { return VIEW_TYPE; }
    getDisplayText() { return 'Dayble calendar'; }
    getIcon() { return 'calendar-heart'; }

    private getEffectiveCalendarView(): NonNullable<DaybleSettings['calendarView']> {
        const requested = this.plugin.settings.calendarView || (this.plugin.settings.calendarWeekActive ? 'Week' : 'Month');
        const hidden = this.plugin.settings.hiddenViews || [];
        const available = CALENDAR_VIEWS.filter(v => !hidden.includes(v.value));
        if (available.length === 0) return requested;
        return available.some(v => v.value === requested) ? requested : available[0].value;
    }

    private getAvailableCalendarViews() {
        const hidden = this.plugin.settings.hiddenViews || [];
        const available = CALENDAR_VIEWS.filter(v => !hidden.includes(v.value));
        return available.length ? available : CALENDAR_VIEWS;
    }

    /** Opens Obsidian's settings on this plugin's tab (app.setting is not in the public typings). */
    private openPluginSettingsTab(): void {
        const appWithSetting = this.app as typeof this.app & {
            setting?: { open(): void; openTabById(id: string): void };
        };
        appWithSetting.setting?.open();
        appWithSetting.setting?.openTabById(this.plugin.manifest.id);
    }
    
    getMonthDataFilePath(): string {
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 
                           'July', 'August', 'September', 'October', 'November', 'December'];
        const year = this.currentDate.getFullYear();
        const month = monthNames[this.currentDate.getMonth()];
        const filename = `${year}${month}.json`;
        return this.plugin.getDataFilePath(filename);
    }

    async onOpen() {
        // Start disk reads alongside DOM construction so the view can appear right away.
        const loadEntriesPromise = this.loadAllEntries();
        // Debounced and tied to this view's lifecycle (auto-removed when the view closes).
        this.registerEvent(this.app.workspace.on('resize', () => {
            if (this._resizeTimeout !== undefined) window.clearTimeout(this._resizeTimeout);
            this._resizeTimeout = window.setTimeout(() => {
                this._resizeTimeout = undefined;
                void this.render();
            }, 150);
        }));
        this.rootEl = this.containerEl.createDiv({ cls: 'dayble-root' });
        this.rootEl.setCssProps({
            '--event-border-radius': `${this.plugin.settings.eventBorderRadius ?? 6}px`,
            '--day-cell-radius': `${this.plugin.settings.dayCellRadius ?? 8}px`,
            '--day-cell-padding-vertical': `${this.plugin.settings.dayCellPaddingVertical ?? this.plugin.settings.dayCellPadding ?? 8}px`,
            '--day-cell-padding-horizontal': `${this.plugin.settings.dayCellPaddingHorizontal ?? this.plugin.settings.dayCellPadding ?? 8}px`,
            '--dayble-cell-height': `${this.getDayCellHeight()}px`,
            '--dayble-past-date-image-max-height': `${this.plugin.settings.pastDateImageMaxHeight ?? 80}px`,
            '--event-vertical-padding': `${this.plugin.settings.eventVerticalPadding ?? 8}px`,
            '--event-horizontal-padding': `${this.plugin.settings.eventHorizontalPadding ?? 12}px`
        });
        const initialMinW = this.plugin.settings.dayCellMinWidth ?? 0;
        if (initialMinW > 0) {
            this.rootEl.setCssProps({ '--dayble-cell-min-width': `${initialMinW}px` });
        } else {
            this.rootEl.style.removeProperty('--dayble-cell-min-width');
        }
        this.headerEl = this.rootEl.createDiv({ cls: 'dayble-header' });
        
        const left = this.headerEl.createDiv({ cls: 'dayble-nav-left' });
        const holderToggle = document.createElement('button');
        holderToggle.className = 'dayble-btn clickable-icon dayble-header-buttons dayble-holder-toggle';
        setIcon(holderToggle, 'menu');
        holderToggle.onclick = async () => { this.holderEl.classList.toggle('open'); this.plugin.settings.holderOpen = this.holderEl.classList.contains('open'); await this.plugin.saveSettings(); };
        const searchBtn = document.createElement('button');
        searchBtn.className = 'dayble-btn clickable-icon dayble-header-buttons dayble-search-toggle';
        setIcon(searchBtn, 'search');
        searchBtn.onclick = () => { const modal = new PromptSearchModal(this.app, this); void modal.open(); };

        /*
        const weekToggle = document.createElement('button');
        weekToggle.className = 'dayble-btn clickable-icon dayble-header-buttons dayble-week-toggle';
        setIcon(weekToggle, 'calendar-range');
        weekToggle.onclick = async () => {
             this.plugin.settings.calendarWeekActive = !this.plugin.settings.calendarWeekActive;
             await this.plugin.saveSettings();
             await this.loadAllEntries();
             void this.render();
        };
        this.weekToggleBtn = weekToggle;
        */

        const viewSelect = document.createElement('select');
        this.viewSelectEl = viewSelect;
        viewSelect.className = 'dayble-view-select';
        const currentView = this.getEffectiveCalendarView();
        this.getAvailableCalendarViews().forEach(({ value: mode, label }) => {
            const opt = viewSelect.createEl('option', { text: label, value: mode });
            if (currentView === mode) opt.selected = true;
        });
        viewSelect.onchange = async () => {
            this.plugin.settings.calendarView = viewSelect.value as DaybleSettings['calendarView'];
            this.plugin.settings.calendarWeekActive = viewSelect.value === 'Week';
            await this.plugin.saveSettings();
            void this.render();
        };

        viewSelect.onwheel = async (e) => {
            e.preventDefault();
            const direction = e.deltaY > 0 ? 1 : -1;
            const currentIndex = viewSelect.selectedIndex;
            const newIndex = Math.max(0, Math.min(viewSelect.options.length - 1, currentIndex + direction));
            
            if (newIndex !== currentIndex) {
                viewSelect.selectedIndex = newIndex;
                this.plugin.settings.calendarView = viewSelect.value as DaybleSettings['calendarView'];
                this.plugin.settings.calendarWeekActive = viewSelect.value === 'Week';
                await this.plugin.saveSettings();
                void this.render();
            }
        };

        // Category filter, placed to the left of the view dropdown
        const categoryFilterBtn = document.createElement('button');
        categoryFilterBtn.className = 'dayble-btn clickable-icon dayble-header-buttons dayble-category-filter-toggle';
        setIcon(categoryFilterBtn, 'list-filter');
        // Icon name changed across Obsidian versions — fall back so the button is never blank
        if (!categoryFilterBtn.querySelector('svg')) setIcon(categoryFilterBtn, 'funnel');
        setTooltip(categoryFilterBtn, 'Filter categories');
        categoryFilterBtn.onclick = () => { this.toggleCategoryFilter(); };
        this.categoryFilterBtn = categoryFilterBtn;
        this.updateCategoryFilterButtonState();

        this.monthTitleEl = this.headerEl.createEl('h1', { cls: 'dayble-month-title' });
        const right = this.headerEl.createDiv({ cls: 'dayble-nav-right' });
        this.navRightEl = right;
        const prevBtn = document.createElement('button'); prevBtn.className = 'dayble-btn clickable-icon dayble-header-buttons';
        setIcon(prevBtn, 'chevron-left');
        prevBtn.onclick = () => { this.shiftMonth(-1); };
        prevBtn.onwheel = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const delta = e.deltaY > 0 ? 1 : -1;
            this.shiftMonth(delta);
        };
        const todayBtn = document.createElement('button'); todayBtn.className = 'dayble-btn clickable-icon dayble-header-buttons';
        setIcon(todayBtn, 'dot');
        todayBtn.onclick = () => { this.focusToday(); };
        const nextBtn = document.createElement('button'); nextBtn.className = 'dayble-btn clickable-icon dayble-header-buttons';
        setIcon(nextBtn, 'chevron-right');
        nextBtn.onclick = () => { this.shiftMonth(1); };
        nextBtn.onwheel = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const delta = e.deltaY > 0 ? 1 : -1;
            this.shiftMonth(delta);
        };
        const placement = this.plugin.settings.holderPlacement ?? 'left';
        
        if (placement === 'left') left.appendChild(holderToggle);
        
        left.appendChild(prevBtn);
        left.appendChild(todayBtn);
        left.appendChild(nextBtn);
        // left.appendChild(weekToggle);
        
        const settingsBtn = document.createElement('button');
        settingsBtn.className = 'dayble-btn clickable-icon dayble-header-buttons dayble-settings-toggle';
        setIcon(settingsBtn, 'settings');
        settingsBtn.onclick = () => {
            this.openPluginSettingsTab();
        };
        const copyBtn = document.createElement('button');
        copyBtn.className = 'dayble-btn clickable-icon dayble-header-buttons dayble-copy-toggle';
        setIcon(copyBtn, 'copy');
        copyBtn.onclick = () => { void this.copyCalendarAsMarkdown(); };
        this.copyBtn = copyBtn;

        const saveImageBtn = document.createElement('button');
        saveImageBtn.className = 'dayble-btn clickable-icon dayble-header-buttons dayble-save-image-toggle';
        setIcon(saveImageBtn, 'image');
        saveImageBtn.onclick = () => { void this.saveCalendarAsImage(); };
        this.saveImageBtn = saveImageBtn;
        
        right.appendChild(viewSelect);
        right.appendChild(searchBtn);
        right.appendChild(categoryFilterBtn);
        right.appendChild(settingsBtn);
        this.updateCopyCalendarButtonVisibility();
        if (placement === 'right') right.appendChild(holderToggle);
        
        const navRow = document.createElement('div');
        navRow.className = 'dayble-nav-row';
        
        const applyHeaderLayout = () => {
            // Layout shifts invalidate the popover's anchor position, so close it
            if (this._categoryFilterEl) this.closeCategoryFilter();
            const isMobile = window.innerWidth <= 700;
            if (isMobile) {
                if (this.monthTitleEl.parentElement !== this.headerEl) {
                    this.headerEl.appendChild(this.monthTitleEl);
                }
                if (navRow.parentElement !== this.headerEl) {
                    this.headerEl.appendChild(navRow);
                }
                if (left.parentElement !== navRow) navRow.appendChild(left);
                if (right.parentElement !== navRow) navRow.appendChild(right);
                
                // Ensure title is at the top
                if (this.headerEl.firstChild !== this.monthTitleEl) {
                    this.headerEl.insertBefore(this.monthTitleEl, this.headerEl.firstChild);
                }
            } else {
                if (left.parentElement !== this.headerEl) {
                    this.headerEl.insertBefore(left, this.monthTitleEl);
                }
                if (right.parentElement !== this.headerEl) {
                    this.headerEl.appendChild(right);
                }
                if (navRow.parentElement) navRow.remove();
            }
        };
        
        applyHeaderLayout();
        this.plugin.registerDomEvent(window, 'resize', applyHeaderLayout);

        this.bodyEl = this.rootEl.createDiv({ cls: 'dayble-body' });
        if (placement === 'right') {
            this.bodyEl.addClass('dayble-holder-right');
        }
        this.holderEl = this.bodyEl.createDiv({ cls: 'dayble-holder' });
        if (placement === 'hidden') {
            this.holderEl.addClass('dayble-holder-hidden');
        }
        const holderHeader = this.holderEl.createDiv({ cls: 'dayble-holder-header', text: 'Holder' });
        const holderAdd = holderHeader.createEl('button', { cls: 'dayble-btn dayble-holder-add-btn' });
        setIcon(holderAdd, 'plus');
        holderAdd.onclick = () => void this.openEventModal();
        
        // Add resize handle to holder
        const resizeHandle = holderHeader.createDiv({ cls: 'dayble-holder-resize-handle' });
        
        this._boundHolderMouseMove = (e: MouseEvent) => {
            if (!this.isResizingHolder) return;
            let diff = e.clientX - this.holderResizeStartX;
            // When holder is on the right, reverse the direction
            if (placement === 'right') {
                diff = -diff;
            }
            const newWidth = Math.max(200, this.holderResizeStartWidth + diff);
            this.holderEl.setCssProps({ 'width': newWidth + 'px' });
        };
        
        this._boundHolderMouseUp = (e: MouseEvent) => {
        if (this.isResizingHolder) {
            this.isResizingHolder = false;
            document.removeEventListener('mousemove', this._boundHolderMouseMove);
            document.removeEventListener('mouseup', this._boundHolderMouseUp);
            this.plugin.settings.holderWidth = this.holderEl.offsetWidth;
            void this.plugin.saveSettings();
        }
    };
        
        resizeHandle.onmousedown = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.isResizingHolder = true;
            this.holderResizeStartX = e.clientX;
            this.holderResizeStartWidth = this.holderEl.offsetWidth;
            document.addEventListener('mousemove', this._boundHolderMouseMove);
            document.addEventListener('mouseup', this._boundHolderMouseUp);
        };

        if (!this.plugin.settings.disableTouchSupport) {
            resizeHandle.addEventListener('touchstart', (e: TouchEvent) => {
                const t = e.touches[0];
                if (!t) return;
                e.preventDefault();
                e.stopPropagation();
                this.isResizingHolder = true;
                this.holderResizeStartX = t.clientX;
                this.holderResizeStartWidth = this.holderEl.offsetWidth;
                const onTouchMove = (te: TouchEvent) => {
                    const tt = te.touches[0];
                    if (!tt || !this.isResizingHolder) return;
                    te.preventDefault();
                    let diff = tt.clientX - this.holderResizeStartX;
                    if (placement === 'right') diff = -diff;
                    const newWidth = Math.max(200, this.holderResizeStartWidth + diff);
                    this.holderEl.setCssProps({ 'width': newWidth + 'px' });
                };
                const onTouchEnd = () => {
                    this.isResizingHolder = false;
                    document.removeEventListener('touchmove', onTouchMove);
                    document.removeEventListener('touchend', onTouchEnd);
                    document.removeEventListener('touchcancel', onTouchEnd);
                    this.plugin.settings.holderWidth = this.holderEl.offsetWidth;
                    void this.plugin.saveSettings();
                };
                document.addEventListener('touchmove', onTouchMove, { passive: false });
                document.addEventListener('touchend', onTouchEnd);
                document.addEventListener('touchcancel', onTouchEnd);
            }, { passive: false });
        }
        
        const holderList = this.holderEl.createDiv({ cls: 'dayble-holder-list' });
        // Add drag handlers to holder for dropping events there
        this.holderEl.ondragover = (e) => { e.preventDefault(); this.holderEl.addClass('dayble-drag-over'); };
        this.holderEl.ondragleave = () => { this.holderEl.removeClass('dayble-drag-over'); };
        this.holderEl.ondrop = async (e) => {
            e.preventDefault();
            this.holderEl.removeClass('dayble-drag-over');
            const id = e.dataTransfer?.getData('text/plain');
            if (!id || e.dataTransfer?.getData('dayble-source') === 'holder') return; // Don't drop holder events on holder
            try {
                const idx = this.events.findIndex(ev => ev.id === id || ev.id === baseIdOf(id));
                if (idx !== -1) {
                    const ev = this.events.splice(idx, 1)[0];
                    // Reset date info when moving to holder
                    ev.date = undefined;
                    ev.startDate = undefined;
                    ev.endDate = undefined;
                    this.holderEvents.push(ev);
                    await this.saveAllEntries();
                    void this.renderHolder();
                    void this.render();
                }
            } catch {
                new Notice('Failed to move event to holder');
            }
        };
        this.holderEl.appendChild(holderList);
        
        // Apply saved holder width if it exists
        if (this.plugin.settings.holderWidth) {
            this.holderEl.setCssProps({ 'width': this.plugin.settings.holderWidth + 'px' });
        }
        
        if (this.plugin.settings.holderOpen) this.holderEl.addClass('open'); else this.holderEl.removeClass('open');
        this.calendarEl = this.bodyEl.createDiv({ cls: 'dayble-calendar' });
        
        // Improve horizontal scrolling sensitivity
        this.calendarEl.addEventListener('wheel', (e: WheelEvent) => {
            if (e.deltaX !== 0) return; // Already horizontal
            if (e.shiftKey) return; // Standard horizontal scroll
            
            const view = this.getEffectiveCalendarView();
            // For Month/Week, we often prefer horizontal scroll if min-width is set
            const isMostlyHorizontalView = view === 'Month' || view === 'Week';
            
            if (isMostlyHorizontalView) {
                const isHorizontalPossible = this.calendarEl.scrollWidth > this.calendarEl.clientWidth;
                const isVerticalPossible = this.calendarEl.scrollHeight > this.calendarEl.clientHeight;
                
                // If horizontal is possible and vertical is NOT, or if we want to prioritize horizontal
                if (isHorizontalPossible && !isVerticalPossible) {
                    this.calendarEl.scrollLeft += e.deltaY;
                    e.preventDefault();
                }
            }
        }, { passive: false });

        this.weekHeaderEl = this.calendarEl.createDiv({ cls: 'dayble-weekdays' });
        this.gridEl = this.calendarEl.createDiv({ cls: 'dayble-grid' });
        this.loadingBarEl = this.calendarEl.createDiv({ cls: 'dayble-loading-bar' });
        void loadEntriesPromise.then(() => {
            if (!this.gridEl?.isConnected) return;
            void this.render();
        }).catch(() => { /* failed loads leave the view empty */ }).finally(() => {
            this.loadingBarEl?.remove();
            this.loadingBarEl = undefined;
        });
    }

    async onClose() {
        this.closeCategoryFilter();
        // Clean up resize handle listeners
        if (this._boundHolderMouseMove) {
            document.removeEventListener('mousemove', this._boundHolderMouseMove);
        }
        if (this._boundHolderMouseUp) {
            document.removeEventListener('mouseup', this._boundHolderMouseUp);
        }
        // Disconnect long event ResizeObserver and remove overlay to prevent leaks
        if (this._longRO) {
            try { this._longRO.disconnect(); } catch { /* intentional */ }
            this._longRO = undefined;
        }
        if (this._longOverlayEl && this._longOverlayEl.isConnected) {
            try { this._longOverlayEl.remove(); } catch { /* intentional */ }
        }
        this._longEls.forEach(el => {
            try { if (el && el.parentElement) el.remove(); } catch { /* intentional */ }
        });
        this._longEls.clear();
        if (this._boundWeeklyNotesMouseMove) {
            document.removeEventListener('mousemove', this._boundWeeklyNotesMouseMove);
        }
        if (this._boundWeeklyNotesMouseUp) {
            document.removeEventListener('mouseup', this._boundWeeklyNotesMouseUp);
        }
        if (this._resizeTimeout !== undefined) {
            window.clearTimeout(this._resizeTimeout);
            this._resizeTimeout = undefined;
        }
        // Flush a pending debounced save so closing the view never drops the last edit.
        if (this.saveTimeout !== undefined) {
            window.clearTimeout(this.saveTimeout);
            this.saveTimeout = undefined;
            await this.saveAllEntries();
        } else {
            await this._saveChain;
        }
    }

    getRequiredFiles(): Set<string> {
        const files = new Set<string>();
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                           'July', 'August', 'September', 'October', 'November', 'December'];

        const addDate = (d: Date) => {
            const y = d.getFullYear();
            const m = monthNames[d.getMonth()];
            files.add(`${y}${m}.json`);
        };

        const view = this.getEffectiveCalendarView();

        // Always add current date's month
        addDate(this.currentDate);

        if (view === 'Month') {
            // The 42-day grid starts in the previous month and usually ends in the next one
            const weekStart = this.plugin.settings.weekStartDay;
            const y = this.currentDate.getFullYear();
            const m = this.currentDate.getMonth();
            const firstDay = new Date(y, m, 1).getDay();
            const leading = (firstDay - weekStart + 7) % 7;
            const gridStart = new Date(y, m, 1);
            gridStart.setDate(1 - leading);
            const gridEnd = new Date(gridStart);
            gridEnd.setDate(gridStart.getDate() + 41);
            addDate(gridStart);
            addDate(gridEnd);
        } else if (view === 'Week' || view === 'List' || this.plugin.settings.calendarWeekActive) {
            const weekStart = this.plugin.settings.weekStartDay;
            const base = new Date(this.currentDate);
            const tDow = base.getDay();
            const diff = ((tDow - weekStart) + 7) % 7;
            const start = new Date(base);
            start.setDate(base.getDate() - diff);
            const end = new Date(start);
            end.setDate(start.getDate() + 6);

            addDate(start);
            addDate(end);
        } else if (view === '3day') {
            const base = new Date(this.currentDate);
            for (let i = 0; i < 3; i++) {
                const d = new Date(base);
                d.setDate(base.getDate() + i);
                addDate(d);
            }
        }
        // Day and Agenda views only need the current month's file for their visible range.
        // Events anchored in other months (multi-day spans, recurring series) are picked
        // up by loadAllEntries, which additionally reads every monthly file.
        return files;
    }

    /** Monthly files discovered by the last loadAllEntries (used so saves never drop out-of-view months). */
    loadedMonthFiles: Set<string> = new Set();
    /** Last-seen payload per monthly file, so saves rewrite only changed files. */
    _monthFileSnapshot: Map<string, string> = new Map();

    async loadAllEntries(forceDisk = false) {
        const files = this.getRequiredFiles();
        this.events = [];
        this.holderEvents = [];
        this.weeklyNotes = {};

        const currentFile = this.getMonthDataFilePath().split('/').pop();
        const prefetched = forceDisk ? null : await this.plugin.getPrefetchedEntries();
        const holderAggregate: DaybleEvent[] = [];
        const rawByFile = new Map<string, { events: DaybleEvent[]; weeklyNotes: Record<string, string> }>();
        let holderFromGlobal: DaybleEvent[] | null = null;

        if (prefetched) {
            this.loadedMonthFiles = new Set([...files, ...prefetched.files.keys()]);
            holderFromGlobal = prefetched.holder;
            for (const [filename, data] of prefetched.files) {
                if (data.events.length) this.events.push(...data.events);
                rawByFile.set(filename, {
                    events: data.events,
                    weeklyNotes: data.weeklyNotes,
                });
                if (!holderFromGlobal && data.holder) {
                    holderAggregate.push(...data.holder);
                }
                if (filename === currentFile) {
                    this.weeklyNotes = data.weeklyNotes;
                }
            }
        } else {
            // Discover files and read the global holder in parallel.
            const holderPromise = (async () => {
                try {
                    const holderFile = this.plugin.getDataFilePath('holder.json');
                    const hjson = await this.app.vault.adapter.read(holderFile);
                    const hdata = JSON.parse(hjson);
                    return Array.isArray(hdata?.holder) ? hdata.holder as DaybleEvent[] : null;
                } catch {
                    return null;
                }
            })();

            // Multi-day events are stored by start month and recurring series by
            // anchor month, so read every monthly file: otherwise spans into other
            // months (and repeats anchored earlier) never reach the visible views.
            const listPromise = (async () => {
                try {
                    const folder = this.plugin.settings.entriesFolder?.trim();
                    if (!folder) return;
                    const listed = await this.app.vault.adapter.list(folder);
                    for (const fp of listed.files) {
                        const base = fp.split('/').pop() || '';
                        if (/^\d{4}[A-Za-z]+\.json$/.test(base)) files.add(base);
                    }
                } catch { /* fall back to the required files */ }
            })();

            const [, holder] = await Promise.all([listPromise, holderPromise]);
            holderFromGlobal = holder;
            const fileList = Array.from(files);
            this.loadedMonthFiles = new Set(fileList);

            // Read all monthly files concurrently, then merge in stable file order.
            const fileResults = await Promise.all(fileList.map(async filename => {
                const file = this.plugin.getDataFilePath(filename);
                try {
                    const json = await this.app.vault.adapter.read(file);
                    const data = JSON.parse(json) as { events: DaybleEvent[], holder: DaybleEvent[], weeklyNotes?: Record<string, string>, lastModified?: string };
                    return { filename, data };
                } catch {
                    return null;
                }
            }));

            for (const result of fileResults) {
                if (!result) continue;
                const { filename, data } = result;
                if (data.events) {
                    this.events.push(...data.events);
                }
                rawByFile.set(filename, {
                    events: Array.isArray(data.events) ? data.events : [],
                    weeklyNotes: data.weeklyNotes || {},
                });
                if (!holderFromGlobal && Array.isArray(data.holder)) {
                    holderAggregate.push(...data.holder);
                }
                if (filename === currentFile) {
                    this.weeklyNotes = data.weeklyNotes || {};
                }
            }
        }
        
        const seen = new Set();
        this.events = this.events.filter(e => {
            const duplicate = seen.has(e.id);
            seen.add(e.id);
            return !duplicate;
        });

        const finalizeHolder = (list: DaybleEvent[]) => {
            const hSeen = new Set<string>();
            const dedup: DaybleEvent[] = [];
            for (let i = list.length - 1; i >= 0; i--) {
                const h = list[i];
                if (!h || !h.id) continue;
                if (hSeen.has(h.id)) continue;
                hSeen.add(h.id);
                dedup.unshift(h);
            }
            return dedup;
        };
        if (holderFromGlobal) {
            this.holderEvents = finalizeHolder(holderFromGlobal);
        } else {
            this.holderEvents = finalizeHolder(holderAggregate);
        }

        // Snapshot of what each file holds (with the resolved global holder),
        // so saves can skip files whose content did not actually change.
        this._monthFileSnapshot = new Map();
        for (const [fn, raw] of rawByFile) {
            this._monthFileSnapshot.set(fn, JSON.stringify({
                events: raw.events,
                holder: this.holderEvents,
                weeklyNotes: raw.weeklyNotes,
            }));
        }
    }

    /** Saves are queued so overlapping edits can never interleave file writes. */
    async saveAllEntries(): Promise<void> {
        const run = this._saveChain.then(() => this.performSaveAllEntries());
        this._saveChain = run.catch(() => undefined);
        await run;
    }

    private async performSaveAllEntries(): Promise<void> {
        const folder = this.plugin.settings.entriesFolder?.trim();
        if (!folder) { new StorageFolderNotSetModal(this.app).open(); return; }
        try { await this.app.vault.adapter.stat(folder); }
        catch { new StorageFolderNotSetModal(this.app).open(); return; }

        const filesToSave = this.getRequiredFiles();
        // Memory holds events from every loaded month file, so every one of
        // those files must be rewritten (otherwise deletions in out-of-view
        // months would silently resurrect on the next load).
        for (const f of this.loadedMonthFiles) filesToSave.add(f);
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                           'July', 'August', 'September', 'October', 'November', 'December'];

        const getFilenameForDate = (dateStr: string) => {
             // Parse date-only strings as local dates; `new Date('YYYY-MM-DD')` is UTC
             // and lands on the previous day in negative-offset timezones.
             const d = parseDateString(dateStr);
             if (!d) return null;
             const y = d.getFullYear();
             const m = monthNames[d.getMonth()];
             return `${y}${m}.json`;
        };

        const currentFile = this.getMonthDataFilePath().split('/').pop();

        // loadAllEntries reads every monthly file into this.events, so
        // partitioning below covers all of them: files whose events were all
        // deleted are rewritten empty and cannot resurrect on the next load.
        
        // Partition events by target filename
        const eventsByFile: Record<string, DaybleEvent[]> = {};
        
        // Initialize arrays for known files
        filesToSave.forEach(f => eventsByFile[f] = []);
        
        const orphanEvents: DaybleEvent[] = [];

        this.events.forEach(ev => {
            let targetFile = currentFile; // Default to current file if no date
            if (ev.date) {
                targetFile = getFilenameForDate(ev.date) || currentFile;
            } else if (ev.startDate) {
                targetFile = getFilenameForDate(ev.startDate) || currentFile;
            }
            
            if (targetFile) {
                if (!eventsByFile[targetFile]) eventsByFile[targetFile] = [];
                eventsByFile[targetFile].push(ev);
            } else {
                orphanEvents.push(ev);
            }
        });
        
        // Events moved to a month outside the loaded set land in a dynamically
        // added target file below, so no data is lost.
        
        // Save each file
        for (const filename of Object.keys(eventsByFile)) {
            const fileEvents = eventsByFile[filename];
            const isCurrent = filename === currentFile;
            
            const file = this.plugin.getDataFilePath(filename);

            // Weekly notes are per-file; re-read non-current files so notes
            // edited outside this view are preserved.
            
            let holderToSave: DaybleEvent[] = [];
            let notesToSave: Record<string, string> = {};
            
            // Write the same holder list to all files to keep it global
            holderToSave = this.holderEvents;
            // Weekly notes are per-file; preserve existing notes for non-current files
            if (isCurrent) {
                notesToSave = this.weeklyNotes;
            } else {
                try {
                    if (await this.app.vault.adapter.exists(file)) {
                        const json = await this.app.vault.adapter.read(file);
                        const data = JSON.parse(json);
                        notesToSave = data.weeklyNotes || {};
                }
            } catch { /* ignore */ }
        }

            const data = {
                events: fileEvents,
                holder: holderToSave,
                weeklyNotes: notesToSave,
                lastModified: new Date().toISOString()
            };

            // Skip files whose content did not change (ignoring lastModified):
            // with every month loaded, blind rewrites stall saves and spam sync.
            const unchangedKey = JSON.stringify({
                events: fileEvents,
                holder: holderToSave,
                weeklyNotes: notesToSave,
            });
            if (this._monthFileSnapshot.get(filename) === unchangedKey) continue;

            try {
                const jsonStr = JSON.stringify(data, null, 2);
                await this.app.vault.adapter.write(file, jsonStr);
                this._monthFileSnapshot.set(filename, unchangedKey);
            } catch (error) {
                console.error(`Dayble Calendar: failed to save ${file}`, error);
            }
        }

        const holderFile = this.plugin.getDataFilePath('holder.json');
        try {
            const hdata = {
                holder: this.holderEvents,
                lastModified: new Date().toISOString()
            };
            const hjsonStr = JSON.stringify(hdata, null, 2);
            await this.app.vault.adapter.write(holderFile, hjsonStr);
        } catch (error) {
            console.error(`Dayble Calendar: failed to save ${holderFile}`, error);
        }
        this.plugin.invalidateEntriesCache();
    }

    focusToday() {
        this.currentDate = new Date();
        this.listSelectedDate = formatDateString(this.currentDate);
        void this.loadAllEntries().then(() => { void this.render(); });
    }

    shiftMonth(delta: number) {
        const view = this.getEffectiveCalendarView();
        if (view === 'Week') {
            this.currentDate.setDate(this.currentDate.getDate() + (delta * 7));
        } else if (view === 'List') {
            const shifted = addDaysToDateString(this.listSelectedDate, delta * 7) ?? formatDateString(this.currentDate);
            this.listSelectedDate = shifted;
            this.currentDate = parseDateString(shifted) ?? new Date();
        } else if (view === '3day') {
            this.currentDate.setDate(this.currentDate.getDate() + delta);
        } else if (view === 'Day') {
            this.currentDate.setDate(this.currentDate.getDate() + delta);
        } else if (view === 'Agenda') {
            // Explicitly shift by month for Agenda view
            const d = new Date(this.currentDate);
            d.setMonth(d.getMonth() + delta);
            this.currentDate = d;
        } else {
            const d = new Date(this.currentDate);
            d.setMonth(d.getMonth() + delta);
            this.currentDate = d;
        }
        void this.loadAllEntries().then(() => { void this.render(); });
    }

    /** True when Obsidian is running on a mobile device (.is-mobile on <body> or <html>). */
    private isMobileDevice(): boolean {
        return document.body.classList.contains('is-mobile')
            || document.documentElement.classList.contains('is-mobile');
    }

    /**
     * The two-column layout is forced when the setting is on AND the screen is either
     * running on mobile (.is-mobile) or very narrow (<= 700px, the same breakpoint the
     * plugin uses for its mobile header layout).
     */
    private isMobileTwoColumnActive(): boolean {
        if (!this.plugin.settings.mobileTwoColumnGrid) return false;
        return this.isMobileDevice() || window.innerWidth <= 700;
    }

    /**
     * Obsidian's mobile navbar floats over the bottom of the view, which hides the last row
     * of the grid. Give the calendar scroller extra bottom padding (forced from JS so it
     * doesn't depend on stylesheet order), including the device's safe-area inset.
     */
    private applyMobileBottomPadding(): void {
        if (!this.calendarEl) return;
        if (this.isMobileDevice()) {
            this.calendarEl.setCssProps({
                'padding-bottom': 'calc(var(--dayble-mobile-bottom-pad, 56px) + env(safe-area-inset-bottom, 0px))'
            });
        } else {
            this.calendarEl.style.removeProperty('padding-bottom');
        }
    }

    /**
     * Forces the 2-column template straight onto the grid element as an inline style so it
     * always wins over the base 7-column CSS. Cleared (back to the stylesheet) when inactive.
     */
    private setMobileTwoColumnGridStyles(active: boolean): void {
        if (!this.gridEl) return;
        if (active) {
            this.gridEl.setCssProps({
                'grid-template-columns': 'repeat(2, minmax(var(--dayble-cell-min-width, 0px), 1fr))',
                // The weekday header row is hidden in this mode, so don't pull the grid under the toolbar
                'margin-top': '0px'
            });
        } else {
            this.gridEl.style.removeProperty('grid-template-columns');
            this.gridEl.style.removeProperty('margin-top');
        }
    }

    /**
     * Day number text for the mobile two-column layout, formatted with the user's
     * moment format ('ddd D' -> "SUN 1"). Falls back to the plain day of month.
     */
    private formatMobileDayNumber(date: Date): string {
        const fallback = String(date.getDate());
        const fmt = this.plugin.settings.mobileDayDateFormat?.trim();
        if (!fmt) return fallback;
        try {
            return moment(date).format(fmt) || fallback;
        } catch {
            return fallback;
        }
    }

    async render(titleEl?: HTMLElement) {
        if (!this.gridEl || !this.calendarEl) return;
        if (this.dayModeTodayModal) {
            this.dayModeTodayModal.onClose();
            this.dayModeTodayModal = undefined;
        }
        if (this._dayModeRO) {
            this._dayModeRO.disconnect();
            this._dayModeRO = undefined;
        }
        if (this._dayMode3ROs) {
            this._dayMode3ROs.forEach(ro => ro.disconnect());
            this._dayMode3ROs = [];
        }
        if (this.rootEl) {
            this.rootEl.setCssProps({
                '--event-border-radius': `${this.plugin.settings.eventBorderRadius ?? 6}px`,
                '--day-cell-radius': `${this.plugin.settings.dayCellRadius ?? 8}px`,
                '--day-cell-padding-vertical': `${this.plugin.settings.dayCellPaddingVertical ?? this.plugin.settings.dayCellPadding ?? 8}px`,
                '--day-cell-padding-horizontal': `${this.plugin.settings.dayCellPaddingHorizontal ?? this.plugin.settings.dayCellPadding ?? 8}px`,
                '--dayble-cell-height': `${this.getDayCellHeight()}px`,
                '--dayble-past-date-image-max-height': `${this.plugin.settings.pastDateImageMaxHeight ?? 80}px`,
                '--event-vertical-padding': `${this.plugin.settings.eventVerticalPadding ?? 8}px`,
                '--event-horizontal-padding': `${this.plugin.settings.eventHorizontalPadding ?? 12}px`
            });
            const minW = this.plugin.settings.dayCellMinWidth ?? 0;
            if (minW > 0) {
                this.rootEl.setCssProps({ '--dayble-cell-min-width': `${minW}px` });
            } else {
                this.rootEl.style.removeProperty('--dayble-cell-min-width');
            }
            if (this.isMobileTwoColumnActive()) {
                this.rootEl.addClass('dayble-mobile-2col');
            } else {
                this.rootEl.removeClass('dayble-mobile-2col');
            }
        }
        if (this.weeklyNotesEl) {
            this.weeklyNotesEl.remove();
            this.weeklyNotesEl = undefined;
        }
        // Reset grid style is handled by CSS classes and inline elements

        const view = this.getEffectiveCalendarView();
        if (view === 'List' && this.lastRenderedView !== 'List') {
            this.listSelectedDate = formatDateString(new Date());
        }
        this.lastRenderedView = view;
        if (this.viewSelectEl) {
            const available = this.getAvailableCalendarViews();
            const currentOptions = Array.from(this.viewSelectEl.options).map(opt => opt.value);
            if (currentOptions.length !== available.length || available.some((item, index) => item.value !== currentOptions[index])) {
                this.viewSelectEl.empty();
                available.forEach(({ value: mode, label }) => {
                    this.viewSelectEl.createEl('option', { text: label, value: mode });
                });
            }
            this.viewSelectEl.value = view;
        }

        const viewClasses = ['dayble-week-mode', 'dayble-3day-mode', 'dayble-day-mode', 'dayble-agenda-mode', 'dayble-list-mode', 'dayble-month-mode'];
        this.gridEl.removeClass(...viewClasses);
        this.calendarEl.removeClass(...viewClasses);

        // Force the 2-column layout as an inline style on mobile (.is-mobile) or very narrow
        // screens; month + week only, every other view clears it back to the stylesheet.
        this.setMobileTwoColumnGridStyles(
            (view === 'Month' || view === 'Week') && this.isMobileTwoColumnActive()
        );
        // Keep the last row clear of the floating mobile navbar.
        this.applyMobileBottomPadding();

        if (view === 'Week') {
            this.gridEl.addClass('dayble-week-mode');
            this.calendarEl.addClass('dayble-week-mode');
            await this.renderWeekView(titleEl);
        } else if (view === '3day') {
            this.gridEl.addClass('dayble-3day-mode');
            this.calendarEl.addClass('dayble-3day-mode');
            this.render3DayView(titleEl);
        } else if (view === 'Day') {
            this.gridEl.addClass('dayble-day-mode');
            this.calendarEl.addClass('dayble-day-mode');
            this.renderDayView(titleEl);
        } else if (view === 'Agenda') {
            this.gridEl.addClass('dayble-agenda-mode');
            this.calendarEl.addClass('dayble-agenda-mode');
            this.renderAgendaView(titleEl);
        } else if (view === 'List') {
            this.gridEl.addClass('dayble-list-mode');
            this.calendarEl.addClass('dayble-list-mode');
            this.renderListView(titleEl);
        } else {
            this.gridEl.addClass('dayble-month-mode');
            this.calendarEl.addClass('dayble-month-mode');
            this.renderMonthView(titleEl);
        }

        // Post-render: The lane walls inside the event container act as spacers,
        // so we don't need manual margin adjustments anymore.
    }

    calculateLongEventLanes(longEvents: DaybleEvent[], unitParams?: { lanesPerEvent: number, lanesPerGap: number, lanesPerDesc: number, lanesPerIcon: number, liBottomGapReduceUnits?: number }): { eventLanes: Map<string, number>, maxLanesByDate: Record<string, number> } {
        const eventLanes = new Map<string, number>();
        const maxLanesByDate: Record<string, number> = {};
        const occupiedLanesByDate = new Map<string, Set<number>>();
        
        const { 
            lanesPerEvent = 7, // LN
            lanesPerGap = 1, // LN
            lanesPerDesc = 5, // LN
            lanesPerIcon = 0, // LN
            liBottomGapReduceUnits = 1 // LN new: reduce bottom gap units for LI
        } = unitParams || {};

        const isWeekView = this.getEffectiveCalendarView() === 'Week';

        // Sort long events: earlier start date first, then longer duration first
        const sorted = [...longEvents].sort((a, b) => {
            const startA = parseDateString(a.startDate || '')?.getTime() ?? 0;
            const startB = parseDateString(b.startDate || '')?.getTime() ?? 0;
            const durA = diffDaysBetween(a.endDate || '', a.startDate || '');
            const durB = diffDaysBetween(b.endDate || '', b.startDate || '');

            // Longest duration first
            if (durA !== durB) return durB - durA;
            // Then by start date
            return startA - startB;
        });

        sorted.forEach(ev => {
            if (!ev.startDate || !ev.endDate) return;
            const start = parseDateString(ev.startDate);
            const end = parseDateString(ev.endDate);
            if (!start || !end) return;
            const dates: string[] = [];
            for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
                dates.push(formatDateString(d));
            }

            const hasDescription = this.getEventDescriptionText(ev).trim().length > 0;
            const iconPlacement = this.getEffectiveIconPlacement(isWeekView);
            const iconsHidden = iconPlacement === 'none' || iconPlacement === 'hidden';
            const isVerticalIcon = (iconPlacement === 'top' || iconPlacement === 'top-left' || iconPlacement === 'top-right' || 
                                   iconPlacement === 'bottom' || iconPlacement === 'bottom-left' || iconPlacement === 'bottom-right');
            
            const category = this.plugin.settings.eventCategories?.find(c => c.id === ev.categoryId);
            const state = ev.stateId ? (this.plugin.settings.eventStates || []).find(s => s.id === ev.stateId) : null;
            const iconToUse = (state && state.icon) || ev.icon || (category?.icon || '');
            const hasVerticalIcon = !iconsHidden && isVerticalIcon && iconToUse;
            const hasIcon = !!iconToUse && !iconsHidden; // LN

            let extraLanes = 0;
            if (hasDescription) extraLanes += lanesPerDesc; // LN
            if (hasVerticalIcon) extraLanes += lanesPerIcon; // LN

            let gapUnits = lanesPerGap; // LN
            if (hasIcon && !hasDescription) {
                gapUnits = Math.max(0, lanesPerGap - liBottomGapReduceUnits); // LN
            }
            const lanesNeeded = lanesPerEvent + gapUnits + extraLanes; // LN

            let lane = 0;
            while (true) {
                let laneAvailable = true;
                for (const date of dates) {
                    const occupied = occupiedLanesByDate.get(date);
                    if (occupied) {
                        for (let i = 0; i < lanesNeeded; i++) {
                            if (occupied.has(lane + i)) {
                                laneAvailable = false;
                                break;
                            }
                        }
                    }
                    if (!laneAvailable) break;
                }
                if (laneAvailable) break;
                lane++;
            }

            eventLanes.set(ev.id, lane);
            for (const date of dates) {
                if (!occupiedLanesByDate.has(date)) occupiedLanesByDate.set(date, new Set());
                const occupied = occupiedLanesByDate.get(date);
                for (let i = 0; i < lanesNeeded; i++) {
                    occupied.add(lane + i);
                }
                maxLanesByDate[date] = Math.max(maxLanesByDate[date] || 0, lane + lanesNeeded);
            }
        });
        
        return { eventLanes, maxLanesByDate };
    }

    /** Constant day-cell height (min and max), with migration from legacy max-height. */
    getDayCellHeight(): number {
        const s = this.plugin.settings;
        if (typeof s.dayCellHeight === 'number') return Math.max(1, s.dayCellHeight);
        if (typeof s.dayCellMaxHeight === 'number' && s.dayCellMaxHeight > 0) return s.dayCellMaxHeight;
        return DEFAULT_SETTINGS.dayCellHeight ?? 160;
    }

    /** Apply month-cell scrolling and bottom-fade state without waiting for the deferred long-event pass. */
    syncDayCellOverflow(cells?: HTMLElement[]): void {
        if (!this.gridEl) return;
        const isMonth = this.gridEl.hasClass('dayble-month-mode');
        const cellList = cells ?? Array.from(this.gridEl.querySelectorAll<HTMLElement>('.dayble-day'));
        const cellHeight = this.getDayCellHeight();
        const syncFade = (container: HTMLElement) => {
            if (!isMonth) {
                container.classList.remove('dayble-scroll-fade', 'dayble-scroll-fade-bottom');
                return;
            }
            const scrollable = container.scrollHeight > container.clientHeight + 1;
            const atBottom = container.scrollTop + container.clientHeight >= container.scrollHeight - 1;
            container.classList.toggle('dayble-scroll-fade', scrollable);
            container.classList.toggle('dayble-scroll-fade-bottom', scrollable && !atBottom);
        };
        cellList.forEach(cell => {
            const container = cell.querySelector<HTMLElement>('.dayble-event-container');
            if (!container) return;
            if (!isMonth) {
                cell.style.removeProperty('--dayble-cell-height');
                cell.removeClass('dayble-cell-max');
                container.removeClass('dayble-scroll-y', 'dayble-scroll-x-hidden');
                container.addClass('dayble-overflow-visible');
                syncFade(container);
                return;
            }
            cell.setCssProps({ '--dayble-cell-height': `${cellHeight}px` });
            cell.addClass('dayble-cell-max');
            container.removeClass('dayble-overflow-visible');
            container.addClass('dayble-scroll-y', 'dayble-scroll-x-hidden');
            if (container.dataset.daybleFadeBound !== '1') {
                container.dataset.daybleFadeBound = '1';
                container.addEventListener('scroll', () => syncFade(container), { passive: true });
            }
            syncFade(container);
            requestAnimationFrame(() => syncFade(container));
        });
    }

    /** Capture current day-cell heights so post-drop growth/shrink can be animated. */
    captureDayHeights(): Map<string, number> {
        const m = new Map<string, number>();
        this.gridEl?.querySelectorAll('.dayble-day[data-date]').forEach(el => {
            const d = (el as HTMLElement).dataset.date;
            if (d) m.set(d, (el as HTMLElement).offsetHeight);
        });
        return m;
    }

    clearDropIndicators() {
        this.gridEl?.querySelectorAll('.dayble-drop-placeholder, .dayble-drop-indicator').forEach(el => el.remove());
    }

    /**
     * Show the insertion line in the hovered day cell while dragging.
     */
    showDropIndicator(cell: HTMLElement, target?: EventTarget | null, clientY?: number) {
        const container = cell.querySelector<HTMLElement>('.dayble-event-container');
        if (!container || !this.gridEl) return;
        const dragging = this.gridEl.querySelector<HTMLElement>('.dayble-dragging')
            ?? document.querySelector<HTMLElement>('.dayble-holder-list .dayble-dragging');
        // Only one indicator at a time — remove stale ones in other cells.
        this.gridEl.querySelectorAll('.dayble-drop-indicator').forEach(el => {
            if (!container.contains(el)) el.remove();
        });
        let line = container.querySelector<HTMLElement>(':scope > .dayble-drop-indicator');
        if (!line) {
            line = document.createElement('div');
            line.className = 'dayble-drop-indicator';
            container.appendChild(line);
        }
        const targetEvent = target instanceof HTMLElement ? target.closest<HTMLElement>('.dayble-event') : null;
        const validTarget = targetEvent && targetEvent.parentElement === container && targetEvent !== dragging ? targetEvent : null;
        const containerRect = container.getBoundingClientRect();
        let top = 0;
        if (validTarget && typeof clientY === 'number') {
            const rect = validTarget.getBoundingClientRect();
            const above = clientY < rect.top + rect.height / 2;
            top = (above ? rect.top : rect.bottom) - containerRect.top + container.scrollTop;
        } else {
            const events = Array.from(container.querySelectorAll<HTMLElement>('.dayble-event'))
                .filter(ev => ev !== dragging);
            const last = events.length ? events[events.length - 1] : null;
            top = last
                ? last.getBoundingClientRect().bottom - containerRect.top + container.scrollTop + 4
                : 0;
        }
        line.setCssProps({ top: `${Math.max(0, top)}px` });
    }

    /** Resolve the drop order from the indicator's current visual position. */
    getDropPlacement(scope: HTMLElement): { targetId: string | null; insertBefore: boolean } {
        const container = scope.classList.contains('dayble-event-container')
            ? scope
            : scope.querySelector<HTMLElement>('.dayble-event-container');
        if (!container) return { targetId: null, insertBefore: false };
        const line = container.querySelector<HTMLElement>(':scope > .dayble-drop-indicator');
        const events = Array.from(container.querySelectorAll<HTMLElement>('.dayble-event'))
            .filter(ev => !ev.classList.contains('dayble-dragging'));
        if (!line || events.length === 0) return { targetId: null, insertBefore: false };
        const containerRect = container.getBoundingClientRect();
        const lineTop = parseFloat(line.style.top || '0');
        for (const ev of events) {
            const evTop = ev.getBoundingClientRect().top - containerRect.top + container.scrollTop;
            if (lineTop <= evTop + 1) return { targetId: ev.dataset.id ?? null, insertBefore: true };
        }
        return { targetId: events[events.length - 1].dataset.id ?? null, insertBefore: false };
    }

    /** Place a dropped event before/after the hovered target event, or at the end of the day. */
    placeDroppedEvent(eventId: string, dayDate: string, targetId: string | null, insertBefore: boolean): void {
        const matches = (a?: string, b?: string) => !!a && !!b && (a === b || baseIdOf(a) === baseIdOf(b));
        const movedIdx = this.events.findIndex(ev => matches(ev.id, eventId));
        if (movedIdx === -1) return;
        const [moved] = this.events.splice(movedIdx, 1);
        if (targetId) {
            const targetIdx = this.events.findIndex(ev => matches(ev.id, targetId));
            if (targetIdx !== -1) {
                this.events.splice(insertBefore ? targetIdx : targetIdx + 1, 0, moved);
                return;
            }
        }
        let lastDayIdx = -1;
        this.events.forEach((ev, idx) => { if (ev.date === dayDate) lastDayIdx = idx; });
        if (lastDayIdx !== -1) this.events.splice(lastDayIdx + 1, 0, moved);
        else this.events.push(moved);
    }

    /** Re-render immediately after a drag-drop. */
    async smoothRerenderAfterDrop(_before?: Map<string, number>) {
        this.clearDropIndicators();
        this.gridEl?.querySelectorAll('.dayble-drag-over').forEach(el => el.removeClass('dayble-drag-over'));
        await this.render();
        this._dragBeforeHeights = undefined;
        this._dragElHeight = undefined;
    }

    async renderWeekView(titleEl?: HTMLElement): Promise<void> {
        let monthLabel = '';
        const weekStartSetting = this.plugin.settings.weekStartDay;
        const baseDate = new Date(this.currentDate);
        const tDow = baseDate.getDay();
        const diffDays = ((tDow - weekStartSetting) + 7) % 7;
        const startOfWeek = new Date(baseDate);
        startOfWeek.setDate(baseDate.getDate() - diffDays);
        const endOfWeek = new Date(startOfWeek);
        endOfWeek.setDate(startOfWeek.getDate() + 6);

        const format = this.plugin.settings.weekTitleFormat || 'month_year';
        if (format === 'month_year') {
            monthLabel = this.currentDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });
        } else if (format === 'week_number') {
            monthLabel = `Week ${moment(this.currentDate).isoWeek()}`;
        } else if (format === 'full_range') {
            monthLabel = `${moment(startOfWeek).format('MMMM D')} to ${moment(endOfWeek).format('MMMM D')}`;
        } else if (format === 'short_range') {
            monthLabel = `${moment(startOfWeek).format('MMM D')} to ${moment(endOfWeek).format('MMM D')}`;
        } else if (format === 'full_range_hyphen') {
            monthLabel = `${moment(startOfWeek).format('MMMM D')} - ${moment(endOfWeek).format('MMMM D')}`;
        } else if (format === 'short_range_hyphen') {
            monthLabel = `${moment(startOfWeek).format('MMM D')} - ${moment(endOfWeek).format('MMM D')}`;
        }

        if (this.monthTitleEl) this.monthTitleEl.setText(monthLabel);
        
        // Update week toggle button active state
        if (this.weekToggleBtn) {
            if (this.plugin.settings.calendarWeekActive) this.weekToggleBtn.addClass('active');
            else this.weekToggleBtn.removeClass('active');
        }

        this.gridEl.empty();
        this.weekHeaderEl.empty();
        
        const weekStart = weekStartSetting;
        const start = startOfWeek;
        const expandedEvents = this.getExpandedEvents(moment(start), moment(endOfWeek));

        // Header (skipped in the mobile two-column layout, where the weekday moves onto each date)
        if (!this.isMobileTwoColumnActive()) {
            const header = this.weekHeaderEl.createDiv({ cls: 'dayble-grid-header' });
            const days = ['sun','mon','tue','wed','thu','fri','sat'];
            const ordered = days.slice(weekStart).concat(days.slice(0, weekStart));
            ordered.forEach(d => header.createDiv({ text: d, cls: 'dayble-grid-header-cell' }));
        }

        // Filter long events for week view
        // let longEventsPreset = this.events.filter(ev => ev.startDate && ev.endDate && ev.startDate !== ev.endDate);
        // if (this.plugin.settings.onlyShowPinnedEventsWeek) {
        //     longEventsPreset = longEventsPreset.filter(ev => ev.pinned);
        // }

        // Pre-calculate long event lanes (reused from month view logic)
        // const vPadding = this.plugin.settings.eventVerticalPadding ?? 8;
        // const segmentHeight = 24 + (vPadding * 2);
        // const segmentGap = 4;
        // const LANE_UNIT_HEIGHT = 4;
        // const lanesPerEvent = Math.ceil(segmentHeight / LANE_UNIT_HEIGHT);
        // const lanesPerGap = Math.ceil(segmentGap / LANE_UNIT_HEIGHT);
        // const lanesPerDesc = 5;
        // const lanesPerIcon = 7;

        // const { maxLanesByDate } = this.calculateLongEventLanes(longEventsPreset, { lanesPerEvent, lanesPerGap, lanesPerDesc, lanesPerIcon });
        // const countsByDate = maxLanesByDate;

        // Grid
        const fragment = document.createDocumentFragment();
        
        for (let i = 0; i < 7; i++) {
            const d = new Date(start);
            d.setDate(start.getDate() + i);
            const yy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            const fullDate = `${yy}-${mm}-${dd}`;
            
            const cell = fragment.createDiv({ cls: 'dayble-day' });
            cell.setAttr('data-date', fullDate);

            const dayHeader = cell.createDiv({ cls: 'dayble-day-header' });
            const dayLabel = this.isMobileTwoColumnActive()
                ? this.formatMobileDayNumber(d)
                : String(d.getDate());
            const weekDayNumberEl = dayHeader.createDiv({ cls: 'dayble-day-number', text: dayLabel });
            this.attachDailyNoteOpener(weekDayNumberEl, fullDate);

            const t = new Date();
            const todayStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
            const isToday = d.getDate() === t.getDate() && d.getMonth() === t.getMonth() && d.getFullYear() === t.getFullYear();
            const isPast = fullDate < todayStr;
            const pastShowImage = this.plugin.settings.pastDateShowImage ?? false;
            const pastHideEvents = this.plugin.settings.pastDateHideEvents ?? false;
            const pastScope = this.plugin.settings.pastDateScope ?? 'months';
            const shouldApplyPastBehavior = isPast && (pastShowImage || pastHideEvents) && (pastScope === 'weeks' || pastScope === 'both');

            // Always mark days that have already passed so they can be styled,
            // regardless of the "past date behavior" setting.
            if (isPast) {
                cell.addClass('dayble-past');
            }
            
            if (shouldApplyPastBehavior) {
                cell.addClass('dayble-past-date');
                const dimOpacity = this.plugin.settings.dimPastEvents ?? 0.75;
                cell.setCssProps({ '--dim-past-events-opacity': String(dimOpacity) });
            }
            
            if (isToday) {
                cell.addClass('dayble-current-day');
            }

            const longContainer = cell.createDiv({ cls: 'dayble-long-container' });
            longContainer.addClass('db-long-container');
            
            const container = cell.createDiv({ cls: 'dayble-event-container' });
            
            // Create lane walls container for intelligent stacking
            container.createDiv({ cls: 'dayble-lane-walls' });

            if (shouldApplyPastBehavior && pastShowImage) {
                this.renderPastDateCellImage(container, fullDate, cell);
            }
            if (!(shouldApplyPastBehavior && pastHideEvents)) {
                let dayEvents = expandedEvents.filter(e => e.date === fullDate);
                if (this.plugin.settings.onlyShowPinnedEventsWeek) {
                    dayEvents = dayEvents.filter(e => e.pinned);
                }
                dayEvents.forEach(e => container.appendChild(this.createEventItem(e, false, false, false, false, false, true)));
            }
            
            // Drag and Drop (reused optimized logic from month view)
            container.ondragover = (e) => { 
                e.preventDefault();
            };

            container.ondragleave = (e) => { 
                if (e.target === container) {
                    container.querySelectorAll('.dayble-drop-indicator').forEach(el => el.remove());
                }
            };

            container.ondrop = async (e) => {
                e.preventDefault();
                const id = e.dataTransfer?.getData('text/plain');
                if (!id || e.dataTransfer?.getData('dayble-source') !== 'calendar') return;
                
                const draggedEl = document.querySelector(`[data-id="${id}"]`);
                if (!draggedEl) return;
                
                const draggedContainer = draggedEl.closest('.dayble-event-container');
                if (draggedContainer !== container) return;
                
                const placement = this.getDropPlacement(container);
                container.querySelectorAll(':scope > .dayble-drop-indicator').forEach(el => el.remove());
                
                const targetEvent = placement.targetId
                    ? Array.from(container.querySelectorAll<HTMLElement>('.dayble-event'))
                        .find(el => el.dataset.id === placement.targetId) ?? null
                    : null;
                if (!targetEvent || targetEvent === draggedEl) return;
                
                if (placement.insertBefore) {
                    container.insertBefore(draggedEl, targetEvent);
                } else {
                    targetEvent.after(draggedEl);
                }
                
                // Reorder logic
                const allEventEls = Array.from(container.querySelectorAll('.dayble-event'));
                const newOrder = allEventEls.map(el => (el as HTMLElement).dataset.id).filter(Boolean);
                
                const dayDate = fullDate;
                const dayEventIndices: number[] = [];
                this.events.forEach((ev, idx) => {
                    if (ev.date === dayDate) dayEventIndices.push(idx);
                });
                
                const eventIdToIndex = new Map<string, number>();
                newOrder.forEach((eventId, idx) => eventIdToIndex.set(eventId, idx));
                
                dayEventIndices.sort((a, b) => {
                    const idA = this.events[a].id || '';
                    const idB = this.events[b].id || '';
                    const orderA = eventIdToIndex.get(idA) ?? 999;
                    const orderB = eventIdToIndex.get(idB) ?? 999;
                    return orderA - orderB;
                });
                
                const reorderedEvents: DaybleEvent[] = [];
                let dayEventIdx = 0;
                this.events.forEach((ev, idx) => {
                    if (ev.date === dayDate) {
                        reorderedEvents.push(this.events[dayEventIndices[dayEventIdx]]);
                        dayEventIdx++;
                    } else {
                        reorderedEvents.push(ev);
                    }
                });
                
                this.events = reorderedEvents;
                void this.saveAllEntries().catch(() => new Notice('Failed to save event changes'));
                e.stopPropagation();
            };
            
            // Drop on cell (move from holder or other day) — week view
            cell.ondragover = (e) => { e.preventDefault(); cell.addClass('dayble-drag-over'); this.showDropIndicator(cell, e.target, e.clientY); };
            cell.ondragleave = (e) => {
                if (e.relatedTarget && cell.contains(e.relatedTarget as Node)) return;
                cell.removeClass('dayble-drag-over');
                cell.querySelectorAll('.dayble-drop-placeholder, .dayble-drop-indicator').forEach(el => el.remove());
            };
            cell.ondrop = async (e) => {
                e.preventDefault();
                cell.removeClass('dayble-drag-over');
                const id = e.dataTransfer?.getData('text/plain');
                const src = e.dataTransfer?.getData('dayble-source');
                if (!id) { this.clearDropIndicators(); return; };
                const before = this._dragBeforeHeights ?? this.captureDayHeights();
                const { targetId, insertBefore } = this.getDropPlacement(cell);
                
                if (src === 'holder') {
                    const hIdx = this.holderEvents.findIndex(ev => ev.id === id);
                    if (hIdx !== -1) {
                        const evn = this.holderEvents.splice(hIdx, 1)[0];
                        evn.date = fullDate;
                        evn.startDate = fullDate;
                        evn.endDate = fullDate;
                        // Dropping into a pinned-only layout has to pin, otherwise the event
                        // saves fine and is then filtered straight back out of the view.
                        if (this.plugin.newEventsDefaultPinned()) evn.pinned = true;
                        this.reanchorRecurrence(evn);
                        this.events.push(evn);
                        this.placeDroppedEvent(evn.id, fullDate, targetId, insertBefore);
                        this.renderHolder();
                        await this.smoothRerenderAfterDrop(before);
                        void this.saveAllEntries().catch(() => new Notice('Failed to save event changes'));
                        return;
                    }
                } else if (src === 'calendar') {
                     // Move from another day
                     const idx = this.events.findIndex(ev => ev.id === id || ev.id === baseIdOf(id));
                     if (idx !== -1) {
                         const ev = this.events[idx];
                         const prevStart = ev.startDate || ev.date;
                         // Check if moving to same day (already handled by container.ondrop)
                         if (ev.date !== fullDate || ev.startDate !== fullDate) {
                             if (ev.startDate && ev.endDate && ev.startDate !== ev.endDate) {
                                 const span = diffDaysBetween(ev.endDate, ev.startDate);
                                 ev.startDate = fullDate;
                                 ev.endDate = addDaysToDateString(fullDate, span) ?? fullDate;
                                 ev.date = undefined;
                             } else {
                                 ev.date = fullDate;
                                 ev.startDate = fullDate;
                                 ev.endDate = fullDate;
                             }
                             this.reanchorRecurrence(ev, prevStart, id);
                             this.placeDroppedEvent(ev.id, fullDate, targetId, insertBefore);
                             await this.smoothRerenderAfterDrop(before);
                             void this.saveAllEntries().catch(() => new Notice('Failed to save event changes'));
                             return;
                         }
                     }
                }
                this.clearDropIndicators();
            };

            // Interactions
            cell.onclick = async (ev) => {
                if (Date.now() < this._suppressClicksUntil) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    return;
                }
                if (shouldApplyPastBehavior && pastShowImage) return;
                const target = ev.target as HTMLElement;
                // Any part of the cell that isn't an event creates an event — the day number
                // and the today button stop propagation on their own. Checking the container
                // instead would miss empty cells, whose container has no height.
                if (!target.closest('.dayble-event')) {
                    const startTime = this.prefillStartTimeFor(fullDate);
                    await this.openEventModal(undefined, fullDate, undefined, startTime, undefined, this.plugin.settings.onlyShowPinnedEventsWeek, true);
                }
            };
            
            cell.onmousedown = (ev) => {
                if ((ev).button !== 0) return;
                const target = ev.target as HTMLElement;
                if (target.closest('.dayble-event')) return;
                if (this.isDragging) return;
                if (shouldApplyPastBehavior && pastShowImage) return;
                this.startSelection(fullDate, cell);
            };
            
            cell.onmouseover = () => {
                if (this.isSelecting && !this.isDragging) this.updateSelection(fullDate);
            };
            
            if (!this.plugin.settings.disableTouchSupport && !(shouldApplyPastBehavior && pastShowImage)) {
                this.addTouchRangeSelection(cell, fullDate);
            }
        }
        
        this.gridEl.appendChild(fragment);
        
        // Render long events
        // Prepare overlay for long events; hide it until positions are computed
        if (!this._longOverlayEl || !this._longOverlayEl.isConnected) {
            this._longOverlayEl = this.gridEl.createDiv({ cls: 'dayble-long-overlay dayble-long-overlay-box' });
        } else {
            this._longOverlayEl.addClass('dayble-long-overlay-box');
            this.gridEl.appendChild(this._longOverlayEl);
        }
        
        requestAnimationFrame(() => { requestAnimationFrame(() => { this.renderLongEvents(); }); });
        
        if (!this._longRO && 'ResizeObserver' in window) {
            this._longRO = new ResizeObserver(() => {
                this.renderLongEvents();
            });
            if (this._longRO && this.gridEl) this._longRO.observe(this.gridEl);
        }

        // Weekly Notes
        if (this.plugin.settings.weeklyNotesEnabled) {
            // Adjust grid to allow shrinking and let notes take space
            this.gridEl.addClass('dayble-grid-el');

            const base = new Date(this.currentDate);
            const tDow = base.getDay();
            const diff = ((tDow - this.plugin.settings.weekStartDay) + 7) % 7;
            const weekStartDate = new Date(base);
            weekStartDate.setDate(base.getDate() - diff);
            const weekKey = formatDateString(weekStartDate);
            
            this.weeklyNotesEl = this.calendarEl.createDiv({ cls: 'dayble-weekly-notes dayble-weekly-notes-container' });

            const getMaxWeeklyNotesHeight = () => {
                const calendarHeight = this.calendarEl.clientHeight || window.innerHeight;
                return Math.max(100, calendarHeight - 140);
            };
            const setWeeklyNotesHeight = (rawHeight: number) => {
                if (!this.weeklyNotesEl) return;
                const clamped = Math.min(getMaxWeeklyNotesHeight(), Math.max(100, rawHeight));
                this.weeklyNotesEl.setCssProps({ 'height': `${clamped}px` });
            };
            setWeeklyNotesHeight(this.plugin.settings.weeklyNotesHeight ?? 200);

            // Drag Handle
            const dragHandle = this.weeklyNotesEl.createDiv({
                cls: 'dayble-weekly-drag-handle',
                attr: {
                    role: 'separator',
                    'aria-orientation': 'horizontal',
                    'aria-label': 'Resize weekly notes',
                    title: 'Drag to resize weekly notes'
                }
            });

            this._boundWeeklyNotesMouseMove = (me: MouseEvent) => {
                if (!this.isResizingWeeklyNotes || !this.weeklyNotesEl) return;
                const dy = me.clientY - this.weeklyNotesResizeStartY;
                setWeeklyNotesHeight(this.weeklyNotesResizeStartHeight - dy);
            };
            this._boundWeeklyNotesMouseUp = () => {
                if (!this.isResizingWeeklyNotes) return;
                this.isResizingWeeklyNotes = false;
                this.weeklyNotesEl?.removeClass('is-resizing');
                document.removeEventListener('mousemove', this._boundWeeklyNotesMouseMove as EventListener);
                document.removeEventListener('mouseup', this._boundWeeklyNotesMouseUp as EventListener);
                if (this.weeklyNotesEl) {
                    this.plugin.settings.weeklyNotesHeight = this.weeklyNotesEl.offsetHeight;
                    void this.plugin.saveSettings();
                }
            };
            dragHandle.onmousedown = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!this.weeklyNotesEl) return;
                this.isResizingWeeklyNotes = true;
                this.weeklyNotesEl.addClass('is-resizing');
                this.weeklyNotesResizeStartY = e.clientY;
                this.weeklyNotesResizeStartHeight = this.weeklyNotesEl.offsetHeight;
                document.addEventListener('mousemove', this._boundWeeklyNotesMouseMove as EventListener);
                document.addEventListener('mouseup', this._boundWeeklyNotesMouseUp as EventListener);
            };

            if (!this.plugin.settings.disableTouchSupport) {
                let cleanupTouchResize: (() => void) | undefined;
                dragHandle.addEventListener('touchstart', (e: TouchEvent) => {
                    const t = e.touches[0];
                    if (!t || !this.weeklyNotesEl) return;
                    e.preventDefault();
                    e.stopPropagation();
                    this.isResizingWeeklyNotes = true;
                    this.weeklyNotesEl.addClass('is-resizing');
                    this.weeklyNotesResizeStartY = t.clientY;
                    this.weeklyNotesResizeStartHeight = this.weeklyNotesEl.offsetHeight;
                    const onTouchMove = (te: TouchEvent) => {
                        const tt = te.touches[0];
                        if (!tt || !this.isResizingWeeklyNotes || !this.weeklyNotesEl) return;
                        te.preventDefault();
                        const dy = tt.clientY - this.weeklyNotesResizeStartY;
                        setWeeklyNotesHeight(this.weeklyNotesResizeStartHeight - dy);
                    };
                    const onTouchEnd = () => {
                        this.isResizingWeeklyNotes = false;
                        this.weeklyNotesEl?.removeClass('is-resizing');
                        document.removeEventListener('touchmove', onTouchMove);
                        document.removeEventListener('touchend', onTouchEnd);
                        document.removeEventListener('touchcancel', onTouchEnd);
                        cleanupTouchResize = undefined;
                        if (this.weeklyNotesEl) {
                            this.plugin.settings.weeklyNotesHeight = this.weeklyNotesEl.offsetHeight;
                            void this.plugin.saveSettings();
                        }
                    };
                    cleanupTouchResize?.();
                    cleanupTouchResize = () => {
                        document.removeEventListener('touchmove', onTouchMove);
                        document.removeEventListener('touchend', onTouchEnd);
                        document.removeEventListener('touchcancel', onTouchEnd);
                    };
                    document.addEventListener('touchmove', onTouchMove, { passive: false });
                    document.addEventListener('touchend', onTouchEnd);
                    document.addEventListener('touchcancel', onTouchEnd);
                }, { passive: false });
            }

            // Header
            const header = this.weeklyNotesEl.createDiv({ cls: 'dayble-weekly-notes-header' });
            header.addClass('dayble-weekly-notes-header-row');
            const h4 = header.createEl('h4', { text: 'Weekly notes' });
            h4.addClass('dayble-weekly-notes-title');
            
            // Content area with textarea only
            const contentContainer = this.weeklyNotesEl.createDiv({ cls: 'dayble-weekly-notes-content' });

            // Get current text
            const currentText = this.weeklyNotes[weekKey] || '';
            
            // Create textarea for editing
            const textareaEl = contentContainer.createEl('textarea', { cls: 'dayble-weekly-notes-textarea' });
            textareaEl.value = currentText;
            
            textareaEl.addClass('dayble-textarea-auto');
            
            // Update on input
            textareaEl.addEventListener('input', () => {
                this.weeklyNotes[weekKey] = textareaEl.value;
                this.debouncedSave();
            });
            
            // Handle tab key
            textareaEl.addEventListener('keydown', (e: KeyboardEvent) => {
                if (e.key === 'Tab') {
                    e.preventDefault();
                    const textarea = e.target as HTMLTextAreaElement;
                    const start = textarea.selectionStart;
                    const end = textarea.selectionEnd;
                    textarea.value = textarea.value.substring(0, start) + '\t' + textarea.value.substring(end);
                    textarea.selectionStart = textarea.selectionEnd = start + 1;
                }
            });
        }
        await Promise.resolve();
    }

    renderMonthView(titleEl?: HTMLElement): void {
        const y = this.currentDate.getFullYear();
        const m = this.currentDate.getMonth();
        const monthLabel = new Date(y, m).toLocaleString('en-US', { month: 'long', year: 'numeric' });
        if (this.monthTitleEl) this.monthTitleEl.setText(monthLabel);
        this.gridEl.empty();
        const weekStart = this.plugin.settings.weekStartDay;
        const firstDay = new Date(y, m, 1).getDay();
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const leading = (firstDay - weekStart + 7) % 7;
        this.weekHeaderEl.empty();
        if (!this.isMobileTwoColumnActive()) {
            const header = this.weekHeaderEl.createDiv({ cls: 'dayble-grid-header' });
            const days = ['sun','mon','tue','wed','thu','fri','sat'];
            const ordered = days.slice(weekStart).concat(days.slice(0, weekStart));
            ordered.forEach(d => header.createDiv({ text: d, cls: 'dayble-grid-header-cell' }));
        }

        const gridStart = moment(new Date(y, m, 1)).subtract(leading, 'days');
        const gridEnd = gridStart.clone().add(41, 'days');
        const expandedEvents = this.getExpandedEvents(gridStart, gridEnd);

        // Filter long events for month view
        // let longEventsPreset = this.events.filter(ev => ev.startDate && ev.endDate && ev.startDate !== ev.endDate);
        // if (this.plugin.settings.onlyShowPinnedEventsMonth) {
        //     longEventsPreset = longEventsPreset.filter(ev => ev.pinned);
        // }

        // const vPadding = this.plugin.settings.eventVerticalPadding ?? 8;
        // const segmentHeight = 24 + (vPadding * 2);
        // const segmentGap = 4;
        // const LANE_UNIT_HEIGHT = 4;
        // const lanesPerEvent = Math.ceil(segmentHeight / LANE_UNIT_HEIGHT);
        // const lanesPerGap = Math.ceil(segmentGap / LANE_UNIT_HEIGHT);
        // const lanesPerDesc = 5;
        // const lanesPerIcon = 7;

        // const { maxLanesByDate } = this.calculateLongEventLanes(longEventsPreset, { lanesPerEvent, lanesPerGap, lanesPerDesc, lanesPerIcon });
        // const countsByDate = maxLanesByDate;

        for (let i = 0; i < leading; i++) {
            const c = this.gridEl.createDiv({ cls: 'dayble-day dayble-inactive' });
            c.setAttr('data-empty', 'true');
        }
        for (let day = 1; day <= daysInMonth; day++) {
            const fullDate = `${y}-${String(m + 1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
            const cell = this.gridEl.createDiv({ cls: 'dayble-day' });
            cell.setAttr('data-date', fullDate);
            const dayHeader = cell.createDiv({ cls: 'dayble-day-header' });
            const monthDayLabel = this.isMobileTwoColumnActive()
                ? this.formatMobileDayNumber(new Date(y, m, day))
                : String(day);
            const monthDayNumberEl = dayHeader.createDiv({ cls: 'dayble-day-number', text: monthDayLabel });
            this.attachDailyNoteOpener(monthDayNumberEl, fullDate);
            const t = new Date();
            const todayStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
            const isToday = day === t.getDate() && m === t.getMonth() && y === t.getFullYear();
            const isPast = fullDate < todayStr;
            const pastShowImage = this.plugin.settings.pastDateShowImage ?? false;
            const pastHideEvents = this.plugin.settings.pastDateHideEvents ?? false;
            const pastScope = this.plugin.settings.pastDateScope ?? 'months';
            const shouldApplyPastBehavior = isPast && (pastShowImage || pastHideEvents) && (pastScope === 'months' || pastScope === 'both');
            // Always mark days that have already passed so they can be styled,
            // regardless of the "past date behavior" setting.
            if (isPast) {
                cell.addClass('dayble-past');
            }
            if (shouldApplyPastBehavior) {
                cell.addClass('dayble-past-date');
                const dimOpacity = this.plugin.settings.dimPastEvents ?? 0.75;
                cell.setCssProps({ '--dim-past-events-opacity': String(dimOpacity) });
            }
            if (isToday) {
                cell.addClass('dayble-current-day');
            }
            const longContainer = cell.createDiv({ cls: 'dayble-long-container' });
            longContainer.addClass('db-long-container');
            const container = cell.createDiv({ cls: 'dayble-event-container' });
            
            // Create lane walls container for intelligent stacking
            container.createDiv({ cls: 'dayble-lane-walls' });
            
            if (shouldApplyPastBehavior && pastShowImage) {
                this.renderPastDateCellImage(container, fullDate, cell);
            }
            if (!(shouldApplyPastBehavior && pastHideEvents)) {
                let dayEvents = expandedEvents.filter(e => e.date === fullDate);
                if (this.plugin.settings.onlyShowPinnedEventsMonth) {
                    dayEvents = dayEvents.filter(e => e.pinned);
                }
                dayEvents.forEach(e => container.appendChild(this.createEventItem(e, false, false, false)));
            }
            
            // Allow reordering events within the container
            container.ondragover = (e) => { 
                e.preventDefault();
            };
            container.ondragleave = (e) => { 
                // Only remove indicators if we're truly leaving the container
                if (e.target === container) {
                    container.querySelectorAll('.dayble-drop-indicator').forEach(el => el.remove());
                }
            };
            container.ondrop = async (e) => {
                e.preventDefault();
                const id = e.dataTransfer?.getData('text/plain');
                const src = e.dataTransfer?.getData('dayble-source');
                if (!id || src !== 'calendar') return; // Only reorder calendar events, not from holder
                
                // Find the event being dragged by ID
                const draggedEl = document.querySelector(`[data-id="${id}"]`);
                if (!draggedEl) return;
                
                // Check if dragged event is from this container
                const draggedContainer = draggedEl.closest('.dayble-event-container');
                if (draggedContainer !== container) return;
                
                const placement = this.getDropPlacement(container);
                container.querySelectorAll(':scope > .dayble-drop-indicator').forEach(el => el.remove());
                
                // Find target event to insert before/after
                const targetEvent = placement.targetId
                    ? Array.from(container.querySelectorAll<HTMLElement>('.dayble-event'))
                        .find(el => el.dataset.id === placement.targetId) ?? null
                    : null;
                if (!targetEvent || targetEvent === draggedEl) return;
                
                if (placement.insertBefore) {
                    container.insertBefore(draggedEl, targetEvent);
                } else {
                    targetEvent.after(draggedEl);
                }
                
                // Update the underlying events array to match the new DOM order
                const allEventEls = Array.from(container.querySelectorAll('.dayble-event'));
                const newOrder = allEventEls.map(el => (el as HTMLElement).dataset.id).filter(Boolean);
                
                // Rebuild events array for this date to match new order
                const dayDate = fullDate; // fullDate from outer scope
                const dayEventIndices: number[] = [];
                this.events.forEach((ev, idx) => {
                    if (ev.date === dayDate) {
                        dayEventIndices.push(idx);
                    }
                });
                
                // Sort the indices based on new order
                const eventIdToIndex = new Map<string, number>();
                newOrder.forEach((eventId, idx) => {
                    eventIdToIndex.set(eventId, idx);
                });
                
                dayEventIndices.sort((a, b) => {
                    const idA = this.events[a].id || '';
                    const idB = this.events[b].id || '';
                    const orderA = eventIdToIndex.get(idA) ?? 999;
                    const orderB = eventIdToIndex.get(idB) ?? 999;
                    return orderA - orderB;
                });
                
                // Reconstruct events array with reordered day events
                const reorderedEvents: DaybleEvent[] = [];
                let dayEventIdx = 0;
                this.events.forEach((ev, idx) => {
                    if (ev.date === dayDate) {
                        reorderedEvents.push(this.events[dayEventIndices[dayEventIdx]]);
                        dayEventIdx++;
                    } else {
                        reorderedEvents.push(ev);
                    }
                });
                
                this.events = reorderedEvents;
                void this.saveAllEntries().catch(() => new Notice('Failed to save event changes'));
                e.stopPropagation();
            };
            
            cell.onclick = async (ev) => {
                        if (Date.now() < this._suppressClicksUntil) {
                            ev.preventDefault();
                            ev.stopPropagation();
                            return;
                        }
                        const target = ev.target as HTMLElement;
                        // Don't open event modal for past dates with show-image behavior
                        const isPastShowImage = shouldApplyPastBehavior && pastShowImage;
                        if (isPastShowImage) return;
                        // Only open modal if the click isn't on an event — the day number and the
                        // today button stop propagation on their own. Checking the container
                        // instead would miss empty cells, whose container has no height.
                        if (!target.closest('.dayble-event')) {
                            const startTime = this.prefillStartTimeFor(fullDate);
                            await this.openEventModal(undefined, fullDate, undefined, startTime, undefined, this.plugin.settings.onlyShowPinnedEventsMonth, true);
                        }
                    };
            cell.onmousedown = (ev) => {
                if ((ev).button !== 0) return;
                const target = ev.target as HTMLElement;
                // Don't start selection if clicking on an event
                if (target.closest('.dayble-event')) return;
                // Don't start selection if already dragging
                if (this.isDragging) return;
                // Don't start selection for past dates with show-image behavior
                if (shouldApplyPastBehavior && pastShowImage) return;
                this.startSelection(fullDate, cell);
            };
            cell.onmouseover = () => {
                if (this.isSelecting && !this.isDragging) this.updateSelection(fullDate);
            };
            if (!this.plugin.settings.disableTouchSupport && !(shouldApplyPastBehavior && pastShowImage)) {
                this.addTouchRangeSelection(cell, fullDate);
            }
            cell.ondragover = (e) => { 
                if (shouldApplyPastBehavior && pastShowImage) return;
                e.preventDefault(); cell.addClass('dayble-drag-over'); this.showDropIndicator(cell, e.target, e.clientY); 
            };
            cell.ondragleave = (e) => {
                if (e.relatedTarget && cell.contains(e.relatedTarget as Node)) return;
                cell.removeClass('dayble-drag-over');
                cell.querySelectorAll('.dayble-drop-placeholder, .dayble-drop-indicator').forEach(el => el.remove());
            };
            cell.ondrop = async (e) => {
                if (shouldApplyPastBehavior && pastShowImage) return;
                e.preventDefault();
                cell.removeClass('dayble-drag-over');
                const id = e.dataTransfer?.getData('text/plain');
                const src = e.dataTransfer?.getData('dayble-source');
                if (!id) { this.clearDropIndicators(); return; }
                const before = this._dragBeforeHeights ?? this.captureDayHeights();
                const { targetId, insertBefore } = this.getDropPlacement(cell);
                try {
                    if (src === 'holder') {
                        const hIdx = this.holderEvents.findIndex(ev => ev.id === id);
                        if (hIdx !== -1) {
                            const evn = this.holderEvents.splice(hIdx, 1)[0];
                            evn.date = fullDate;
                            evn.startDate = fullDate;
                            evn.endDate = fullDate;
                            // Dropping into a pinned-only layout has to pin, otherwise the event
                            // saves fine and is then filtered straight back out of the view.
                            if (this.plugin.newEventsDefaultPinned()) evn.pinned = true;
                            this.reanchorRecurrence(evn);
                            this.events.push(evn);
                            this.placeDroppedEvent(evn.id, fullDate, targetId, insertBefore);
                            this.renderHolder();
                            await this.smoothRerenderAfterDrop(before);
                            void this.saveAllEntries().catch(() => new Notice('Failed to save event changes'));
                            return;
                        }
                    } else {
                        const idx = this.events.findIndex(ev => ev.id === id || ev.id === baseIdOf(id));
                        if (idx !== -1) {
                            const ev = this.events[idx];
                            const prevStart = ev.startDate || ev.date;
                            if (ev.startDate && ev.endDate && ev.startDate !== ev.endDate) {
                                const span = diffDaysBetween(ev.endDate, ev.startDate);
                                ev.startDate = fullDate;
                                ev.endDate = addDaysToDateString(fullDate, span) ?? fullDate;
                                ev.date = undefined;
                            } else {
                                ev.date = fullDate;
                                ev.startDate = fullDate;
                                ev.endDate = fullDate;
                            }
                            this.reanchorRecurrence(ev, prevStart, id);
                            this.placeDroppedEvent(ev.id, fullDate, targetId, insertBefore);
                        }
                    }
                    this.renderHolder();
                    await this.smoothRerenderAfterDrop(before);
                    void this.saveAllEntries().catch(() => new Notice('Failed to save event changes'));
                } catch {
                    new Notice('Failed to save event changes');
                }
            };
        }
        // Apply cell height and fade state before paint so re-renders never blink it away.
        this.syncDayCellOverflow();
        // Defer long event positioning until layout settles
        // Prepare overlay for long events; hide it until positions are computed
        if (!this._longOverlayEl || !this._longOverlayEl.isConnected) {
            this._longOverlayEl = this.gridEl.createDiv({ cls: 'dayble-long-overlay dayble-long-overlay-box' });
        } else {
            this._longOverlayEl.addClass('dayble-long-overlay-box');
            this.gridEl.appendChild(this._longOverlayEl);
        }
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                this.renderLongEvents();
            });
        });
        this.renderHolder();

        if (!this._longRO && 'ResizeObserver' in window) {
            this._longRO = new ResizeObserver(() => {
                this.renderLongEvents();
            });
            if (this._longRO && this.gridEl) this._longRO.observe(this.gridEl);
        }
    }

    renderDayView(titleEl?: HTMLElement): void {
        this.gridEl.empty();
        this.weekHeaderEl.empty();
        
        const d = new Date(this.currentDate);
        const yy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const fullDate = `${yy}-${mm}-${dd}`;

        const dayContainer = this.gridEl.createDiv({ cls: 'dayble-day-mode-container' });

        // Instantiate TodayModal but don't open it as a modal.
        // We will use its contentEl directly.
        const dayModeModal = new TodayModal(this.app, fullDate, this.events, this);
        this.dayModeTodayModal = dayModeModal;
        
        // Mock contentEl to our dayContainer
        // @ts-ignore - overriding internal contentEl for day mode
        dayModeModal.contentEl = dayContainer;
        // @ts-ignore - also need to mock modalEl for some CSS classes
        dayModeModal.modalEl = dayContainer;
        
        dayModeModal.onOpen();

        // Use ResizeObserver to keep events correctly positioned if the view size changes
        const ro = new ResizeObserver(() => {
            dayModeModal.renderEvents();
        });
        ro.observe(dayContainer);
        // Store the observer on the view so we can disconnect it if needed, though mostly it will be cleaned up with the DOM
        this._dayModeRO = ro;
        
        // Fix jumble by re-triggering the rendering part of TodayModal after layout is stable
        requestAnimationFrame(() => {
            dayModeModal.renderEvents();
        });
        
        // Remove the default title added by TodayModal if we want to use the main title
        const modalTitle = dayContainer.querySelector('.dayble-modal-title');
        if (modalTitle) modalTitle.remove();

        const [year, month, dayNum] = fullDate.split('-').map(Number);
        const dateObj = new Date(year, month - 1, dayNum);
        const dayLabel = moment(dateObj).format(this.plugin.settings.dayTitleFormat || 'dddd, D MMMM');
        if (this.monthTitleEl) this.monthTitleEl.setText(dayLabel);

        this.renderHolder();
    }

    render3DayView(titleEl?: HTMLElement): void {
        this.gridEl.empty();
        this.weekHeaderEl.empty();
        
        const baseDate = new Date(this.currentDate);
        const dates: string[] = [];
        for (let i = 0; i < 3; i++) {
            const d = new Date(baseDate);
            d.setDate(baseDate.getDate() + i);
            const yy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            dates.push(`${yy}-${mm}-${dd}`);
        }

        const mainContainer = this.gridEl.createDiv({ cls: 'dayble-3day-container' });

        // Clean up old observers
        if (this._dayMode3ROs) {
            this._dayMode3ROs.forEach(ro => ro.disconnect());
        }
        this._dayMode3ROs = [];

        const dayModeModal = new TodayModal(this.app, dates, this.events, this);
        this.dayModeTodayModal = dayModeModal;
        
        // Mock contentEl to our mainContainer
        // @ts-ignore
        dayModeModal.contentEl = mainContainer;
        // @ts-ignore
        dayModeModal.modalEl = mainContainer;
        
        dayModeModal.onOpen();

        const ro = new ResizeObserver(() => {
            dayModeModal.renderEvents();
        });
        ro.observe(mainContainer);
        this._dayMode3ROs.push(ro);

        requestAnimationFrame(() => {
            dayModeModal.renderEvents();
        });

        const startMoment = moment(dates[0]);
        const endMoment = moment(dates[2]);
        let rangeLabel = '';
        const format = this.plugin.settings.threeDayTitleFormat || 'full_range';
        
        if (format === 'month_year') {
            rangeLabel = startMoment.format('MMMM YYYY');
        } else if (format === 'short_range') {
            rangeLabel = `${startMoment.format('MMM D')} to ${endMoment.format('MMM D')}`;
        } else if (format === 'full_range_hyphen') {
            rangeLabel = `${startMoment.format('MMMM D')} - ${endMoment.format('MMMM D')}`;
        } else if (format === 'short_range_hyphen') {
            rangeLabel = `${startMoment.format('MMM D')} - ${endMoment.format('MMM D')}`;
        } else if (format === 'd_mmmm_range') {
            rangeLabel = `${startMoment.format('D MMMM')} - ${endMoment.format('D MMMM')}`;
        } else if (format === 'd_mmm_range') {
            rangeLabel = `${startMoment.format('D MMM')} - ${endMoment.format('D MMM')}`;
        } else {
            rangeLabel = `${startMoment.format('MMMM D')} to ${endMoment.format('MMMM D')}`;
        }
        
        if (this.monthTitleEl) this.monthTitleEl.setText(rangeLabel);

        this.renderHolder();
    }

    renderAgendaView(titleEl?: HTMLElement): void {
        const agendaTitle = moment(this.currentDate).format(this.plugin.settings.agendaTitleFormat || 'MMMM YYYY');
        if (this.monthTitleEl) this.monthTitleEl.setText(agendaTitle);
        
        this.gridEl.empty();
        this.weekHeaderEl.empty();
        
        const agendaContainer = this.gridEl.createDiv({ cls: 'dayble-agenda-container' });

        const activeFilter = this.plugin.settings.agendaFilter ?? 'all';
        const filterBar = agendaContainer.createDiv({ cls: 'dayble-agenda-filter' });
        const filterGroup = filterBar.createDiv({
            cls: 'dayble-agenda-filter-group',
            attr: { role: 'group', 'aria-label': 'Agenda event filter' }
        });
        const filterOptions: Array<{ value: 'all' | 'today' | 'upcoming'; label: string; title: string }> = [
            { value: 'all', label: 'Show all', title: 'Show all month events' },
            { value: 'today', label: 'Today only', title: "Show only today's events" },
            { value: 'upcoming', label: 'Upcoming', title: 'Show upcoming events from today onward' }
        ];
        filterOptions.forEach(option => {
            const btn = filterGroup.createEl('button', {
                cls: 'dayble-agenda-filter-btn',
                text: option.label,
                attr: {
                    type: 'button',
                    title: option.title,
                    'aria-label': option.title,
                    'aria-pressed': String(activeFilter === option.value)
                }
            });
            if (activeFilter === option.value) btn.addClass('mod-cta');
            btn.onclick = () => {
                if ((this.plugin.settings.agendaFilter ?? 'all') === option.value) return;
                this.plugin.settings.agendaFilter = option.value;
                void this.plugin.saveSettings().then(async () => {
                    await this.render();
                });
            };
        });

        const startOfMonth = moment(this.currentDate).startOf('month');
        const endOfMonth = moment(this.currentDate).endOf('month');
        const expandedEvents = this.getExpandedEvents(startOfMonth, endOfMonth);

        // Filter and sort all events by their dates (including each day of multi-day events)
        const dayMap = new Map<string, DaybleEvent[]>();
        
        expandedEvents.forEach(ev => {
            if (this.plugin.settings.onlyShowPinnedEventsAgenda && !ev.pinned) return;
            if (ev.date) {
                if (!dayMap.has(ev.date)) dayMap.set(ev.date, []);
                dayMap.get(ev.date)?.push(ev);
            } else if (ev.startDate && ev.endDate) {
                // For multi-day events, add them to each day in the range
                let curr = moment(ev.startDate, 'YYYY-MM-DD');
                const end = moment(ev.endDate, 'YYYY-MM-DD');
                
                // If an event ends exactly at 00:00 on its end day, we shouldn't show it on that end day.
                let effectiveEnd = end.clone();
                if (ev.time) {
                    const parts = String(ev.time).split('-');
                    const endStr = parts[1] || '';
                    if (endStr === '00:00' && ev.startDate !== ev.endDate) {
                        effectiveEnd.subtract(1, 'day'); // Move back to previous day
                    }
                }

                while (curr.isSameOrBefore(effectiveEnd, 'day')) {
                    const dStr = curr.format('YYYY-MM-DD');
                    if (!dayMap.has(dStr)) dayMap.set(dStr, []);
                    dayMap.get(dStr)?.push(ev);
                    curr.add(1, 'day');
                }
            }
        });

        const sortedDates = Array.from(dayMap.keys()).sort();
        const todayStr = moment().format('YYYY-MM-DD');
        const visibleDates = sortedDates.filter(dateStr => {
            if (activeFilter === 'today') return dateStr === todayStr;
            if (activeFilter === 'upcoming') return dateStr >= todayStr;
            return true;
        });

        if (visibleDates.length === 0) {
            agendaContainer.createDiv({ text: 'No events scheduled.', cls: 'dayble-no-events' });
        } else {
            visibleDates.forEach(dateStr => {
                const dateHeader = agendaContainer.createDiv({ cls: 'dayble-agenda-date-header' });
                dateHeader.setText(moment(dateStr + 'T00:00:00').format(this.plugin.settings.agendaDateFormat || 'dddd, D MMMM'));

                const dayEvents = dayMap.get(dateStr) || [];
                // Sort day events: multi-day first, then by time
                dayEvents.sort((a, b) => {
                    const isMultiA = a.startDate && a.endDate && a.startDate !== a.endDate ? 0 : 1;
                    const isMultiB = b.startDate && b.endDate && b.startDate !== b.endDate ? 0 : 1;
                    if (isMultiA !== isMultiB) return isMultiA - isMultiB;
                    return (a.time || '').localeCompare(b.time || '');
                });

                dayEvents.forEach(ev => {
                    const isMultiDay = ev.startDate && ev.endDate && ev.startDate !== ev.endDate;
                    const isAllDay = !ev.time || isMultiDay;
                    const item = agendaContainer.appendChild(this.createEventItem(ev, false, false, isAllDay, true));
                    const itemEl = item;
                    itemEl.setCssProps({ 'width': '100%' });
                    
                    if (isAllDay) {
                        itemEl.addClass('dayble-agenda-all-day');
                        itemEl.addClass('dayble-agenda-long-events');
                    }
                });
            });
        }

        this.renderHolder();
    }

    renderListView(titleEl?: HTMLElement): void {
        const selectedDate = parseDateString(this.listSelectedDate) ? this.listSelectedDate : formatDateString(new Date());
        this.listSelectedDate = selectedDate;
        const selectedDateObj = parseDateString(selectedDate) ?? new Date();
        this.currentDate = new Date(selectedDateObj.getTime());
        const dateFormat = this.plugin.settings.dayTitleFormat || 'dddd, D MMMM';
        if (this.monthTitleEl) this.monthTitleEl.setText(moment(selectedDateObj).format(dateFormat));

        this.gridEl.empty();
        this.weekHeaderEl.empty();

        const weekStartDay = this.plugin.settings.weekStartDay;
        const selectedDow = selectedDateObj.getDay();
        const diff = ((selectedDow - weekStartDay) + 7) % 7;
        const weekStart = new Date(selectedDateObj);
        weekStart.setDate(selectedDateObj.getDate() - diff);
        const weekDates: string[] = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(weekStart);
            d.setDate(weekStart.getDate() + i);
            weekDates.push(formatDateString(d));
        }
        const weekEnd = parseDateString(weekDates[6]) ?? weekStart;
        const expandedEvents = this.getExpandedEvents(moment(weekStart), moment(weekEnd));
        const eventsByDate = new Map<string, DaybleEvent[]>();
        weekDates.forEach(dateStr => {
            eventsByDate.set(dateStr, expandedEvents.filter(ev => this.eventOccursOnListDate(ev, dateStr)));
        });

        const container = this.gridEl.createDiv({ cls: 'dayble-list-container' });
        const weekStrip = container.createDiv({
            cls: 'dayble-list-week',
            attr: { role: 'group', 'aria-label': 'Days of the week' }
        });
        const todayStr = formatDateString(new Date());
        weekDates.forEach(dateStr => {
            const dateObj = parseDateString(dateStr);
            if (!dateObj) return;
            const isSelected = dateStr === this.listSelectedDate;
            const isToday = dateStr === todayStr;
            const dayEvents = eventsByDate.get(dateStr) || [];
            const dayEl = weekStrip.createDiv({
                cls: 'dayble-list-day',
                attr: {
                    role: 'button',
                    tabindex: '0',
                    'aria-pressed': String(isSelected),
                    'aria-label': `${moment(dateObj).format('dddd, D MMMM')}: ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}`
                }
            });
            if (isSelected) dayEl.addClass('is-selected');
            if (isToday) dayEl.addClass('is-today');
            if (dayEvents.length > 0) dayEl.addClass('has-events');
            dayEl.createDiv({ cls: 'dayble-list-day-weekday', text: moment(dateObj).format('ddd') });
            dayEl.createDiv({ cls: 'dayble-list-day-number', text: String(dateObj.getDate()) });
            if (dayEvents.length > 0) {
                dayEl.createDiv({ cls: 'dayble-list-day-count', text: String(dayEvents.length) });
            }
            dayEl.onclick = () => { this.selectListDate(dateStr); };
            dayEl.onkeydown = (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.selectListDate(dateStr);
                }
            };
        });

        const panel = container.createDiv({ cls: 'dayble-list-panel' });
        const panelHeader = panel.createDiv({ cls: 'dayble-list-panel-header' });
        panelHeader.createDiv({ cls: 'dayble-list-panel-title', text: moment(selectedDateObj).format(dateFormat) });
        const addBtn = panelHeader.createEl('button', {
            cls: 'clickable-icon dayble-list-add-btn',
            attr: { type: 'button', 'aria-label': 'Add event' }
        });
        setIcon(addBtn, 'plus');
        setTooltip(addBtn, 'Add event');
        addBtn.onclick = () => {
            void this.openEventModal(undefined, this.listSelectedDate, undefined, this.prefillStartTimeFor(this.listSelectedDate), undefined, false, false);
        };

        const dayEvents = this.sortListDayEvents(eventsByDate.get(this.listSelectedDate) || [], this.listSelectedDate);
        if (dayEvents.length === 0) {
            panel.createDiv({ cls: 'dayble-list-empty', text: 'No events for this day.' });
        } else {
            const list = panel.createEl('ol', { cls: 'dayble-list-events' });
            dayEvents.forEach((ev, index) => {
                const base = this.baseEventOf(ev);
                const item = list.createEl('li', {
                    cls: 'dayble-list-item',
                    attr: { 'data-event-id': ev.id, 'data-order-key': base.id }
                });
                const handle = item.createDiv({
                    cls: 'dayble-list-drag-handle',
                    attr: {
                        role: 'button',
                        tabindex: '0',
                        'aria-label': `Reorder ${ev.title || 'event'}`,
                        'aria-roledescription': 'sortable item handle'
                    }
                });
                setIcon(handle, 'grip-vertical');
                item.createSpan({ cls: 'dayble-list-number', text: String(index + 1) });
                item.appendChild(this.createEventItem(ev, false, false, false, false, false, false, true));
                this.attachListReorder(item, handle, list, this.listSelectedDate);
            });
        }

        this.renderHolder();
    }

    private selectListDate(dateStr: string): void {
        if (this.listSelectedDate === dateStr) return;
        this.listSelectedDate = dateStr;
        this.currentDate = parseDateString(dateStr) ?? new Date();
        void this.render();
    }

    /** True when the event is displayed on the given day of the List view. */
    private eventOccursOnListDate(ev: DaybleEvent, dateStr: string): boolean {
        if (ev.date === dateStr) return true;
        if (ev.date && !ev.startDate && !ev.endDate) return false;
        const start = ev.startDate || ev.date || '';
        const end = ev.endDate || ev.startDate || ev.date || '';
        if (!start || !end) return false;
        if (dateStr < start || dateStr > end) return false;
        if (start !== end && ev.time) {
            const parts = String(ev.time).split('-');
            const endStr = parts[1] || '';
            if (endStr === '00:00' && dateStr === end) return false;
        }
        return true;
    }

    private listEventOrderKey(ev: DaybleEvent): string {
        return this.baseEventOf(ev).id;
    }

    /**
     * Manual order from listOrder wins; events without a saved position fall back
     * to time then title order and are appended after the manually ordered ones.
     */
    private sortListDayEvents(events: DaybleEvent[], dateStr: string): DaybleEvent[] {
        const order = this.plugin.settings.listOrder?.[dateStr] || [];
        const orderIndex = new Map<string, number>();
        order.forEach((id, idx) => {
            if (!orderIndex.has(id)) orderIndex.set(id, idx);
        });
        return [...events].sort((a, b) => {
            const keyA = this.listEventOrderKey(a);
            const keyB = this.listEventOrderKey(b);
            const idxA = orderIndex.get(keyA);
            const idxB = orderIndex.get(keyB);
            if (idxA !== undefined || idxB !== undefined) {
                if (idxA === undefined) return 1;
                if (idxB === undefined) return -1;
                if (idxA !== idxB) return idxA - idxB;
            }
            const timeDiff = this.compareEventsByTime(a, b);
            if (timeDiff !== 0) return timeDiff;
            const titleDiff = (a.title || '').localeCompare(b.title || '');
            if (titleDiff !== 0) return titleDiff;
            return keyA.localeCompare(keyB);
        });
    }

    private updateListNumbers(listEl: HTMLElement): void {
        const items = Array.from(listEl.children).filter(child => child.classList.contains('dayble-list-item'));
        items.forEach((item, index) => {
            const numberEl = item.querySelector<HTMLElement>('.dayble-list-number');
            if (numberEl) numberEl.setText(String(index + 1));
        });
    }

    private async persistListOrder(listEl: HTMLElement, dateStr: string): Promise<void> {
        const ids = Array.from(listEl.children)
            .filter(child => child.classList.contains('dayble-list-item'))
            .map(child => (child as HTMLElement).dataset.orderKey || '')
            .filter((id, index, all) => !!id && all.indexOf(id) === index);
        this.plugin.settings.listOrder = {
            ...(this.plugin.settings.listOrder || {}),
            [dateStr]: ids
        };
        this.updateListNumbers(listEl);
        await this.plugin.saveSettings();
    }

    private attachListReorder(item: HTMLElement, handle: HTMLElement, listEl: HTMLElement, dateStr: string): void {
        const saveOrder = () => {
            void this.persistListOrder(listEl, dateStr).catch(() => {
                new Notice('Failed to save event order');
            });
        };

        handle.onpointerdown = (e: PointerEvent) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            handle.focus();
            const pointerId = e.pointerId;
            const doc = handle.ownerDocument;
            let changed = false;
            item.addClass('dayble-list-item-dragging');
            try { handle.setPointerCapture(pointerId); } catch { /* intentional */ }

            const onMove = (moveEvent: PointerEvent) => {
                if (moveEvent.pointerId !== pointerId) return;
                moveEvent.preventDefault();
                const y = moveEvent.clientY;
                const siblings = Array.from(listEl.children).filter(
                    (child): child is HTMLElement => child !== item && child.classList.contains('dayble-list-item')
                );
                let inserted = false;
                for (const sibling of siblings) {
                    const rect = sibling.getBoundingClientRect();
                    if (y < rect.top + rect.height / 2) {
                        if (item.nextElementSibling !== sibling) {
                            listEl.insertBefore(item, sibling);
                            changed = true;
                        }
                        inserted = true;
                        break;
                    }
                }
                if (!inserted && listEl.lastElementChild !== item) {
                    listEl.appendChild(item);
                    changed = true;
                }
            };

            const finish = (endEvent: PointerEvent) => {
                if (endEvent.pointerId !== pointerId) return;
                doc.removeEventListener('pointermove', onMove);
                doc.removeEventListener('pointerup', finish);
                doc.removeEventListener('pointercancel', finish);
                try { handle.releasePointerCapture(pointerId); } catch { /* intentional */ }
                item.removeClass('dayble-list-item-dragging');
                if (changed) saveOrder();
            };

            // Listen on the document so touch/pen drags keep working even if pointer capture fails.
            doc.addEventListener('pointermove', onMove, { passive: false });
            doc.addEventListener('pointerup', finish);
            doc.addEventListener('pointercancel', finish);
        };

        handle.onkeydown = (e: KeyboardEvent) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            e.stopPropagation();
            const sibling = e.key === 'ArrowUp' ? item.previousElementSibling : item.nextElementSibling;
            if (!sibling || !sibling.classList.contains('dayble-list-item')) return;
            if (e.key === 'ArrowUp') listEl.insertBefore(item, sibling);
            else listEl.insertBefore(sibling, item);
            this.updateListNumbers(listEl);
            saveOrder();
            handle.focus();
        };
    }

    updateCopyCalendarButtonVisibility() {
        if (!this.navRightEl || !this.copyBtn || !this.saveImageBtn) return;

        // Exports sit just before the settings button, so the header reads
        // dropdown · search · filter · copy · save · settings
        const anchor = this.navRightEl.querySelector('.dayble-settings-toggle');

        if (this.plugin.settings.showCopyCalendarIcon) {
            if (!this.copyBtn.parentElement) {
                this.navRightEl.insertBefore(this.copyBtn, anchor || null);
            }
        } else {
            if (this.copyBtn.parentElement === this.navRightEl) {
                this.navRightEl.removeChild(this.copyBtn);
            }
        }

        if (this.plugin.settings.showSaveImageIcon) {
            if (!this.saveImageBtn.parentElement) {
                this.navRightEl.insertBefore(this.saveImageBtn, anchor || null);
            }
        } else {
            if (this.saveImageBtn.parentElement === this.navRightEl) {
                this.navRightEl.removeChild(this.saveImageBtn);
            }
        }
    }

    /** Updates the button tooltip and toggles a class hook — no styles are attached to it, so themes stay in control. */
    updateCategoryFilterButtonState() {
        const btn = this.categoryFilterBtn;
        if (!btn) return;
        const count = (this.plugin.settings.hiddenEventCategories || []).length;
        btn.toggleClass('dayble-filter-active', count > 0);
        setTooltip(btn, count > 0 ? `Filter categories (${count} hidden)` : 'Filter categories');
    }

    /** Opens (or closes) the category checkbox popover next to the view dropdown. */
    toggleCategoryFilter() {
        if (this._categoryFilterEl) {
            this.closeCategoryFilter();
            return;
        }
        const btn = this.categoryFilterBtn;
        if (!btn || !this.headerEl) return;

        const pop = this.headerEl.createDiv({ cls: 'dayble-category-filter-popover' });
        this._categoryFilterEl = pop;

        const head = pop.createDiv({ cls: 'dayble-category-filter-head' });
        head.createSpan({ cls: 'dayble-category-filter-title', text: 'Categories' });
        const quick = head.createDiv({ cls: 'dayble-category-filter-quick' });
        const allBtn = quick.createEl('button', { cls: 'dayble-btn dayble-category-filter-quick-btn', text: 'All' });
        const noneBtn = quick.createEl('button', { cls: 'dayble-btn dayble-category-filter-quick-btn', text: 'None' });

        const list = pop.createDiv({ cls: 'dayble-category-filter-list' });
        const categories = this.plugin.settings.eventCategories || [];
        const hidden = this.hiddenCategoryIds();

        const applyHidden = async (next: Set<string>) => {
            this.plugin.settings.hiddenEventCategories = Array.from(next);
            await this.plugin.saveSettings();
            this.updateCategoryFilterButtonState();
            void this.render();
        };

        if (categories.length === 0) {
            const empty = list.createDiv({ cls: 'dayble-category-filter-empty' });
            empty.createSpan({ text: 'No categories yet.' });
            const manageBtn = empty.createEl('button', { cls: 'dayble-btn dayble-category-filter-quick-btn', text: 'Open settings' });
            manageBtn.onclick = () => {
                this.closeCategoryFilter();
                this.openPluginSettingsTab();
            };
            noneBtn.disabled = true;
            allBtn.disabled = true;
        }

        categories.forEach(cat => {
            const row = list.createEl('label', { cls: 'dayble-category-filter-item' });
            const cb = row.createEl('input', { cls: 'dayble-category-filter-check', attr: { type: 'checkbox' } });
            cb.checked = !hidden.has(cat.id);
            const swatch = row.createSpan({ cls: 'dayble-category-filter-swatch' });
            if (cat.bgColor) swatch.setCssProps({ '--dayble-swatch-bg': cat.bgColor });
            if (cat.icon) {
                setIcon(swatch, cat.icon);
                if (cat.textColor) swatch.setCssProps({ '--dayble-swatch-fg': cat.textColor });
            }
            row.createSpan({ cls: 'dayble-category-filter-name', text: cat.name || 'Untitled' });
            cb.onchange = async () => {
                const next = this.hiddenCategoryIds();
                if (cb.checked) next.delete(cat.id);
                else next.add(cat.id);
                await applyHidden(next);
            };
        });

        allBtn.onclick = async () => {
            list.querySelectorAll<HTMLInputElement>('.dayble-category-filter-check').forEach(i => { i.checked = true; });
            await applyHidden(new Set<string>());
        };
        noneBtn.onclick = async () => {
            list.querySelectorAll<HTMLInputElement>('.dayble-category-filter-check').forEach(i => { i.checked = false; });
            await applyHidden(new Set(categories.map(c => c.id)));
        };

        // Anchor the popover under the button, clamped inside the header
        const headerRect = this.headerEl.getBoundingClientRect();
        const btnRect = btn.getBoundingClientRect();
        let left = btnRect.left - headerRect.left;
        if (left + pop.offsetWidth > headerRect.width - 8) left = headerRect.width - pop.offsetWidth - 8;
        if (left < 8) left = 8;
        pop.setCssProps({
            '--dayble-filter-top': `${Math.round(btnRect.bottom - headerRect.top + 6)}px`,
            '--dayble-filter-left': `${Math.round(left)}px`
        });

        this._boundCategoryFilterOutside = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (!target) return;
            if (pop.contains(target) || btn.contains(target)) return;
            this.closeCategoryFilter();
        };
        window.addEventListener('mousedown', this._boundCategoryFilterOutside);

        this._boundCategoryFilterKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') this.closeCategoryFilter();
        };
        document.addEventListener('keydown', this._boundCategoryFilterKey);
    }

    closeCategoryFilter() {
        if (this._boundCategoryFilterOutside) {
            window.removeEventListener('mousedown', this._boundCategoryFilterOutside);
            this._boundCategoryFilterOutside = undefined;
        }
        if (this._boundCategoryFilterKey) {
            document.removeEventListener('keydown', this._boundCategoryFilterKey);
            this._boundCategoryFilterKey = undefined;
        }
        if (this._categoryFilterEl) {
            this._categoryFilterEl.remove();
            this._categoryFilterEl = undefined;
        }
        this.updateCategoryFilterButtonState();
    }

    async saveCalendarAsImage() {
        const folderPath = this.plugin.settings.saveImageFolder || '';
        const view = this.getEffectiveCalendarView();
        const fileName = `Dayble-Calendar-${view}-${moment().format('YYYY-MM-DD-HHmmss')}.png`;
        const fullPath = normalizePath(folderPath ? `${folderPath}/${fileName}` : fileName);

        // Find the calendar container to capture
        const container = this.rootEl;
        if (!container) {
            new Notice('Calendar container not found');
            return;
        }

        const notice = new Notice('Generating image...', 0);
        try {
            // Ensure folder exists
            if (folderPath) {
                const folder = this.app.vault.getAbstractFileByPath(folderPath);
                if (!folder || !(folder instanceof TFolder)) {
                    try {
                        await this.app.vault.createFolder(folderPath);
                    } catch {
                        // Folder might already exist or be invalid
                    }
                }
            }

            // Add capture class to expand everything and hide scrollbars
            container.addClass('dayble-capturing');
            
            // Get dimensions after class is added to see how much it wants to expand
            // but we'll cap the width to the current scrollWidth to prevent unnecessary stretching
            const captureWidth = container.scrollWidth;
            const captureHeight = container.scrollHeight;

            // Wait for layout to update and styles to apply
            await new Promise(resolve => setTimeout(resolve, 200));

            // Use htmlToImage to convert to Blob
            const blob = await htmlToImage.toBlob(container, {
                backgroundColor: getComputedStyle(document.body).getPropertyValue('--background-primary'),
                width: captureWidth,
                height: captureHeight,
                style: {
                    color: getComputedStyle(document.body).getPropertyValue('--text-normal'),
                    // Let CSS handle the dimensions via .dayble-capturing
                    height: `${captureHeight}px`,
                    width: `${captureWidth}px`,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    overflow: 'visible'
                },
                filter: (node: HTMLElement) => {
                    const classes = node?.classList;
                    if (classes?.contains('dayble-header-buttons') ||
                        classes?.contains('dayble-holder-toggle') ||
                        classes?.contains('dayble-settings-toggle') ||
                        classes?.contains('dayble-search-toggle') ||
                        classes?.contains('dayble-copy-toggle') ||
                        classes?.contains('dayble-save-image-toggle')
                    ) {
                        return false;
                    }
                    return true;
                }
            });

            // Remove capture class
            container.removeClass('dayble-capturing');

            if (!blob) {
                throw new Error('Failed to generate image blob');
            }

            const buffer = await blob.arrayBuffer();

            // Save to vault
            await this.app.vault.adapter.writeBinary(fullPath, buffer);
            
            notice.hide();
            new Notice(`Calendar image saved to: ${fullPath}`);
        } catch (error) {
            console.error('Dayble Calendar: Failed to save image', error);
            container.removeClass('dayble-capturing');
            notice.hide();
            new Notice('Failed to save calendar image');
        }
    }

    async copyCalendarAsMarkdown() {
        const view = this.getEffectiveCalendarView();
        let text = '';
        if (view === 'Week') {
            text = this.buildWeekMarkdown();
        } else if (view === '3day') {
            text = this.buildThreeDayMarkdown();
        } else if (view === 'Day') {
            text = this.buildSingleDayMarkdown();
        } else if (view === 'Agenda') {
            text = this.buildAgendaMarkdownTable();
        } else if (view === 'List') {
            text = this.buildListMarkdown();
        } else {
            text = this.buildMonthMarkdown();
        }
        if (!text) {
            new Notice('Nothing to copy for this view');
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            new Notice('Calendar copied as Markdown');
        } catch {
            new Notice('Failed to copy calendar');
        }
    }

    getCurrentDateString(): string {
        const d = this.currentDate;
        const yy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yy}-${mm}-${dd}`;
    }

    getMonthDates(): string[] {
        const y = this.currentDate.getFullYear();
        const m = this.currentDate.getMonth();
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const dates: string[] = [];
        for (let day = 1; day <= daysInMonth; day++) {
            const fullDate = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            dates.push(fullDate);
        }
        return dates;
    }

    getWeekDates(): string[] {
        const weekStartSetting = this.plugin.settings.weekStartDay;
        const baseDate = new Date(this.currentDate);
        const tDow = baseDate.getDay();
        const diffDays = ((tDow - weekStartSetting) + 7) % 7;
        const startOfWeek = new Date(baseDate);
        startOfWeek.setDate(baseDate.getDate() - diffDays);
        const dates: string[] = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(startOfWeek);
            d.setDate(startOfWeek.getDate() + i);
            const yy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            dates.push(`${yy}-${mm}-${dd}`);
        }
        return dates;
    }

    get3DayDates(): string[] {
        const baseDate = new Date(this.currentDate);
        const dates: string[] = [];
        for (let i = 0; i < 3; i++) {
            const d = new Date(baseDate);
            d.setDate(baseDate.getDate() + i);
            const yy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            dates.push(`${yy}-${mm}-${dd}`);
        }
        return dates;
    }

    buildMonthMarkdown(): string {
        const dates = this.getMonthDates();
        if (!dates.length) return '';
        const heading = this.monthTitleEl?.textContent?.trim() || '';
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const weekStart = this.plugin.settings.weekStartDay ?? 0;
        const orderedDays = [...days.slice(weekStart), ...days.slice(0, weekStart)];

        const monthRow = `| ${heading || ''} |  |  |  |  |  |  |`;
        const monthSep = '| --- | --- | --- | --- | --- | --- | --- |';
        const headerRow = '| ' + orderedDays.join(' | ') + ' |';

        const startDate = parseDateString(dates[0]) ?? new Date();
        let offset = (startDate.getDay() - weekStart + 7) % 7;
        const weeks: string[][] = [];
        let currentRow: string[] = [];
        for (let i = 0; i < offset; i++) currentRow.push('');

        const eventsByDate = this.groupEventsByDate();

        dates.forEach(dateStr => {
            const cellText = this.formatMonthCell(dateStr, eventsByDate[dateStr] || []);
            currentRow.push(cellText);
            if (currentRow.length === 7) {
                weeks.push(currentRow);
                currentRow = [];
            }
        });

        if (currentRow.length) {
            while (currentRow.length < 7) currentRow.push('');
            weeks.push(currentRow);
        }

        const weekRows = weeks.map(row => '| ' + row.join(' | ') + ' |');
        const lines = [monthRow, monthSep, headerRow, ...weekRows];
        return lines.join('\n');
    }

    buildSingleDayMarkdown(): string {
        const dateStr = this.getCurrentDateString();
        const eventsByDate = this.groupEventsByDate();
        const events = (eventsByDate[dateStr] || []).slice();
        if (!events.length) return '';
        events.sort((a, b) => this.compareEventsByTime(a, b));

        const label = moment(dateStr + 'T00:00:00').format('dddd, D MMMM YYYY');
        const rows: string[] = [];
        rows.push(`| Date | ${label} |`);
        rows.push('| --- | --- |');
        rows.push('| Time | Event |');
        events.forEach(ev => {
            const time = this.getEventTimeRange(ev);
            const title = (ev.title || '').replace(/\n/g, ' ').trim();
            const description = (ev.description || '').replace(/\n/g, ' ').trim();
            let text = title;
            if (description) text += ` - ${description}`;
            rows.push(`| ${time} | ${text} |`);
        });
        return rows.join('\n');
    }

    buildThreeDayMarkdown(): string {
        const dates = this.get3DayDates();
        if (!dates.length) return '';
        const eventsByDate = this.groupEventsByDate();
        const perDayEvents = dates.map(d => {
            const list = (eventsByDate[d] || []).slice();
            list.sort((a, b) => this.compareEventsByTime(a, b));
            return list;
        });
        const labels = dates.map(d => moment(d + 'T00:00:00').format('dddd, D MMMM YYYY'));
        const rows: string[] = [];

        const headerCells: string[] = [];
        for (let i = 0; i < dates.length; i++) {
            headerCells.push('Date', labels[i]);
        }
        rows.push('| ' + headerCells.join(' | ') + ' |');

        const sepCells: string[] = [];
        for (let i = 0; i < dates.length; i++) {
            sepCells.push('---', '---');
        }
        rows.push('| ' + sepCells.join(' | ') + ' |');

        const labelCells: string[] = [];
        for (let i = 0; i < dates.length; i++) {
            labelCells.push('Time', 'Event');
        }
        rows.push('| ' + labelCells.join(' | ') + ' |');

        const maxRows = Math.max(...perDayEvents.map(list => list.length));
        for (let row = 0; row < maxRows; row++) {
            const cells: string[] = [];
            for (let i = 0; i < dates.length; i++) {
                const ev = perDayEvents[i][row];
                if (ev) {
                    const time = this.getEventTimeRange(ev);
                    const title = (ev.title || '').replace(/\n/g, ' ').trim();
                    const description = (ev.description || '').replace(/\n/g, ' ').trim();
                    let text = title;
                    if (description) text += ` - ${description}`;
                    cells.push(time, text);
                } else {
                    cells.push('', '');
                }
            }
            rows.push('| ' + cells.join(' | ') + ' |');
        }
        return rows.join('\n');
    }

    buildWeekMarkdown(): string {
        const dates = this.getWeekDates();
        if (!dates.length) return '';
        const eventsByDate = this.groupEventsByDate();
        const perDayEvents = dates.map(d => {
            const list = (eventsByDate[d] || []).slice();
            list.sort((a, b) => this.compareEventsByTime(a, b));
            return list;
        });
        const datesRowCells = dates.map(d => {
            const m = moment(d + 'T00:00:00');
            return m.format('MMM D');
        });
        const dayNames = dates.map(d => moment(d + 'T00:00:00').format('ddd'));

        const rows: string[] = [];
        rows.push('| ' + datesRowCells.join(' | ') + ' |');
        rows.push('| ' + datesRowCells.map(() => '---').join(' | ') + ' |');
        rows.push('| ' + dayNames.join(' | ') + ' |');

        const maxRows = Math.max(...perDayEvents.map(list => list.length));
        for (let row = 0; row < maxRows; row++) {
            const cells: string[] = [];
            for (let i = 0; i < dates.length; i++) {
                const ev = perDayEvents[i][row];
                if (ev) {
                    const time = this.getEventTimeRange(ev);
                    const title = (ev.title || '').replace(/\n/g, ' ').trim();
                    const description = (ev.description || '').replace(/\n/g, ' ').trim();
                    let text = `${time} - ${title}`;
                    if (description) text += ` - ${description}`;
                    cells.push(text);
                } else {
                    cells.push('');
                }
            }
            rows.push('| ' + cells.join(' | ') + ' |');
        }
        return rows.join('\n');
    }

    buildAgendaMarkdownTable(): string {
        const heading = this.monthTitleEl?.textContent?.trim() || '';
        const dayMap = new Map<string, DaybleEvent[]>();
        this.events.forEach(ev => {
            if (!this.isEventVisible(ev)) return;
            if (this.plugin.settings.onlyShowPinnedEventsAgenda && !ev.pinned) return;
            if (ev.date) {
                if (!dayMap.has(ev.date)) dayMap.set(ev.date, []);
                dayMap.get(ev.date).push(ev);
            } else if (ev.startDate && ev.endDate) {
                let curr = moment(ev.startDate, 'YYYY-MM-DD');
                const end = moment(ev.endDate, 'YYYY-MM-DD');
                
                // If an event ends exactly at 00:00 on its end day, we shouldn't show it on that end day.
                let effectiveEnd = end.clone();
                if (ev.time) {
                    const parts = String(ev.time).split('-');
                    const endStr = parts[1] || '';
                    if (endStr === '00:00' && ev.startDate !== ev.endDate) {
                        effectiveEnd.subtract(1, 'day'); // Move back to previous day
                    }
                }

                while (curr.isSameOrBefore(effectiveEnd, 'day')) {
                    const dStr = curr.format('YYYY-MM-DD');
                    if (!dayMap.has(dStr)) dayMap.set(dStr, []);
                    dayMap.get(dStr).push(ev);
                    curr.add(1, 'day');
                }
            }
        });
        const sortedDates = Array.from(dayMap.keys()).sort();
        if (!sortedDates.length) return '';
        const rows: string[] = [];
        rows.push(`| Agenda | ${heading} |`);
        rows.push('| --- | --- |');
        sortedDates.forEach(dateStr => {
            const label = moment(dateStr + 'T00:00:00').format(this.plugin.settings.agendaDateFormat || 'dddd, D MMMM');
            const events = dayMap.get(dateStr) || [];
            const texts: string[] = [];
            events.sort((a, b) => this.compareEventsByTime(a, b));
            events.forEach(ev => {
                const title = (ev.title || '').replace(/\n/g, ' ').trim();
                const description = (ev.description || '').replace(/\n/g, ' ').trim();
                const time = this.getEventTimeRange(ev);
                let text = title;
                if (description) text += ` - ${description}`;
                if (time) text += `, ${time}`;
                if (text) texts.push(text);
            });
            rows.push(`| ${label} | ${texts.join('<br>')} |`);
        });
        return rows.join('\n');
    }

    buildListMarkdown(): string {
        const dateStr = this.listSelectedDate;
        const dateObj = parseDateString(dateStr) ?? new Date();
        const heading = moment(dateObj).format(this.plugin.settings.dayTitleFormat || 'dddd, D MMMM');
        const expanded = this.getExpandedEvents(moment(dateObj), moment(dateObj));
        const events = this.sortListDayEvents(expanded.filter(ev => this.eventOccursOnListDate(ev, dateStr)), dateStr);
        const lines: string[] = [`## ${heading}`];
        if (!events.length) {
            lines.push('No events.');
            return lines.join('\n');
        }
        events.forEach((ev, index) => {
            const title = (ev.title || 'Untitled').replace(/\n/g, ' ').trim();
            const time = this.getEventTimeRange(ev);
            const description = (ev.description || '').replace(/\n/g, ' ').trim();
            let line = `${index + 1}. ${title}`;
            if (time) line += ` (${time})`;
            if (description) line += ` - ${description}`;
            lines.push(line);
        });
        return lines.join('\n');
    }

    groupEventsByDate(): Record<string, DaybleEvent[]> {
        const map: Record<string, DaybleEvent[]> = {};
        this.events.forEach(ev => {
            if (!this.isEventVisible(ev)) return;
            const addForDate = (d: string) => {
                if (!map[d]) map[d] = [];
                map[d].push(ev);
            };
            if (ev.date) {
                addForDate(ev.date);
            } else if (ev.startDate && ev.endDate) {
                let curr = moment(ev.startDate, 'YYYY-MM-DD');
                const end = moment(ev.endDate, 'YYYY-MM-DD');

                // If an event ends exactly at 00:00 on its end day, we shouldn't show it on that end day.
                let effectiveEnd = end.clone();
                if (ev.time) {
                    const parts = String(ev.time).split('-');
                    const endStr = parts[1] || '';
                    if (endStr === '00:00' && ev.startDate !== ev.endDate) {
                        effectiveEnd.subtract(1, 'day'); // Move back to previous day
                    }
                }

                while (curr.isSameOrBefore(effectiveEnd, 'day')) {
                    const dStr = curr.format('YYYY-MM-DD');
                    addForDate(dStr);
                    curr.add(1, 'day');
                }
            }
        });
        return map;
    }

    formatMonthCell(dateStr: string, events: DaybleEvent[]): string {
        const d = moment(dateStr + 'T00:00:00');
        const dayNum = d.date();
        if (!events.length) return String(dayNum);
        const texts: string[] = [];
        events.slice().sort((a, b) => this.compareEventsByTime(a, b)).forEach(ev => {
            const title = (ev.title || '').replace(/\n/g, ' ').trim();
            const description = (ev.description || '').replace(/\n/g, ' ').trim();
            const time = this.getEventTimeRange(ev);
            let text = title;
            if (description) text += `, ${description}`;
            if (time) text += `, ${time}`;
            if (text) texts.push(text);
        });
        return `${dayNum}. ${texts.join('; ')}`;
    }

    getEventTimeRange(ev: DaybleEvent): string {
        const timeFormatSetting = this.plugin.getTimeFormat();
        const parseTime = (timeStr: string) => {
            if (!timeStr) return null;
            const [h, m] = timeStr.split(':').map(Number);
            return { h, m, total: h * 60 + m };
        };
        const formatTime = (h: number, m: number) => {
            if (timeFormatSetting === '24h') {
                return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
            } else {
                const ampm = h >= 12 ? 'pm' : 'am';
                const h12 = h % 12 || 12;
                const mStr = m === 0 ? '' : `:${String(m).padStart(2, '0')}`;
                return `${h12}${mStr}${ampm}`;
            }
        };
        if (ev.time) {
            const segs = ev.time.split('-');
            const s = parseTime(segs[0]);
            const e = segs[1] ? parseTime(segs[1]) : null;
            if (s && e) {
                return `${formatTime(s.h, s.m)} to ${formatTime(e.h, e.m)}`;
            } else if (s) {
                return formatTime(s.h, s.m);
            }
        }
        if (ev.startDate && ev.endDate && ev.startDate !== ev.endDate) return 'all day';
        if (!ev.time) return 'all day';
        return '';
    }

    /** Format an event's time range as "3pm - 6:30pm" for use as a description. */
    getEventTimeDescription(ev: DaybleEvent): string {
        if (!ev.time) return '';
        return formatEventTimeRange(ev.time, this.plugin.settings.eventTimeFormat);
    }

    /** Description text rendered on an event card, optionally prefixed with its time range. */
    getEventDescriptionText(ev: DaybleEvent): string {
        const description = (ev.description || '').trim();
        if (!(this.plugin.settings.showEventTimeAsDescription ?? false)) return description;
        const timeRange = this.getEventTimeDescription(ev);
        if (!timeRange) return description;
        return description ? `${timeRange} · ${description}` : timeRange;
    }

    compareEventsByTime(a: DaybleEvent, b: DaybleEvent): number {
        const timeToMinutesLocal = (t: string | undefined) => {
            if (!t) return 0;
            const parts = t.split('-')[0].split(':').map(Number);
            const h = parts[0] || 0;
            const m = parts[1] || 0;
            return h * 60 + m;
        };
        const ta = timeToMinutesLocal(a.time);
        const tb = timeToMinutesLocal(b.time);
        return ta - tb;
    }

    private addTouchRangeSelection(cell: HTMLElement, date: string): void {
        const doc = cell.ownerDocument;
        const win = doc.defaultView ?? window;
        let timer: number | null = null;
        let selecting = false;
        let moved = false;
        let startX = 0;
        let startY = 0;

        const clearTimer = () => {
            if (timer !== null) {
                win.clearTimeout(timer);
                timer = null;
            }
            cell.removeClass('dayble-long-press-pending');
        };
        const stopListening = () => {
            doc.removeEventListener('touchmove', onMove);
            doc.removeEventListener('touchend', onEnd);
            doc.removeEventListener('touchcancel', onCancel);
        };
        const cleanup = () => {
            clearTimer();
            stopListening();
        };
        const onMove = (ev: TouchEvent) => {
            const t = ev.touches[0];
            if (!t) return;
            const dx = t.clientX - startX;
            const dy = t.clientY - startY;
            if (!selecting) {
                if (Math.hypot(dx, dy) > 10) {
                    moved = true;
                    clearTimer();
                }
                return;
            }
            ev.preventDefault();
            const el = doc.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null;
            const targetCell = el?.closest<HTMLElement>('.dayble-day');
            const targetDate = targetCell?.getAttr('data-date') || targetCell?.dataset.date;
            if (targetDate) this.updateSelection(targetDate);
        };
        const onEnd = (ev: TouchEvent) => {
            if (selecting) {
                ev.preventDefault();
                selecting = false;
                this._suppressClicksUntil = Date.now() + 500;
                void this.endSelection();
            }
            cleanup();
        };
        const onCancel = () => {
            if (selecting) {
                this.isSelecting = false;
                this.clearSelection();
                doc.removeEventListener('touchend', this._endSelOnceTouchEnd);
                doc.removeEventListener('mouseup', this._endSelOnce);
            }
            cleanup();
        };

        cell.addEventListener('touchstart', (ev: TouchEvent) => {
            if (ev.touches.length !== 1) return;
            const t = ev.touches[0];
            if (!t) return;
            const target = ev.target as HTMLElement;
            if (target.closest('.dayble-event')) return;
            if (this.isDragging || this.isSelecting) return;
            cleanup();
            startX = t.clientX;
            startY = t.clientY;
            moved = false;
            selecting = false;
            cell.addClass('dayble-long-press-pending');
            timer = win.setTimeout(() => {
                timer = null;
                cell.removeClass('dayble-long-press-pending');
                if (moved || this.isDragging) return;
                selecting = true;
                this._suppressClicksUntil = Date.now() + 500;
                this.startSelection(date, cell);
                if (navigator.vibrate) navigator.vibrate(30);
            }, 400);
            doc.addEventListener('touchmove', onMove, { passive: false });
            doc.addEventListener('touchend', onEnd, { passive: false });
            doc.addEventListener('touchcancel', onCancel);
        }, { passive: true });
    }

    startSelection(date: string, el: HTMLElement) {
        this.isSelecting = true;
        this.selectionStartDate = date;
        this.selectionEndDate = date;
        this.highlightSelectionRange();
        document.addEventListener('mouseup', this._endSelOnce);
        if (!this.plugin.settings.disableTouchSupport) {
            document.addEventListener('touchend', this._endSelOnceTouchEnd);
        }
    }
    _endSelOnce = () => { document.removeEventListener('mouseup', this._endSelOnce); document.removeEventListener('touchend', this._endSelOnceTouchEnd); void this.endSelection(); };
    _endSelOnceTouchEnd = () => { document.removeEventListener('touchend', this._endSelOnceTouchEnd); document.removeEventListener('mouseup', this._endSelOnce); void this.endSelection(); };
    updateSelection(date: string) {
        if (!this.isSelecting || this.isDragging) return;
        this.selectionEndDate = date;
        this.highlightSelectionRange();
    }
    async endSelection() {
        if (!this.isSelecting) return;
        this.isSelecting = false;
        if (this.selectionStartDate && this.selectionEndDate) {
            const s = this.selectionStartDate;
            const e = this.selectionEndDate;
            // A plain click (start === end) is owned by the cell's click handler, which also
            // applies the "prefill current time on today" setting. Opening a modal here as well
            // would stack a second, unprefilled one behind it. Dragged ranges still come from here.
            if (s !== e) await this.openEventModalForRange(s, e);
        }
        this.clearSelection();
    }
    highlightSelectionRange() {
        const s = parseDateString(this.selectionStartDate || '');
        const e = parseDateString(this.selectionEndDate || '');
        if (!s || !e) return;
        const [min, max] = s <= e ? [s, e] : [e, s];
        const cells = Array.from(this.gridEl.children) as HTMLElement[];
        cells.forEach(c => {
            c.removeClass('dayble-selected');
            const d = c.getAttr('data-date');
            if (!d) return;
            const dt = parseDateString(d);
            // Include both start and end dates (use >= and <= for inclusive range)
            if (dt && dt >= min && dt <= max) {
                c.addClass('dayble-selected');
            }
        });
    }
    clearSelection() {
        const cells = Array.from(this.gridEl.children) as HTMLElement[];
        cells.forEach(c => c.removeClass('dayble-selected'));
        this.selectionStartDate = null;
        this.selectionEndDate = null;
    }
    scrollEventIntoView(eventId: string) {
        const el = this.containerEl.querySelector(`.dayble-event[data-id="${eventId}"]`);
        if (!el) return;
        const view = this.getEffectiveCalendarView();
        let scrollEl: HTMLElement | null = null;
        if (view === 'Day' || view === '3day') {
            scrollEl = this.dayModeTodayModal?.scroller || null;
        } else if (view === 'Agenda') {
            scrollEl = this.gridEl.querySelector<HTMLElement>('.dayble-agenda-container');
        } else if (view === 'List') {
            scrollEl = this.gridEl.querySelector<HTMLElement>('.dayble-list-container');
        } else {
            const cont = el.closest<HTMLElement>('.dayble-event-container');
            if (cont && cont.scrollHeight > cont.clientHeight) scrollEl = cont;
        }
        if (scrollEl) {
            const r = el.getBoundingClientRect();
            const sr = scrollEl.getBoundingClientRect();
            const offset = (r.top - sr.top) + scrollEl.scrollTop;
            const target = Math.max(0, offset - (scrollEl.clientHeight / 2 - r.height / 2));
            scrollEl.scrollTop = target;
        } else {
            el.scrollIntoView({ block: 'center' });
        }
    }

    /**
     * Start time to prefill when a new event is created by clicking a day cell:
     * the current time, but only for today and only when the setting is on.
     */
    prefillStartTimeFor(date: string): string | undefined {
        if (!this.plugin.settings.prefillStartTimeOnTodayClick) return undefined;
        const now = moment();
        return date === now.format('YYYY-MM-DD') ? now.format('HH:mm') : undefined;
    }

    async openEventModalForRange(start: string, end: string) {
        const folder = this.plugin.settings.entriesFolder?.trim();
        if (!folder) { new StorageFolderNotSetModal(this.app).open(); return; }
        try { await this.app.vault.adapter.stat(folder); }
        catch { new StorageFolderNotSetModal(this.app).open(); return; }
        // New events default to pinned whenever a pinned-only filter is active anywhere,
        // so an event added here can never be saved but hidden from month/week/agenda view.
        const isPinned = this.plugin.newEventsDefaultPinned();
        // Plain clicks never reach here (the cell's click handler owns them); this keeps the
        // single-day path correct too if it is ever called directly.
        const startTime = start === end ? this.prefillStartTimeFor(start) : undefined;
        // A single-day cell selection is a day-cell creation too, so it swaps in quick add
        if (start === end && this.plugin.settings.quickAddForNewEvents) {
            new QuickAddEventModal(this.app, this.plugin, { date: start, startTime, pinned: isPinned }).open();
            return;
        }
        const modal = new EventModal(this.app, this.plugin, undefined, start, end, startTime, undefined, async result => {
            const ev: DaybleEvent = { id: randomId(), ...result } as DaybleEvent;
            this.events.push(ev);
            await this.saveAllEntries();
            await this.render();
        }, () => Promise.resolve());
        // plugin is passed in constructor
        if (isPinned) {
            modal.isPinned = true;
        }
        void modal.open();
    }

    renderLongEvents() {
        if (!this._longOverlayEl || !this._longOverlayEl.isConnected) {
            this._longOverlayEl = this.gridEl.createDiv({ cls: 'dayble-long-overlay dayble-long-overlay-box' });
        } else {
            this._longOverlayEl.addClass('dayble-long-overlay-box');
        }
        const cells = Array.from(this.gridEl.children).filter(el => (el as HTMLElement).hasClass?.('dayble-day')) as HTMLElement[];

        // Guard: if cells have no layout yet, retry next frame
        if (cells.length > 0) {
            const firstActive = cells.find(c => c.getAttr('data-date'));
            if (firstActive && firstActive.getBoundingClientRect().height === 0) {
                requestAnimationFrame(() => { this.renderLongEvents(); });
                return;
            }
        }
        
        // Fixed buffer from the top of the day cell to the first long event
        const HEADER_BUFFER = 38; // LN
        const vPadding = this.plugin.settings.eventVerticalPadding ?? 8;
        const segmentHeight = 24 + (vPadding * 2); // LN
        const segmentGap = 4; // LN
        
        // Fine-grained lane system using units
        const LANE_UNIT_HEIGHT = 4; // LN
        const lanesPerEvent = Math.ceil(segmentHeight / LANE_UNIT_HEIGHT); // LN
        const lanesPerGap = Math.ceil(segmentGap / LANE_UNIT_HEIGHT); // LN
        const lanesPerDesc = 3; // 20px extra for description // LN
        const lanesPerIcon = 0; // 28px extra for top/bottom icons // LN
        const COMPLEX_ICON_DESC_ADJUST_PX = 4; // LN new: reduce spacer by 2px when icon+description
        const ICON_ONLY_TOP_ADJUST_PX = 0; // LN new: title + icon (top) adjustment
        const ICON_ONLY_BOTTOM_ADJUST_PX = -7; // LN new: title + icon (bottom) adjustment
        const TYPE_OFFSET_LD_PX = 0; // LN new: type offset for long+desc
        const TYPE_OFFSET_LI_PX = 0; // LN new: type offset for long+icon
        const TYPE_OFFSET_LB_PX = -4; // LN new: type offset for long+icon+desc (bring LB 4px lower)
        const LI_BOTTOM_GAP_REDUCE_UNITS = 6; // LN new: reduce bottom gap units for LI

        // const ICON_ONLY_TOP_LANE_ADJUST_PX = 60; // LN new: title + icon at top lane
        // const ICON_ONLY_BOTTOM_LANE_ADJUST_PX = 6; // LN new: title + icon at bottom lane

        // Expand recurring events for the visible date range so repeating
        // multi-day events appear in the long-event overlay as well
        const cellDates = cells.map(c => c.getAttr('data-date')).filter(d => !!d).sort();
        const longSource = cellDates.length > 0
            ? this.getExpandedEvents(moment(cellDates[0]), moment(cellDates[cellDates.length - 1]))
            : this.events;
        let longEvents = longSource.filter(ev => ev.startDate && ev.endDate && ev.startDate !== ev.endDate);
        const effectiveView = this.getEffectiveCalendarView();
        const isMonth = effectiveView === 'Month';
        const isWeek = effectiveView === 'Week';
        
        if ((isMonth && this.plugin.settings.onlyShowPinnedEventsMonth) || (isWeek && this.plugin.settings.onlyShowPinnedEventsWeek)) {
            longEvents = longEvents.filter(ev => ev.pinned);
        }
        const { eventLanes, maxLanesByDate } = this.calculateLongEventLanes(longEvents, { lanesPerEvent, lanesPerGap, lanesPerDesc, lanesPerIcon, liBottomGapReduceUnits: LI_BOTTOM_GAP_REDUCE_UNITS });
        const countsByDate = maxLanesByDate;

        // Compute per-date adjustment for complex long events (icon + description)
        const cellDateSet = new Set(cells.map(c => c.getAttr('data-date')));
        const complexAdjustByDate: Record<string, number> = {};
        const adjustByEventId: Record<string, number> = {}; // LN
        longEvents.forEach(ev => {
            // const stackIndex = eventLanes.get(ev.id) ?? 0; // LN
            const hasDescription = this.getEventDescriptionText(ev).trim().length > 0;
            const category = this.plugin.settings.eventCategories?.find(c => c.id === ev.categoryId);
            const state = ev.stateId ? (this.plugin.settings.eventStates || []).find(s => s.id === ev.stateId) : null;
            const iconToUse = (state && state.icon) || ev.icon || (category?.icon || '');
            const iconPlacement = this.getEffectiveIconPlacement(isWeek);
            const iconsHidden = iconPlacement === 'none' || iconPlacement === 'hidden';
            const hasIcon = !!iconToUse && !iconsHidden;
            const isTopIcon = !iconsHidden && iconPlacement.startsWith('top');
            const isBottomIcon = !iconsHidden && iconPlacement.startsWith('bottom');
            // Clamp to visible grid range
            const gridStartStr = cells[0]?.getAttr('data-date');
            const gridEndStr = cells[cells.length - 1]?.getAttr('data-date');
            if (!gridStartStr || !gridEndStr) return;
            const evStartFull = parseDateString(ev.startDate || '');
            const evEndFull = parseDateString(ev.endDate || '');
            const gridStart = parseDateString(gridStartStr);
            const gridEnd = parseDateString(gridEndStr);
            if (!evStartFull || !evEndFull || !gridStart || !gridEnd) return;
            const clampedStart = evStartFull < gridStart ? gridStart : evStartFull;
            const clampedEnd = evEndFull > gridEnd ? gridEnd : evEndFull;
            if (clampedStart > clampedEnd) return;
            for (let d = new Date(clampedStart); d <= clampedEnd; d.setDate(d.getDate() + 1)) {
                const dateStr = formatDateString(d);
                if (!cellDateSet.has(dateStr)) continue;
                // icon + description
                if (hasIcon && hasDescription) {
                    complexAdjustByDate[dateStr] = (complexAdjustByDate[dateStr] || 0) + (COMPLEX_ICON_DESC_ADJUST_PX + TYPE_OFFSET_LB_PX); // LN
                    adjustByEventId[ev.id] = (adjustByEventId[ev.id] || 0) + (COMPLEX_ICON_DESC_ADJUST_PX + TYPE_OFFSET_LB_PX); // LN
                }
                // title + just icon (no description)
                if (hasIcon && !hasDescription) {
                    if (isTopIcon) {
                        complexAdjustByDate[dateStr] = (complexAdjustByDate[dateStr] || 0) + (ICON_ONLY_TOP_ADJUST_PX + TYPE_OFFSET_LI_PX); // LN
                        adjustByEventId[ev.id] = (adjustByEventId[ev.id] || 0) + (ICON_ONLY_TOP_ADJUST_PX + TYPE_OFFSET_LI_PX); // LN
                    } else if (isBottomIcon) {
                        complexAdjustByDate[dateStr] = (complexAdjustByDate[dateStr] || 0) + (ICON_ONLY_BOTTOM_ADJUST_PX + TYPE_OFFSET_LI_PX); // LN
                        adjustByEventId[ev.id] = (adjustByEventId[ev.id] || 0) + (ICON_ONLY_BOTTOM_ADJUST_PX + TYPE_OFFSET_LI_PX); // LN
                    } else {
                        // Side icon case: apply type offset only
                        complexAdjustByDate[dateStr] = (complexAdjustByDate[dateStr] || 0) + TYPE_OFFSET_LI_PX; // LN
                        adjustByEventId[ev.id] = (adjustByEventId[ev.id] || 0) + TYPE_OFFSET_LI_PX; // LN
                    }
                }
                // long + description only
                if (!hasIcon && hasDescription) {
                    complexAdjustByDate[dateStr] = (complexAdjustByDate[dateStr] || 0) + TYPE_OFFSET_LD_PX; // LN
                    adjustByEventId[ev.id] = (adjustByEventId[ev.id] || 0) + TYPE_OFFSET_LD_PX; // LN
                }
            }
        });

        // Pairwise gap adjustment (prevType -> currType)
        const PAIR_ADJUST: Record<string, Record<string, number>> = {
            LD: { LI: -1, LB: -1 },
            LI: { LD: +2, LI: 0, LB: 0 },
            LB: { LI: 0, LD: 0, LB: 0 }
        }; // LN

        const getEventType = (ev: DaybleEvent): 'LD' | 'LI' | 'LB' | 'N' => {
            const hasDescription = this.getEventDescriptionText(ev).trim().length > 0;
            const category = this.plugin.settings.eventCategories?.find(c => c.id === ev.categoryId);
            const state = ev.stateId ? (this.plugin.settings.eventStates || []).find(s => s.id === ev.stateId) : null;
            const iconToUse = (state && state.icon) || ev.icon || (category?.icon || '');
            const effectiveIconPlacement = this.getEffectiveIconPlacement(isWeek);
            const hasIcon = !!iconToUse && effectiveIconPlacement !== 'none' && effectiveIconPlacement !== 'hidden';
            if (hasIcon && hasDescription) return 'LB';
            if (hasIcon && !hasDescription) return 'LI';
            if (!hasIcon && hasDescription) return 'LD';
            return 'N';
        }; // LN

        // Build prev-type mapping per visible date
        const prevTypeByEventDateKey: Record<string, string> = {}; // LN
        const visibleDates = cells.map(c => c.getAttr('data-date')).filter(Boolean); // LN
        visibleDates.forEach(dateStr => {
            const evsOnDate = longEvents
                .filter(ev => {
                    if (!ev.startDate || !ev.endDate) return false;
                    const d = parseDateString(dateStr);
                    const s = parseDateString(ev.startDate);
                    const e = parseDateString(ev.endDate);
                    if (!d || !s || !e) return false;
                    return d >= s && d <= e;
                })
                .sort((a, b) => (eventLanes.get(a.id) ?? 0) - (eventLanes.get(b.id) ?? 0));
            let prevType: string | null = null;
            evsOnDate.forEach(ev => {
                const key = `${ev.id}|${dateStr}`;
                if (prevType) prevTypeByEventDateKey[key] = prevType;
                prevType = getEventType(ev);
            });
        }); // LN

        const sortedLongEvents = [...longEvents].sort((a, b) => {
            const laneA = eventLanes.get(a.id) ?? 0;
            const laneB = eventLanes.get(b.id) ?? 0;
            return laneA - laneB;
        });

        const requiredKeys = new Set<string>();

        // Pre-initialize lane walls for all cells
        cells.forEach(cell => {
            const wallsContainer = cell.querySelector('.dayble-lane-walls');
            if (!wallsContainer) return;
            const date = cell.getAttr('data-date');
            const unitsCount = countsByDate[date] || 0;
            const baseHeight = unitsCount * LANE_UNIT_HEIGHT; // LN
            const adjustPx = complexAdjustByDate[date] || 0; // LN
            const totalHeight = Math.max(0, baseHeight - adjustPx); // LN
            
            // Use a single spacer wall for efficiency and smoother layout
            let wall = wallsContainer.firstElementChild as HTMLElement;
            if (!wall) wall = wallsContainer.createDiv({ cls: 'dayble-lane-wall' });
            wall.setCssProps({ 'height': `${totalHeight}px` }); // LN
            
            while (wallsContainer.children.length > 1) {
                wallsContainer.lastElementChild?.remove();
            }
        });

        // Function to position a single event segment using fixed calculations
        const positionEventSegment = (item: HTMLElement, first: HTMLElement, last: HTMLElement, stackIndex: number, evId?: string) => {
            const gridRect = this.gridEl.getBoundingClientRect();
            const frRect = first.getBoundingClientRect();
            const lrRect = last.getBoundingClientRect();
            const frLeft = frRect.left - gridRect.left;
            const frTop = frRect.top - gridRect.top;
            const lrRight = (lrRect.left - gridRect.left) + lrRect.width;
            
            // Fixed top offset calculation based on lane unit index
            const baseTopOffset = HEADER_BUFFER + (stackIndex * LANE_UNIT_HEIGHT); // LN
            const perEventAdjust = (evId && adjustByEventId[evId]) ? adjustByEventId[evId] : 0; // LN
            // Pairwise adjustment based on previous event on the same date
            let pairAdjustPx = 0; // LN
            // Lane-sequence compression to prevent drift in LI/LB sequences
            let seqCompressPx = 0; // LN
            if (evId) {
                const dateStr = first.getAttr('data-date');
                if (dateStr) {
                    const prevType = prevTypeByEventDateKey[`${evId}|${dateStr}`];
                    if (prevType) {
                        const currType = getEventType(this.events.find(e => e.id === evId));
                        pairAdjustPx = (PAIR_ADJUST[prevType]?.[currType] ?? 0);
                        if (stackIndex >= 1) {
                            if (currType === 'LI') seqCompressPx = 2; // LN
                            else if (currType === 'LB') seqCompressPx = 1; // LN
                        }
                    }
                }
            }
            const topOffset = Math.max(0, baseTopOffset - (perEventAdjust + pairAdjustPx + seqCompressPx)); // LN
            
            const left = frLeft;
            const top = frTop + topOffset; // LN
            const width = (lrRight - frLeft);
            
            item.setCssProps({
                'left': `${left}px`,
                'top': `${top}px`,
                'width': `${width}px`
            });
            
            return { top, left, width };
        };

        sortedLongEvents.forEach(ev => {
            // Determine the visible date range in the current grid (skip inactive cells)
            const gridStartStr = cells.find(c => c.getAttr('data-date'))?.getAttr('data-date') ?? null;
            const gridEndStr = [...cells].reverse().find(c => c.getAttr('data-date'))?.getAttr('data-date') ?? null;
            if (!gridStartStr || !gridEndStr) return;

            const evStartFull = parseDateString(ev.startDate || '');
            const evEndFull = parseDateString(ev.endDate || '');
            const gridStart = parseDateString(gridStartStr);
            const gridEnd = parseDateString(gridEndStr);
            if (!evStartFull || !evEndFull || !gridStart || !gridEnd) return;

            // Clamp event range to the visible grid range (supports events starting in previous/next week)
            const clampedStart = evStartFull < gridStart ? gridStart : evStartFull;
            const clampedEnd = evEndFull > gridEnd ? gridEnd : evEndFull;

            // If no overlap with current grid, skip
            if (clampedStart > clampedEnd) return;

            const clampedStartStr = formatDateString(clampedStart);

            const startIdx = cells.findIndex(c => c.getAttr('data-date') === clampedStartStr);
            if (startIdx === -1) return;
            const start = clampedStart;
            const end = clampedEnd;
            
            const stackIndex = eventLanes.get(ev.id) ?? 0;
            const span = diffDaysBetween(formatDateString(end), formatDateString(start)) + 1;
            const cellsPerRow = 7;
            const startRow = Math.floor(startIdx / cellsPerRow);
            const endIdx = startIdx + span - 1;
            const endRow = Math.floor(endIdx / cellsPerRow);
            const category = this.plugin.settings.eventCategories?.find(c => c.id === ev.categoryId);
            const styleSig = `${ev.categoryId || ''}|${ev.color || ''}|${ev.textColor || ''}|${ev.colorName || ''}|${category?.bgColor || ''}|${category?.textColor || ''}|${this.plugin.settings.eventBgOpacity}|${this.getEffectiveIconPlacement(isWeek)}|${this.plugin.settings.onlyAnimateToday}|${this.plugin.settings.eventBorderWidth}|${this.plugin.settings.eventBorderRadius}|${this.plugin.settings.eventBorderOpacity}|${this.plugin.settings.eventIconGap}|${this.plugin.settings.eventIconSize}|${this.plugin.settings.eventShape}|${this.plugin.settings.eventTitleAlign}|${this.plugin.settings.eventDescAlign}|${isWeek ? `${this.plugin.settings.weekTitleAlign}|${this.plugin.settings.weekDescAlign}|${this.plugin.settings.weekIconGap}|${this.plugin.settings.weekIconSize}|${this.plugin.settings.weekBorderRadius}|${this.plugin.settings.weekShape}` : ''}|${ev.pinned ? '1' : '0'}|${ev.completed ? '1' : '0'}|${ev.stateId || ''}|${this.plugin.settings.completeBehavior ?? 'none'}|${this.plugin.showCompletedEvents ? '1' : '0'}`;
            const contentSig = `${ev.title || ''}|${ev.description || ''}|${ev.icon || ''}|${ev.time || ''}|${this.plugin.settings.showEventTimeAsDescription ? '1' : '0'}`;
            
            if (startRow === endRow) {
                const first = cells[startIdx];
                const last = cells[endIdx];
                if (!first || !last) return;
                
                const key = `${ev.id}:row:${startRow}-single`;
                requiredKeys.add(key);
                let item = this._longEls.get(key);
                if (!item || item.dataset.styleSig !== styleSig || item.dataset.contentSig !== contentSig) {
                    if (item && item.parentElement) item.remove();
                    item = this.createEventItem(ev, true, false, true, false, false, isWeek); // isLong=true hides description, isAllDay=true for formatting
                    item.addClass('dayble-long-event', 'dayble-long-event-single', 'dayble-absolute-box');
                    item.dataset.longKey = key;
                    item.dataset.styleSig = styleSig;
                    item.dataset.contentSig = contentSig;
                    item.onclick = async (e) => { e.stopPropagation(); await this.openEventModal(ev.id, ev.startDate, ev.endDate); };
                    this.gridEl.appendChild(item);
                    this._longEls.set(key, item);
                }
                
                if (!item.isConnected) this.gridEl.appendChild(item);
                positionEventSegment(item, first, last, stackIndex, ev.id);

            } else {
                for (let row = startRow; row <= endRow; row++) {
                    const rowStartIdx = row * cellsPerRow;
                    const rowEndIdx = Math.min(rowStartIdx + cellsPerRow - 1, cells.length - 1);
                    const eventStartInRow = row === startRow ? startIdx : rowStartIdx;
                    const eventEndInRow = row === endRow ? endIdx : rowEndIdx;
                    if (eventStartInRow > rowEndIdx || eventEndInRow < rowStartIdx) continue;
                    
                    const first = cells[eventStartInRow];
                    const last = cells[eventEndInRow];
                    if (!first || !last) continue;
                    
                    const key = `${ev.id}:row:${row}`;
                    requiredKeys.add(key);
                    let item = this._longEls.get(key);
                    if (!item || item.dataset.styleSig !== styleSig || item.dataset.contentSig !== contentSig) {
                        if (item && item.parentElement) item.remove();
                        item = this.createEventItem(ev, true, false, true, false, false, isWeek);
                        item.addClass('dayble-long-event', 'dayble-absolute-box');
                        if (row === startRow) item.addClass('dayble-long-event-start');
                        if (row === endRow) item.addClass('dayble-long-event-end');
                        item.dataset.longKey = key;
                        item.dataset.styleSig = styleSig;
                        item.dataset.contentSig = contentSig;
                        item.onclick = (e) => { e.stopPropagation(); void this.openEventModal(ev.id, ev.startDate, ev.endDate); };
                        this.gridEl.appendChild(item);
                        this._longEls.set(key, item);
                    }
                    
                    if (!item.isConnected) this.gridEl.appendChild(item);
                    positionEventSegment(item, first, last, stackIndex, ev.id);
                }
            }
        });
        // Remove any stale long items
        Array.from(this._longEls.keys()).forEach(key => {
            if (!requiredKeys.has(key)) {
                const el = this._longEls.get(key);
                if (el && el.parentElement) el.remove();
                this._longEls.delete(key);
            }
        });

        // Initial update
        this.syncDayCellOverflow(cells);

        // If any long event items have zero width, layout wasn't ready yet — retry once more
        const hasZeroWidth = Array.from(this._longEls.values()).some(el => el.isConnected && el.offsetWidth === 0);
        if (hasZeroWidth) {
            requestAnimationFrame(() => { this.renderLongEvents(); });
        }    }

    getEventTooltipText(ev: DaybleEvent): string {
        const title = (ev.title || 'Untitled').replace(/[#*`]/g, '');
        const description = (ev.description || '').replace(/[#*`]/g, '');
        const timeFormatSetting = this.plugin.getTimeFormat();
        
        const parseTime = (timeStr: string) => {
            if (!timeStr) return null;
            const [h, m] = timeStr.split(':').map(Number);
            return { h, m, total: h * 60 + m };
        };

        const formatTime = (h: number, m: number) => {
            if (timeFormatSetting === '24h') {
                return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
            } else {
                const ampm = h >= 12 ? 'pm' : 'am';
                const h12 = h % 12 || 12;
                const mStr = m === 0 ? '' : `:${String(m).padStart(2, '0')}`;
                return `${h12}${mStr}${ampm}`;
            }
        };

        const formatDate = (dateStr?: string) => {
            if (!dateStr) return '';
            const [, m, d] = dateStr.split('-').map(Number);
            const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            return `${d} ${monthNames[m - 1]}`;
        };

        let startText = '';
        let endText = '';
        let durationText = '';

        if (ev.time) {
            const parts = ev.time.split('-');
            const s = parts[0];
            const e = parts[1];
            const startTime = parseTime(s);
            const endTime = parseTime(e);
            
            if (startTime) {
                const date = ev.date || ev.startDate;
                startText = `Start: ${formatTime(startTime.h, startTime.m)}, ${formatDate(date)}`;
                
                if (endTime) {
                    const endDate = ev.endDate || ev.date || ev.startDate;
                    endText = `End: ${formatTime(endTime.h, endTime.m)}, ${formatDate(endDate)}`;
                    
                    const startDateStr = ev.startDate || ev.date;
                    const endDateStr = ev.endDate || ev.date;
                    const adjacentDays = !!(startDateStr && endDateStr && moment(endDateStr).diff(moment(startDateStr), 'days') === 1);
                    const sameDay = !!ev.date || (ev.startDate === ev.endDate);
                    let diff = endTime.total - startTime.total;
                    const crossesMidnight = diff < 0;
                    if (crossesMidnight) diff += 24 * 60;
                    if ((sameDay || (crossesMidnight && adjacentDays)) && diff > 0) {
                        const hrs = Math.floor(diff / 60);
                        const mins = diff % 60;
                        const hText = hrs > 0 ? `${hrs} hour${hrs > 1 ? 's' : ''}` : '';
                        const mText = mins > 0 ? `${mins} minute${mins > 1 ? 's' : ''}` : '';
                        durationText = `Duration: ${hText}${hText && mText ? ' & ' : ''}${mText}.`;
                    }
                }
            }
        } else if (ev.date || ev.startDate) {
            startText = `Start: ${formatDate(ev.date || ev.startDate)}`;
            if (ev.endDate && ev.endDate !== ev.startDate) {
                endText = `End: ${formatDate(ev.endDate)}`;
            }
        }

        const lines = [title];
        if (description) lines.push(description);
        if (startText) lines.push(startText);
        if (endText) lines.push(endText);
        if (durationText) lines.push(durationText);
        
        return lines.join('\n');
    }

    // JS owns icon placement so the layout never depends on title/description alignment rules :: applyIconPlacement
    private applyIconPlacement(item: HTMLElement, inner: HTMLElement, iconEl: HTMLElement, place: string, isDayMode: boolean, iconGap: number = this.plugin.settings.eventIconGap ?? 6): void {
        const pin = (el: HTMLElement, prop: string, value: string) => el.style.setProperty(prop, value, 'important');
        const gapPx = `${iconGap}px`;

        if (place.startsWith('left') || place.startsWith('right')) {
            // DOM order picks the side; the text block shrinks so aligned titles stay inside the card
            pin(item, 'flex-direction', 'row');
            pin(item, 'justify-content', 'flex-start');
            // Vertical icon alignment (top / center / bottom) is owned here in JS: the stylesheet
            // hardcodes align-items: center for every event, and an inline !important beats it.
            pin(item, 'align-items',
                place.endsWith('-top') ? 'flex-start' : place.endsWith('-bottom') ? 'flex-end' : 'center');
            pin(item, 'gap', gapPx);
            pin(iconEl, 'order', '0');
            pin(iconEl, 'flex-shrink', '0');
            pin(iconEl, 'margin', '0');
            pin(inner, 'flex', '1 1 auto');
            return;
        }

        const isTop = place.startsWith('top');
        const justify = place.endsWith('-left') ? 'flex-start' : place.endsWith('-right') ? 'flex-end' : 'center';
        pin(inner, 'flex-direction', 'column');
        pin(iconEl, 'justify-content', justify);
        pin(iconEl, 'flex-shrink', '0');
        // bottom icons must sort after the description, which uses order 4 in center mode
        pin(iconEl, 'order', isTop ? '0' : '5');
        // compact events hide vertical icons from CSS, so only style the visible ones
        if (!item.hasClass('dayble-event-compact')) {
            pin(iconEl, 'display', 'flex');
            pin(iconEl, 'width', '100%');
            // the gap setting owns the icon-to-text side; the outer margins stay fixed
            pin(iconEl, 'margin', isDayMode ? '0' : isTop ? `6px 0 ${gapPx}` : `${gapPx} 0 8px`);
        }
    }

    createEventItem(ev: DaybleEvent, isLong = false, isDayMode = false, isAllDay = false, isAgenda = false, isDayView = false, isWeekView = false, isList = false): HTMLElement {
        const item = document.createElement('div');
        item.className = 'dayble-event';
        if (isLong) item.addClass('dayble-long-event');
        if (isDayMode) item.addClass('dayble-focus-event-abs');
        if (isDayView) item.addClass('dayble-day-styling');
        if (isWeekView) item.addClass('dayble-week-styling');
        if (isList) item.addClass('dayble-list-event');
        item.setAttribute('draggable', isList ? 'false' : 'true');
        item.dataset.id = ev.id;
        item.dataset.categoryId = ev.categoryId || '';
        
        // Add tooltip
        if (this.plugin.settings.tooltipEnabled) {
            setTooltip(item, this.getEventTooltipText(ev));
        }
        
        // Apply title/description alignment
        const eventSettings = ev.settings || {};
        const globalSettings = this.plugin.settings;
        
        const isAllDaySection = isAllDay;

        const scopedIconPlacement = isAgenda ? globalSettings.agendaIconPlacement : isList ? globalSettings.listIconPlacement : isDayView ? globalSettings.dayIconPlacement : isWeekView ? globalSettings.weekIconPlacement : undefined;
        const scopedTitleAlign = isAgenda ? globalSettings.agendaTitleAlign : isList ? globalSettings.listTitleAlign : isDayView ? globalSettings.dayTitleAlign : isWeekView ? globalSettings.weekTitleAlign : undefined;
        const scopedDescAlign = isAgenda ? globalSettings.agendaDescAlign : isList ? globalSettings.listDescAlign : isDayView ? globalSettings.dayDescAlign : isWeekView ? globalSettings.weekDescAlign : undefined;
        const scopedIconGap = isAgenda ? globalSettings.agendaIconGap : isList ? globalSettings.listIconGap : isDayView ? globalSettings.dayIconGap : isWeekView ? globalSettings.weekIconGap : undefined;
        const scopedIconSize = isAgenda ? globalSettings.agendaIconSize : isList ? globalSettings.listIconSize : isDayView ? globalSettings.dayIconSize : isWeekView ? globalSettings.weekIconSize : undefined;
        const scopedBorderRadius = isAgenda ? globalSettings.agendaBorderRadius : isList ? globalSettings.listBorderRadius : isDayView ? globalSettings.dayBorderRadius : isWeekView ? globalSettings.weekBorderRadius : undefined;
        const scopedShape = isAgenda ? globalSettings.agendaShape : isList ? globalSettings.listShape : isDayView ? globalSettings.dayShape : isWeekView ? globalSettings.weekShape : undefined;

        const resolvedIconPlacement = scopedIconPlacement && scopedIconPlacement !== 'inherit'
            ? scopedIconPlacement
            : (globalSettings.iconPlacement ?? 'left');
        const resolvedIconGap = typeof scopedIconGap === 'number'
            ? scopedIconGap
            : (globalSettings.eventIconGap ?? 6);
        const resolvedIconSize = typeof scopedIconSize === 'number'
            ? scopedIconSize
            : (globalSettings.eventIconSize ?? 16);
        const resolvedBorderRadius = typeof scopedBorderRadius === 'number'
            ? scopedBorderRadius
            : (globalSettings.eventBorderRadius ?? 6);
        const resolvedShape = scopedShape ?? globalSettings.eventShape ?? 'round';

        let titleAlign = eventSettings.titleAlign || globalSettings.eventTitleAlign || 'left';
        let descAlign = eventSettings.descAlign || globalSettings.eventDescAlign || 'left';

        // View-specific overrides; 'inherit' falls back to per-event/global settings.
        if (scopedTitleAlign && scopedTitleAlign !== 'inherit') titleAlign = scopedTitleAlign;
        if (scopedDescAlign && scopedDescAlign !== 'inherit') descAlign = scopedDescAlign;

        // FORCE LEFT for all-day sections (except in agenda, day, week and list views)
        if (isAllDaySection && !isAgenda && !isDayView && !isWeekView && !isList) {
            titleAlign = 'left';
            descAlign = 'left';
        }

        // Strip '-left' for actual alignment classes
        const actualTitleAlign = titleAlign.replace('-left', '') as 'left' | 'center' | 'right';

        item.addClass(`dayble-title-align-${titleAlign}`);
        item.addClass(`dayble-desc-align-${descAlign}`);
        
        // CRITICAL: Add layout class when title is centered OR in center-left mode
        if (actualTitleAlign === 'center' || titleAlign === 'center-left') {
            item.addClass('dayble-layout-center-flex');
        }

        // Center-left is handled once `inner` exists — see the pin below.

        // Determine which colors to use: user-set or category
        let category = this.plugin.settings.eventCategories?.find(c => c.id === ev.categoryId);
        
        // Trigger matching for icon and color
        let triggerIcon = '';
        let triggerColorName = '';
        
        const fullText = `${ev.title || ''} ${ev.description || ''}`.toLowerCase();

        // If no category is assigned, check triggers globally to find a category
        if (!category && this.plugin.settings.triggers) {
            for (const trigger of this.plugin.settings.triggers) {
                const patterns = (trigger.pattern || '').split(',').map(p => p.trim().toLowerCase()).filter(p => p.length > 0);
                if (patterns.some(p => fullText.includes(p))) {
                    category = this.plugin.settings.eventCategories?.find(c => c.id === trigger.categoryId);
                    if (category) {
                        triggerIcon = trigger.icon || '';
                        triggerColorName = trigger.colorName || '';
                        break;
                    }
                }
            }
        } else if (category && this.plugin.settings.triggers) {
            // If category IS assigned, check triggers within that category for overrides
            const catTriggers = this.plugin.settings.triggers.filter(t => t.categoryId === category.id);
            for (const trigger of catTriggers) {
                const patterns = (trigger.pattern || '').split(',').map(p => p.trim().toLowerCase()).filter(p => p.length > 0);
                if (patterns.some(p => fullText.includes(p))) {
                    triggerIcon = trigger.icon || '';
                    triggerColorName = trigger.colorName || '';
                    break;
                }
            }
        }

        let bgColor = '';
        let textColor = '';
        let colorName = ev.colorName || (!ev.color && !category ? this.plugin.settings.defaultEventColorName : (category?.colorName || undefined));

        // Color selection logic (user-set color always preferred)
        if (colorName) {
            const allSwatches = [...(this.plugin.settings.swatches || []), ...(this.plugin.settings.userCustomSwatches || [])];
            const swatch = allSwatches.find(s => (s.name || '').toLowerCase() === colorName.toLowerCase());
            
            if (swatch) {
                item.classList.add('dayble-event-colored');
                const opacity = this.plugin.settings.eventBgOpacity ?? 1;
                const bOpacity = this.plugin.settings.eventBorderOpacity ?? 1;
                const swatchBg = swatch.color;
                const swatchText = swatch.textColor || chooseTextColor(swatchBg);
                
                item.setCssProps({
                    '--event-bg-color': hexToRgba(swatchBg, opacity),
                    '--event-text-color': swatchText,
                    '--event-border-color': hexToRgba(swatchText, bOpacity)
                });
                
                bgColor = swatchBg;
                textColor = swatchText;
            }
        }
        
        // If still no color (no colorName or swatch not found), fallback to inline colors
        if (!bgColor) {
            if (ev.color) {
                bgColor = ev.color;
                textColor = ev.textColor || chooseTextColor(ev.color);
                (item as HTMLElement).dataset.color = ev.color;
            } else if (category && category.bgColor) {
                bgColor = category.bgColor;
                textColor = category.textColor;
            }

            // Apply styling if we have colors (for non-swatch colors)
            if (bgColor && textColor) {
                const opacity = this.plugin.settings.eventBgOpacity ?? 1;
                const rgbaColor = hexToRgba(bgColor, opacity);
                item.setCssProps({ '--event-bg-color': rgbaColor, '--event-text-color': textColor });
                const bOpacity = this.plugin.settings.eventBorderOpacity ?? 1;
                const borderColor = hexToRgba(textColor, bOpacity);
                item.setCssProps({ '--event-border-color': borderColor });
                item.classList.add('dayble-event-colored');
            }
        }
        
        // Use background-primary-alt for focus scroll modes if no color is set
        if (!bgColor && isDayMode) {
            item.setCssProps({ '--event-bg-color': 'var(--dayble-focus-event-default-bg)' });
        }
        
        // Apply border width settings
        item.setCssProps({
            '--event-border-width': `${this.plugin.settings.eventBorderWidth ?? 2}px`,
            '--event-border-radius': `${resolvedBorderRadius}px`,
            '--event-vertical-padding': `${this.plugin.settings.eventVerticalPadding ?? 8}px`,
            '--event-horizontal-padding': `${this.plugin.settings.eventHorizontalPadding ?? 12}px`
        });
        if (isAgenda || isDayView || isWeekView || isList) {
            item.setCssProps({
                '--dayble-event-corner-shape': resolvedShape,
                '--dayble-event-icon-gap': `${resolvedIconGap}px`,
                '--dayble-event-icon-size': `${resolvedIconSize}px`
            });
        }
        
        // Apply effect and animation from state or category
        const state = ev.stateId ? (this.plugin.settings.eventStates || []).find(s => s.id === ev.stateId) : null;
        const effect = state ? state.effect : (category ? category.effect : null);
        const anim = state ? state.animation : (category ? category.animation : null);
        const anim2 = state ? state.animation2 : (category ? category.animation2 : null);

        if (effect && effect !== '') item.addClass(`dayble-effect-${effect}`);
        const onlyToday = this.plugin.settings.onlyAnimateToday ?? false;
        const isTodayEvent = this.isEventToday(ev);
        if (anim && anim !== '' && (!onlyToday || isTodayEvent)) {
            item.addClass(`dayble-anim-${anim}`);
        }
        if (anim2 && anim2 !== '' && (!onlyToday || isTodayEvent)) {
            item.addClass(`dayble-anim-${anim2}`);
        }
        
        if (!isLong && !isDayMode && !isList) {
            item.addClass('dayble-month-week-event');
            // @ts-ignore
            if (ev.startTime && ev.endTime) {
                // @ts-ignore
                const start = timeToMinutes(ev.startTime);
                // @ts-ignore
                const end = timeToMinutes(ev.endTime);
                if (end - start <= 30) {
                    item.addClass('dayble-event-compact');
                }
            }
        }

        if (isDayMode && ev.time) {
            const parts = ev.time.split('-');
            if (parts.length === 2) {
                const start = timeToMinutes(parts[0]);
                const end = timeToMinutes(parts[1]);
                let diff = end - start;
                if (diff < 0) diff += 24 * 60; // crosses midnight
                if (diff === 15) item.addClass('min15');
                else if (diff === 30) item.addClass('min30');
                else if (diff === 45) item.addClass('min45');
            }
        }
        
        const inner = item.createDiv({ cls: 'dayble-event-inner' });

        const titleContainer = inner.createDiv({ cls: 'dayble-event-title-container' });
        const title = titleContainer.createDiv({ cls: 'dayble-event-title' });
        renderMarkdown(ev.title || '', title, this.plugin.app);
        const descText = this.getEventDescriptionText(ev);
        if (descText) {
            const desc = inner.createDiv({ cls: 'dayble-event-desc' });
            // Description inherits text color
            if (bgColor && textColor) {
                desc.setCssProps({ 'color': textColor });
            }
            renderMarkdown(descText, desc, this.plugin.app);
        }

        const iconToUse = (state && state.icon) || triggerIcon || ev.icon || (category?.icon || '');
        
        // Apply trigger color if found and user hasn't set a manual color/colorName
        if (triggerColorName && !ev.colorName && !ev.color) {
            const allSwatches = [...(this.plugin.settings.swatches || []), ...(this.plugin.settings.userCustomSwatches || [])];
            const swatch = allSwatches.find(s => (s.name || '').toLowerCase() === triggerColorName.toLowerCase());
            if (swatch) {
                const opacity = this.plugin.settings.eventBgOpacity ?? 1;
                const bOpacity = this.plugin.settings.eventBorderOpacity ?? 1;
                const textColorToUse = swatch.textColor || chooseTextColor(swatch.color);
                item.setCssProps({
                    '--event-bg-color': hexToRgba(swatch.color, opacity),
                    '--event-text-color': textColorToUse,
                    '--event-border-color': hexToRgba(textColorToUse, bOpacity)
                });
                item.classList.add('dayble-event-colored');
            }
        }

        const hiddenIconPlacement = resolvedIconPlacement === 'none' || resolvedIconPlacement === 'hidden';
        const forceAllDayLeft = isAllDaySection && !isAgenda && !isDayView && !isWeekView && !isList;

        const hasDescription = this.getEventDescriptionText(ev).trim().length > 0;
        const hasIcon = !hiddenIconPlacement && iconToUse;

        if (isLong && hasDescription && hasIcon) {
            item.addClass('dayble-long-event-complex');
        }

        // Hoisted so the center-left balancing below can see which side the icon is on
        let iconPlace: string | null = null;

        if (iconToUse && !hiddenIconPlacement) {
            const place = forceAllDayLeft ? 'left' : resolvedIconPlacement;
            iconPlace = place;
            


            item.addClass(`dayble-icon-placement-${place}`);
            const isSideIcon = place.startsWith('left') || place.startsWith('right');
            const iconEl = isSideIcon
                ? item.createDiv({ cls: 'dayble-event-icon' })
                : inner.createDiv({ cls: 'dayble-event-icon' });

            setIcon(iconEl, iconToUse);

            if (place.startsWith('left')) {
                item.insertBefore(iconEl, inner);
            } else if (place.startsWith('right')) {
                item.appendChild(iconEl);
            } else if (place === 'top' || place === 'top-left' || place === 'top-right') {
                iconEl.addClass('dayble-icon-top');
                if (place === 'top-left') iconEl.addClass('dayble-icon-top-left');
                else if (place === 'top-right') iconEl.addClass('dayble-icon-top-right');
                else iconEl.addClass('dayble-icon-top-center');
                inner.insertBefore(iconEl, titleContainer);
            } else if (place === 'bottom' || place === 'bottom-left' || place === 'bottom-right') {
                iconEl.addClass('dayble-icon-bottom');
                if (place === 'bottom-left') iconEl.addClass('dayble-icon-bottom-left');
                else if (place === 'bottom-right') iconEl.addClass('dayble-icon-bottom-right');
                else iconEl.addClass('dayble-icon-bottom-center');
                inner.appendChild(iconEl);
            }

            this.applyIconPlacement(item, inner, iconEl, place, isDayMode, resolvedIconGap);
        }

        // Center-left: a line that fits shrinks to its content, so the auto margins
        // below centre it; a line that no longer fits is capped by max-width and reads
        // as left-aligned. Pinned from JS with inline !important, because the
        // stylesheet pins these to `width: 100%`, which is exactly what left centred
        // mode with no free space to distribute.
        //
        // A side icon eats into the row, so without help the centring region would sit
        // half an icon off the card's centre. `--dayble-cl-reserve` mirrors the icon's
        // footprint onto the opposite side, making that region symmetric again; the
        // lines then reach back across the reserve so long text keeps every pixel it
        // has today. The footprint is derived from the known icon size and gap up
        // front so the first paint is already in the final position.
        const reserveVar = 'var(--dayble-cl-reserve, 0px)';
        const sideIcon = iconPlace !== null && (iconPlace.startsWith('left') || iconPlace.startsWith('right'));

        if (sideIcon && (titleAlign === 'center-left' || descAlign === 'center-left')) {
            const leftIcon = (iconPlace ?? '').startsWith('left');
            let iconWidth = resolvedIconSize;
            if (item.hasClass('dayble-event-compact')) iconWidth *= 0.875;
            if (isDayMode) {
                if (item.hasClass('min5') || item.hasClass('min10')) iconWidth *= 0.75;
                else if (item.hasClass('min15')) iconWidth *= 0.875;
            }
            item.style.setProperty('--dayble-cl-reserve', `${Math.ceil(iconWidth + resolvedIconGap)}px`, 'important');
            // border-box so the reserve is carved out of inner's 100% width instead of
            // being added on top of it and pushing the row past the card's edge
            inner.style.setProperty('box-sizing', 'border-box', 'important');
            inner.style.setProperty(leftIcon ? 'padding-right' : 'padding-left', reserveVar, 'important');
            // Over-wide lines must spill towards the card's edge, never under the icon
            inner.style.setProperty('align-items', leftIcon ? 'flex-start' : 'flex-end', 'important');
        }

        if (titleAlign === 'center-left') {
            titleContainer.style.setProperty('width', 'max-content', 'important');
            titleContainer.style.setProperty('max-width', `calc(100% + ${reserveVar})`, 'important');
            titleContainer.style.setProperty('margin-inline', 'auto', 'important');
            title.style.setProperty('width', '100%', 'important');
        }
        if (descAlign === 'center-left') {
            const descCenterLeft = inner.querySelector<HTMLElement>('.dayble-event-desc');
            if (descCenterLeft) {
                descCenterLeft.style.setProperty('width', 'max-content', 'important');
                descCenterLeft.style.setProperty('max-width', `calc(100% + ${reserveVar})`, 'important');
                descCenterLeft.style.setProperty('margin-inline', 'auto', 'important');
            }
        }

        // Completed behavior
        if (ev.completed) {
            item.addClass('dayble-event-completed');
            const behavior = this.plugin.settings.completeBehavior ?? 'none';
            if (behavior === 'strikethrough') item.addClass('dayble-strikethrough');
            else if (behavior === 'hide' && !this.plugin.showCompletedEvents) item.addClass('dayble-event-hidden');
            else if (behavior === 'color' && this.plugin.settings.completeColor) {
                const swatches = [
                    ...(this.plugin.settings.swatches || []),
                    ...(this.plugin.settings.userCustomSwatches || []).map((s, idx) => ({ ...s, name: s.name || `custom-${idx}` }))
                ];
                const s = swatches.find(sw => sw.name === this.plugin.settings.completeColor);
                if (s) {
                    const bgColor = s.color;
                    const textColor = s.textColor || chooseTextColor(bgColor);
                    const bOpacity = this.plugin.settings.eventBorderOpacity ?? 1;
                    const borderColor = hexToRgba(bgColor, bOpacity);
                    item.setCssProps({
                        '--event-bg-color': bgColor,
                        '--event-text-color': textColor,
                        '--event-border-color': borderColor
                    });
                    item.classList.add('dayble-event-colored');
                    // Update desc text color if present
                    const desc = item.querySelector<HTMLElement>('.dayble-event-desc');
                    if (desc) desc.setCssProps({ 'color': textColor });
                }
            }
        }
        item.addEventListener('click', (evt) => {
            const a = (evt.target as HTMLElement).closest('a');
            if (!a) return;
            const wiki = a.getAttribute('data-href');
            if (wiki) {
                evt.preventDefault();
                evt.stopPropagation();
                const file = resolveNoteFile(this.plugin.app, wiki);
                if (file) {
                    const leaf = this.plugin.app.workspace.getLeaf(true);
                    void (leaf).openFile(file);
                }
            }
        }, { capture: true });
        item.ondragstart = e => {
            if (isList) {
                e.preventDefault();
                return;
            }
            this.isSelecting = false;
            this.isDragging = true;
            this.clearSelection();
            // Snapshot heights before the drop so row growth/shrink can animate.
            try {
                this._dragBeforeHeights = this.captureDayHeights();
                this._dragElHeight = item.offsetHeight;
            } catch { /* ignore */ }
            e.dataTransfer?.setData('text/plain', ev.id);
            (e.dataTransfer)?.setData('dayble-source','calendar');
            try {
                const dragImg = item.cloneNode(true) as HTMLElement;
                dragImg.addClass('dayble-drag-ghost');
                // Ensure ghost is "visible" for browser capture but off-screen or behind
                dragImg.setCssProps({
                    'position': 'fixed',
                    'top': '0',
                    'left': '0',
                    'z-index': '-10000'
                });
                const rect = item.getBoundingClientRect();
                dragImg.setCssProps({
                    'width': `${rect.width}px`,
                    'height': `${rect.height}px`,
                    'border-radius': getComputedStyle(item).borderRadius
                });
                document.body.appendChild(dragImg);
                e.dataTransfer?.setDragImage(dragImg, Math.min(8, rect.width / 4), Math.min(8, rect.height / 4));
                (item as HTMLElement & { __dragImg?: HTMLElement }).__dragImg = dragImg;
            } catch { /* intentional */ }
            item.addClass('dayble-dragging');
        };
        item.ondragend = () => {
            if (isList) return;
            item.removeClass('dayble-dragging');
            const di = (item as HTMLElement & { __dragImg?: HTMLElement }).__dragImg;
            if (di && di.parentElement) di.remove();
            (item as HTMLElement & { __dragImg?: HTMLElement }).__dragImg = undefined;
            this.isDragging = false;
            this.clearDropIndicators();
        };

        // Touch drag support for mobile (month/week view)
        if (!isList && !this.plugin.settings.disableTouchSupport) {
            let touchDragTimer: ReturnType<typeof setTimeout> | null = null;
            let touchDragging = false;
            let touchGhost: HTMLElement | null = null;
            let touchStartX = 0;
            let touchStartY = 0;
            let touchOffsetX = 0;
            let touchOffsetY = 0;
            const clearTouchDragTimer = () => {
                if (touchDragTimer !== null) {
                    clearTimeout(touchDragTimer);
                    touchDragTimer = null;
                }
            };
            const cleanupTouchDrag = () => {
                clearTouchDragTimer();
                touchDragging = false;
                if (touchGhost) { touchGhost.remove(); touchGhost = null; }
                item.removeClass('dayble-dragging');
                this.isDragging = false;
                this.gridEl.querySelectorAll('.dayble-drag-over').forEach(el => el.removeClass('dayble-drag-over'));
                this.clearDropIndicators();
            };

            item.addEventListener('touchstart', (e: TouchEvent) => {
                const t = e.touches[0];
                if (!t) return;
                clearTouchDragTimer();
                touchDragging = false;
                touchStartX = t.clientX;
                touchStartY = t.clientY;
                const rect = item.getBoundingClientRect();
                touchOffsetX = t.clientX - rect.left;
                touchOffsetY = t.clientY - rect.top;
                touchDragTimer = setTimeout(() => {
                    touchDragTimer = null;
                    touchDragging = true;
                    this.isSelecting = false;
                    this.isDragging = true;
                    this.clearSelection();
                    try {
                        this._dragBeforeHeights = this.captureDayHeights();
                        this._dragElHeight = item.offsetHeight;
                    } catch { /* ignore */ }
                    if (navigator.vibrate) navigator.vibrate(50);
                    item.addClass('dayble-dragging');
                    const doc = item.ownerDocument;
                    const currentRect = item.getBoundingClientRect();
                    touchGhost = doc.body.createDiv({ cls: 'dayble-drag-ghost' });
                    const clone = item.cloneNode(true) as HTMLElement;
                    clone.setCssProps({ 'width': `${currentRect.width}px`, 'height': `${currentRect.height}px` });
                    touchGhost.appendChild(clone);
                    touchGhost.setCssProps({
                        'position': 'fixed', 'z-index': '9999', 'pointer-events': 'none',
                        'opacity': '0.8', 'left': `${currentRect.left}px`, 'top': `${currentRect.top}px`,
                        'width': `${currentRect.width}px`, 'height': `${currentRect.height}px`
                    });
                }, 400);
            }, { passive: true });

            item.addEventListener('touchmove', (e: TouchEvent) => {
                const t = e.touches[0];
                if (!t) return;
                if (!touchDragging || !touchGhost) {
                    if (touchDragTimer !== null && Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 10) {
                        clearTouchDragTimer();
                    }
                    return;
                }
                e.preventDefault();
                touchGhost.setCssProps({ 'left': `${t.clientX - touchOffsetX}px`, 'top': `${t.clientY - touchOffsetY}px` });
                touchGhost.setCssProps({ 'pointer-events': 'none' });
                const target = item.ownerDocument.elementFromPoint(t.clientX, t.clientY);
                this.gridEl.querySelectorAll('.dayble-drag-over').forEach(el => el.removeClass('dayble-drag-over'));
                const cell = target?.closest('[data-date]');
                if (cell) {
                    (cell as HTMLElement).addClass('dayble-drag-over');
                    this.showDropIndicator(cell as HTMLElement);
                } else {
                    this.clearDropIndicators();
                }
            }, { passive: false });

            item.addEventListener('touchend', (e: TouchEvent) => {
                clearTouchDragTimer();
                if (!touchDragging) return;
                e.preventDefault();
                touchDragging = false;
                item.removeClass('dayble-dragging');
                if (touchGhost) { touchGhost.remove(); touchGhost = null; }
                this.gridEl.querySelectorAll('.dayble-drag-over').forEach(el => el.removeClass('dayble-drag-over'));
                this.isDragging = false;
                this._suppressClicksUntil = Date.now() + 400;
                const t = e.changedTouches[0];
                if (!t) return;
                const target = item.ownerDocument.elementFromPoint(t.clientX, t.clientY);
                const cell = target?.closest('[data-date]');
                if (!cell) return;
                const newDate = (cell as HTMLElement).dataset.date;
                if (!newDate) return;

                void (async () => {
                    const before = this._dragBeforeHeights ?? this.captureDayHeights();
                    try {
                        const idx = this.events.findIndex(event => event.id === ev.id || event.id === baseIdOf(ev.id));
                        if (idx === -1) { this.clearDropIndicators(); return; }
                        const original = this.events[idx];
                        const updated = JSON.parse(JSON.stringify(original));
                        if (original.startDate && original.endDate && original.startDate !== original.endDate) {
                            const diffDays = diffDaysBetween(original.endDate, original.startDate);
                            updated.startDate = newDate;
                            updated.endDate = addDaysToDateString(newDate, diffDays) ?? newDate;
                            updated.date = newDate;
                        } else {
                            updated.date = newDate;
                            updated.startDate = newDate;
                            updated.endDate = newDate;
                        }
                        this.reanchorRecurrence(updated, original.startDate || original.date, ev.id);
                        this.events[idx] = updated;
                        await this.smoothRerenderAfterDrop(before);
                        void this.saveAllEntries().catch(() => new Notice('Failed to save event changes'));
                    } catch { /* intentional */ }
                })();
            }, { passive: false });

            item.addEventListener('touchcancel', () => { cleanupTouchDrag(); }, { passive: true });
        }
        item.onclick = async (e) => {
            e.stopPropagation();
            if (Date.now() < this._suppressClicksUntil) return;
            await this.openEventModal(ev.id);
        };
        item.oncontextmenu = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const menu = new Menu();
            const base = this.baseEventOf(ev);

            // Section 1: Copy & Pin
            if (this.plugin.settings.showCopyTextOption) {
                menu.addItem(i => i.setTitle('Copy text').setIcon('clipboard').onClick(async () => {
                    const text = `${ev.title || ''}${ev.description ? '\n' + ev.description : ''}`;
                    await navigator.clipboard.writeText(text);
                    new Notice('Event text copied');
                }));
            }

            if (this.plugin.settings.onlyShowPinnedEventsMonth || this.plugin.settings.onlyShowPinnedEventsWeek || this.plugin.settings.onlyShowPinnedEventsAgenda) {
                menu.addItem(i => i.setTitle(base.pinned ? 'Unpin event' : 'Pin event').setIcon('pin').onClick(async () => {
                    base.pinned = !base.pinned;
                    await this.saveAllEntries();
                    await this.render();
                }));
            }

            // Section 2: Duplicate
            menu.addItem(i => i.setTitle('Duplicate').setIcon('copy').onClick(async () => {
                const newEv: DaybleEvent = { ...base, id: randomId() };
                this.events.push(newEv);
                await this.saveAllEntries();
                await this.render();
            }));

            menu.addSeparator();

            // Section 3: States & Completion
            const eventStates = this.plugin.settings.eventStates || [];
            if (eventStates.length > 0) {
                // Individual states
                eventStates.forEach(state => {
                    menu.addItem(i => i.setTitle(`Set as ${state.name}`).setIcon(state.icon || 'dot').onClick(async () => {
                        if (state.colorName) base.colorName = state.colorName;
                        base.stateId = state.id;
                        base.effect = state.effect || '';
                        base.animation = state.animation || '';
                        base.animation2 = state.animation2 || '';
                        await this.saveAllEntries();
                        await this.render();
                    }));
                });

                // Remove state option (only if a state is currently applied)
                if (base.stateId) {
                    menu.addItem(i => i.setTitle('Remove state').setIcon('x').onClick(async () => {
                        base.stateId = undefined;
                        base.colorName = undefined; // Reset colorName to let it fall back to category or default
                        // Optional: Reset effects/animations if they were tied to the state
                        base.effect = '';
                        base.animation = '';
                        base.animation2 = '';
                        await this.saveAllEntries();
                        await this.render();
                    }));
                }
            }

            menu.addItem(i => i.setTitle(base.completed ? 'Mark incomplete' : 'Mark complete').setIcon('check').onClick(async () => {
                const wasCompleted = !!base.completed;
                base.completed = !base.completed;
                await this.saveAllEntries();
                await this.render();
                if (!wasCompleted && base.completed) { try { this.plugin.playSoundMarkComplete(); } catch { /* intentional */ } }
            }));

            menu.addSeparator();

            // Section 4: Delete
            menu.addItem(i => i.setTitle('Delete').setIcon('trash').onClick(async () => {
                await this.requestDelete(ev, ev.date || ev.startDate || undefined);
            }));
            
            menu.showAtMouseEvent(e);
        };
        return item;
    }

    private isEventToday(ev: DaybleEvent): boolean {
        const t = new Date();
        const yyyy = t.getFullYear();
        const mm = String(t.getMonth() + 1).padStart(2, '0');
        const dd = String(t.getDate()).padStart(2, '0');
        const todayStr = `${yyyy}-${mm}-${dd}`;
        if (ev.date) return ev.date === todayStr;
        if (ev.startDate && ev.endDate) {
            if (ev.time) {
                const parts = String(ev.time).split('-');
                const endStr = parts[1] || '';
                if (endStr === '00:00') {
                    // If it ends exactly at 00:00, the event does not occur on the end date
                    if (todayStr === ev.endDate) return false;
                }
            }
            return ev.startDate <= todayStr && ev.endDate >= todayStr;
        }
        if (ev.startDate && !ev.endDate) {
            return ev.startDate === todayStr;
        }
        return false;
    }

    renderHolder() {
        const list = this.holderEl?.querySelector('.dayble-holder-list');
        if (!list) return;
        list.empty();
        this.holderEvents.forEach(ev => {
            const item = this.createEventItem(ev, false, false, false);
            item.dataset.source = 'holder';
            item.ondragstart = e => {
                this.isDragging = true;
                this.isSelecting = false;
                this.clearSelection();
                try {
                    this._dragBeforeHeights = this.captureDayHeights();
                    this._dragElHeight = item.offsetHeight;
                } catch { /* ignore */ }
                e.dataTransfer?.setData('text/plain', ev.id);
                (e.dataTransfer)?.setData('dayble-source','holder');
                try {
                    const dragImg = item.cloneNode(true) as HTMLElement;
                    dragImg.addClass('dayble-drag-ghost');
                    // Ensure ghost is "visible" for browser capture but off-screen or behind
                    dragImg.setCssProps({
                        'position': 'fixed',
                        'top': '0',
                        'left': '0',
                        'z-index': '-10000'
                    });
                    const rect = item.getBoundingClientRect();
                    dragImg.setCssProps({
                        'width': `${rect.width}px`,
                        'height': `${rect.height}px`,
                        'border-radius': getComputedStyle(item).borderRadius
                    });
                    document.body.appendChild(dragImg);
                    e.dataTransfer?.setDragImage(dragImg, Math.min(8, rect.width / 4), Math.min(8, rect.height / 4));
                    (item as HTMLElement & { __dragImg?: HTMLElement }).__dragImg = dragImg;
                } catch { /* intentional */ }
                item.addClass('dayble-dragging');
            };
            item.ondragend = () => {
                item.removeClass('dayble-dragging');
                const di = (item as HTMLElement & { __dragImg?: HTMLElement }).__dragImg;
                if (di && di.parentElement) di.remove();
                (item as HTMLElement & { __dragImg?: HTMLElement }).__dragImg = undefined;
                this.isDragging = false;
                this.clearDropIndicators();
            };
            list.appendChild(item);
        });
        // Enable reordering inside holder list with drop indicators
        (list as HTMLElement).ondragover = (e: DragEvent) => {
            e.preventDefault();
            const targetEvent = (e.target as HTMLElement).closest('.dayble-event');
            const eventCount = list.querySelectorAll('.dayble-event').length;
            if (targetEvent && targetEvent.parentElement === list && eventCount > 1) {
                const rect = targetEvent.getBoundingClientRect();
                const relativeY = e.clientY - rect.top;
                const eventHeight = rect.height;
                list.querySelectorAll('.dayble-drop-indicator').forEach(el => el.remove());
                const indicator = document.createElement('div');
                indicator.className = 'dayble-drop-indicator';
                if (relativeY < eventHeight / 2) {
                    targetEvent.parentElement?.insertBefore(indicator, targetEvent);
                } else {
                    targetEvent.after(indicator);
                }
            }
        };
        (list as HTMLElement).ondragleave = (e: DragEvent) => {
            if (e.target === list) list.querySelectorAll('.dayble-drop-indicator').forEach(el => el.remove());
        };
        (list as HTMLElement).ondrop = async (e: DragEvent) => {
            e.preventDefault();
            list.querySelectorAll('.dayble-drop-indicator').forEach(el => el.remove());
            const id = e.dataTransfer?.getData('text/plain');
            const src = e.dataTransfer?.getData('dayble-source');
            if (!id || src !== 'holder') return;
            const draggedEl = document.querySelector(`[data-id="${id}"]`);
            if (!draggedEl) return;
            const draggedContainer = draggedEl.closest('.dayble-holder-list');
            if (draggedContainer !== list) return;
            const targetEvent = (e.target as HTMLElement).closest('.dayble-event');
            if (targetEvent === draggedEl) return;
            if (!targetEvent) { 
                list.appendChild(draggedEl); 
            } else {
                const rect = targetEvent.getBoundingClientRect();
                const relativeY = e.clientY - rect.top;
                const eventHeight = rect.height;
                if (relativeY < eventHeight / 2) { list.insertBefore(draggedEl, targetEvent); }
                else { targetEvent.after(draggedEl); }
            }
            // Persist new holder order
            const reordered: DaybleEvent[] = [];
            list.querySelectorAll('.dayble-event').forEach(el => {
                const eid = (el as HTMLElement).dataset.id;
                const found = this.holderEvents.find(ev => ev.id === eid);
                if (found) reordered.push(found);
            });
            this.holderEvents = reordered;
            await this.saveAllEntries();
        };
    }

    async openEventModal(id?: string, date?: string, endDate?: string, startTime?: string, endTime?: string, defaultPinned?: boolean, fromDayClick = false): Promise<void> {
        const folder = this.plugin.settings.entriesFolder?.trim();
        if (!folder) { new StorageFolderNotSetModal(this.app).open(); return; }
        try { await this.app.vault.adapter.stat(folder); }
        catch { new StorageFolderNotSetModal(this.app).open(); return; }
        
        let originalId = id;
        let occDate: string | undefined;
        if (id && id.includes('-')) {
            const parts = id.split('-');
            const lastPart = parts[parts.length - 1];
            if (/^\d{4}-\d{2}-\d{2}$/.test(lastPart)) {
                originalId = id.substring(0, id.lastIndexOf('-'));
                occDate = lastPart;
            }
        }
        
        const existing = originalId ? (this.events.find(e => e.id === originalId) ?? this.holderEvents.find(e => e.id === originalId)) : undefined;

        // Only day-cell clicks swap in quick add; commands and add buttons keep the full editor.
        // New events are pinned whenever a pinned-only filter is on, or they'd save but never render.
        const pinNewEvent = !!defaultPinned || this.plugin.newEventsDefaultPinned();
        const singleDay = !endDate || endDate === date;
        if (!existing && fromDayClick && this.plugin.settings.quickAddForNewEvents && singleDay) {
            new QuickAddEventModal(this.app, this.plugin, { date, startTime, endTime, pinned: pinNewEvent }).open();
            return;
        }

        const modal = new EventModal(this.app, this.plugin, existing, date, endDate, startTime, endTime, async result => {
            const isMulti = !!(result.startDate && result.endDate);
            const isSingle = !!result.date || (!!result.startDate && !result.endDate);
            if (existing) {
                const prevStart = existing.startDate || existing.date;
                const prevRecStart = existing.recurrence?.startDate;
                Object.assign(existing, result);
                // Move the repeat anchor along with the event's own date, unless the
                // user changed the repeat's start date inside the repeat modal
                if (existing.recurrence && existing.recurrence.startDate === prevRecStart) {
                    this.reanchorRecurrence(existing, prevStart);
                }
            } else {
                const ev: DaybleEvent = { id: randomId(), ...result } as DaybleEvent;
                if (isMulti || isSingle) {
                    this.events.push(ev);
                } else {
                    this.holderEvents.push(ev);
                }
            }
            try {
                await this.saveAllEntries();
            } catch { /* intentional */ }
            this.renderHolder();
            await this.render();
            if (this.currentTodayModal) {
                this.currentTodayModal.events = this.events;
                void this.currentTodayModal.onOpen();
            }
        }, async () => {
            if (existing) {
                const recActive = !!existing.recurrence && existing.recurrence.type !== 'none';
                const delOcc = recActive ? (occDate || date || existing.date || existing.startDate) : undefined;
                await this.requestDelete(existing, delOcc);
            }
        });
        modal.plugin = this.plugin;
        if (!existing && pinNewEvent) modal.isPinned = true;
        void modal.open();
    }

    /**
     * Opens the core Daily notes note for the given date in a new tab,
     * creating it (from the Daily notes template when configured) if needed.
     */
    async openDailyNote(dateStr: string): Promise<void> {
        const m = moment(dateStr, 'YYYY-MM-DD', true);
        if (!m.isValid()) {
            new Notice('Invalid date');
            return;
        }
        const { enabled, options } = this.getDailyNotesConfig();
        if (!enabled) {
            new Notice('Daily notes plugin is not enabled');
            return;
        }
        const format = options.format?.trim() || 'YYYY-MM-DD';
        const folder = (options.folder || '').trim();
        const templatePath = (options.template || '').trim();
        const filename = m.format(format);
        const path = normalizePath(folder ? `${folder}/${filename}.md` : `${filename}.md`);
        try {
            let file = this.app.vault.getFileByPath(path);
            if (!file) {
                if (folder) {
                    try {
                        await this.app.vault.createFolder(folder);
                    } catch { /* folder already exists */ }
                }
                let content = '';
                if (templatePath) {
                    const tpl = this.app.vault.getFileByPath(normalizePath(templatePath));
                    if (tpl instanceof TFile) {
                        try {
                            content = await this.app.vault.read(tpl);
                        } catch { /* ignore unreadable template */ }
                    }
                }
                if (content) content = this.applyDailyNoteTemplate(content, m, filename);
                file = await this.app.vault.create(path, content);
            }
            const leaf = this.app.workspace.getLeaf('tab');
            await leaf.openFile(file, { active: true });
        } catch {
            new Notice('Failed to open Daily Notes');
        }
    }

    /** Resolve the Daily Notes file for a date using the core plugin settings. */
    private getDailyNoteFileForDate(dateStr: string): TFile | null {
        const m = moment(dateStr, 'YYYY-MM-DD', true);
        if (!m.isValid()) return null;
        const { enabled, options } = this.getDailyNotesConfig();
        if (!enabled) return null;
        const format = options.format?.trim() || 'YYYY-MM-DD';
        const folder = (options.folder || '').trim();
        const filename = m.format(format);
        const rawPath = folder ? `${folder}/${filename}` : filename;
        const path = `${normalizePath(rawPath).replace(/\.md$/i, '')}.md`;
        const file = this.app.vault.getFileByPath(path);
        return file instanceof TFile ? file : null;
    }

    private resolvePastDateImageFile(linkText: string, sourceNote: TFile): TFile | null {
        const target = linkText.trim();
        if (!target) return null;
        const dest = this.app.metadataCache?.getFirstLinkpathDest(target, sourceNote.path);
        if (dest instanceof TFile) return dest;
        const byPath = this.app.vault.getFileByPath(normalizePath(target));
        return byPath instanceof TFile ? byPath : null;
    }

    /**
     * Read an image from the configured frontmatter property of a Daily Notes file.
     * Mirrors Notebook Navigator's feature-image parsing: supports plain paths,
     * wiki links, markdown image syntax, arrays, URL-encoded paths and URLs.
     */
    private getPastDateDailyNoteImageSrc(dateStr: string): string | null {
        const property = (this.plugin.settings.pastDateImageProperty ?? '').trim();
        if (!property) return null;
        const note = this.getDailyNoteFileForDate(dateStr);
        if (!note) return null;
        const frontmatter = this.app.metadataCache?.getFileCache(note)?.frontmatter as Record<string, unknown> | undefined;
        if (!frontmatter) return null;
        const wantedKey = property.toLowerCase();
        const key = Object.keys(frontmatter).find(k => k.trim().toLowerCase() === wantedKey);
        if (!key) return null;
        const raw = frontmatter[key];
        const values: string[] = typeof raw === 'string'
            ? [raw]
            : Array.isArray(raw)
                ? raw.filter((v): v is string => typeof v === 'string')
                : [];
        for (const rawValue of values) {
            const value = rawValue.trim();
            if (!value) continue;
            const wiki = /!?\[\[(.*?)\]\]/.exec(value);
            const md = /!\[[^\]]*\]\(([^)\r\n]+)\)/.exec(value);
            let target = wiki
                ? wiki[1]
                : md
                    ? md[1].replace(/\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\))\s*$/, '').trim()
                    : value;
            target = target.split('|')[0].trim();
            if (!wiki && !md && /^".*"$|^'.*'$/.test(target)) target = target.slice(1, -1).trim();
            if (!target) continue;
            try {
                target = decodeURIComponent(target);
            } catch { /* keep the raw target */ }
            if (/^(https?:|data:|app:|file:)/i.test(target)) return target;
            const cleanTarget = target.split(/[?#]/, 1)[0].trim();
            const file = this.resolvePastDateImageFile(cleanTarget, note);
            if (file) return this.app.vault.getResourcePath(file);
        }
        return null;
    }

    private renderPastDateCellImage(container: HTMLElement, fullDate: string, cell?: HTMLElement): void {
        const manualPath = this.plugin.settings.pastDateImages?.[fullDate];
        let src = '';
        if (manualPath) {
            const file = this.app.vault.getFileByPath(manualPath);
            if (file) src = this.app.vault.getResourcePath(file);
        } else {
            src = this.getPastDateDailyNoteImageSrc(fullDate) ?? '';
        }
        if (src) {
            const placement = this.plugin.settings.pastDateImagePlacement ?? 'inline';
            const isOverlay = placement !== 'inline' && placement !== 'inline-top' && !!cell;
            let imgWrapper: HTMLElement;
            if (placement === 'inline-top' && cell) {
                imgWrapper = cell.createDiv({ cls: 'dayble-past-date-image dayble-past-date-image-above' });
                cell.prepend(imgWrapper);
            } else {
                imgWrapper = (isOverlay ? cell : container).createDiv({ cls: 'dayble-past-date-image' });
            }
            if (isOverlay) {
                imgWrapper.addClass('dayble-past-date-image-overlay', `dayble-past-date-image-pos-${placement}`);
            }
            if ((this.plugin.settings.pastDateImageFit ?? 'cover') === 'contain') {
                imgWrapper.addClass('dayble-past-date-image-contain');
            }
            const img = imgWrapper.createEl('img');
            img.src = src;
            imgWrapper.oncontextmenu = (e) => {
                e.preventDefault();
                e.stopPropagation();
                const menu = new Menu();
                menu.addItem((item) => {
                    item.setTitle('Change image').setIcon('image').onClick(() => {
                        const modal = new ImageSuggestModal(this.app, async (newFile) => {
                            if (!this.plugin.settings.pastDateImages) {
                                this.plugin.settings.pastDateImages = {};
                            }
                            this.plugin.settings.pastDateImages[fullDate] = newFile.path;
                            await this.plugin.saveSettings();
                            await this.render();
                        });
                        modal.open();
                    });
                });
                if (manualPath) {
                    menu.addItem((item) => {
                        item.setTitle('Remove image').setIcon('trash').onClick(async () => {
                            if (this.plugin.settings.pastDateImages) {
                                delete this.plugin.settings.pastDateImages[fullDate];
                                await this.plugin.saveSettings();
                                await this.render();
                            }
                        });
                    });
                }
                menu.showAtMouseEvent(e);
            };
        } else if (this.plugin.settings.pastDateShowAddButton ?? true) {
            const addBtn = container.createDiv({ cls: 'dayble-past-date-add-btn' });
            setIcon(addBtn, 'image');
            addBtn.setAttr('title', 'Add an image for this day');
            addBtn.onclick = (e) => {
                e.stopPropagation();
                const modal = new ImageSuggestModal(this.app, async (file) => {
                    if (!this.plugin.settings.pastDateImages) {
                        this.plugin.settings.pastDateImages = {};
                    }
                    this.plugin.settings.pastDateImages[fullDate] = file.path;
                    await this.plugin.saveSettings();
                    await this.render();
                });
                modal.open();
            };
        }
    }

    private getDailyNotesConfig(): { enabled: boolean; options: { format?: string; folder?: string; template?: string } } {
        const appWithPlugins = this.app as unknown as {
            internalPlugins?: {
                getPluginById?: (id: string) => unknown;
                plugins?: Record<string, unknown>;
            };
        };
        const ip = appWithPlugins.internalPlugins;
        if (!ip) return { enabled: false, options: {} };
        try {
            let host: unknown;
            if (typeof ip.getPluginById === 'function') {
                try { host = ip.getPluginById('daily-notes'); } catch { /* ignore */ }
            }
            if (!host && ip.plugins) host = ip.plugins['daily-notes'];
            if (typeof host !== 'object' || host === null) return { enabled: false, options: {} };
            const record = host as Record<string, unknown>;
            const enabled = record['enabled'] === true
                || (record['enabled'] === undefined && ('instance' in record || 'options' in record || typeof record['format'] === 'string'));
            if (!enabled) return { enabled: false, options: {} };
            return { enabled: true, options: this.extractDailyNotesOptions(record) };
        } catch { /* ignore */ }
        return { enabled: false, options: {} };
    }

    private extractDailyNotesOptions(source: unknown): { format?: string; folder?: string; template?: string } {
        if (typeof source !== 'object' || source === null) return {};
        const toRecord = (value: unknown): Record<string, unknown> | null =>
            typeof value === 'object' && value !== null ? value as Record<string, unknown> : null;
        const record = source as Record<string, unknown>;
        const instance = toRecord(record['instance']);
        const candidates: Record<string, unknown>[] = [
            toRecord(instance?.['options']),
            toRecord(record['options']),
            instance,
            record
        ].filter((v): v is Record<string, unknown> => v !== null);

        const out: { format?: string; folder?: string; template?: string } = {};
        for (const opts of candidates) {
            if (out.format === undefined && typeof opts['format'] === 'string') out.format = opts['format'];
            if (out.folder === undefined && typeof opts['folder'] === 'string') out.folder = opts['folder'];
            if (out.template === undefined && typeof opts['template'] === 'string') out.template = opts['template'];
            if (out.format !== undefined && out.folder !== undefined && out.template !== undefined) break;
        }
        return out;
    }

    private applyDailyNoteTemplate(content: string, date: moment.Moment, filename: string): string {
        return content
            .replace(/\{\{\s*date\s*(?::\s*([^}]+?))?\s*\}\}/g, (_match, fmt: string | undefined) => {
                try {
                    return fmt ? date.format(fmt.trim()) : filename;
                } catch {
                    return filename;
                }
            })
            .replace(/\{\{\s*title\s*\}\}/g, filename)
            .replace(/\{\{\s*time\s*(?::\s*([^}]+?))?\s*\}\}/g, (_match, fmt: string | undefined) => {
                try {
                    return moment().format((fmt || 'HH:mm').trim());
                } catch {
                    return moment().format('HH:mm');
                }
            });
    }

    attachDailyNoteOpener(dayNumberEl: HTMLElement, fullDate: string): void {
        if (!this.plugin.settings.openDailyNoteOnDateClick) return;
        dayNumberEl.addClass('dayble-day-number-clickable');
        setTooltip(dayNumberEl, 'Open Daily Notes');
        dayNumberEl.onmousedown = (e) => { e.stopPropagation(); };
        dayNumberEl.ontouchstart = (e) => { e.stopPropagation(); };
        dayNumberEl.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            void this.openDailyNote(fullDate);
        };
    }

    openTodayModal(date: string) {
        const modal = new TodayModal(this.app, date, this.events, this);
        this.currentTodayModal = modal;
        modal.onClose = () => { this.currentTodayModal = undefined; };
        void modal.open();
    }
}


