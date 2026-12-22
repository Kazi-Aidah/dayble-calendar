import { App, Modal, setIcon } from 'obsidian';
import type DaybleCalendarPlugin from '../plugin';

/** Modal listing all plugin commands with eye toggles to hide/show them in the
 *  command palette. Modeled on Always Color Text's CommandVisibilityModal. */
export default class CommandVisibilityModal extends Modal {
    plugin: DaybleCalendarPlugin;

    constructor(app: App, plugin: DaybleCalendarPlugin) {
        super(app);
        this.plugin = plugin;
    }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();

        this.modalEl.addClass('dayble-modal');
        this.modalEl.addClass('dayble-command-visibility-modal');

        contentEl.createEl('h2', { text: 'Display commands', cls: 'dayble-command-title' });
        contentEl.createEl('p', {
            text: 'Choose which commands show in the palette.',
            cls: 'dayble-command-desc'
        });

        const list = contentEl.createDiv({ cls: 'dayble-command-list' });

        const pluginId = (this.plugin.manifest && this.plugin.manifest.id) || 'dayble-calendar';

        const getHidden = () =>
            Array.isArray(this.plugin.settings.hiddenCommands)
                ? this.plugin.settings.hiddenCommands
                : [];
        const isHidden = (fullId: string) => getHidden().includes(fullId);

        let commands: Array<{ id: string; name: string }> = [];
        const commandsApi = (this.app as typeof this.app & {
            commands: { listCommands: () => Array<{ id: string; name: string }> };
        }).commands;
        const all = commandsApi.listCommands();
        commands = (all || [])
            .filter(
                (c) =>
                    c && typeof c.id === 'string' && c.id.startsWith(pluginId + ':'),
            )
            .map(c => ({
                id: String(c.id),
                name: String(c.name || c.id)
            }))
            .sort((a, b) => String(a.name).localeCompare(String(b.name)));

        if (commands.length === 0) {
            list.createEl('p', { text: 'No commands available.' });
            return;
        }

        commands.forEach(cmd => {
            // Strip the pluginId: prefix to get the command's own id.
            const ownId = cmd.id.startsWith(pluginId + ':')
                ? cmd.id.slice(pluginId.length + 1)
                : cmd.id;

            let label = cmd.name;
            const pluginName = (this.plugin.manifest && this.plugin.manifest.name) || '';
            if (pluginName && label.startsWith(pluginName + ':')) {
                label = label.slice(pluginName.length + 1).trim();
            }

            const row = list.createDiv({ cls: 'dayble-command-row' });
            row.createEl('span', { text: label });

            const btn = row.createEl('button', {
                cls: 'dayble-cmd-eye-btn'
            });

            const render = (hiddenState: boolean) => {
                btn.empty();
                setIcon(btn, hiddenState ? 'eye-off' : 'eye');
                btn.setAttribute(
                    'aria-label',
                    hiddenState ? 'Hidden from palette' : 'Visible in palette'
                );
            };
            render(isHidden(ownId));

            btn.addEventListener('click', () => {
                const arr = getHidden().slice();
                const idx = arr.indexOf(ownId);
                if (idx >= 0) arr.splice(idx, 1);
                else arr.push(ownId);
                this.plugin.settings.hiddenCommands = arr;
                void this.plugin.saveSettings();
                render(arr.includes(ownId));
            });
        });
    }

    onClose(): void {
        this.contentEl.empty();
    }
}
