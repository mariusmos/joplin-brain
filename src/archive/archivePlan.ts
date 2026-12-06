// Archivage des notes : logique pure (sans `api`), testable isolément comme structurePlan.ts.
// Le carnet d'archive est décrit par un format de chemin (réglage), ex. "Archives/archive_{YYYY}",
// dont les variables de date sont remplacées puis chaque segment cherché sous le précédent.

export const DEFAULT_ARCHIVE_FORMAT = 'Archives/archive_{YYYY}';

/** Remplace {YYYY}, {YY}, {MM}, {DD} (ou <YYYY>, ...) par la date donnée, en heure locale, et
 * découpe le chemin sur "/". Les segments vides sont ignorés ; un format vide donne le format par
 * défaut. */
export function archivePathSegments(format: string, date: Date): string[] {
	const values: Record<string, string> = {
		YYYY: String(date.getFullYear()),
		YY: String(date.getFullYear()).slice(-2),
		MM: String(date.getMonth() + 1).padStart(2, '0'),
		DD: String(date.getDate()).padStart(2, '0'),
	};
	const source = format.trim() || DEFAULT_ARCHIVE_FORMAT;
	const path = source.replace(/[{<](YYYY|YY|MM|DD)[}>]/g, (_, key: string) => values[key]);
	return path.split('/').map((segment) => segment.trim()).filter(Boolean);
}

/** Étiquette posée sur une note archivée : "ntbk: <carnet d'origine>". null si la note n'avait pas
 * de carnet (titre vide). */
export function originNotebookTag(folderTitle: string | undefined): string | null {
	const title = (folderTitle ?? '').trim();
	return title ? `ntbk: ${title}` : null;
}

export interface ArchiveFolder {
	id: string;
	title: string;
	parent_id: string;
}

export interface ResolvedPath {
	/** Carnet final, s'il existe déjà. */
	folderId?: string;
	/** Nombre de segments déjà existants, depuis la racine. */
	existingDepth: number;
	/** Carnet sous lequel créer le premier segment manquant ('' = racine). */
	parentId: string;
}

function normalize(title: string): string {
	return title.trim().toLowerCase();
}

/** Cherche le chemin depuis la racine, segment par segment, sans tenir compte de la casse ni des
 * espaces autour des noms (comme la note Structure). Entre deux carnets frères de même nom, le
 * premier (par id) est retenu, pour que tous les appareils choisissent le même. */
export function resolveFolderPath(folders: ArchiveFolder[], segments: string[]): ResolvedPath {
	let parentId = '';
	for (let depth = 0; depth < segments.length; depth++) {
		const match = folders
			.filter((folder) => (folder.parent_id || '') === parentId && normalize(folder.title) === normalize(segments[depth]))
			.sort((a, b) => a.id.localeCompare(b.id))[0];
		if (!match) return { existingDepth: depth, parentId };
		parentId = match.id;
	}
	return { folderId: parentId || undefined, existingDepth: segments.length, parentId };
}
