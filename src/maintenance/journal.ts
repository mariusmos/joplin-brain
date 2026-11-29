// Note "Journal organisation" du notebook "Organisation - <profil>" : journal commun à toutes les
// fonctions qui modifient les carnets ou les notes de l'utilisateur (Structure enforcement, carnets
// vides, notes sans notebook, Carnet recovery). Un tableau Markdown, une ligne ajoutée à la fin à
// chaque passage qui a changé quelque chose. La note est partagée par tous les appareils qui
// synchronisent ce profil : chacun y ajoute ses lignes.

import joplin from 'api';
import {
	createNote,
	fetchNoteBody,
	findNoteInFolder,
	getCurrentProfileName,
	getOrCreateFolder,
	updateNoteBody,
} from '../joplinDataClient';
import { formatDateCET } from '../checkResources/missingResourcesReport';
import { logWarn } from '../pluginLogger';
import { isDesktop } from '../platform';
import { getComputerName } from './pluginsInventory';

export const JOURNAL_NOTE_TITLE = 'Journal organisation';
const HEADER = '| Date | Appareil | Fonction | Détail |\n|---|---|---|---|';

function cell(text: string): string {
	return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

/** Nom de l'ordinateur sur bureau, plateforme sur mobile. Partagé avec le rapport des ressources
 * introuvables (checkResources/missingResourcesReport.ts). */
export async function deviceName(): Promise<string> {
	return (await isDesktop()) ? getComputerName() : (await joplin.versionInfo()).platform;
}

/** Ajoute une ligne au journal, créé au besoin avec son notebook. N'échoue jamais : une erreur est
 * seulement notée dans le log, pour ne pas faire échouer l'opération déjà effectuée. */
export async function appendJournal(functionName: string, detail: string): Promise<void> {
	try {
		const row = `| ${[formatDateCET(new Date()), await deviceName(), functionName, detail].map(cell).join(' | ')} |`;
		const folderId = await getOrCreateFolder(`Organisation - ${await getCurrentProfileName()}`);
		const noteId = await findNoteInFolder(folderId, JOURNAL_NOTE_TITLE);
		if (!noteId) {
			await createNote(JOURNAL_NOTE_TITLE, `${HEADER}\n${row}\n`, folderId);
			return;
		}
		const body = (await fetchNoteBody(noteId)).trimEnd();
		await updateNoteBody(noteId, `${body.includes('|---') ? body : `${body}\n\n${HEADER}`.trim()}\n${row}\n`);
	} catch (error) {
		await logWarn(`${functionName} : mise à jour de "${JOURNAL_NOTE_TITLE}" impossible`, error);
	}
}
