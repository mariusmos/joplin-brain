// Suppression des carnets vides : logique pure (sans `api`), testable isolément comme structurePlan.ts.

import { folderPath, NotebookFolder } from './notebookTable';

export interface EmptyFolder {
	folder: NotebookFolder;
	/** Chemin complet, racine d'abord (voir folderPath). */
	path: string;
}

/**
 * Carnets à supprimer : sans note, et dont tous les sous-carnets sont eux-mêmes à supprimer. Un
 * carnet qui ne contient que des sous-carnets vides est donc supprimé avec eux. Les carnets de
 * `protectedIds` ne sont jamais supprimés, ni leurs parents.
 *
 * `noteCounts` : notes directement dans chaque carnet, y compris les copies en conflit, pour ne
 * jamais supprimer un carnet qui en contient une. Ordre du résultat : sous-carnets avant leur
 * parent, pour que chaque carnet soit vide au moment de sa suppression.
 */
export function planEmptyFolders(
	folders: NotebookFolder[],
	noteCounts: Map<string, number>,
	protectedIds: Iterable<string>,
): EmptyFolder[] {
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const children = new Map<string, NotebookFolder[]>();
	for (const folder of folders) {
		const siblings = children.get(folder.parent_id) ?? [];
		siblings.push(folder);
		children.set(folder.parent_id, siblings);
	}
	const protectedSet = new Set(protectedIds);

	const result: EmptyFolder[] = [];
	const memo = new Map<string, boolean>();
	const visit = (folder: NotebookFolder): boolean => {
		const known = memo.get(folder.id);
		if (known !== undefined) return known;
		// Provisoire, contre les cycles de parent_id : un carnet pris dans un cycle n'est pas supprimé.
		memo.set(folder.id, false);
		let empty = !protectedSet.has(folder.id) && !(noteCounts.get(folder.id) ?? 0);
		for (const child of children.get(folder.id) ?? []) {
			// Pas de court-circuit : chaque sous-carnet est examiné, même si ce carnet est gardé.
			if (!visit(child)) empty = false;
		}
		memo.set(folder.id, empty);
		if (empty) result.push({ folder, path: folderPath(folder, byId) });
		return empty;
	};
	for (const folder of folders) visit(folder);
	return result;
}
