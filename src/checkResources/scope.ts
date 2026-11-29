// Isolé de orchestrator.ts pour rester testable unitairement sans dépendre du module `api` :
// orchestrator.ts importe joplinDataClient.ts (qui fait `import joplin from 'api'`, sans valeur
// réelle hors du processus des plugins Joplin — voir joplinErrors.ts), et charger ce module sous
// Jest échouerait donc, y compris pour une fonction pure comme celle-ci qui n'utilise `joplin`
// nulle part (voir orchestrator.test.ts).

/** Sous-ensemble de NoteSummary (joplinDataClient.ts) utile ici — dupliqué plutôt qu'importé pour
 * ne pas réintroduire de dépendance vers joplinDataClient.ts (donc vers `api`) dans ce module. */
export interface NoteRef {
	id: string;
	title: string;
}

export interface ScopeResult<T extends NoteRef> {
	/** Notes à contrôler lors de cette exécution. */
	candidates: T[];
	/** Parmi elles, celles déjà classifiées (ok ou missing) mais recontrôlées de force. */
	forcedRecheck: number;
	/** Notes vivantes déjà classifiées, laissées hors périmètre (ni dans candidates). */
	alreadyClassifiedSkipped: number;
	/** Parmi les candidates, notes étiquetées sur un autre appareil et jamais contrôlées sur
	 * celui-ci (voir `checkedHereIds`), hors recontrôle forcé. */
	classifiedElsewhere: number;
}

/**
 * Détermine le périmètre d'une exécution (section 2 de
 * joplin_check_resources_specification.md) : toute note vivante sans statut connu (ni dans
 * okTaggedIds ni dans missingTaggedIds), plus toute note explicitement retaguée triggerTaggedIds
 * même si déjà classifiée (recontrôle forcé). Fonction pure (aucun appel à Joplin), testable
 * unitairement sans dépendre de `api` — voir scope.test.ts. Portage de la logique de sélection de
 * `run_check_resources` (joplin_check_resources.py).
 */
export function computeScope<T extends NoteRef>(
	allNotes: T[],
	okTaggedIds: Set<string>,
	missingTaggedIds: Set<string>,
	triggerTaggedIds: Set<string>,
	/** Réglage "Recontrôler toutes les notes" : les notes déjà classifiées sont recontrôlées
	 * comme si elles portaient triggerTaggedIds. */
	recheckAll = false,
	/** Notes déjà contrôlées sur cet appareil (voir checkedNotesStore.ts). Les étiquettes sont
	 * synchronisées, pas les fichiers : une note étiquetée "ok" ailleurs peut manquer de ses
	 * resources ici. Une note classifiée absente de cet ensemble est donc recontrôlée une fois.
	 * undefined (mobile) : les étiquettes font foi. */
	checkedHereIds?: Set<string>,
): ScopeResult<T> {
	const alreadyClassifiedIds = new Set([...okTaggedIds, ...missingTaggedIds]);
	const forced = (id: string) => recheckAll || triggerTaggedIds.has(id);
	const elsewhere = (id: string) => Boolean(checkedHereIds) && !checkedHereIds.has(id);
	const candidates = allNotes.filter(
		(note) => !alreadyClassifiedIds.has(note.id) || forced(note.id) || elsewhere(note.id),
	);
	const classifiedCandidates = candidates.filter((note) => alreadyClassifiedIds.has(note.id));
	const forcedRecheck = classifiedCandidates.filter((note) => forced(note.id)).length;
	const classifiedElsewhere = classifiedCandidates.length - forcedRecheck;

	// Notes vivantes déjà classifiées mais non recontrôlées (hors périmètre) : le décompte se
	// restreint aux notes encore vivantes (une note supprimée depuis reste techniquement dans
	// alreadyClassifiedIds si son id y figurait, mais n'a plus lieu d'être comptée ici).
	const liveIds = new Set(allNotes.map((note) => note.id));
	const alreadyClassifiedSkipped =
		[...alreadyClassifiedIds].filter((id) => liveIds.has(id)).length - classifiedCandidates.length;

	return { candidates, forcedRecheck, alreadyClassifiedSkipped, classifiedElsewhere };
}
