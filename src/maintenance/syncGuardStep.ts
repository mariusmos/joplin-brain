// Garde-fou synchro : logique pure (sans `api`), testable isolément. Voir syncGuard.ts.

import type { SyncState } from '../syncWait';

export type GuardStep =
	| { action: 'proceed' }
	/** Une synchro tourne : attendre sa fin. */
	| { action: 'waitIdle' }
	/** Aucune synchro terminée depuis le démarrage : en lancer une et attendre sa fin. */
	| { action: 'syncFirst' }
	| { action: 'refuse'; reason: string };

/** `canSyncFirst` : commande manuelle qui n'a pas encore lancé sa propre synchro. Dans Maintenance
 * générale, l'étape est sautée plutôt que de lancer une synchro. */
export function nextGuardStep(status: { state: SyncState; withErrors: boolean }, canSyncFirst: boolean): GuardStep {
	if (status.state === 'running') return { action: 'waitIdle' };
	if (status.state === 'unknown') {
		return canSyncFirst
			? { action: 'syncFirst' }
			: { action: 'refuse', reason: 'aucune synchronisation terminée depuis le démarrage de Joplin' };
	}
	if (status.withErrors) {
		return { action: 'refuse', reason: 'la dernière synchronisation s\'est terminée avec des erreurs, les données sont peut-être incomplètes' };
	}
	return { action: 'proceed' };
}
