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
	/** Parmi elles, celles déjà contrôlées sur cet appareil mais recontrôlées de force. */
	forcedRecheck: number;
	/** Notes vivantes déjà contrôlées sur cet appareil, laissées hors périmètre. */
	alreadyCheckedSkipped: number;
}

/**
 * Détermine le périmètre d'une exécution : toute note vivante jamais contrôlée sur cet appareil
 * (absente de `checkedHereIds`, voir checkedNotesStore.ts), plus toute note portant l'étiquette de
 * recontrôle forcé (`triggerTaggedIds`), ou toutes les notes si `recheckAll`. Les étiquettes de
 * résultat ne servent pas au périmètre : elles sont synchronisées, alors que les fichiers des
 * resources ne le sont pas toujours. Fonction pure, testée dans scope.test.ts.
 */
export function computeScope<T extends NoteRef>(
	allNotes: T[],
	checkedHereIds: Set<string>,
	triggerTaggedIds: Set<string>,
	/** Réglage "Recontrôler toutes les notes". */
	recheckAll = false,
): ScopeResult<T> {
	const candidates = allNotes.filter(
		(note) => recheckAll || !checkedHereIds.has(note.id) || triggerTaggedIds.has(note.id),
	);
	const forcedRecheck = candidates.filter((note) => checkedHereIds.has(note.id)).length;
	const alreadyCheckedSkipped = allNotes.filter((note) => checkedHereIds.has(note.id)).length - forcedRecheck;
	return { candidates, forcedRecheck, alreadyCheckedSkipped };
}
