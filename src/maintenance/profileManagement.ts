// Gestion de profile : note "Gestion de profile" dans le notebook "Organisation - <profil>", avec
// l'historique "Statut synchro / total" (ordinateur, profil, date, synchronisés / total par
// catégorie). La note est partagée par tous les postes qui synchronisent ce profil : chacun y
// ajoute sa ligne.
//
// Aucune API plugin n'expose l'état de synchronisation : les compteurs sont lus dans
// `database.sqlite`, en **lecture seule** (`sqlite3` fourni par `joplin.require`, Desktop
// uniquement), avec les mêmes requêtes que l'écran "Statut de la synchronisation" de Joplin
// (ReportService) : pour chaque catégorie (notes, notebooks, ressources...), synchronisés =
// lignes `sync_items` de la cible de synchro active pour ce type ; total = toutes les lignes de la
// table correspondante. Une lecture ne gêne pas Joplin, contrairement à une écriture ou un VACUUM
// (voir triggerSynchronization.ts).

import joplin from 'api';
import * as path from 'path';
import {
	createNote,
	fetchNoteBody,
	findNotesInFolder,
	moveNoteToTrash,
	getCurrentProfileName,
	getOrCreateFolder,
	updateNoteBody,
} from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { formatDateCET } from '../checkResources/missingResourcesReport';
import { getComputerName } from './pluginsInventory';
import { Column, mergeBodies, SyncStatusRow, updateBody } from './profileStatusTable';

const NOTE_TITLE = 'Gestion de profile';

// Catégories de l'écran "Statut de la synchronisation" : colonne du tableau, table SQLite et
// ModelType côté Joplin (packages/lib/BaseModel.ts).
const ITEM_CATEGORIES: { column: Column; table: string; itemType: number }[] = [
	{ column: 'Note', table: 'notes', itemType: 1 },
	{ column: 'Folder', table: 'folders', itemType: 2 },
	{ column: 'Resource', table: 'resources', itemType: 4 },
	{ column: 'Tag', table: 'tags', itemType: 5 },
	{ column: 'NoteTag', table: 'note_tags', itemType: 6 },
	{ column: 'Revision', table: 'revisions', itemType: 13 },
];

interface SyncCount {
	/** null si aucune cible de synchro n'est configurée. */
	synced: number | null;
	total: number;
}

function formatCount({ synced, total }: SyncCount): string {
	return `${synced ?? '—'}/${total}`;
}

export interface ProfileManagementResult {
	row: SyncStatusRow;
}

interface SqliteDatabase {
	get(sql: string, params: unknown[], callback: (error: Error | null, row: Record<string, number>) => void): void;
	close(callback?: (error: Error | null) => void): void;
}

function openReadOnly(file: string): Promise<SqliteDatabase> {
	const sqlite3 = joplin.require('sqlite3');
	return new Promise((resolve, reject) => {
		const db: SqliteDatabase = new sqlite3.Database(file, sqlite3.OPEN_READONLY, (error: Error | null) =>
			(error ? reject(error) : resolve(db)));
	});
}

function selectCount(db: SqliteDatabase, sql: string, params: unknown[] = []): Promise<number> {
	return new Promise((resolve, reject) => {
		db.get(sql, params, (error, row) => (error ? reject(error) : resolve(Number(row?.total ?? 0))));
	});
}

/** Éléments synchronisés vers la cible active et total, par catégorie, plus la somme ("Total"). */
async function readSyncCounts(profileDir: string): Promise<Map<Column, SyncCount>> {
	const syncTarget = Number(await joplin.settings.globalValue('sync.target')) || 0;
	const db = await openReadOnly(path.join(profileDir, 'database.sqlite'));
	try {
		const counts = new Map<Column, SyncCount>();
		const sum: SyncCount = { synced: syncTarget ? 0 : null, total: 0 };
		for (const { column, table, itemType } of ITEM_CATEGORIES) {
			const total = await selectCount(db, `SELECT count(*) AS total FROM ${table}`);
			const synced = syncTarget
				? await selectCount(
					db,
					'SELECT count(*) AS total FROM sync_items WHERE sync_target = ? AND item_type = ?',
					[syncTarget, itemType],
				)
				: null;
			counts.set(column, { synced, total });
			sum.total += total;
			if (sum.synced !== null && synced !== null) sum.synced += synced;
		}
		counts.set('Total', sum);
		return counts;
	} finally {
		db.close();
	}
}

/** Ajoute une ligne à la note "Gestion de profile", créée au besoin. Retourne null en cas
 * d'erreur (détail dans le log), sans faire échouer le reste de Maintenance générale. */
export async function updateProfileManagement(): Promise<ProfileManagementResult | null> {
	try {
		const profileDir = (await joplin.settings.globalValue('profileDir')) as string;
		const counts = await readSyncCounts(profileDir);
		const row: SyncStatusRow = {
			System: getComputerName(),
			Profile: path.basename(profileDir),
			Date: formatDateCET(new Date()),
		};
		for (const [column, count] of counts) row[column] = formatCount(count);
		const noSyncTarget = counts.get('Total')?.synced === null;

		const folderId = await getOrCreateFolder(`Organisation - ${await getCurrentProfileName()}`);
		const [noteId, ...duplicateIds] = await findNotesInFolder(folderId, NOTE_TITLE);
		if (noteId) {
			let body = await fetchNoteBody(noteId);
			if (duplicateIds.length) {
				// Doublons créés par deux appareils : leurs lignes rejoignent la note la plus ancienne.
				body = mergeBodies(body, await Promise.all(duplicateIds.map(fetchNoteBody)));
			}
			await updateNoteBody(noteId, updateBody(body, row));
			for (const duplicateId of duplicateIds) {
				await moveNoteToTrash(duplicateId);
				await logInfo(`Gestion de profile : note en double ${duplicateId} fusionnée dans ${noteId}, puis mise à la Corbeille.`);
			}
		} else {
			await createNote(NOTE_TITLE, updateBody('', row), folderId);
		}

		await logInfo(
			`Gestion de profile : ${row.System} (${row.Profile}), synchronisés/total = `
			+ ITEM_CATEGORIES.map(({ column }) => `${column} ${row[column]}`).join(', ')
			+ `, Total ${row.Total}` + (noSyncTarget ? ' (aucune cible de synchro configurée).' : '.'),
		);
		return { row };
	} catch (error) {
		await logWarn('Gestion de profile : échec', error);
		return null;
	}
}
