// Livrable 4 (voir specs/joplin_organisation_tools_plugin_plan.md, dépôt racine) : regroupement
// des entrées de cache par empreinte de contenu exacte (aucun calcul de similarité approximative)
// — portage direct de `grouping_index`/`groups` (`run_deduplication`, joplin_dedup.py). Module pur
// (dépend uniquement de textNormalization.ts, lui-même sans dépendance à `api`), testable sans
// espace Joplin réel.

import { DedupCache, DedupCacheEntry } from './dedupCache';
import { contentFingerprint, fingerprintSource } from './textNormalization';

export interface DuplicateGroup {
	fingerprint: string;
	/** Notes du groupe, triées par date de création croissante — portage de `group_sorted`
	 * (joplin_dedup.py), prêt pour `selectInitiale` (livrable 5), qui suppose cet ordre. */
	entries: DedupCacheEntry[];
}

/**
 * Regroupe les entrées de cache des notes encore vivantes par empreinte de contenu (titre +
 * corps normalisés, voir `fingerprintSource`/`contentFingerprint`), ne retient que les groupes
 * d'au moins deux notes — portage direct de la construction de `grouping_index` puis `groups`
 * dans `run_deduplication` (joplin_dedup.py). Les entrées du cache dont l'id n'est plus une note
 * vivante (`liveNoteIds`) sont ignorées, comme `live_cache_entries` côté script Python.
 */
export function groupByFingerprint(cache: DedupCache, liveNoteIds: ReadonlySet<string>): DuplicateGroup[] {
	const index = new Map<string, DedupCacheEntry[]>();

	for (const entry of cache.values()) {
		if (!liveNoteIds.has(entry.id)) continue;
		const key = contentFingerprint(fingerprintSource(entry.title, entry.normalizedText));
		const group = index.get(key);
		if (group) {
			group.push(entry);
		} else {
			index.set(key, [entry]);
		}
	}

	const groups: DuplicateGroup[] = [];
	for (const [fingerprint, entries] of index) {
		if (entries.length < 2) continue;
		groups.push({
			fingerprint,
			entries: [...entries].sort((a, b) => (a.createdTime ?? 0) - (b.createdTime ?? 0)),
		});
	}
	return groups;
}
