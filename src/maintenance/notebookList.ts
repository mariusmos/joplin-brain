// Liste des carnets : note "Liste des carnets" dans le notebook "Organisation - <profil>", réécrite
// à chaque passage. Passe uniquement par l'API Data : disponible aussi sur mobile.

import {
	createNote,
	fetchFoldersWithParent,
	fetchNoteParents,
	findNoteInFolder,
	getCurrentProfileName,
	getOrCreateFolder,
	updateNoteBody,
} from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { buildNotebookTable } from './notebookTable';

const NOTE_TITLE = 'Liste des carnets';

export interface NotebookListResult {
	notebookCount: number;
}

/** Retourne null en cas d'erreur (détail dans le log), sans faire échouer le reste de Maintenance
 * générale. */
export async function updateNotebookList(): Promise<NotebookListResult | null> {
	try {
		// Note créée avant le comptage, pour qu'elle-même et son carnet figurent dans le tableau.
		const folderId = await getOrCreateFolder(`Organisation - ${await getCurrentProfileName()}`);
		const noteId = await findNoteInFolder(folderId, NOTE_TITLE) ?? await createNote(NOTE_TITLE, '', folderId);

		const folders = await fetchFoldersWithParent();
		const noteCounts = new Map<string, number>();
		for (const note of await fetchNoteParents()) {
			// Les notes en conflit ne sont pas affichées dans leur carnet, mais dans "Conflits".
			if (!note.is_conflict) noteCounts.set(note.parent_id, (noteCounts.get(note.parent_id) ?? 0) + 1);
		}

		await updateNoteBody(noteId, buildNotebookTable(folders, noteCounts));
		await logInfo(`Liste des carnets : ${folders.length} carnet(s) dans la note ${noteId}.`);
		return { notebookCount: folders.length };
	} catch (error) {
		await logWarn('Liste des carnets : échec', error);
		return null;
	}
}
