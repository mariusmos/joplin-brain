// Rapport des ressources introuvables : note "Ressources introuvables" dans le notebook
// "Organisation - <profil>", un tableau Date | Appareil | Resource name | Ressource ID | Source
// note name (voir missingResourcesTable.ts). Chaque contrôle qui trouve des manquants ajoute ses
// lignes en tête ; les lignes précédentes sont conservées (un contrôle ne porte que sur les notes
// pas encore classifiées, réécrire la note ferait perdre les constats antérieurs), dans la limite
// de MAX_ROWS. Remplace l'ancienne note "Ressources manquantes" (une section par contrôle), qui
// n'est plus mise à jour.

import {
	createNote,
	fetchNoteBody,
	findNoteInFolder,
	getCurrentProfileName,
	getOrCreateFolder,
	getResourceMetadata,
	updateNoteBody,
} from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { deviceName } from '../maintenance/journal';
import { buildTableBody, MissingResourceRow } from './missingResourcesTable';

const REPORT_NOTE_TITLE = 'Ressources introuvables';

export interface MissingResourceRecord {
	noteId: string;
	noteTitle: string;
	missingIds: string[];
	checkTime: string;
}

/** Formate une date en français avec le fuseau horaire CET (format: JJ/MM/YYYY HH:MM:SS) */
export function formatDateCET(date: Date): string {
	const formatter = new Intl.DateTimeFormat('fr-FR', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		timeZone: 'Europe/Paris', // CET/CEST
	});
	return formatter.format(date);
}

/** Titre ou nom de fichier de la resource. Une resource sans métadonnées (supprimée, jamais
 * synchronisée) n'a plus de nom connu. */
export async function resourceName(resourceId: string): Promise<string> {
	const metadata = await getResourceMetadata(resourceId, 'id,title,filename,file_extension');
	if (!metadata.id) return '(inconnue : resource absente de Joplin)';
	const name = (metadata.title as string) || (metadata.filename as string);
	if (name) return name;
	return metadata.file_extension ? `(sans nom, .${metadata.file_extension as string})` : '(sans nom)';
}

/** Ajoute les lignes du contrôle en tête de la note "Ressources introuvables" (créée au besoin).
 * Retourne l'ID du notebook, ou null en cas d'erreur. */
export async function createMissingResourcesReport(
	missingRecords: MissingResourceRecord[],
	/** Fichiers de même nom mais d'une autre taille trouvés par la recherche locale : id -> chemins. */
	candidates: Map<string, string[]> = new Map(),
): Promise<string | null> {
	if (missingRecords.length === 0) {
		return null;
	}

	try {
		const profileName = await getCurrentProfileName();
		const folderId = await getOrCreateFolder(`Organisation - ${profileName}`);
		const device = await deviceName();
		const names = new Map<string, string>();
		const rows: MissingResourceRow[] = [];
		for (const record of missingRecords) {
			for (const resourceId of record.missingIds) {
				if (!names.has(resourceId)) {
					const others = candidates.get(resourceId) ?? [];
					const hint = others.length ? ` — même nom, autre taille : ${others.join(', ')}` : '';
					names.set(resourceId, `${await resourceName(resourceId)}${hint}`);
				}
				rows.push({
					date: record.checkTime,
					device,
					resourceName: names.get(resourceId) as string,
					resourceId,
					noteTitle: record.noteTitle,
					noteId: record.noteId,
				});
			}
		}

		const noteId = await findNoteInFolder(folderId, REPORT_NOTE_TITLE);
		const body = buildTableBody(noteId ? await fetchNoteBody(noteId) : '', rows);
		if (noteId) {
			await updateNoteBody(noteId, body);
			await logInfo(`Rapport "${REPORT_NOTE_TITLE}" mis à jour (${noteId}) : ${rows.length} ligne(s) ajoutée(s).`);
		} else {
			const createdId = await createNote(REPORT_NOTE_TITLE, body, folderId);
			await logInfo(`Rapport "${REPORT_NOTE_TITLE}" créé (${createdId}) : ${rows.length} ligne(s).`);
		}
		return folderId;
	} catch (error) {
		await logWarn('Impossible de mettre à jour le rapport des ressources introuvables', error);
		return null;
	}
}
