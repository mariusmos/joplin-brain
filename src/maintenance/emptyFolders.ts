// Suppression des carnets vides : envoie à la Corbeille chaque carnet sans note dont les
// sous-carnets sont eux-mêmes vides, et ajoute une ligne à la note "Journal organisation" du
// notebook "Organisation - <profil>" (voir journal.ts). Passe uniquement par l'API Data : disponible aussi sur mobile.
//
// Carnets jamais supprimés, même vides : le notebook "Organisation - <profil>", celui de
// "Rattacher les notes sans notebook" ("! Inbox" par défaut), et, si la note Structure existe, son
// Inbox et les carnets racine qu'elle liste. Sinon une structure tout juste créée, encore vide,
// disparaîtrait au passage suivant.

import { fetchFoldersWithParent, fetchNoteParents, folderHasNotes, moveFolderToTrash } from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { findFoldersByName } from './carnetRecoveryPlan';
import { planEmptyFolders } from './emptyFoldersPlan';
import { appendJournal } from './journal';
import { getSettings } from './settings';
import { loadStructure } from './structureEnforcement';
import { checkSyncGuard, syncStartedSince } from './syncGuard';

export interface EmptyFoldersResult {
	/** Chemins complets des carnets envoyés à la Corbeille. */
	deleted: string[];
	errors: number;
	/** Opération non lancée par le garde-fou synchro (voir syncGuard.ts). */
	skippedReason?: string;
	/** Carnets laissés parce qu'une synchro a démarré pendant l'opération. */
	interruptedRemaining?: number;
	/** Carnets gardés : plus vides au moment de la suppression, ou sous-carnet gardé. */
	kept: number;
}

export function emptyFoldersSummary(result: EmptyFoldersResult): string {
	if (result.skippedReason) return `non lancé : ${result.skippedReason}.`;
	const parts = [
		result.deleted.length
			? `${result.deleted.length} carnet(s) vide(s) envoyé(s) à la Corbeille : ${result.deleted.map((path) => `"${path}"`).join(', ')}.`
			: 'aucun carnet vide.',
	];
	if (result.interruptedRemaining) {
		parts.push(`Arrêté : une synchronisation a démarré, ${result.interruptedRemaining} carnet(s) laissé(s) pour un prochain passage.`);
	}
	if (result.kept) parts.push(`${result.kept} carnet(s) gardé(s) : plus vide(s) au moment de la suppression.`);
	if (result.errors) parts.push(`${result.errors} erreur(s), voir le log.`);
	return parts.join(' ');
}

/** `interactive` : commande manuelle, qui peut lancer une synchro avant de commencer (voir
 * syncGuard.ts) ; `notify` lui affiche les messages d'attente. */
export async function deleteEmptyFolders(
	interactive: boolean,
	notify?: (message: string) => Promise<void>,
): Promise<EmptyFoldersResult> {
	const guard = await checkSyncGuard(interactive, notify);
	if (!guard.ok) {
		await logInfo(`Carnets vides : non lancé, ${guard.reason}.`);
		return { deleted: [], errors: 0, kept: 0, skippedReason: guard.reason };
	}

	const folders = await fetchFoldersWithParent();
	const { folderTitle, structure } = await loadStructure(folders);
	const { orphanNotesFolder } = await getSettings();

	const protectedIds = new Set<string>();
	for (const name of [folderTitle, orphanNotesFolder, ...(structure?.inboxes ?? [])]) {
		for (const folder of findFoldersByName(folders, name)) protectedIds.add(folder.id);
	}
	// Même définition de la racine que structurePlan.ts : sans parent, ou parent introuvable.
	const ids = new Set(folders.map((folder) => folder.id));
	const roots = folders.filter((folder) => !folder.parent_id || !ids.has(folder.parent_id));
	for (const name of structure?.notebooks ?? []) {
		for (const folder of findFoldersByName(roots, name)) protectedIds.add(folder.id);
	}

	// Toutes les notes comptent, copies en conflit comprises : un carnet qui en contient une n'est
	// pas vide.
	const noteCounts = new Map<string, number>();
	for (const note of await fetchNoteParents()) noteCounts.set(note.parent_id, (noteCounts.get(note.parent_id) ?? 0) + 1);

	const result: EmptyFoldersResult = { deleted: [], errors: 0, kept: 0 };
	const plan = planEmptyFolders(folders, noteCounts, protectedIds);
	const deletedIds = new Set<string>();
	for (const [index, { folder, path }] of plan.entries()) {
		if (syncStartedSince(guard.startCount)) {
			result.interruptedRemaining = plan.length - index;
			await logInfo(`Carnets vides : synchronisation démarrée, arrêt avec ${result.interruptedRemaining} carnet(s) restant(s).`);
			break;
		}
		// Un sous-carnet gardé (note arrivée, ou suppression en échec) partirait à la Corbeille avec
		// son parent : le parent est gardé aussi. Les sous-carnets passent avant leur parent (voir
		// planEmptyFolders), et tous font partie du plan, sinon le parent n'y serait pas.
		const keptChild = folders.some((child) => child.parent_id === folder.id && !deletedIds.has(child.id));
		if (keptChild || await folderHasNotes(folder.id)) {
			result.kept += 1;
			await logInfo(`Carnets vides : "${path}" (${folder.id}) gardé, plus vide au moment de la suppression.`);
			continue;
		}
		try {
			await moveFolderToTrash(folder.id);
			deletedIds.add(folder.id);
			result.deleted.push(path);
			await logInfo(`Carnets vides : "${path}" (${folder.id}) envoyé à la Corbeille.`);
		} catch (error) {
			result.errors += 1;
			await logWarn(`Carnets vides : suppression de "${path}" (${folder.id}) impossible`, error);
		}
	}

	if (result.deleted.length) {
		await appendJournal(
			'Supprimer les carnets vides',
			`${result.deleted.length} carnet(s) envoyé(s) à la Corbeille : ${result.deleted.map((path) => `"${path}"`).join(', ')}`
				+ (result.interruptedRemaining ? ` (arrêté par une synchronisation, ${result.interruptedRemaining} restant(s))` : ''),
		);
	}
	return result;
}
