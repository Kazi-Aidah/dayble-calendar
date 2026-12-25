import { App, Modal, Notice, moment, setIcon, setTooltip } from 'obsidian';
import type DaybleCalendarPlugin from './plugin';
import type { DaybleEvent, EventCategory, EventRecurrence, RecurrenceEditScope } from './types';
import { DEFAULT_SETTINGS } from './types';
import { resolveNoteFile } from './utils';
import EventRepeatModal from './EventRepeatModal';
import { describeRecurrence, normalizeRecurrence } from './recurrence';
import EventPaletteModal from './modals/EventPaletteModal';

export default class EventModal extends Modal {
    plugin: DaybleCalendarPlugin;
    ev?: DaybleEvent;
    date?: string;
    endDate?: string;
    defaultStartTime?: string;
    defaultEndTime?: string;
    onSubmit: (ev: Partial<DaybleEvent>, scope?: RecurrenceEditScope) => Promise<void>;
    onDelete: () => Promise<void>;
    icon?: string;
    selectedColor?: string;
    selectedTextColor?: string;
    selectedColorName?: string;
    selectedCategoryId?: string;
    isPinned: boolean = false;
    selectedLayout?: string;
    recurrence: EventRecurrence = { type: 'none' };
    occurrenceDate?: string;
    editScope: RecurrenceEditScope = 'occurrence';
    _suggestionKeydownHandler?: (e: KeyboardEvent) => void;

    constructor(
        app: App,
        plugin: DaybleCalendarPlugin,
        ev: DaybleEvent | undefined,
        date: string | undefined,
        endDate: string | undefined,
        defaultStartTime: string | undefined,
        defaultEndTime: string | undefined,
        onSubmit: (ev: Partial<DaybleEvent>, scope?: RecurrenceEditScope) => Promise<void>,
        onDelete: () => Promise<void>,
        occurrenceDate?: string
    ) {
        super(app);
        this.plugin = plugin;
        this.ev = ev;
        this.date = date;
        this.endDate = endDate;
        this.defaultStartTime = defaultStartTime;
        this.defaultEndTime = defaultEndTime;
        this.onSubmit = onSubmit;
        this.onDelete = onDelete;
        this.icon = ev?.icon;
        this.selectedColor = ev?.color;
        this.selectedTextColor = ev?.textColor;
        this.selectedColorName = ev?.colorName;
        this.selectedCategoryId = ev?.categoryId;
        this.isPinned = ev?.pinned ?? false;
        this.selectedLayout = ev?.settings?.layout;
        this.occurrenceDate = occurrenceDate;
        const baseRecurrence = ev?.recurrence ? JSON.parse(JSON.stringify(ev.recurrence)) as EventRecurrence : { type: 'none' as const };
        this.recurrence = baseRecurrence.type === 'none'
            ? baseRecurrence
            : normalizeRecurrence(baseRecurrence, baseRecurrence.startDate || ev?.startDate || ev?.date);
    }

    getRecurrenceText(rec: EventRecurrence): string {
        return describeRecurrence(rec);
    }

