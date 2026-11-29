import joplin from 'api';
import { logInfo } from './pluginLogger';

// Suivi de la synchronisation de cet appareil, par les événements `onSyncStart` / `onSyncComplete`
// (émis par Synchronizer.start côté Joplin, au début et à la fin de chaque synchro). Aucune API
// plugin ne donne l'état courant : il est reconstitué ici, d'où l'état "unknown" tant qu'aucun
// événement n'est arrivé depuis le démarrage du plugin.
//
// Deux usages :
// - attendre la première synchro après le démarrage de Joplin (waitForFirstSync). Sans elle, un
//   passage automatique au démarrage ne voit pas encore les notes de rapport créées par un autre
//   appareil, et en crée une seconde (constaté : deux notes "Gestion de profile" dans
//   "Organisation - Archives") ;
// - le garde-fou des opérations destructives (voir maintenance/syncGuard.ts).

const FIRST_SYNC_MAX_WAIT_MS = 5 * 60 * 1000;

export type SyncState = 'unknown' | 'running' | 'completed';

let state: SyncState = 'unknown';
let lastWithErrors = false;
/** Incrémenté à chaque début de synchro : permet de savoir si une synchro a démarré entre deux
 * instants, même si elle est déjà terminée. */
let startCount = 0;
const waiters = new Set<() => void>();
let watching = false;
let firstSync: Promise<void> | undefined;

function notifyWaiters(): void {
	for (const waiter of [...waiters]) waiter();
}

/** À appeler dès le démarrage du plugin, pour ne pas manquer le début ou la fin d'une synchro. */
export function startWatchingFirstSync(): void {
	if (watching) return;
	watching = true;
	void joplin.workspace.onSyncStart(() => {
		state = 'running';
		startCount += 1;
		notifyWaiters();
	});
	void joplin.workspace.onSyncComplete((event) => {
		state = 'completed';
		lastWithErrors = Boolean(event?.withErrors);
		notifyWaiters();
	});
}

export async function hasSyncTarget(): Promise<boolean> {
	return (Number(await joplin.settings.globalValue('sync.target')) || 0) !== 0;
}

export function getSyncStatus(): { state: SyncState; withErrors: boolean; startCount: number } {
	return { state, withErrors: lastWithErrors, startCount };
}

/** Attend que `condition` soit vraie, réévaluée à chaque événement de synchro. Retourne false si
 * le délai est dépassé. */
export function waitForSyncCondition(condition: () => boolean, timeoutMs: number): Promise<boolean> {
	startWatchingFirstSync();
	if (condition()) return Promise.resolve(true);
	return new Promise((resolve) => {
		const done = (result: boolean) => {
			clearTimeout(timer);
			waiters.delete(check);
			resolve(result);
		};
		const check = () => {
			if (condition()) done(true);
		};
		const timer = setTimeout(() => done(false), timeoutMs);
		waiters.add(check);
	});
}

/** Se résout après la première synchro terminée, immédiatement si aucune cible de synchro n'est
 * configurée, ou au bout de 5 minutes au plus. */
export function waitForFirstSync(): Promise<void> {
	startWatchingFirstSync();
	if (!firstSync) {
		firstSync = (async () => {
			if (!(await hasSyncTarget())) return;
			const completed = await waitForSyncCondition(() => state === 'completed', FIRST_SYNC_MAX_WAIT_MS);
			if (!completed) {
				await logInfo('Pas de synchronisation terminée après 5 minutes : les passages automatiques démarrent quand même.');
			}
		})();
	}
	return firstSync;
}
