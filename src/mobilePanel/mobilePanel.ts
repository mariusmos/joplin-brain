import joplin from 'api';

// Point d'entrée sur mobile, où `joplin.views.menus` n'existe pas : un panneau avec un bouton par
// module, ouvert depuis le bouton "Plugin panels" de l'en-tête de Joplin. Ce bouton n'apparaît que
// si au moins un panneau est marqué ouvert, d'où l'appel à `show`.

export interface PanelCommand {
	name: string;
	label: string;
}

export function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function createMobilePanel(commands: PanelCommand[]): Promise<void> {
	const panel = await joplin.views.panels.create('organisationTools.panel');
	const buttons = commands
		.map(({ name, label }) => `<button type="button" data-command="${escapeHtml(name)}">${escapeHtml(label)}</button>`)
		.join('');

	await joplin.views.panels.setHtml(panel, `<div class="organisation-tools"><h1>Organisation</h1>${buttons}</div>`);
	await joplin.views.panels.addScript(panel, './mobilePanel/panel.css');
	await joplin.views.panels.addScript(panel, './mobilePanel/panel.js');
	await joplin.views.panels.onMessage(panel, async (message: { command?: string }) => {
		if (!commands.some(({ name }) => name === message?.command)) return;
		// Non attendu : une opération peut durer longtemps, et son résultat passe par des toasts.
		void joplin.commands.execute(message.command);
	});
	await joplin.views.panels.show(panel, true);
}
