// Structure enforcement : logique pure (sans `api`), testable isolément comme carnetRecoveryPlan.ts.

import { findFoldersByName, moveRefusal } from './carnetRecoveryPlan';
import { NotebookFolder } from './notebookTable';

export interface Structure {
	/** Carnets autorisés à la racine (lignes `Notebook: <nom>`). */
	notebooks: string[];
	/** Lignes `Inbox: <nom>` : une seule attendue. */
	inboxes: string[];
	/** Lignes non vides qui ne suivent pas le format, hors titres Markdown. */
	ignored: string[];
}

// Puce Markdown facultative (`-`, `*`, `+`), puis `Notebook:` ou `Inbox:` sans tenir compte de la casse.
const LINE_PATTERN = /^\s*(?:[-*+]\s+)?(notebook|inbox)\s*:\s*(.*?)\s*$/i;

export function parseStructure(body: string): Structure {
	const structure: Structure = { notebooks: [], inboxes: [], ignored: [] };
	for (const line of body.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const match = LINE_PATTERN.exec(line);
		if (!match || !match[2]) {
			structure.ignored.push(trimmed);
		} else if (match[1].toLowerCase() === 'inbox') {
			structure.inboxes.push(match[2]);
		} else {
			structure.notebooks.push(match[2]);
		}
	}
	return structure;
}

/** Carnet affiché à la racine : sans parent, ou dont le parent n'existe plus. */
function isRoot(folder: NotebookFolder, byId: Map<string, NotebookFolder>): boolean {
	return !folder.parent_id || !byId.has(folder.parent_id);
}

export interface StructurePlan {
	/** Carnets racine absents de la structure, à déplacer dans l'Inbox. */
	toMove: NotebookFolder[];
	/** Carnets racine qui contiennent l'Inbox : impossible de les déplacer dedans. */
	blocked: NotebookFolder[];
	/** Noms listés en `Notebook:` sans carnet correspondant à la racine. */
	missing: string[];
}

/** `exemptIds` : carnets jamais déplacés même s'ils ne sont pas listés (Inbox, notebook
 * "Organisation - <profil>"). */
export function planStructure(
	folders: NotebookFolder[],
	structure: Structure,
	inboxId: string,
	exemptIds: string[],
): StructurePlan {
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const roots = folders.filter((folder) => isRoot(folder, byId));

	const allowedIds = new Set(exemptIds);
	const missing: string[] = [];
	for (const name of structure.notebooks) {
		const matches = findFoldersByName(roots, name);
		if (matches.length === 0) missing.push(name);
		for (const folder of matches) allowedIds.add(folder.id);
	}

	const plan: StructurePlan = { toMove: [], blocked: [], missing };
	for (const folder of roots) {
		if (allowedIds.has(folder.id)) continue;
		const refusal = moveRefusal(folder, inboxId, folders);
		if (refusal === 'containsTarget') plan.blocked.push(folder);
		else if (!refusal) plan.toMove.push(folder);
	}
	return plan;
}
