// Boîte d'arrivée des transferts (voir transfer.ts) : à l'ouverture du profil, puis toutes les
// 30 s, importe chaque fichier .jex déposé dans `<dataDir>/transfer-inbox`, du plus ancien au plus
// récent, puis le range dans `done/` (importé) ou `failed/` (aucun carnet apparu). Bureau
// uniquement.
//
// La commande Joplin `importFrom` ne lève pas d'erreur en cas d'échec (elle affiche sa propre
// boîte) : la réussite se vérifie donc par l'apparition d'au moins un nouveau carnet.

import joplin from 'api';
import * as path from 'path';
import { ToastType } from 'api/types';
import { fetchFolders } from '../joplinDataClient';
import { fs } from '../platform';
import { logInfo, logWarn } from '../pluginLogger';
import { appendJournal } from '../maintenance/journal';
import { INBOX_DIR_NAME } from './transferPlan';

const POLL_INTERVAL_MS = 30_000;
let running = false;

function moveTo(file: string, subDir: string): void {
	const dir = path.join(path.dirname(file), subDir);
	fs.mkdirSync(dir, { recursive: true });
	fs.renameSync(file, path.join(dir, path.basename(file)));
}

async function importFile(file: string): Promise<void> {
	const name = path.basename(file);
	const before = new Set((await fetchFolders()).map((f) => f.id));
	await joplin.commands.execute('importFrom', {
		sourcePath: file,
		sourceType: 'file',
		destinationFolderId: null,
		importFormat: 'jex',
		outputFormat: 'md',
	});
	const added = (await fetchFolders()).filter((f) => !before.has(f.id));
	if (added.length) {
		moveTo(file, 'done');
		const titles = added.map((f) => `"${f.title}"`).join(', ');
		await logInfo(`Transfert : ${name} importé (${added.length} carnet(s) : ${titles}).`);
		await appendJournal('Transfert', `Import de ${name} : ${titles}`);
		await joplin.views.dialogs.showToast({ message: `Transfert : carnet importé (${titles}).`, type: ToastType.Success, duration: 8000 });
	} else {
		moveTo(file, 'failed');
		await logWarn(`Transfert : ${name} importé sans nouveau carnet, rangé dans ${INBOX_DIR_NAME}/failed.`);
		await joplin.views.dialogs.showToast({ message: `Transfert : échec de l'import de ${name}, voir organisation-tools.log.`, type: ToastType.Error, duration: 8000 });
	}
}

export async function processInbox(): Promise<void> {
	if (running) return;
	running = true;
	try {
		const dir = path.join(await joplin.plugins.dataDir(), INBOX_DIR_NAME);
		if (!fs.existsSync(dir)) return;
		const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.jex')).sort();
		for (const f of files) {
			const file = path.join(dir, f);
			try {
				await importFile(file);
			} catch (error) {
				await logWarn(`Transfert : import de ${f} impossible`, error);
				try { moveTo(file, 'failed'); } catch { /* reste dans la boîte, réessayé au prochain passage */ }
			}
		}
	} catch (error) {
		await logWarn('Transfert : lecture de la boîte d\'arrivée impossible', error);
	} finally {
		running = false;
	}
}

/** Premier passage peu après le démarrage (Joplin finit de charger), puis toutes les 30 s. */
export function startInboxWatch(): void {
	setTimeout(() => void processInbox(), 10_000);
	setInterval(() => void processInbox(), POLL_INTERVAL_MS);
}
