// Note "Forced check" dans le notebook "Organisation - <profil>" : une ligne par note qui portait
// l'étiquette de recontrôle forcé (tagTrigger), avec le résultat du contrôle et de la recherche
// locale (voir forcedCheckTable.ts). Les lignes les plus récentes en tête, les précédentes
// conservées.

import {
	createNote,
	fetchNoteBody,
	findNoteInFolder,
	getCurrentProfileName,
	getOrCreateFolder,
	updateNoteBody,
} from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { ForcedCheckEntry, FORCED_CHECK_HEADER, formatForcedCheckRow } from './forcedCheckTable';
import { prependTableRows } from './missingResourcesTable';

const FORCED_CHECK_NOTE_TITLE = 'Forced check';

/** Ajoute les lignes en tête de la note "Forced check" (créée au besoin). Ne lève jamais : un
 * échec est journalisé. */
export async function appendForcedCheckReport(entries: ForcedCheckEntry[]): Promise<void> {
	if (entries.length === 0) return;
	try {
		const folderId = await getOrCreateFolder(`Organisation - ${await getCurrentProfileName()}`);
		const noteId = await findNoteInFolder(folderId, FORCED_CHECK_NOTE_TITLE);
		const body = prependTableRows(
			FORCED_CHECK_HEADER,
			noteId ? await fetchNoteBody(noteId) : '',
			entries.map(formatForcedCheckRow),
		);
		if (noteId) {
			await updateNoteBody(noteId, body);
		} else {
			await createNote(FORCED_CHECK_NOTE_TITLE, body, folderId);
		}
		await logInfo(`Note "${FORCED_CHECK_NOTE_TITLE}" : ${entries.length} ligne(s) ajoutée(s).`);
	} catch (error) {
		await logWarn(`Impossible de mettre à jour la note "${FORCED_CHECK_NOTE_TITLE}"`, error);
	}
}
