import { PluginSettingTab, Setting, debounce, type App } from 'obsidian';
import { t } from './i18n.ts';
import type SyllogismBuilder from './main.ts';
import { DEFAULTS } from './vault/store.ts';

export class SettingsTab extends PluginSettingTab {
  private plugin: SyllogismBuilder;
  constructor(app: App, plugin: SyllogismBuilder) { super(app, plugin); this.plugin = plugin; }
  // Obsidian 1.13 offers a declarative form as well. This one works in every version the plugin supports.
  override display(): void {
    this.containerEl.empty();
    const save = debounce((v: string) => void this.plugin.setFolder(v), 800, true);
    new Setting(this.containerEl).setName(t('Folder')).setDesc(t('Premises, syllogisms and their history are kept here. Existing notes are not moved: move the folder in the file list, then change the name here.'))
      .addText((f) => f.setPlaceholder(DEFAULTS.folder).setValue(this.plugin.settings.folder).onChange(save));
  }
}
