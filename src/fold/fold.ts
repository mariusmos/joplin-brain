// Replier le carnet : sur un carnet (menu contextuel des carnets), toutes ses notes directes ; sur
// une ou plusieurs notes (menu contextuel de la liste, bouton de la barre de la note, Outils >
// Organisation, panneau mobile), les notes sélectionnées. Chaque note reçoit l'étiquette
// "ntbk: <carnet>" puis est déplacée dans le carnet parent de ce carnet. Les sous-carnets ne sont
// pas touchés, et le carnet replié reste (vide s'il n'a plus de note). API Data seulement :
// disponible aussi sur mobile.

import joplin from 'api';
import { addTagToNote, fetchFoldersWithParent, fetchTagsCache, getOrCreateTag, moveNoteToFolder } from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { appendJournal } from '../maintenance/journal';
import { FoldNote, planFold } from './foldPlan';

export interface FoldResult {
	moved: number;
	/** Carnet quitté -> carnet parent, pour le résumé. */
	routes: Set<string>;
	atRoot: number;
	errors: number;
}

const NOTE_FIELDS = ['id', 'title', 'parent_id'];

async function notesOfFolder(folderId: string): Promise<FoldNote[]> {
	const notes: FoldNote[] = [];
	for (let page = 1; ; page++) {
		const res = (await joplin.data.get(['folders', folderId, 'notes'], { fields: NOTE_FIELDS, page, limit: 100 })) as {
			items: FoldNote[];
			has_more: boolean;
		};
		notes.push(...res.items);
		if (!res.has_more) return notes;
	}
}

/** `target` : id d'un carnet (menu contextuel des carnets), ou ids de notes ; sinon la sélection. */
export async function foldNotes(target?: string | string[]): Promise<FoldResult> {
	let notes: FoldNote[];
	if (typeof target === 'string' && target) {
		notes = await notesOfFolder(target);
	} else {
		const ids = Array.isArray(target) && target.length ? target : await joplin.workspace.selectedNoteIds();
		notes = await Promise.all(ids.map(async (id) => (await joplin.data.get(['notes', id], { fields: NOTE_FIELDS })) as FoldNote));
	}

	const plan = planFold(notes, await fetchFoldersWithParent());
	const result: FoldResult = { moved: 0, routes: new Set(), atRoot: plan.atRoot.length, errors: 0 };
	const tagsCache = plan.moves.length ? await fetchTagsCache() : new Map<string, string>();
	const journal = new Map<string, string[]>();

	for (const move of plan.moves) {
		try {
			await addTagToNote(await getOrCreateTag(move.tag, tagsCache), move.note.id);
			await moveNoteToFolder(move.note.id, move.targetFolderId);
			const route = `"${move.fromTitle}" → "${move.toTitle}"`;
			result.moved += 1;
			result.routes.add(route);
			journal.set(route, [...(journal.get(route) ?? []), move.note.title]);
			await logInfo(`Replier : "${move.note.title}" (${move.note.id}) étiquetée "${move.tag}", déplacée ${route}.`);
		} catch (error) {
			result.errors += 1;
			await logWarn(`Replier : note "${move.note.title}" (${move.note.id}) non repliée`, error);
		}
	}
	for (const [route, titles] of journal) {
		await appendJournal('Replier', `${titles.length} note(s) ${route} : ${titles.map((t) => `"${t}"`).join(', ')}`);
	}
	return result;
}

export function foldSummary(result: FoldResult): string {
	const parts: string[] = [];
	if (result.moved) parts.push(`${result.moved} note(s) repliée(s) (${[...result.routes].join(', ')})`);
	if (result.atRoot) parts.push(`${result.atRoot} note(s) laissée(s) en place, carnet à la racine`);
	if (result.errors) parts.push(`${result.errors} erreur(s), voir organisation-tools.log`);
	return parts.join(' ; ') || 'aucune note à replier';
}
