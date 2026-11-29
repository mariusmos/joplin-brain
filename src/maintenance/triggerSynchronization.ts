// Deuxième opération du module Maintenance générale : déclenche une synchronisation via la
// commande interne native de Joplin `synchronize` (voir packages/lib/commands/synchronize.ts côté
// source Joplin, vérifié directement — id de commande 'synchronize', argument `syncStarted`:
// `false` la démarre, `true` l'annulerait). Contrairement à la rotation du log de profil
// (profileLogMaintenance.ts), cette opération n'a pas besoin de toucher au disque directement :
// elle passe entièrement par l'API plugin (`joplin.commands.execute`), donc aucun risque de
// concurrence avec la connexion SQLite de Joplin — contrairement à `database.sqlite`
// (voir joplin_db_maintenance.py, dépôt racine), qui ne peut pas être touché en sécurité depuis un
// plugin pendant que Joplin tourne.
//
// Pourquoi cette opération existe : Joplin enregistre une ligne `deleted_items` par cible de
// synchro connue à chaque suppression, y compris pour des cibles jamais utilisées — seule une
// synchronisation réellement effectuée purge les lignes de la cible active. Déclencher une synchro
// à chaque passage de Maintenance générale maintient ce backlog proche de zéro pour la cible
// active, en complément (pas en remplacement) du nettoyage ponctuel des cibles abandonnées, qui
// reste hors de portée d'un plugin (voir joplin_db_maintenance.py).
//
// `reg.scheduleSync(0)` (appelé en interne par la commande) ne fait que planifier une
// synchronisation immédiate et retourne aussitôt — cette fonction ne bloque donc pas jusqu'à la
// fin réelle de la synchro (qui peut prendre longtemps sur un gros espace), elle se contente de la
// déclencher, comme le ferait un clic sur le bouton de synchronisation de Joplin lui-même.

import joplin from 'api';
import { logError } from '../pluginLogger';

export interface TriggerSynchronizationResult {
	triggered: boolean;
	/** Renseigné si la commande a levé une exception (ex. aucune cible de synchro configurée) —
	 * jamais fatal pour le reste de Maintenance générale, voir orchestrator.ts. */
	skippedReason?: string;
}

export async function triggerSynchronization(): Promise<TriggerSynchronizationResult> {
	try {
		await joplin.commands.execute('synchronize', false);
		return { triggered: true };
	} catch (error) {
		await logError('Maintenance générale : impossible de déclencher la synchronisation.', error);
		return { triggered: false, skippedReason: error instanceof Error ? error.message : String(error) };
	}
}