    createCustomTimeInput(parent: HTMLElement, initialValue: string, format: '12h' | '24h', onChange?: () => void) {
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
                if (onChange) onChange();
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
                if (onChange) onChange();
            };
            ampmInput.onkeydown = (e) => {
                if (!ampmInput) return;
                if (e.key === 'ArrowLeft') { e.preventDefault(); mInput.focus(); }
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === ' ') {
                    e.preventDefault();
                    ampmInput.value = ampmInput.value === 'AM' ? 'PM' : 'AM';
                    ampmInput?.select();
                    if (onChange) onChange();
                }
                if (e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    ampmInput.value = 'AM';
                    ampmInput?.select();
                    if (onChange) onChange();
                }
                if (e.key.toLowerCase() === 'p') {
                    e.preventDefault();
                    ampmInput.value = 'PM';
                    ampmInput?.select();
                    if (onChange) onChange();
                }
            };
        }

        setValue(initialValue);

        return { getValue, setValue };
    }

    onOpen() {
        const c = this.contentEl;
        c.empty();
        const heading = c.createEl('h3', { cls: 'dayble-modal-title' });
        c.addClass('db-modal');
        heading.addClass('db-modal-title');
        heading.textContent = this.ev ? 'Edit event' : 'Add new event';

        // Row 1: palette (icon + colors + category) · title · pin
        const row1 = c.createDiv({ cls: 'dayble-modal-row' });
        row1.addClass('db-modal-row');
        const paletteBtn = row1.createEl('button', { cls: 'dayble-btn dayble-palette-btn' });
        paletteBtn.addClass('db-btn');
        setIcon(paletteBtn, this.icon || 'palette');
        setTooltip(paletteBtn, 'Event appearance');
        paletteBtn.onclick = () => {
            new EventPaletteModal(this.app, this.plugin, {
                icon: this.icon,
                selectedColor: this.selectedColor,
                selectedTextColor: this.selectedTextColor,
                selectedColorName: this.selectedColorName,
                categoryId: this.selectedCategoryId
            }, (result) => {
                this.icon = result.icon;
                this.selectedColor = result.selectedColor;
                this.selectedTextColor = result.selectedTextColor;
                this.selectedColorName = result.selectedColorName;
                this.selectedCategoryId = result.categoryId;
                applyPaletteBtnStyle();
            }).open();
        };

        // Reflect the event's color / icon / effect on the row-1 palette button
        const paletteEffectClasses: string[] = [];
        const applyPaletteBtnStyle = () => {
            const cat = this.selectedCategoryId
                ? this.plugin.settings.eventCategories?.find((c: EventCategory) => c.id === this.selectedCategoryId)
                : undefined;

            // Resolve effective icon: direct > category > default
            setIcon(paletteBtn, this.icon || cat?.icon || 'palette');

            // Resolve effective colors: direct > swatch (via colorName) > category
            let bgColor = this.selectedColor;
            let textColor = this.selectedTextColor;

            if (!bgColor && this.selectedColorName) {
                const allSwatches = [
                    ...(this.plugin.settings.swatches || []),
                    ...(this.plugin.settings.userCustomSwatches || [])
                ];
                const swatch = allSwatches.find(
                    (s: { name: string; color: string; textColor?: string }) =>
                        (s.name || '').toLowerCase() === this.selectedColorName.toLowerCase()
                );
                if (swatch) {
                    bgColor = swatch.color;
                    if (!textColor) textColor = swatch.textColor;
                }
            }
            if (!bgColor && cat?.bgColor) bgColor = cat.bgColor;
            if (!textColor && cat?.textColor) textColor = cat.textColor;

            if (bgColor) paletteBtn.setCssProps({ 'background-color': bgColor });
            else paletteBtn.setCssProps({ 'background-color': '' });
            if (textColor) paletteBtn.setCssProps({ 'color': textColor });
            else paletteBtn.setCssProps({ 'color': '' });

            paletteEffectClasses.forEach(cls => paletteBtn.removeClass(cls));
            paletteEffectClasses.length = 0;
            if (cat?.effect) { paletteBtn.addClass(`dayble-effect-${cat.effect}`); paletteEffectClasses.push(`dayble-effect-${cat.effect}`); }
            if (cat?.animation) { paletteBtn.addClass(`dayble-anim-${cat.animation}`); paletteEffectClasses.push(`dayble-anim-${cat.animation}`); }
            if (cat?.animation2) { paletteBtn.addClass(`dayble-anim-${cat.animation2}`); paletteEffectClasses.push(`dayble-anim-${cat.animation2}`); }
        };
        applyPaletteBtnStyle();
        const titleInput = row1.createEl('input', { type: 'text', cls: 'dayble-input', attr: { placeholder: 'Event title', autofocus: 'true' } });
        titleInput.addClass('db-input');
        titleInput.value = this.ev?.title ?? '';

        const pinBtn = row1.createEl('button', { cls: 'dayble-btn' });
        pinBtn.addClass('db-btn');
        setIcon(pinBtn, 'pin');
        setTooltip(pinBtn, this.isPinned ? 'Unpin event' : 'Pin event');

        const updatePinStyle = () => {
            if (this.isPinned) {
                pinBtn.addClass('mod-cta');
                pinBtn.removeClass('button');
            } else {
                pinBtn.removeClass('mod-cta');
                pinBtn.addClass('button');
            }
        };
        updatePinStyle();

        pinBtn.onclick = (e) => {
            e.preventDefault();
            this.isPinned = !this.isPinned;
            updatePinStyle();
            setTooltip(pinBtn, this.isPinned ? 'Unpin event' : 'Pin event');
        };

        const focusTitle = () => { try { titleInput.focus({ preventScroll: true }); } catch { /* intentional */ } };
        focusTitle();
        requestAnimationFrame(focusTitle);
        setTimeout(focusTitle, 0);

        // [[link]] suggestions shared for title and description
        let suggestionContainer: HTMLElement | null = null;
        let suggestionSelectedIndex = 0;
        let suggestionTarget: HTMLInputElement | HTMLTextAreaElement | null = null;
        const closeSuggestions = () => { if (suggestionContainer) { suggestionContainer.remove(); suggestionContainer = null; } suggestionSelectedIndex = 0; suggestionTarget = null; };
        const showSuggestionsFor = (target: HTMLInputElement | HTMLTextAreaElement) => {
            if (suggestionContainer) suggestionContainer.remove();
            const val = target.value || '';
            const match = val.match(/\[\[([^[\]]*?)$/);
            if (!match) return;
            const query = match[1].toLowerCase();
            const files = this.app.vault.getFiles()
                .filter((f) => f.name && f.name.toLowerCase().includes(query) && !f.name.startsWith('.'))
                .slice(0, 10);
            if (files.length === 0) return;
            suggestionTarget = target;
            suggestionSelectedIndex = 0;
            suggestionContainer = document.createElement('div');
            suggestionContainer.className = 'dayble-link-suggestions dayble-suggestion-container';
            files.forEach((file, i) => {
                const item = document.createElement('div');
                item.textContent = file.name;
                item.classList.add('dayble-suggestion-item');
                if (i === 0) { item.classList.add('is-selected'); }

                item.onmouseenter = () => {
                    suggestionSelectedIndex = i;
                    const allItems = Array.from(suggestionContainer?.children || []) as HTMLElement[];
                    allItems.forEach(el => el.classList.remove('is-selected'));
                    item.classList.add('is-selected');
                };

                item.onclick = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const text = target.value;
                    const beforeMatch = text.substring(0, text.lastIndexOf('[['));
                    target.value = beforeMatch + '[[' + file.name + ']]';
                    closeSuggestions();
                };
                suggestionContainer.appendChild(item);
            });
            document.body.appendChild(suggestionContainer);
            const rect = target.getBoundingClientRect();
            suggestionContainer.setCssProps({
                'left': Math.round(rect.left) + 'px',
                'top': Math.round(rect.top + rect.height) + 'px'
            });
        };
        const moveSuggestionSelection = (dir: 1 | -1) => {
            if (!suggestionContainer) return;
            const items = Array.from(suggestionContainer.children) as HTMLElement[];
            items.forEach(i => { i.classList.remove('is-selected'); });
            suggestionSelectedIndex = Math.max(0, Math.min(items.length - 1, suggestionSelectedIndex + dir));
            const sel = items[suggestionSelectedIndex];
            if (sel) { sel.classList.add('is-selected'); }
        };
        const chooseCurrentSuggestion = () => {
            if (!suggestionContainer || !suggestionTarget) return;
            const items = Array.from(suggestionContainer.children) as HTMLElement[];
            const sel = items[suggestionSelectedIndex];
            if (!sel) return;
            const name = sel.textContent || '';
            const text = suggestionTarget.value;
            const beforeMatch = text.substring(0, text.lastIndexOf('[['));
            suggestionTarget.value = beforeMatch + '[[' + name + ']]';
            closeSuggestions();
        };
        this._suggestionKeydownHandler = (e: KeyboardEvent) => {
            if (!suggestionContainer) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); moveSuggestionSelection(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); moveSuggestionSelection(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); chooseCurrentSuggestion(); }
            else if (e.key === 'Escape') { e.preventDefault(); closeSuggestions(); }
        };
        document.addEventListener('keydown', this._suggestionKeydownHandler as EventListener, { capture: true });
        titleInput.oninput = () => { showSuggestionsFor(titleInput); applyAutoCategoryFromText(); };

        // Row 2: description
        const descInput = c.createEl('textarea', { cls: 'dayble-textarea', attr: { placeholder: 'Description' } });
        descInput.addClass('db-textarea');
        descInput.value = this.ev?.description ?? '';
        descInput.oninput = () => { showSuggestionsFor(descInput); applyAutoCategoryFromText(); };

        // Auto-apply category styling from triggers as the title/description is typed
        const applyAutoCategoryFromText = () => {
            const text = `${titleInput.value} ${descInput.value}`.trim();
            if (!text || !this.plugin.settings.triggers?.length) return;
            const fullText = text.toLowerCase();
            for (const trigger of this.plugin.settings.triggers) {
                const patterns = (trigger.pattern || '').split(',').map(p => p.trim().toLowerCase()).filter(p => p.length > 0);
                if (patterns.some(p => fullText.includes(p))) {
                    const category = this.plugin.settings.eventCategories?.find((c: EventCategory) => c.id === trigger.categoryId);
                    if (category) {
                        this.selectedCategoryId = category.id;
                        // Only take direct trigger values here; applyPaletteBtnStyle()
                        // resolves the proper priority: direct > swatch/colorName > category.
                        this.icon = trigger.icon || undefined;
                        this.selectedColor = trigger.color || undefined;
                        this.selectedTextColor = trigger.textColor || undefined;
                        this.selectedColorName = trigger.colorName || undefined;
                        applyPaletteBtnStyle();
                        return;
                    }
                }
            }
        };

        // Row 3: start/end on the left, duration/repeat on the right
        const grid = c.createDiv({ cls: 'dayble-modal-grid' });
        const leftCol = grid.createDiv({ cls: 'dayble-modal-col' });
        const rightCol = grid.createDiv({ cls: 'dayble-modal-col' });

        // Duration state: the dropdown drives the end fields until they are edited by hand
        let durationSelect: HTMLSelectElement;
        let durationActive = false;
        let appliedEndDate = '';
        let appliedEndTime = '';

        const releaseDuration = () => {
            durationActive = false;
            durationSelect.value = '';
        };

        const checkEndEdited = () => {
            if (!durationActive) return;
            if (endDateInput.value !== appliedEndDate || customEnd.getValue() !== appliedEndTime) releaseDuration();
        };

        const applyDuration = () => {
            const minutes = parseInt(durationSelect.value, 10);
            if (isNaN(minutes) || !startDate.value) return;
            const existingStart = customStart.getValue();
            const startTime = existingStart || '00:00';
            if (!existingStart) customStart.setValue(startTime);
            const startMoment = moment(`${startDate.value} ${startTime}`, 'YYYY-MM-DD HH:mm');
            if (!startMoment.isValid()) return;
            const wholeDays = minutes / 1440;
            const endMoment = Number.isInteger(wholeDays)
                ? startMoment.clone().add(wholeDays, 'days')
                : startMoment.clone().add(minutes, 'minutes');
            appliedEndDate = endMoment.format('YYYY-MM-DD');
            appliedEndTime = endMoment.format('HH:mm');
            durationActive = true;
            endDateInput.value = appliedEndDate;
            customEnd.setValue(appliedEndTime);
        };

        const syncDurationState = () => {
            const ready = !!startDate.value;
            durationSelect.disabled = !ready;
            if (!ready) releaseDuration();
        };

        const onStartTimeChange = () => {
            syncDurationState();
            if (!customStart.getValue()) {
                releaseDuration();
                return;
            }
            if (durationActive && durationSelect.value) applyDuration();
        };

        // Start: date + time
        const startGroup = leftCol.createDiv({ cls: 'dayble-modal-field' });
        startGroup.createSpan({ text: 'Start', cls: 'dayble-modal-label' });
        const startRow = startGroup.createDiv({ cls: 'dayble-modal-row' });
        startRow.addClass('db-modal-row');
        const startDate = startRow.createEl('input', { type: 'date', cls: 'dayble-input' });
        startDate.addClass('db-input');
        startDate.value = this.ev?.date ?? this.ev?.startDate ?? this.date ?? '';
        startDate.onchange = onStartTimeChange;

        const timeFmt = this.plugin.getTimeFormat();
        const startVal = this.ev?.time?.split('-')[0] ?? (this.defaultStartTime ?? '');
        const customStart = this.createCustomTimeInput(startRow, startVal, timeFmt, onStartTimeChange);

        // End: date + time
        const endGroup = leftCol.createDiv({ cls: 'dayble-modal-field' });
        endGroup.createSpan({ text: 'End', cls: 'dayble-modal-label' });
        const endRow = endGroup.createDiv({ cls: 'dayble-modal-row' });
        endRow.addClass('db-modal-row');
        const endDateInput = endRow.createEl('input', { type: 'date', cls: 'dayble-input' });
        endDateInput.addClass('db-input');
        endDateInput.value = this.ev?.endDate ?? this.endDate ?? startDate.value;
        endDateInput.onchange = checkEndEdited;

        const endVal = this.ev?.time?.split('-')[1] ?? (this.defaultEndTime ?? '');
        const customEnd = this.createCustomTimeInput(endRow, endVal, timeFmt, checkEndEdited);

        // Duration: a preset length, or Custom while the end fields are set by hand
        const durGroup = rightCol.createDiv({ cls: 'dayble-modal-field' });
        durGroup.createSpan({ text: 'Duration', cls: 'dayble-modal-label' });
        durationSelect = durGroup.createEl('select', { cls: 'dayble-input' });
        durationSelect.addClass('db-select');
        durationSelect.createEl('option', { value: '', text: 'Custom' });
        const presets = this.plugin.settings.durationPresets ?? DEFAULT_SETTINGS.durationPresets;
        presets.forEach(preset => {
            durationSelect.createEl('option', { value: String(preset.minutes), text: preset.label });
        });
        durationSelect.onchange = () => {
            if (durationSelect.value) applyDuration();
            else releaseDuration();
        };

        // Repeat: opens the existing repeat editor
        const repeatGroup = rightCol.createDiv({ cls: 'dayble-modal-field' });
        repeatGroup.createSpan({ text: 'Repeat', cls: 'dayble-modal-label' });
        const repeatSelect = repeatGroup.createEl('select', { cls: 'dayble-input dayble-repeat-select' });
        repeatSelect.addClass('db-select');

        const repeatTypeOptions: Array<{ value: string, label: string }> = [
            { value: 'none', label: 'Never repeat' },
            { value: 'daily', label: 'Repeat daily' },
            { value: 'weekly', label: 'Repeat weekly' },
            { value: 'monthly', label: 'Repeat monthly' },
            { value: 'yearly', label: 'Repeat yearly' },
        ];

        const renderRepeatSelect = () => {
            repeatSelect.empty();
            const isActive = this.recurrence.type !== 'none';
            if (isActive) repeatSelect.createEl('option', { value: 'active', text: this.getRecurrenceText(this.recurrence) });
            repeatTypeOptions.forEach(opt => {
                repeatSelect.createEl('option', { value: opt.value, text: opt.label });
            });
            repeatSelect.value = isActive ? 'active' : 'none';
        };
        renderRepeatSelect();

        repeatSelect.onchange = () => {
            const value = repeatSelect.value;
            if (value === 'active') return;
            if (value === 'none') {
                this.recurrence = { type: 'none' };
                renderRepeatSelect();
                return;
            }
            const preset: EventRecurrence = { ...this.recurrence, type: value as EventRecurrence['type'] };
            new EventRepeatModal(
                this.app,
                preset,
                startDate.value || this.date || '',
                (newRec) => { this.recurrence = newRec; renderRepeatSelect(); },
                () => { renderRepeatSelect(); }
            ).open();
        };

        if (this.occurrenceDate) {
            const scopeGroup = rightCol.createDiv({ cls: 'dayble-modal-field dayble-edit-scope-field' });
            scopeGroup.createSpan({ text: 'Apply to', cls: 'dayble-modal-label' });
            const scopeSelect = scopeGroup.createEl('select', { cls: 'dayble-input dayble-edit-scope-select' });
            scopeSelect.addClass('db-select');
            scopeSelect.createEl('option', { value: 'occurrence', text: 'This occurrence only' });
            scopeSelect.createEl('option', { value: 'future', text: 'This and future events' });
            scopeSelect.createEl('option', { value: 'all', text: 'All events' });
            scopeSelect.value = 'occurrence';
            const scopeHint = scopeGroup.createDiv({ cls: 'dayble-repeat-scope-hint' });
            const updateScope = () => {
                this.editScope = scopeSelect.value as RecurrenceEditScope;
                const occurrenceOnly = this.editScope === 'occurrence';
                repeatSelect.disabled = occurrenceOnly;
                scopeHint.setText(occurrenceOnly
                    ? 'Repeat settings apply to the whole series.'
                    : 'Repeat settings apply to the selected events.');
            };
            scopeSelect.onchange = updateScope;
            updateScope();
        }

        syncDurationState();

        const footer = c.createDiv({ cls: 'dayble-modal-footer' });
        footer.addClass('db-modal-footer');

        // Delete button on left (only for existing events)
        if (this.ev) {
            const del = footer.createEl('button', { cls: 'dayble-btn dayble-delete' });
            del.addClass('db-btn');
            del.addClass('mod-warning');
            setIcon(del, 'trash-2');
            // Close first so a follow-up confirmation modal doesn't stack on top of this one
            del.onclick = async () => { this.close(); await this.onDelete(); };
        }

        // Cancel and Save buttons on right
        const rightButtons = footer.createDiv({ cls: 'dayble-modal-footer-right' });
        rightButtons.addClass('db-modal-footer-right');
        const cancel = rightButtons.createEl('button', { cls: 'dayble-btn dayble-cancel' });
        cancel.addClass('db-btn');
        cancel.textContent = 'Cancel';
        cancel.onclick = () => this.close();
        const ok = rightButtons.createEl('button', { cls: 'dayble-btn dayble-save mod-cta' });
        ok.addClass('db-btn');
        ok.textContent = 'Save event';
        let isSaving = false;
        const handleSave = async () => {
            if (isSaving) return;
            isSaving = true;
            ok.disabled = true;
            const payload: Partial<DaybleEvent> = {
                title: titleInput.value,
                description: descInput.value,
                icon: this.icon,
                pinned: this.isPinned,
                categoryId: this.selectedCategoryId,
                color: this.selectedColor,
                textColor: this.selectedTextColor,
                colorName: this.selectedColorName,
                recurrence: this.recurrence,
                settings: {
                    titleAlign: this.ev?.settings?.titleAlign,
                    descAlign: this.ev?.settings?.descAlign,
                    layout: this.selectedLayout
                }
            };
            if (!payload.categoryId && !payload.color && !payload.colorName) {
                const triggers = this.plugin.settings.triggers || [];
                const txt = ((payload.title || '') + ' ' + (payload.description || '')).toLowerCase();
                const found = triggers.find((t: { pattern: string, categoryId: string, color?: string, textColor?: string, colorName?: string }) => {
                    const pattern = (t.pattern || '').toLowerCase();
                    if (!pattern) return false;
                    const parts = pattern.split(',').map((p: string) => p.trim()).filter((p: string) => p.length > 0);
                    return parts.some((p: string) => txt.includes(p));
                });
                if (found) {
                    if (!payload.categoryId && found.categoryId) payload.categoryId = found.categoryId;
                    if (!payload.color && !payload.colorName) {
                        if (found.colorName) {
                            payload.colorName = found.colorName;
                        } else if (found.color) {
                            payload.color = found.color;
                            payload.textColor = found.textColor;
                        }
                    }
                }
            }

            let finalIsMultiDay = startDate.value !== endDateInput.value;
            const startTimeVal = customStart.getValue() ?? (durationActive && customEnd.getValue() ? '00:00' : undefined);
            const endTimeVal = customEnd.getValue();
            payload.time = (startTimeVal && endTimeVal) ? `${startTimeVal}-${endTimeVal}` : (startTimeVal || '');

            let finalEndDate = endDateInput.value;
            if (!finalIsMultiDay && startTimeVal && endTimeVal && endTimeVal < startTimeVal) {
                // End time is earlier than start time: the event runs past midnight
                const [sy, sm, sd] = startDate.value.split('-').map(Number);
                const t = new Date(sy, (sm || 1) - 1, sd || 1);
                t.setDate(t.getDate() + 1);
                const pad2 = (n: number) => String(n).padStart(2, '0');
                finalEndDate = `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
                finalIsMultiDay = true;
            }

            if (finalIsMultiDay) {
                // Multi-day event
                payload.startDate = startDate.value;
                payload.endDate = finalEndDate;
                payload.date = undefined;
            } else {
                // Single day event
                payload.date = startDate.value;
                payload.startDate = startDate.value;
                payload.endDate = startDate.value;
            }

            if (payload.recurrence && payload.recurrence.type !== 'none' && !payload.recurrence.startDate) {
                payload.recurrence.startDate = startDate.value || this.date;
            }
            const effectiveScope: RecurrenceEditScope = this.occurrenceDate ? this.editScope : 'all';
            if (effectiveScope === 'occurrence') {
                payload.recurrence = { type: 'none' };
            } else if (payload.recurrence && payload.recurrence.type !== 'none') {
                payload.recurrence = normalizeRecurrence(payload.recurrence, startDate.value || this.date);
            }

            try {
                await this.onSubmit(payload, effectiveScope);
                this.close();
            } catch (e) { /* intentional */
                isSaving = false;
                ok.disabled = false;
                new Notice('Error saving event: ' + (e instanceof Error ? e.message : String(e)));
            }
        };

        ok.onclick = () => { void handleSave(); };

        titleInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !suggestionContainer) {
                e.preventDefault();
                void handleSave();
            }
        });
        // Prevent modal open when clicking markdown links inside event items; open note in new tab
        this.contentEl.addEventListener('click', (ev) => {
            const a = (ev.target as HTMLElement).closest('a');
            if (!a) return;
            const wiki = a.getAttribute('data-href');
            if (wiki) {
                ev.preventDefault();
                ev.stopPropagation();
                const file = resolveNoteFile(this.app, wiki);
                if (file) {
                    const leaf = this.app.workspace.getLeaf(true);
                    void (leaf).openFile(file);
                }
            }
        }, { capture: true });
    }

    onClose() {
        if (this._suggestionKeydownHandler) {
            // Must pass the same capture flag used when the listener was added.
            document.removeEventListener('keydown', this._suggestionKeydownHandler as EventListener, { capture: true });
            this._suggestionKeydownHandler = undefined;
        }
        document.querySelectorAll('.dayble-suggestion-container').forEach(el => el.remove());
    }
}
