// Client API Data, portage direct des méthodes pertinentes de JoplinClient (joplin_utils.py) vers
// `joplin.data.*`. Contrairement au script Python (appels HTTP authentifiés par token), ces
// appels s'exécutent dans le processus du plugin, sans authentification à fournir. Partagé entre
// les modules Check Resources (voir specs/joplin_check_resources_plugin_plan.md, livrable 4) et
// Deduplication (specs/joplin_organisation_tools_plugin_plan.md, livrable 3).
//
// Inconnues levées par lecture du code source réel de Joplin
// (packages/lib/services/plugins/api/JoplinData.ts et packages/lib/services/rest/, branche
// `dev` du dépôt laurent22/joplin), et par vérification empirique contre une instance réelle :
// - `joplin.data.get/post/put/delete` rejette avec une erreur dont la propriété `httpCode` vaut
//   404 quand l'élément demandé n'existe pas (classe ErrorNotFound, packages/lib/services/rest/
//   utils/errors.ts) — utilisé par `isNotFoundError` (voir ./joplinErrors.ts, isolé dans son
//   propre module pour rester testable sans dépendre de `api`, voir joplinErrors.ts). **Mais**
//   cette propriété ne survit pas à la frontière IPC Electron entre le bac à sable du plugin et le
//   processus qui héberge `Api.route()` sur Desktop — voir `isNotFoundError`, qui teste aussi
//   `error.message === 'Not Found'` en repli (bug réel rencontré et corrigé, voir le plan Check
//   Resources, section 6, point 2 : une hypothèse "confirmée par le code source" peut encore se
//   révéler fausse en conditions réelles).
// - Pas d'équivalent en process du `GET /resources/:id/file` en streaming utilisé par le script
//   Python pour vérifier qu'un fichier de resource est récupérable sans le télécharger :
//   `joplin.data.get([..., 'file'])` renverrait le contenu binaire complet en mémoire (lu depuis
//   le disque par la route REST elle-même), ce qui irait à l'encontre de l'optimisation
//   recherchée. `joplin.data.resourcePath(id)` (chemin de fichier local de la resource) + une
//   simple vérification d'existence de fichier est l'équivalent correct, sans jamais lire le
//   contenu — mais restreint cette fonctionnalité à Joplin Desktop (voir resourceFileAvailable
//   ci-dessous, décision actée dans le plan).
// - Aucun helper natif pour "étiquette existante ou à créer" ni "notes portant une étiquette" :
//   réimplémentés ci-dessous (getOrCreateTag, getNotesWithTag), sur le même modèle que
//   JoplinClient, à partir des routes `/tags`, `/tags/:id/notes` (confirmées par
//   packages/lib/services/rest/routes/tags.ts).
// - `DELETE /notes/:id?permanent=0` (suppression douce, voir moveNoteToTrash) : vérifié
//   empiriquement contre une instance Joplin réelle (note jetable créée puis supprimée pour
//   l'occasion, jamais une note de l'utilisateur) — la note disparaît immédiatement de
//   `GET /notes` (le listage par défaut utilisé par `fetchNoteSummaries`), mais reste directement
//   accessible par id (`GET /notes/:id`), avec `deleted_time` renseigné à un horodatage non nul.
//   `GET /notes?include_deleted=1` ne l'a en revanche **pas** fait réapparaître dans le listage
//   lors de ce test — paramètre à ne pas supposer fiable sans nouvelle vérification si jamais
//   utilisé ailleurs. Sans incidence sur ce plugin : le périmètre "notes vivantes" se calcule
//   toujours via `fetchNoteSummaries` (jamais via `noteExists`, qui renverrait `true` pour une
//   note en Corbeille).

import joplin from 'api';
import * as path from 'path';
import { fs, isDesktop } from './platform';
import { ReferenceChecker } from './classification';
import { isNotFoundError } from './joplinErrors';
import { fileInvalidReason, SMALL_FILE_BYTES } from './checkResources/fileValidity';

// Plafond imposé par l'API Joplin elle-même (voir ju.DEFAULT_PAGE_LIMIT, joplin_utils.py) :
// une valeur de `limit` supérieure lève une erreur côté Joplin (ErrorBadRequest).
const PAGE_LIMIT = 100;

