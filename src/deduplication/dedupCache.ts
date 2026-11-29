// Livrable 4 (voir specs/joplin_organisation_tools_plugin_plan.md, dépôt racine) : équivalent de
// la table SQLite `note_cache` (joplin_dedup.py) — sans les colonnes de thème (mode
// `thematisation` hors périmètre) ni `notebook_id`/`notebook_title` (ne servaient qu'au rapport
// CSV, éliminé). La persistance elle-même (lecture/écriture du fichier local) vit dans
// dedupCacheStore.ts ; ce module ne contient que la logique pure, testable sans dépendre de `api`
// ni du système de fichiers — voir dedupCache.test.ts.

/** Entrée de cache pour une note : texte déjà normalisé (voir textNormalization.ts) et horodatage
 * de la note au moment du calcul, pour savoir si elle a changé depuis. Équivalent d'une ligne de
 * `note_cache` (joplin_dedup.py), sans le fingerprint : comme côté script Python, l'empreinte
 * n'est jamais stockée, elle se recalcule à la volée à partir de `normalizedText` lors du
 * regroupement (voir groupByFingerprint.ts) — bien moins coûteux que de renormaliser le corps
 * d'une note, ce que la mise en cache cherche justement à éviter. */
export interface DedupCacheEntry {
	id: string;
	title: string;
	normalizedText: string;
	createdTime: number;
	updatedTime: number;
}

/** Cache complet, indexé par id de note. */
export type DedupCache = Map<string, DedupCacheEntry>;

/** Informations minimales nécessaires sur une note pour déterminer si son cache est à jour —
 * indépendant de la forme exacte retournée par l'API Data (voir joplinDataClient.ts, livrable 6
 * pour le câblage réel). */
export interface NoteCachingInfo {
	id: string;
	title: string;
	createdTime: number;
	updatedTime: number;
}

export const CACHING_ACTION_CREATED = 'created';
export const CACHING_ACTION_RECALCULATED = 'recalculated';
export type CachingAction = typeof CACHING_ACTION_CREATED | typeof CACHING_ACTION_RECALCULATED;

export interface CachingCandidate {
	note: NoteCachingInfo;
	/** `created` : jamais mise en cache. `recalculated` : déjà en cache mais modifiée depuis
	 * (`updatedTime` plus récent que celui enregistré). Portage de l'action
	 * `checksum_calcule`/`checksum_recalcule` (joplin_dedup.py) — sans utilité fonctionnelle ici
	 * (pas de rapport CSV à annoter), conservé pour la journalisation (voir orchestrator.ts,
	 * livrable 6). */
	action: CachingAction;
}

/**
 * Détermine les notes nouvelles ou modifiées depuis le dernier cache : fonction pure, aucun appel
 * réseau, opère uniquement sur l'index léger des notes vivantes déjà récupéré et le cache déjà
 * chargé. Portage direct de la boucle de sélection des candidates dans `run_caching`
 * (joplin_dedup.py) : une note sans entrée de cache est nouvelle ; une note dont `updatedTime` est
 * strictement plus récent que celui enregistré a été modifiée depuis.
 */
export function determineCachingCandidates(cache: DedupCache, notes: readonly NoteCachingInfo[]): CachingCandidate[] {
	const candidates: CachingCandidate[] = [];
	for (const note of notes) {
		const cached = cache.get(note.id);
		if (!cached) {
			candidates.push({ note, action: CACHING_ACTION_CREATED });
		} else if (cached.updatedTime < (note.updatedTime ?? 0)) {
			candidates.push({ note, action: CACHING_ACTION_RECALCULATED });
		}
	}
	return candidates;
}

/**
 * Retourne une copie du cache, débarrassée des entrées dont l'id n'est plus une note vivante.
 * Amélioration par rapport au script Python, qui ne nettoie jamais explicitement les entrées
 * orphelines (une note supprimée/déplacée en Corbeille laisse sa ligne dans `note_cache`
 * indéfiniment, simplement ignorée à la lecture via `live_ids`) — voir specs/
 * joplin_organisation_tools_plugin_plan.md, section 5, "caching à nouveau" : cette purge fait
 * partie du second passage de caching effectué après chaque exécution de déduplication, pour que
 * les doublons tout juste déplacés en Corbeille ne s'attardent pas dans le fichier de cache.
 */
export function pruneCache(cache: DedupCache, liveNoteIds: ReadonlySet<string>): DedupCache {
	const pruned: DedupCache = new Map();
	for (const [id, entry] of cache) {
		if (liveNoteIds.has(id)) pruned.set(id, entry);
	}
	return pruned;
}
