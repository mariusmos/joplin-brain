// Replier le carnet : logique pure (sans `api`), testée dans foldPlan.test.ts.
// Chaque note reçoit l'étiquette "ntbk: <carnet>" et remonte dans le carnet parent de son carnet.

import { originNotebookTag } from '../archive/archivePlan';

export interface FoldFolder {
	id: string;
	title: string;
	parent_id: string;
}

export interface FoldNote {
	id: string;
	title: string;
	parent_id: string;
}

export interface FoldMove {
	note: FoldNote;
	tag: string;
	targetFolderId: string;
	/** Titre du carnet quitté, pour le journal. */
	fromTitle: string;
	/** Titre du carnet parent, pour le journal. */
	toTitle: string;
}

export interface FoldPlan {
	moves: FoldMove[];
	/** Notes dont le carnet est à la racine : pas de carnet parent où les remonter. */
	atRoot: FoldNote[];
}

export function planFold(notes: FoldNote[], folders: FoldFolder[]): FoldPlan {
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const plan: FoldPlan = { moves: [], atRoot: [] };
	for (const note of notes) {
		const folder = byId.get(note.parent_id);
		const parent = folder?.parent_id ? byId.get(folder.parent_id) : undefined;
		const tag = originNotebookTag(folder?.title);
		if (!folder || !parent || !tag) {
			plan.atRoot.push(note);
			continue;
		}
		plan.moves.push({ note, tag, targetFolderId: parent.id, fromTitle: folder.title, toTitle: parent.title });
	}
	return plan;
}
