// Notes dont les resources ont été contrôlées sur cet appareil : c'est ce qui définit le périmètre du
// contrôle suivant (voir scope.ts). Aucune étiquette ne marque une note "OK" : les étiquettes sont
// synchronisées, alors qu'une note correcte sur un appareil peut y arriver sans sa resource.
//
// Bureau : fichier JSON dans `joplin.plugins.dataDir()`. Mobile (pas d'accès aux fichiers) : réglage
// masqué. Dans les deux cas propre à l'appareil et au profil, jamais synchronisé.

import joplin from 'api';
import * as path from 'path';
import { fs, isDesktop } from '../platform';
import { logError } from '../pluginLogger';
import { KEY_CHECKED_NOTES } from './settings';

const FILE_NAME = 'checked-notes.json';

async function filePath(): Promise<string> {
	return path.join(await joplin.plugins.dataDir(), FILE_NAME);
}

async function readRaw(): Promise<string> {
	if (await isDesktop()) return fs.readFileSync(await filePath(), 'utf8');
	return String((await joplin.settings.value(KEY_CHECKED_NOTES)) || '[]');
}

/** Ids des notes contrôlées ici ; ensemble vide au premier lancement. */
export async function loadCheckedHere(): Promise<Set<string>> {
	try {
		const ids = JSON.parse(await readRaw()) as string[];
		return new Set(Array.isArray(ids) ? ids : []);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
			await logError('Contrôle des ressources : liste des notes contrôlées illisible, toutes les notes seront contrôlées.', error);
		}
		return new Set();
	}
}

/** Écrit l'ensemble, limité aux notes encore vivantes. */
export async function saveCheckedHere(ids: Set<string>, liveIds: Set<string>): Promise<void> {
	const raw = JSON.stringify([...ids].filter((id) => liveIds.has(id)));
	try {
		if (await isDesktop()) fs.writeFileSync(await filePath(), raw, 'utf8');
		else await joplin.settings.setValue(KEY_CHECKED_NOTES, raw);
	} catch (error) {
		await logError('Contrôle des ressources : enregistrement de la liste des notes contrôlées impossible.', error);
	}
}