interface PageResponse<T> {
	items: T[];
	has_more: boolean;
}

/** Récupère toutes les pages d'un endpoint Joplin paginé. Portage de
 * `JoplinClient.get_paginated` (joplin_utils.py). */
async function getPaginated<T>(path: string[], query: Record<string, unknown>): Promise<T[]> {
	const items: T[] = [];
	let page = 1;
	for (;;) {
		const response = (await joplin.data.get(path, { ...query, limit: PAGE_LIMIT, page })) as PageResponse<T>;
		items.push(...response.items);
		if (!response.has_more) break;
		page += 1;
	}
	return items;
}

// ---------------------------------------------------------------------------
// ReferenceChecker (implémentation réelle de l'interface du livrable 3)
// ---------------------------------------------------------------------------

/** Indique si une resource existe encore (métadonnée) dans Joplin. Portage de
 * `JoplinClient.resource_exists`. */
export async function resourceExists(resourceId: string): Promise<boolean> {
	try {
		await joplin.data.get(['resources', resourceId], { fields: ['id'] });
		return true;
	} catch (error) {
		if (isNotFoundError(error)) return false;
		throw error;
	}
}

/**
 * Indique si le fichier binaire d'une resource est présent sur le disque local, sans jamais lire
 * son contenu (seule une vérification d'existence de fichier est faite) — même optimisation que
 * `JoplinClient.resource_file_available` côté script Python (requête HTTP en streaming, corps de
 * la réponse jamais lu), pour ne jamais rapatrier une pièce jointe potentiellement volumineuse
 * juste pour vérifier sa présence.
 *
 * Sur bureau : s'appuie sur `joplin.data.resourcePath` (chemin de fichier local de la
 * resource, API plugin) puis `fs.existsSync` (module Node, disponible dans le processus des
 * plugins Joplin Desktop — voir le commentaire sur les modules natifs dans webpack.config.js).
 * Aucun équivalent connu n'existe côté Joplin Mobile, qui n'expose pas d'accès direct au système
 * de fichiers aux plugins (inconnue levée, voir l'en-tête de ce fichier).
 *
 * N'est appelé que pour un id dont `resourceExists` a déjà confirmé l'existence (voir
 * `classifyReference`, livrable 3) : une exception ici (resource supprimée entre-temps, ou
 * plateforme non supportée) est donc traitée comme "fichier non disponible" plutôt que de faire
 * échouer tout le contrôle pour une seule resource.
 */
export async function resourceFileAvailable(resourceId: string): Promise<boolean> {
	try {
		if (await isDesktop()) {
			const filePath = await joplin.data.resourcePath(resourceId);
			if (!fs.existsSync(filePath)) return false;
			// Un fichier présent n'est pas forcément la resource : voir checkResources/fileValidity.ts.
			const metadata = (await joplin.data.get(['resources', resourceId], {
				fields: ['size', 'encryption_blob_encrypted'],
			})) as { size?: number; encryption_blob_encrypted?: number };
			const actualSize = fs.statSync(filePath).size;
			const reason = fileInvalidReason({
				actualSize,
				expectedSize: Number(metadata.size) || 0,
				encrypted: Boolean(metadata.encryption_blob_encrypted),
				head: actualSize < SMALL_FILE_BYTES ? fs.readFileSync(filePath, 'utf8') : undefined,
			});
			if (reason) console.info(`Resource ${resourceId} : fichier invalide (${reason}).`);
			return !reason;
		}
		// Sur mobile, pas de `fs` : seule la route `file` le permet, en lisant le fichier entier.
		await joplin.data.get(['resources', resourceId, 'file']);
		return true;
	} catch {
		return false;
	}
}

/** Indique si une note existe encore. Portage de `JoplinClient.note_exists`. */
export async function noteExists(noteId: string): Promise<boolean> {
	try {
		await joplin.data.get(['notes', noteId], { fields: ['id'] });
		return true;
	} catch (error) {
		if (isNotFoundError(error)) return false;
		throw error;
	}
}

/** Implémentation réelle de `ReferenceChecker` (livrable 3), adossée à l'API Data de Joplin — à
 * passer à `classifyReference`/`classifyReferences` (livrable 5, orchestrateur). */
