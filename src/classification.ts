// Livrable 3 (voir specs/joplin_check_resources_plugin_plan.md, dépôt racine) : portage direct de
// la logique pure de joplin_check_resources.py / joplin_utils.py — extraction des références
// internes d'une note, puis classification de chacune en resource trouvée / resource manquante /
// lien vers une autre note. Aucun appel réseau ici : la vérification réelle d'un id (existe-t-il
// comme resource ? comme note ? son fichier est-il récupérable ?) est déléguée à un
// `ReferenceChecker` injecté (livrable 4, client API Data), pour que ce module reste testable
// unitairement sans dépendre de Joplin ni d'un serveur factice (voir classification.test.ts).

/**
 * Référence interne Joplin vers une resource, id hexadécimal 32 caractères, sous l'une de ses
 * deux formes rencontrées en pratique : image/lien Markdown `![...](:/id)` ou `[...](:/id)` ; ou
 * balise HTML brute `<img ... src=:/id ...>` (ou `src="...":/id`, `src='...':/id`), telle que
 * produite par certains clippers web qui conservent le HTML original de l'image plutôt que de le
 * convertir en Markdown. Un seul groupe capturant (partagé par les deux alternatives) permet
 * d'extraire l'id. Portage exact de `ju.JOPLIN_RESOURCE_REF_RE` (joplin_utils.py).
 *
 * Ce motif ne distingue pas une pièce jointe d'un lien interne vers une autre note : les deux
 * s'écrivent `[texte](:/id)` (seule la forme image `![texte](:/id)` est propre aux resources, et
 * elle ne couvre pas les pièces jointes non-image comme un PDF) — d'où la classification en trois
 * statuts plus bas plutôt qu'un simple booléen "trouvé/manquant".
 */
