// Tableau de la note "Liste des carnets" : logique pure (sans `api`), testable isolément comme
// profileStatusTable.ts.

export interface NotebookFolder {
	id: string;
	title: string;
	parent_id: string;
}

const PATH_SEPARATOR = ' / ';

function cell(text: string): string {
	return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/** Chemin complet du carnet, racine d'abord. S'arrête à un parent introuvable ou à un cycle. */
export function folderPath(folder: NotebookFolder, byId: Map<string, NotebookFolder>): string {
	const titles: string[] = [];
	const seen = new Set<string>();
	let current: NotebookFolder | undefined = folder;
	while (current && !seen.has(current.id)) {
		seen.add(current.id);
		titles.unshift(current.title);
		current = byId.get(current.parent_id);
	}
	return titles.join(PATH_SEPARATOR);
}

/** Tableau trié par nom de carnet, puis par chemin pour les homonymes. `noteCounts` : notes
 * directement dans chaque carnet, sans ses sous-carnets. */
export function buildNotebookTable(folders: NotebookFolder[], noteCounts: Map<string, number>): string {
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const rows = folders
		.map((folder) => ({ folder, path: folderPath(folder, byId) }))
		.sort((a, b) => a.folder.title.localeCompare(b.folder.title, 'fr') || a.path.localeCompare(b.path, 'fr'))
		.map(({ folder, path }, index) => `| ${index + 1} | ${cell(folder.title)} | ${cell(path)} | ${noteCounts.get(folder.id) ?? 0} |`);

	return [
		'| # | Nom de carnet | Path | Nombre des notes dans le carnet |',
		'|---|---|---|---|',
		...rows,
		'',
	].join('\n');
}