export const referenceChecker: ReferenceChecker = { resourceExists, resourceFileAvailable, noteExists };

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export interface NoteSummary {
	id: string;
	title: string;
}

/** Récupère toutes les notes vivantes (id, title), sans le corps — index léger. Portage de
 * `JoplinClient.fetch_note_summaries`. */
export async function fetchNoteSummaries(): Promise<NoteSummary[]> {
	return getPaginated<NoteSummary>(['notes'], { fields: 'id,title' });
}

/** Récupère le corps d'une note. Portage de `JoplinClient.fetch_note(id, fields="body")`. */
export async function fetchNoteBody(noteId: string): Promise<string> {
	const note = (await joplin.data.get(['notes', noteId], { fields: ['body'] })) as { body?: string };
	return note.body ?? '';
}

/** Notes vivantes avec leurs horodatages, sans le corps — index léger utilisé par le module
 * Deduplication (`dedupCache.ts`, dont la forme `NoteCachingInfo` est structurellement compatible
 * avec le type de retour ci-dessous, sans qu'il soit nécessaire de l'importer ici : ce fichier
 * reste indépendant des types propres à un module en particulier) pour déterminer quelles notes
 * ont changé depuis le dernier cache. Portage de `client.fetch_note_summaries(fields="id,title,
 * parent_id,created_time,updated_time")` (`run_caching`, joplin_dedup.py) — sans `parent_id` : le
 * cache de ce plugin ne stocke pas le notebook (n'existait que pour le rapport CSV, éliminé). */
export async function fetchNoteCachingInfo(): Promise<
	{ id: string; title: string; createdTime: number; updatedTime: number }[]
> {
	const notes = await getPaginated<{ id: string; title: string; created_time: number; updated_time: number }>(
		['notes'],
		{ fields: 'id,title,created_time,updated_time' },
	);
	return notes.map((note) => ({
		id: note.id,
		title: note.title,
		createdTime: note.created_time,
		updatedTime: note.updated_time,
	}));
}

/** Retourne les étiquettes (id, title) attachées à une note. Portage de
 * `JoplinClient.get_note_tags` — utilisé par le module Deduplication pour recopier les
 * étiquettes d'un doublon sur la note initiale avant de le déplacer en Corbeille. */
export async function getNoteTags(noteId: string): Promise<{ id: string; title: string }[]> {
	return getPaginated<{ id: string; title: string }>(['notes', noteId, 'tags'], { fields: 'id,title' });
}

/**
 * Déplace une note en Corbeille (suppression non définitive). Portage de
 * `JoplinClient.move_note_to_trash`. Comportement vérifié empiriquement contre une instance
 * Joplin réelle (voir l'en-tête de ce fichier) : la note disparaît immédiatement de
 * `fetchNoteSummaries`, mais reste accessible par id (avec `deleted_time` renseigné) — jamais
 * appelé deux fois sur le même id par l'orchestrateur de déduplication, donc pas de gestion
 * particulière d'un id déjà en Corbeille ici.
 */
export async function moveNoteToTrash(noteId: string): Promise<void> {
	await joplin.data.delete(['notes', noteId], { permanent: '0' });
}

/** Notes vivantes avec leur notebook parent et leur statut de conflit — utilisé par Maintenance
 * générale pour repérer les notes sans notebook (voir maintenance/orphanNotes.ts). */
export async function fetchNoteParents(): Promise<{ id: string; title: string; parent_id: string; is_conflict: number }[]> {
	return getPaginated<{ id: string; title: string; parent_id: string; is_conflict: number }>(
		['notes'],
		{ fields: 'id,title,parent_id,is_conflict' },
	);
}

/** Déplace une note dans un autre notebook. */
export async function moveNoteToFolder(noteId: string, folderId: string): Promise<void> {
	await joplin.data.put(['notes', noteId], null, { parent_id: folderId });
}

/** Récupère tous les notebooks (folders). Portage de `JoplinClient.fetch_folders` — utilisé par
 * le module Deduplication pour le titre de notebook (usage mineur, voir specs/
 * joplin_organisation_tools_plugin_plan.md, section 3). */
export async function fetchFolders(): Promise<{ id: string; title: string }[]> {
	return getPaginated<{ id: string; title: string }>(['folders'], { fields: 'id,title' });
}

