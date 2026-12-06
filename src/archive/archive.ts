// Archivage des notes : déplace chaque note dans le carnet d'archive (réglage "Carnet d'archive",
// ex. Archives/archive_{YYYY}), en créant les carnets manquants. Voir archivePlan.ts pour le calcul
// du chemin et la recherche des carnets existants. Chaque note déplacée reçoit l'étiquette
// "ntbk: <carnet d'origine>".

import joplin from 'api';
import { addTagToNote, fetchFoldersWithParent, fetchTagsCache, getOrCreateTag, moveNoteToFolder } from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { appendJournal } from '../maintenance/journal';
import { ArchiveFolder, archivePathSegments, originNotebookTag, resolveFolderPath } from './archivePlan';
import { ArchiveSettings, getSettings } from './settings';

export interface ArchiveResult {
	/** Chemin du carnet d'archive -> titres des notes déplacées. */
	moved: Map<string, string[]>;
	alreadyArchived: number;
	errors: number;
}

interface ArchivedNote {
	id: string;
	title: string;
	parent_id: string;
	user_created_time: number;
	user_updated_time: number;
}

function noteDate(note: ArchivedNote, settings: ArchiveSettings): Date {
	if (settings.dateSource === 'created' && note.user_created_time) return new Date(note.user_created_time);
	if (settings.dateSource === 'updated' && note.user_updated_time) return new Date(note.user_updated_time);
	return new Date();
}

/** Id du carnet au chemin donné, créé (avec ses parents manquants) s'il n'existe pas. `folders` est
 * complété avec les carnets créés, pour les notes suivantes. */
async function ensureFolder(folders: ArchiveFolder[], segments: string[]): Promise<string> {
	const resolved = resolveFolderPath(folders, segments);
	if (resolved.folderId) return resolved.folderId;
	let parentId = resolved.parentId;
	for (const title of segments.slice(resolved.existingDepth)) {
		const created = (await joplin.data.post(['folders'], null, { title, parent_id: parentId })) as { id: string };
		folders.push({ id: created.id, title, parent_id: parentId });
		await logInfo(`Archivage : carnet "${title}" créé (${created.id}).`);
		parentId = created.id;
	}
	return parentId;
}

/** Pose "ntbk: <carnet d'origine>" sur la note. Un échec n'annule pas l'archivage : il est seulement
 * consigné dans le log. */
async function tagOriginNotebook(note: ArchivedNote, folders: ArchiveFolder[], tagsCache: Map<string, string>): Promise<void> {
	const tagTitle = originNotebookTag(folders.find((folder) => folder.id === note.parent_id)?.title);
	if (!tagTitle) return;
	try {
		await addTagToNote(await getOrCreateTag(tagTitle, tagsCache), note.id);
	} catch (error) {
		await logWarn(`Archivage : étiquette "${tagTitle}" non posée sur "${note.title}" (${note.id})`, error);
	}
}

/** Titre (tel que réglé) du premier carnet du chemin d'archive, ex. "Archives" : exempté de
 * Structure enforcement (voir structureEnforcement.ts). */
export async function archiveRootTitle(): Promise<string> {
	return archivePathSegments((await getSettings()).format, new Date())[0] ?? '';
}

export async function archiveNotes(noteIds: string[]): Promise<ArchiveResult> {
	const settings = await getSettings();
	const folders: ArchiveFolder[] = await fetchFoldersWithParent();
	const result: ArchiveResult = { moved: new Map(), alreadyArchived: 0, errors: 0 };
	let tagsCache: Map<string, string> | undefined;

	for (const noteId of noteIds) {
		try {
			const note = (await joplin.data.get(['notes', noteId], {
				fields: ['id', 'title', 'parent_id', 'user_created_time', 'user_updated_time'],
			})) as ArchivedNote;
			const segments = archivePathSegments(settings.format, noteDate(note, settings));
			const path = segments.join('/');
			const folderId = await ensureFolder(folders, segments);
			if (note.parent_id === folderId) {
				result.alreadyArchived += 1;
				continue;
			}
			await moveNoteToFolder(note.id, folderId);
			tagsCache ??= await fetchTagsCache();
			await tagOriginNotebook(note, folders, tagsCache);
			result.moved.set(path, [...(result.moved.get(path) ?? []), note.title]);
			await logInfo(`Archivage : "${note.title}" (${note.id}) déplacée dans "${path}".`);
		} catch (error) {
			result.errors += 1;
			await logWarn(`Archivage : note ${noteId} non archivée`, error);
		}
	}

	for (const [path, titles] of result.moved) {
		await appendJournal('Archivage', `${titles.length} note(s) archivée(s) dans "${path}" : ${titles.map((t) => `"${t}"`).join(', ')}`);
	}
	return result;
}

export function archiveSummary(result: ArchiveResult): string {
	const parts: string[] = [];
	for (const [path, titles] of result.moved) {
		parts.push(titles.length === 1 ? `"${titles[0]}" archivée dans ${path}` : `${titles.length} notes archivées dans ${path}`);
	}
	if (result.alreadyArchived) parts.push(`${result.alreadyArchived} déjà archivée(s)`);
	if (result.errors) parts.push(`${result.errors} erreur(s), voir organisation-tools.log`);
	return parts.join(' ; ') || 'aucune note archivée';
}
