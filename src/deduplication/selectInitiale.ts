// Livrable 5 (voir specs/joplin_organisation_tools_plugin_plan.md, dépôt racine) : sélection de la
// note qui survit dans un groupe de doublons — portage direct de `select_initiale`/
// `note_missing_resources` (joplin_dedup.py). Module quasi pur : dépend d'un `ReferenceChecker`
// et d'un lecteur de corps de note injectés (voir SelectInitialeDeps), jamais appelés en dur —
// testable avec de faux services, comme classification.test.ts, sans espace Joplin réel.

import { classifyReferences, extractResourceIds, ReferenceChecker, ReferenceStatusCache } from '../classification';
import { DedupCacheEntry } from './dedupCache';

export interface SelectInitialeDeps {
	fetchNoteBody: (noteId: string) => Promise<string>;
	checker: ReferenceChecker;
}

/**
 * Indique si au moins une resource référencée dans le corps de la note est manquante ou non
 * récupérable. Portage de `note_missing_resources` (joplin_dedup.py), même logique de
 * vérification que Check Resources (`classification.ts`) : les ids sont extraits par regex depuis
 * le corps **brut** de la note (jamais le texte déjà normalisé du cache, dont les références ont
 * justement été retirées par `normalizeText` — voir dedupCache.ts), puis classés via
 * `classifyReferences`, qui écarte déjà les liens internes vers d'autres notes (`REFERENCE_NOTE_LINK`)
 * du décompte des resources manquantes : une note citant simplement d'autres notes n'est jamais
 * écartée à tort du rôle de note initiale pour cette raison.
 *
 * `statusCache` est partagé sur toute l'exécution de la déduplication (voir orchestrator.ts,
 * livrable 6), pour ne jamais reclasser un id déjà vérifié.
 */
export async function noteMissingResources(
	noteId: string,
	deps: SelectInitialeDeps,
	statusCache: ReferenceStatusCache,
): Promise<boolean> {
	const body = await deps.fetchNoteBody(noteId);
	const refIds = extractResourceIds(body);
	const { missing } = await classifyReferences(refIds, deps.checker, statusCache);
	return missing.length > 0;
}

/**
 * Choisit la note initiale d'un groupe de doublons (celle qui survit ; toutes les autres sont
 * destinées à la Corbeille, voir orchestrator.ts, livrable 6) — portage exact de
 * `select_initiale` (joplin_dedup.py) :
 * 1. Par défaut, la note la plus ancienne du groupe (`groupSorted[0]`).
 * 2. Si cette note par défaut référence au moins une resource manquante/non récupérable, les
 *    autres notes du groupe sont examinées dans l'ordre (création croissante, l'ordre garanti par
 *    `groupByFingerprint`) : la première dont toutes les resources référencées sont présentes
 *    devient la note initiale à sa place.
 * 3. Si aucune note du groupe n'a toutes ses resources présentes, la note la plus récemment
 *    modifiée (`updatedTime`) devient la note initiale, indépendamment de ses resources — en cas
 *    d'égalité, la première rencontrée dans `groupSorted` l'emporte (comme `max()` côté Python).
 *
 * Précondition (non vérifiée ici, garantie par `groupByFingerprint`) : `groupSorted` contient au
 * moins un élément, trié par date de création croissante.
 */
export async function selectInitiale(
	groupSorted: readonly DedupCacheEntry[],
	deps: SelectInitialeDeps,
	statusCache: ReferenceStatusCache,
): Promise<DedupCacheEntry> {
	const [defaultEntry, ...rest] = groupSorted;
	if (!(await noteMissingResources(defaultEntry.id, deps, statusCache))) {
		return defaultEntry;
	}

	for (const candidate of rest) {
		if (!(await noteMissingResources(candidate.id, deps, statusCache))) {
			return candidate;
		}
	}

	return groupSorted.reduce((mostRecent, entry) =>
		(entry.updatedTime ?? 0) > (mostRecent.updatedTime ?? 0) ? entry : mostRecent);
}