export const JOPLIN_RESOURCE_REF_RE = /(?:!?\[[^\]]*\]\(:\/|src=["']?:\/)([0-9a-fA-F]{32})\)?/g;

/**
 * Extrait les ids référencés dans le texte d'une note, sans doublon, dans leur ordre
 * d'apparition. Portage exact de `extract_resource_ids` (joplin_check_resources.py).
 *
 * `String.prototype.matchAll` clone le regexp pour l'itération (le `lastIndex` de
 * `JOPLIN_RESOURCE_REF_RE` n'est donc jamais muté entre deux appels) : pas besoin d'instancier un
 * nouveau RegExp à chaque appel, contrairement à `RegExp.prototype.exec`/`test`.
 */
export function extractResourceIds(body: string | null | undefined): string[] {
	const seen = new Set<string>();
	const ids: string[] = [];
	for (const match of (body ?? '').matchAll(JOPLIN_RESOURCE_REF_RE)) {
		const id = match[1];
		if (!seen.has(id)) {
			seen.add(id);
			ids.push(id);
		}
	}
	return ids;
}

/** Statuts d'une référence interne `:/id` trouvée dans le corps d'une note (voir
 * `classifyReference`). Portage exact de REFERENCE_RESOURCE_FOUND/REFERENCE_RESOURCE_MISSING/
 * REFERENCE_NOTE_LINK (joplin_utils.py). */
export const REFERENCE_RESOURCE_FOUND = 'resource_found';
export const REFERENCE_RESOURCE_MISSING = 'resource_missing';
export const REFERENCE_NOTE_LINK = 'note_link';

export type ReferenceStatus =
	| typeof REFERENCE_RESOURCE_FOUND
	| typeof REFERENCE_RESOURCE_MISSING
	| typeof REFERENCE_NOTE_LINK;

/** Cache de classification partagé {refId: statut} sur toute une exécution : un même id n'est
 * jamais reclassé, même référencé par plusieurs notes (voir classifyReference). */
export type ReferenceStatusCache = Map<string, ReferenceStatus>;

/**
 * Vérifications réelles d'un id, déléguées par `classifyReference` (livrable 4 : implémentation
 * concrète adossée à l'API Data de Joplin, `joplin.data.get(['resources', id])` /
 * `joplin.data.get(['notes', id])`). Interface injectée pour que la logique de classification
 * reste testable sans dépendre de Joplin (voir classification.test.ts, où un faux
 * `ReferenceChecker` en mémoire tient lieu d'espace Joplin).
 */
export interface ReferenceChecker {
	/** La resource existe-t-elle encore (métadonnée) dans Joplin ? */
	resourceExists(resourceId: string): Promise<boolean>;
	/** Le fichier binaire de la resource est-il récupérable ? N'est appelé que si
	 * `resourceExists` a répondu `true` (voir classifyReference). */
	resourceFileAvailable(resourceId: string): Promise<boolean>;
	/** La note existe-t-elle encore ? N'est appelé que si l'id n'est pas une resource connue. */
	noteExists(noteId: string): Promise<boolean>;
}

/**
 * Variante "contrôle des métadonnées" d'un `ReferenceChecker` : une resource connue de Joplin est
 * considérée présente, sans vérifier son fichier binaire. Plus rapide, mais ne détecte pas un
 * fichier absent du disque.
 */
export function metadataOnlyChecker(checker: ReferenceChecker): ReferenceChecker {
	return {
		resourceExists: (resourceId) => checker.resourceExists(resourceId),
		resourceFileAvailable: async () => true,
		noteExists: (noteId) => checker.noteExists(noteId),
	};
}

/**
 * Classe une référence interne `:/id` extraite du corps d'une note, en un des trois statuts
 * ReferenceStatus ci-dessus. `cache` est partagé sur toute l'exécution : un même id n'est jamais
 * vérifié deux fois, même référencé par plusieurs notes. Portage exact de
 * `ju.classify_joplin_reference` (joplin_utils.py).
 *
 * Ordre des appels (aucun appel superflu) : `resourceExists` puis, seulement si la resource
 * existe, `resourceFileAvailable` ; `noteExists` n'est tenté que pour un id qui n'est pas une
 * resource du tout. Un id inconnu à la fois comme resource et comme note reste classé manquant :
 * c'est une référence cassée, seule interprétation possible du texte.
 */
export async function classifyReference(
	refId: string,
	checker: ReferenceChecker,
	cache: ReferenceStatusCache,
): Promise<ReferenceStatus> {
	const cached = cache.get(refId);
	if (cached) return cached;

	let status: ReferenceStatus;
	if (await checker.resourceExists(refId)) {
		status = (await checker.resourceFileAvailable(refId)) ? REFERENCE_RESOURCE_FOUND : REFERENCE_RESOURCE_MISSING;
	} else if (await checker.noteExists(refId)) {
		status = REFERENCE_NOTE_LINK;
	} else {
		status = REFERENCE_RESOURCE_MISSING;
	}

	cache.set(refId, status);
	return status;
}

/** Répartition d'une liste de références classées (voir `classifyReferences`). Équivalent du
 * tuple `(found, missing, note_links)` retourné par `classify_references`
 * (joplin_check_resources.py). */
export interface ClassifiedReferences {
	found: string[];
	missing: string[];
	noteLinks: string[];
}

/**
 * Répartit les références internes extraites d'une note en trois listes, dans l'ordre
 * d'apparition : resources trouvées, resources manquantes, liens internes vers d'autres notes
 * (ignorés — ce ne sont pas des pièces jointes, voir `classifyReference`). Portage exact de
 * `classify_references` (joplin_check_resources.py).
 *
 * Les ids d'une même note sont classés en parallèle (`Promise.all`) plutôt qu'en séquence : ce
 * sont des vérifications indépendantes (aucune ne dépend du résultat d'une autre), et une note
 * référençant plusieurs pièces jointes n'a plus à attendre chaque vérification l'une après
 * l'autre. `Promise.all` conserve l'ordre des résultats quel que soit l'ordre de résolution
 * effectif : found/missing/noteLinks gardent le même ordre qu'une exécution séquentielle.
 */
export async function classifyReferences(
	refIds: string[],
	checker: ReferenceChecker,
	cache: ReferenceStatusCache,
): Promise<ClassifiedReferences> {
	const statuses = await Promise.all(refIds.map((refId) => classifyReference(refId, checker, cache)));

	const found: string[] = [];
	const missing: string[] = [];
	const noteLinks: string[] = [];

	refIds.forEach((refId, i) => {
		const status = statuses[i];
		if (status === REFERENCE_RESOURCE_FOUND) {
			found.push(refId);
		} else if (status === REFERENCE_NOTE_LINK) {
			noteLinks.push(refId);
		} else {
			missing.push(refId);
		}
	});

	return { found, missing, noteLinks };
}