/** Notebooks avec leur parent — utilisé par Maintenance générale (voir maintenance/notebookList.ts). */
export async function fetchFoldersWithParent(): Promise<{ id: string; title: string; parent_id: string }[]> {
	return getPaginated<{ id: string; title: string; parent_id: string }>(['folders'], { fields: 'id,title,parent_id' });
}

/** Déplace un notebook, avec son contenu, sous un autre notebook. */
export async function moveFolder(folderId: string, parentId: string): Promise<void> {
	await joplin.data.put(['folders', folderId], null, { parent_id: parentId });
}

/** Vrai si le notebook contient au moins une note (une seule demandée). */
export async function folderHasNotes(folderId: string): Promise<boolean> {
	const response = (await joplin.data.get(['folders', folderId, 'notes'], { fields: 'id', limit: 1 })) as PageResponse<{ id: string }>;
	return response.items.length > 0;
}

/** Envoie un notebook à la Corbeille, comme `moveNoteToTrash` : récupérable depuis Joplin. */
export async function moveFolderToTrash(folderId: string): Promise<void> {
	await joplin.data.delete(['folders', folderId], { permanent: '0' });
}

/** Crée ou récupère un notebook portant le titre donné. Portage de
 * `JoplinClient.get_or_create_folder` (joplin_utils.py). */
export async function getOrCreateFolder(title: string, parentId?: string): Promise<string> {
	const folders = await fetchFolders();
	for (const folder of folders) {
		if (folder.title === title) {
			return folder.id;
		}
	}

	const data: Record<string, unknown> = { title };
	if (parentId) {
		data.parent_id = parentId;
	}
	const created = (await joplin.data.post(['folders'], null, data)) as { id: string };
	return created.id;
}

/** Crée une nouvelle note dans un notebook (folder). */
export async function createNote(
	title: string,
	body: string,
	parentId: string,
): Promise<string> {
	const created = (await joplin.data.post(['notes'], null, {
		title,
		body,
		parent_id: parentId,
	})) as { id: string };
	return created.id;
}

/** Ids des notes du notebook portant exactement ce titre, de la plus ancienne à la plus récente.
 * Les copies en conflit sont ignorées : elles gardent le notebook et le titre de l'original. */
export async function findNotesInFolder(folderId: string, title: string): Promise<string[]> {
	const notes = await getPaginated<NoteSummary & { is_conflict: number; created_time: number }>(
		['folders', folderId, 'notes'],
		{ fields: 'id,title,is_conflict,created_time' },
	);
	return notes
		.filter((note) => note.title === title && !note.is_conflict)
		.sort((a, b) => a.created_time - b.created_time || a.id.localeCompare(b.id))
		.map((note) => note.id);
}

/** Id de la note la plus ancienne du notebook portant exactement ce titre, ou null. La plus
 * ancienne, pour que tous les appareils mettent à jour la même note s'il en existe plusieurs. */
export async function findNoteInFolder(folderId: string, title: string): Promise<string | null> {
	return (await findNotesInFolder(folderId, title))[0] ?? null;
}

export async function updateNoteBody(noteId: string, body: string): Promise<void> {
	await joplin.data.put(['notes', noteId], null, { body });
}

