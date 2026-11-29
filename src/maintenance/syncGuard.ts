// Garde-fou synchro des opérations destructives (Supprimer les carnets vides) : pendant une
// synchro, Joplin reçoit souvent un carnet avant ses notes, qui paraît alors vide quelques
// secondes. Avant de commencer, si une cible de synchro est configurée :
// - synchro en cours : attendre sa fin, 2 minutes au plus ;
// - aucune synchro terminée depuis le démarrage : la commande manuelle en lance une et attend sa
//   fin (5 minutes au plus) ; Maintenance générale saute l'étape ;
// - dernière synchro terminée avec des erreurs : refus.
// Pendant l'opération, `syncStartedSince` dit si une synchro a démarré depuis ce contrôle.
//
// Limite : seule la synchro de cet appareil est visible. Un autre appareil qui envoie des notes au
// même moment n'est pas détectable ; la Corbeille et le Journal organisation restent le filet.

import joplin from 'api';
import { getSyncStatus, hasSyncTarget, startWatchingFirstSync, waitForSyncCondition } from '../syncWait';
import { logInfo } from '../pluginLogger';
import { nextGuardStep } from './syncGuardStep';

const IDLE_MAX_WAIT_MS = 2 * 60 * 1000;
const OWN_SYNC_MAX_WAIT_MS = 5 * 60 * 1000;

export interface SyncGuardResult {
	ok: boolean;
	/** Compteur de débuts de synchro au moment du feu vert (voir syncStartedSince). */
	startCount: number;
	/** Raison du refus, si `ok` est faux. */
	reason?: string;
}

/** `notify` : message d'attente pour l'utilisateur (toast), seulement pour la commande manuelle. */
export async function checkSyncGuard(
	interactive: boolean,
	notify: (message: string) => Promise<void> = async () => undefined,
): Promise<SyncGuardResult> {
	startWatchingFirstSync();
	if (!(await hasSyncTarget())) return { ok: true, startCount: getSyncStatus().startCount };

	let ownSyncLaunched = false;
	for (;;) {
		const step = nextGuardStep(getSyncStatus(), interactive && !ownSyncLaunched);
		switch (step.action) {
		case 'proceed':
			return { ok: true, startCount: getSyncStatus().startCount };
		case 'refuse':
			return { ok: false, startCount: getSyncStatus().startCount, reason: step.reason };
		case 'waitIdle': {
			await notify('synchronisation en cours, attente de sa fin (2 minutes au plus).');
			const idle = await waitForSyncCondition(() => getSyncStatus().state !== 'running', IDLE_MAX_WAIT_MS);
			if (!idle) return { ok: false, startCount: getSyncStatus().startCount, reason: 'synchronisation toujours en cours après 2 minutes' };
			break;
		}
		case 'syncFirst': {
			await notify('aucune synchronisation terminée depuis le démarrage : lancement d\'une synchronisation, puis suppression.');
			await logInfo('Garde-fou synchro : lancement d\'une synchronisation avant l\'opération.');
			await joplin.commands.execute('synchronize', false);
			ownSyncLaunched = true;
			const completed = await waitForSyncCondition(() => getSyncStatus().state === 'completed', OWN_SYNC_MAX_WAIT_MS);
			if (!completed) return { ok: false, startCount: getSyncStatus().startCount, reason: 'la synchronisation lancée n\'est pas terminée après 5 minutes' };
			break;
		}
		}
	}
}

/** Vrai si une synchro a démarré (ou tourne) depuis le feu vert du garde-fou. */
export function syncStartedSince(startCount: number): boolean {
	const status = getSyncStatus();
	return status.state === 'running' || status.startCount !== startCount;
}
