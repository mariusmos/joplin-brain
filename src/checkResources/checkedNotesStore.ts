// Notes dont les resources ont été contrôlées sur cet appareil. Les étiquettes "/auto/rsrcs ok" et
// "/auto/rsrcs manquantes" sont synchronisées, les fichiers des resources ne le sont pas toujours :
// une note étiquetée "ok" sur un autre appareil peut arriver ici sans sa resource. Une note
// classifiée qui n'est pas dans ce fichier est donc recontrôlée une fois (voir scope.ts).
//
// Fichier JSON dans `joplin.plugins.dataDir()`, propre à l'appareil et au profil, jamais
// synchronisé. Sur mobile, pas de fichier : undefined, et les étiquettes font foi comme avant.

import joplin from 'api';
import * as path from 'path';
import { fs, isDesktop } from '../platform';
import { logError } from '../pluginLogger';

const FILE_NAME = 'checked-notes.json';

async function filePath(): Promise<string> {
	return path.join(await joplin.plugins.dataDir(), FILE_NAME);
}

/** Ids des notes contrôlées ici ; ensemble vide au premier lancement ; undefined sur mobile. */
export async function loadCheckedHere(): Promise<Set<string> | undefined> {
	if (!(await isDesktop())) return undefined;
	try {
		const ids = JSON.parse(fs.readFileSync(await filePath(), 'utf8')) as string[];
		return new Set(Array.isArray(ids) ? ids : []);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
			await logError('Contrôle des ressources : fichier des notes contrôlées illisible, toutes les notes classifiées seront recontrôlées.', error);
		}
		return new Set();
	}
}

/** Écrit l'ensemble, limité aux notes encore vivantes. */
export async function saveCheckedHere(ids: Set<string>, liveIds: Set<string>): Promise<void> {
	if (!(await isDesktop())) return;
	try {
		fs.writeFileSync(await filePath(), JSON.stringify([...ids].filter((id) => liveIds.has(id))), 'utf8');
	} catch (error) {
		await logError('Contrôle des ressources : écriture du fichier des notes contrôlées impossible.', error);
	}
}
