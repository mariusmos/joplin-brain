// Tableau de la note "Forced check" : logique pure (sans `api`), testable isolément comme
// missingResourcesTable.ts. Une ligne par note portant l'étiquette de recontrôle forcé
// (tagTrigger), avec le résultat du contrôle et de la recherche locale.

import { cell, noteLink } from './missingResourcesTable';

export const FORCED_CHECK_HEADER = [
	'| Date | Appareil | Note | Résultat | Détail |',
	'|---|---|---|---|---|',
].join('\n');

/** Recherche locale : faite, impossible (mobile), ou inutile (aucune resource introuvable). */
export type LocalSearchState = 'done' | 'unavailable' | 'notNeeded';

export interface ForcedCheckResource {
	id: string;
	name: string;
	/** Fichier utilisé pour la réparer (recherche locale). */
	repairedFrom?: string;
	/** Fichiers de même nom mais d'une autre taille, signalés. */
	sameNameOnly?: string[];
}

export interface ForcedCheckEntry {
	date: string;
	device: string;
	noteTitle: string;
	noteId: string;
	/** Resources référencées par la note (hors liens vers d'autres notes). */
	resourceCount: number;
	/** Message d'erreur si la note n'a pas pu être contrôlée : l'étiquette est conservée. */
	error?: string;
	/** Resources introuvables au contrôle, réparées ou non par la recherche locale. */
	missing: ForcedCheckResource[];
	localSearch: LocalSearchState;
}

export function forcedCheckResult(entry: ForcedCheckEntry): string {
	if (entry.error) return 'Erreur';
	const remaining = entry.missing.filter((resource) => !resource.repairedFrom).length;
	if (remaining > 0) return `Ressources manquantes : ${remaining}`;
	return entry.missing.length ? 'OK après recherche locale' : 'OK';
}

function describeResource(resource: ForcedCheckResource, localSearch: LocalSearchState): string {
	const label = `${resource.name} (${resource.id})`;
	if (resource.repairedFrom) return `${label} : réparée depuis ${resource.repairedFrom}`;
	if (localSearch === 'unavailable') return `${label} : introuvable, recherche locale impossible sur mobile`;
	if (resource.sameNameOnly?.length) return `${label} : introuvable ; même nom, autre taille : ${resource.sameNameOnly.join(', ')}`;
	return `${label} : introuvable, aucun fichier de même nom et de même taille`;
}

export function forcedCheckDetail(entry: ForcedCheckEntry): string {
	if (entry.error) return `${entry.error} ; étiquette conservée, la note sera recontrôlée`;
	const parts = [`${entry.resourceCount} ressource(s) vérifiée(s)`];
	for (const resource of entry.missing) parts.push(describeResource(resource, entry.localSearch));
	return parts.join(' ; ');
}

export function formatForcedCheckRow(entry: ForcedCheckEntry): string {
	return `| ${cell(entry.date)} | ${cell(entry.device)} | ${noteLink(entry.noteTitle, entry.noteId)} | `
		+ `${cell(forcedCheckResult(entry))} | ${cell(forcedCheckDetail(entry))} |`;
}
