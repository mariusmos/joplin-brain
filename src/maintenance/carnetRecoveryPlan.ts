// Carnet recovery : logique pure (sans `api`), testable isolément comme notebookTable.ts.

import { NotebookFolder } from './notebookTable';

/** Carnets dont le nom correspond exactement, sans tenir compte de la casse ni des espaces autour. */
export function findFoldersByName(folders: NotebookFolder[], name: string): NotebookFolder[] {
	const wanted = name.trim().toLocaleLowerCase('fr');
	if (!wanted) return [];
	return folders.filter((folder) => folder.title.trim().toLocaleLowerCase('fr') === wanted);
}

export type MoveRefusal = 'isTarget' | 'alreadyInTarget' | 'containsTarget';

/** Raison pour laquelle `folder` ne peut pas être déplacé sous `targetId`, ou null. Un carnet ne
 * peut pas être déplacé dans l'un de ses propres sous-carnets. */
export function moveRefusal(folder: NotebookFolder, targetId: string, folders: NotebookFolder[]): MoveRefusal | null {
	if (folder.id === targetId) return 'isTarget';
	if (folder.parent_id === targetId) return 'alreadyInTarget';

	const byId = new Map(folders.map((item) => [item.id, item]));
	const seen = new Set<string>();
	let ancestor = byId.get(targetId);
	while (ancestor && !seen.has(ancestor.id)) {
		if (ancestor.id === folder.id) return 'containsTarget';
		seen.add(ancestor.id);
		ancestor = byId.get(ancestor.parent_id);
	}
	return null;
}
