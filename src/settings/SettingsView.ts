import { ItemView, WorkspaceLeaf } from 'obsidian';
import type DaybleCalendarPlugin from '../plugin';
import { SETTINGS_VIEW_TYPE } from '../constants';
import DaybleSettingTab from './SettingTab';
import EventStyleSettingsModal from './EventStyleSettingsModal';

/** Renders the plugin settings inside a normal workspace tab instead of the settings modal. */
export default class DaybleSettingsView extends ItemView {
    plugin: DaybleCalendarPlugin;
    private settingsTab?: DaybleSettingTab;

    constructor(leaf: WorkspaceLeaf, plugin: DaybleCalendarPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType() {
        return SETTINGS_VIEW_TYPE;
    }

    getDisplayText() {
        return 'Dayble settings';
    }

    getIcon() {
        return 'settings';
    }

    async onOpen() {
        this.contentEl.empty();
        this.contentEl.addClass('dayble-settings-tab-view');
        const host = this.contentEl.createDiv({ cls: 'dayble-settings-tab-host' });
        const tab = new DaybleSettingTab(this.app, this.plugin, EventStyleSettingsModal);
        this.settingsTab = tab;
        tab.containerEl.addClass('dayble-settings-tab-embedded');
        host.appendChild(tab.containerEl);
        tab.display();
        await Promise.resolve();
    }

    async onClose() {
        this.settingsTab?.containerEl.empty();
        this.settingsTab = undefined;
        this.contentEl.empty();
        await Promise.resolve();
    }
}
