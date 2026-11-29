// Structure enforcement : la note "Structure" du notebook "Organisation - <profil>" liste les
// carnets autorisés à la racine (`Notebook: <nom>`) et le carnet de rangement (`Inbox: <nom>`).
// Tout autre carnet racine est déplacé, avec son contenu, dans l'Inbox. Chaque passage qui déplace
// au moins un carnet ajoute une ligne à la note "Journal organisation" (voir journal.ts). Passe uniquement par l'API
// Data : disponible aussi sur mobile.

import {
	fetchFoldersWithParent,
	fetchNoteBody,
	findNotesInFolder,
	getCurrentProfileName,
	getOrCreateFolder,
	moveFolder,
} from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { findFoldersByName } from './carnetRecoveryPlan';
import { appendJournal } from './journal';
import { archiveRootTitle } from '../archive/archive';
import { NotebookFolder } from './notebookTable';
import { parseStructure, planStructure, Structure } from './structurePlan';

const STRUCTURE_NOTE_TITLE = 'Structure';

export type StructureEnforcementResult =
	| { status: 'noStructureNote'; folderTitle: string }
	| { status: 'invalidInbox'; inboxCount: number }
	| { status: 'emptyStructure' }
	| { status: 'done'; inbox: string; moved: string[]; blocked: string[]; missing: string[]; errors: number };

function quoteList(names: string[]): string {
	return names.map((name) => `"${name}"`).join(', ');
}

/** Message court, pour un toast, et repris dans le log de Maintenance générale. */
export function structureSummary(result: StructureEnforcementResult): string {
	switch (result.status) {
	case 'noStructureNote':
		return `note "${STRUCTURE_NOTE_TITLE}" introuvable dans "${result.folderTitle}", rien à faire.`;
	case 'invalidInbox':
		return result.inboxCount === 0
			? 'aucune ligne "Inbox:" dans la note Structure, rien à faire.'
			: `${result.inboxCount} lignes "Inbox:" dans la note Structure (une seule attendue), rien à faire.`;
	case 'emptyStructure':
		return 'aucune ligne "Notebook:" dans la note Structure, rien à faire.';
	case 'done': {
		const parts = [
			result.moved.length
				? `${result.moved.length} carnet(s) déplacé(s) dans "${result.inbox}" : ${quoteList(result.moved)}.`
				: 'structure respectée, aucun carnet déplacé.',
		];
		if (result.missing.length) parts.push(`Introuvables à la racine : ${quoteList(result.missing)}.`);
		if (result.blocked.length) parts.push(`Non déplacés (contiennent "${result.inbox}") : ${quoteList(result.blocked)}.`);
		if (result.errors) parts.push(`${result.errors} erreur(s), voir le log.`);
		return parts.join(' ');
	}
	}
}


export interface LoadedStructure {
	folderTitle: string;
	/** Notebook "Organisation - <profil>", s'il existe. */
	profileFolder?: NotebookFolder;
	/** null si la note Structure est introuvable. */
	structure: Structure | null;
}

/** Lit la note Structure sans rien créer. Partagé avec emptyFolders.ts, qui protège les carnets
 * qu'elle liste. */
export async function loadStructure(folders: NotebookFolder[]): Promise<LoadedStructure> {
	const folderTitle = `Organisation - ${await getCurrentProfileName()}`;
	const profileFolder = folders.find((folder) => folder.title === folderTitle);
	const [noteId, ...duplicateIds] = profileFolder ? await findNotesInFolder(profileFolder.id, STRUCTURE_NOTE_TITLE) : [];
	if (!noteId) return { folderTitle, profileFolder, structure: null };
	if (duplicateIds.length) {
		await logWarn(`Structure : ${duplicateIds.length + 1} notes "${STRUCTURE_NOTE_TITLE}", seule ${noteId} est utilisée.`);
	}
	return { folderTitle, profileFolder, structure: parseStructure(await fetchNoteBody(noteId)) };
}

export async function enforceStructure(): Promise<StructureEnforcementResult> {
	let folders = await fetchFoldersWithParent();
	const { folderTitle, profileFolder, structure } = await loadStructure(folders);
	if (!profileFolder || !structure) return { status: 'noStructureNote', folderTitle };

	if (structure.ignored.length) {
		await logWarn(`Structure enforcement : lignes ignorées dans la note Structure :\n${structure.ignored.join('\n')}`);
	}
	if (structure.inboxes.length !== 1) return { status: 'invalidInbox', inboxCount: structure.inboxes.length };
	if (structure.notebooks.length === 0) return { status: 'emptyStructure' };

	const inbox = structure.inboxes[0];
	const inboxMatches = findFoldersByName(folders, inbox);
	let inboxId = (inboxMatches.find((folder) => !folder.parent_id) ?? inboxMatches[0])?.id;
	if (!inboxId) {
		inboxId = await getOrCreateFolder(inbox);
		await logInfo(`Structure enforcement : carnet Inbox "${inbox}" créé (${inboxId}).`);
		folders = await fetchFoldersWithParent();
	}

	// Carnet racine des archives (ex. "Archives") : jamais déplacé, sinon l'archivage suivant en
	// recréerait un autre à la racine (voir archive/archive.ts).
	const archiveRoot = await archiveRootTitle();
	const archiveRootIds = archiveRoot
		? findFoldersByName(folders.filter((folder) => !folder.parent_id), archiveRoot).map((folder) => folder.id)
		: [];
	const plan = planStructure(folders, structure, inboxId, [inboxId, profileFolder.id, ...archiveRootIds]);
	const moved: string[] = [];
	let errors = 0;
	for (const folder of plan.toMove) {
		try {
			await moveFolder(folder.id, inboxId);
			moved.push(folder.title);
			await logInfo(`Structure enforcement : "${folder.title}" (${folder.id}) déplacé dans "${inbox}".`);
		} catch (error) {
			errors += 1;
			await logWarn(`Structure enforcement : déplacement de "${folder.title}" (${folder.id}) impossible`, error);
		}
	}

	if (moved.length) {
		await appendJournal('Structure enforcement', `${moved.length} carnet(s) déplacé(s) dans "${inbox}" : ${quoteList(moved)}`);
	}

	return { status: 'done', inbox, moved, blocked: plan.blocked.map((folder) => folder.title), missing: plan.missing, errors };
}
