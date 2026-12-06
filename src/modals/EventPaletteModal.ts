import { App, Modal, setIcon } from 'obsidian';
import type DaybleCalendarPlugin from '../plugin';
import type { EventCategory } from '../types';
import IconPickerModal from './IconPickerModal';

export interface PaletteResult {
    icon?: string;
    selectedColor?: string;
    selectedTextColor?: string;
    selectedColorName?: string;
    categoryId?: string;
}

/** Icon + colors + category editor opened from the event modal's palette button. */
export default class EventPaletteModal extends Modal {
    plugin: DaybleCalendarPlugin;
    state: PaletteResult;
    onSave: (result: PaletteResult) => void;
    private iconPreviewEl?: HTMLElement;
    private committed = false;
    private cancelled = false;

    constructor(app: App, plugin: DaybleCalendarPlugin, initial: PaletteResult, onSave: (result: PaletteResult) => void) {
        super(app);
        this.plugin = plugin;
        this.state = { ...initial };
        this.onSave = onSave;
    }

    private refreshIconPreview() {
        if (!this.iconPreviewEl) return;
        this.iconPreviewEl.empty();
        setIcon(this.iconPreviewEl, this.state.icon || 'image');
    }

    onOpen() {
        const c = this.contentEl;
        c.empty();
        c.addClass('db-modal');
        c.createEl('h3', { text: 'Event Appearance', cls: 'dayble-modal-title db-modal-title' });

        const body = c.createDiv({ cls: 'dayble-palette-body' });

        // Category
        const catField = body.createDiv({ cls: 'dayble-modal-field' });
        catField.createSpan({ text: 'Category', cls: 'dayble-modal-label' });
        const categorySelect = catField.createEl('select', { cls: 'dayble-input dayble-category-select' });
        categorySelect.addClass('db-select');
        const emptyOpt = categorySelect.createEl('option');
        emptyOpt.value = '';
        emptyOpt.text = 'Choose category';
        const categories = this.plugin.settings.eventCategories || [];
        categories.forEach((cat: EventCategory) => {
            const opt = categorySelect.createEl('option');
            opt.value = cat.id;
            opt.text = cat.name;
        });
        categorySelect.value = this.state.categoryId ?? '';
        categorySelect.onchange = () => { this.state.categoryId = categorySelect.value || undefined; };

        // Icon: the preview itself opens the picker; "Remove icon" clears it
        const iconField = body.createDiv({ cls: 'dayble-modal-field' });
        iconField.createSpan({ text: 'Icon', cls: 'dayble-modal-label' });
        const iconRow = iconField.createDiv({ cls: 'dayble-modal-row' });
        iconRow.addClass('db-modal-row');
        this.iconPreviewEl = iconRow.createEl('button', {
            cls: 'dayble-palette-icon-preview',
            attr: { type: 'button', 'aria-label': 'Change icon', title: 'Change icon' }
        });
        this.refreshIconPreview();
        this.iconPreviewEl.onclick = () => {
            new IconPickerModal(this.app, icon => {
                this.state.icon = icon;
                this.refreshIconPreview();
            }, () => {
                this.state.icon = undefined;
                this.refreshIconPreview();
            }).open();
        };

        const removeIconBtn = iconRow.createEl('button', { text: 'Remove icon', cls: 'dayble-btn' });
        removeIconBtn.addClass('db-btn');
        removeIconBtn.onclick = () => {
            this.state.icon = undefined;
            this.refreshIconPreview();
        };

        // Color swatches
        const colorField = body.createDiv({ cls: 'dayble-modal-field' });
        colorField.createSpan({ text: 'Color', cls: 'dayble-modal-label' });
        const swatchesContainer = colorField.createDiv({ cls: 'dayble-color-swatches' });
        swatchesContainer.addClass('db-color-swatches');

        const clearSelection = () => {
            swatchesContainer.querySelectorAll('.dayble-color-swatch').forEach(s => s.removeClass('dayble-color-swatch-selected'));
        };

        const defaultSwatch = swatchesContainer.createEl('button', { cls: 'dayble-color-swatch dayble-color-swatch-none' });
        defaultSwatch.addClass('db-color-swatch');
        defaultSwatch.title = 'None (default)';
        defaultSwatch.onclick = () => {
            this.state.selectedColor = undefined;
            this.state.selectedTextColor = undefined;
            this.state.selectedColorName = undefined;
            clearSelection();
            defaultSwatch.addClass('dayble-color-swatch-selected');
        };
        if (!this.state.selectedColor && !this.state.selectedColorName) defaultSwatch.addClass('dayble-color-swatch-selected');

        const settings = this.plugin.settings;
        const builtSwatches = (settings?.swatches ?? []).map((s: { name: string, color: string, textColor?: string }) => ({ name: s.name, color: s.color, textColor: s.textColor }));
        const customSwatches = (settings?.userCustomSwatches ?? []).map((s: { name: string, color: string, textColor?: string }, idx: number) => ({ name: s.name || `custom-${idx}`, color: s.color, textColor: s.textColor }));
        const swatches: Array<{ name: string, color: string, textColor?: string }> = builtSwatches.concat(customSwatches);

        swatches.forEach(({ name, color }) => {
            const swatch = swatchesContainer.createEl('button', { cls: 'dayble-color-swatch' });
            swatch.addClass('db-color-swatch');
            swatch.setCssProps({
                'background-color': color,
                'border-color': color
            });
            swatch.title = name || color;
            swatch.onclick = () => {
                this.state.selectedColor = undefined;
                this.state.selectedTextColor = undefined;
                this.state.selectedColorName = name;
                clearSelection();
                swatch.addClass('dayble-color-swatch-selected');
            };
            if (this.state.selectedColorName === name || (this.state.selectedColor === color && !this.state.selectedColorName)) swatch.addClass('dayble-color-swatch-selected');
        });

        // Footer
        const footer = c.createDiv({ cls: 'dayble-modal-footer' });
        footer.addClass('db-modal-footer');
        const footerButtons = footer.createDiv({ cls: 'dayble-modal-footer-right' });
        footerButtons.addClass('db-modal-footer-right');
        const cancel = footerButtons.createEl('button', { text: 'Cancel', cls: 'dayble-btn dayble-cancel' });
        cancel.addClass('db-btn');
        cancel.onclick = () => {
            this.cancelled = true;
            this.close();
        };
        const apply = footerButtons.createEl('button', { text: 'Apply', cls: 'dayble-btn dayble-save mod-cta' });
        apply.addClass('db-btn');
        apply.onclick = () => {
            this.committed = true;
            this.onSave({ ...this.state });
            this.close();
        };
    }

    onClose() {
        // Commit the draft even if Apply wasn't tapped, unless the user explicitly cancelled.
        if (!this.committed && !this.cancelled) {
            this.onSave({ ...this.state });
        }
        this.contentEl.empty();
    }
}
