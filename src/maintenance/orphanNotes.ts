// Rattachement des notes sans notebook : une note vivante dont `parent_id` est vide, ou désigne un
// notebook qui n'existe plus (supprimé, en Corbeille, ou jamais reçu par la synchronisation), est
// invisible dans l'arbre des notebooks de Joplin. Ces notes sont déplacées dans un notebook dédié
// (réglage `orphanNotesFolder`, "! Desk" par défaut), créé à la demande s'il n'existe pas.
//
// Les notes en conflit (`is_conflict = 1`) sont laissées de côté : Joplin les affiche dans son
// notebook virtuel "Conflits", quel que soit leur `parent_id`.

import { fetchFolders, fetchNoteParents, getOrCreateFolder, moveNoteToFolder } from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { appendJournal } from './journal';

export interface OrphanNotesResult {
	folderTitle: string;
	/** Notes sans notebook trouvées. */
	found: number;
	/** Notes effectivement déplacées. */
	moved: number;
	/** Déplacements échoués (détail dans organisation-tools.log). */
	errors: number;
}

export async function moveOrphanNotes(folderTitle: string): Promise<OrphanNotesResult> {
	const folderIds = new Set((await fetchFolders()).map((folder) => folder.id));
	const orphans = (await fetchNoteParents()).filter(
		(note) => !note.is_conflict && (!note.parent_id || !folderIds.has(note.parent_id)),
	);

	const result: OrphanNotesResult = { folderTitle, found: orphans.length, moved: 0, errors: 0 };
	if (orphans.length === 0) return result;

	const targetId = await getOrCreateFolder(folderTitle);
	const movedTitles: string[] = [];
	for (const note of orphans) {
		try {
			await moveNoteToFolder(note.id, targetId);
			result.moved += 1;
			movedTitles.push(`"${note.title}"`);
			await logInfo(`Notes sans notebook : "${note.title}" (${note.id}) déplacée dans "${folderTitle}".`);
		} catch (error) {
			result.errors += 1;
			await logWarn(`Notes sans notebook : déplacement de "${note.title}" (${note.id}) impossible`, error);
		}
	}
	if (movedTitles.length) {
		await appendJournal('Notes sans notebook', `${movedTitles.length} note(s) déplacée(s) dans "${folderTitle}" : ${movedTitles.join(', ')}`);
	}
	return result;
}