/** Récupère les métadonnées d'une ressource (title, filename, etc.). */
export async function getResourceMetadata(
	resourceId: string,
	fields: string = 'title,filename',
): Promise<Record<string, unknown>> {
	try {
		const metadata = (await joplin.data.get(['resources', resourceId], { fields })) as Record<
			string,
			unknown
		>;
		return metadata;
	} catch {
		return {};
	}
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

/** Cache {titre en minuscule -> id} pour toutes les étiquettes existantes. Portage de
 * `JoplinClient.fetch_tags_cache`. */
export async function fetchTagsCache(): Promise<Map<string, string>> {
	const tags = await getPaginated<{ id: string; title: string }>(['tags'], { fields: 'id,title' });
	return new Map(tags.map((tag) => [tag.title.toLowerCase(), tag.id]));
}

/** Retourne l'id de l'étiquette `title`, en la créant si besoin (cache par titre en minuscule,
 * mis à jour en place). Portage de `JoplinClient.get_or_create_tag` — sans le paramètre
 * `dry_run` : ce plugin n'a pas de mode simulation (voir specs/
 * joplin_check_resources_plugin_plan.md, section 1). */
export async function getOrCreateTag(title: string, cache: Map<string, string>): Promise<string> {
	const key = title.toLowerCase();
	const existingId = cache.get(key);
	if (existingId) return existingId;

	const created = (await joplin.data.post(['tags'], null, { title })) as { id: string };
	cache.set(key, created.id);
	return created.id;
}

/** Retourne l'ensemble des ids de notes portant l'étiquette donnée (vide si l'étiquette n'existe
 * pas dans le cache). Portage de `JoplinClient.get_notes_with_tag`. */
export async function getNotesWithTag(tagTitle: string, cache: Map<string, string>): Promise<Set<string>> {
	const tagId = cache.get(tagTitle.toLowerCase());
	if (!tagId) return new Set();
	const notes = await getPaginated<{ id: string }>(['tags', tagId, 'notes'], { fields: 'id' });
	return new Set(notes.map((note) => note.id));
}

/** Attache une étiquette à une note (ignore les erreurs mineures, ex. déjà attachée). Portage de
 * `JoplinClient.add_tag_to_note` — sans le paramètre `dry_run` (voir getOrCreateTag). */
export async function addTagToNote(tagId: string, noteId: string): Promise<void> {
	try {
		await joplin.data.post(['tags', tagId, 'notes'], null, { id: noteId });
	} catch {
		// Déjà attachée, ou erreur mineure : sans conséquence, comme côté script Python.
	}
}

/** Retire une étiquette d'une note (ignore les erreurs mineures, ex. déjà absente). Portage de
 * `JoplinClient.remove_tag_from_note`. */
export async function removeTagFromNote(tagId: string, noteId: string): Promise<void> {
	try {
		await joplin.data.delete(['tags', tagId, 'notes', noteId]);
	} catch {
		// Déjà absente, ou erreur mineure : sans conséquence, comme côté script Python.
	}
}

// ---------------------------------------------------------------------------
// Profile information
// ---------------------------------------------------------------------------

// Cibles de synchro identifiées par un compte : Nextcloud (5), WebDAV (6), Joplin Server (9) et
// Joplin Cloud (10), dont le compte est l'email. Les identifiants ne sont pas des réglages
// "secure" : `globalValue` les renvoie (le mot de passe, lui, reste `undefined`).
const SYNC_ACCOUNT_TARGETS = [5, 6, 9, 10];

/** Compte de la synchro configurée, ou null si aucune synchro n'utilise de compte. */
async function getSyncAccountName(): Promise<string | null> {
	try {
		const target = Number(await joplin.settings.globalValue('sync.target')) || 0;
		if (!SYNC_ACCOUNT_TARGETS.includes(target)) return null;
		const account = String((await joplin.settings.globalValue(`sync.${target}.username`)) ?? '').trim();
		return account || null;
	} catch {
		return null;
	}
}

/** Nom utilisé pour le notebook "Organisation - <nom>", sur toutes les plateformes : le compte de
 * synchro (email) si la synchro en utilise un, sinon le nom du profil lu dans profiles.json
 * (bureau uniquement), sinon "Joplin". Le compte vient en premier pour que tous les appareils
 * synchronisés sur le même compte, bureau et mobile, partagent le même notebook. */
export async function getCurrentProfileName(): Promise<string> {
	const account = await getSyncAccountName();
	if (account) return account;
	if (!(await isDesktop())) return 'Joplin';
	try {
		const profileDir = (await joplin.settings.globalValue('profileDir')) as string;
		const configDir = path.dirname(profileDir);
		const profilesJsonPath = path.join(configDir, 'profiles.json');

		if (!fs.existsSync(profilesJsonPath)) {
			return 'Joplin';
		}

		const profilesContent = fs.readFileSync(profilesJsonPath, 'utf8');
		const profilesData = JSON.parse(profilesContent) as {
			currentProfileId: string;
			profiles: Array<{ id: string; name: string }>;
		};

		const currentProfileId = profilesData.currentProfileId;
		const currentProfile = profilesData.profiles.find((p) => p.id === currentProfileId);

		return currentProfile?.name || 'Joplin';
	} catch {
		return 'Joplin';
	}
}
