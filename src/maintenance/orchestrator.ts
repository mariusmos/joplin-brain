import { getSettings } from './settings';
import { ProfileLogMaintenanceResult, runProfileLogMaintenance } from './profileLogMaintenance';
import { TriggerSynchronizationResult, triggerSynchronization } from './triggerSynchronization';
import { createPluginsInventory } from './pluginsInventory';
import { OrphanNotesResult, moveOrphanNotes } from './orphanNotes';
import { ProfileManagementResult, updateProfileManagement } from './profileManagement';
import { LOG_FILE_NAME as PLUGIN_LOG_FILE_NAME } from '../pluginLogger';
import { isDesktop } from '../platform';
import { NotebookListResult, updateNotebookList } from './notebookList';
import { enforceStructure, StructureEnforcementResult } from './structureEnforcement';
import { deleteEmptyFolders, EmptyFoldersResult } from './emptyFolders';
import { logWarn } from '../pluginLogger';

// Enchaîne les opérations du module Maintenance générale. D'autres opérations viendront s'ajouter
// ici au même niveau à l'avenir, chacune dans son propre fichier comme profileLogMaintenance.ts /
// triggerSynchronization.ts, appelée depuis runGeneralMaintenance.

const JOPLIN_LOG_FILE_NAME = 'log.txt';
// Log du service Web Clipper de Joplin — présent uniquement si ce service a déjà été activé au
// moins une fois (Options > Web Clipper), constaté à plusieurs Mo sur un poste où il est utilisé.
// `runProfileLogMaintenance` gère déjà nativement l'absence d'un fichier (`skippedReason`, voir
// profileLogMaintenance.ts) : aucune vérification d'existence séparée n'est nécessaire ici, un
// poste sans Web Clipper actif traite simplement ce fichier comme "introuvable, rien à faire",
// exactement comme les deux autres fichiers le feraient s'ils venaient à manquer.
const CLIPPER_LOG_FILE_NAME = 'log-clipper.txt';

// Les rotations de logs, l'inventaire des plugins et Gestion de profile lisent le disque ou la base
// SQLite : ils n'existent que sur bureau, et leur résultat reste `undefined` sur mobile.
export interface GeneralMaintenanceResult {
	/** Rotation de `log.txt` (Joplin lui-même). */
	profileLog?: ProfileLogMaintenanceResult;
	/** Rotation de `organisation-tools.log` (ce plugin, voir ../pluginLogger.ts) — mêmes réglages
	 * et même mécanisme que `profileLog` ci-dessus (demandé explicitement), voir
	 * profileLogMaintenance.ts. */
	pluginLog?: ProfileLogMaintenanceResult;
	/** Rotation de `log-clipper.txt` (service Web Clipper de Joplin, voir CLIPPER_LOG_FILE_NAME
	 * ci-dessus) — mêmes réglages, `skippedReason` renseigné si le fichier n'existe pas (Web
	 * Clipper jamais activé sur ce profil). */
	clipperLog?: ProfileLogMaintenanceResult;
	/** `undefined` si le réglage `triggerSyncOnRun` est désactivé — cette étape n'a alors pas eu
	 * lieu du tout (à distinguer de `triggered: false`, qui signifie qu'elle a été tentée mais a
	 * échoué, voir triggerSynchronization.ts). */
	sync?: TriggerSynchronizationResult;
	/** `undefined` si le réglage `pluginsInventory` est désactivé — cette étape n'a alors pas eu
	 * lieu du tout. `null` si l'opération a échoué, ID du notebook sinon. */
	pluginsInventoryFolderId?: string | null;
	/** `undefined` si le réglage `orphanNotes` est désactivé — cette étape n'a alors pas eu lieu. */
	orphanNotes?: OrphanNotesResult;
	/** `undefined` si le réglage `profileManagement` est désactivé, `null` si l'étape a échoué. */
	profileManagement?: ProfileManagementResult | null;
	/** `undefined` si le réglage `notebookList` est désactivé, `null` si l'étape a échoué. */
	notebookList?: NotebookListResult | null;
	/** `undefined` si le réglage `structureEnforcement` est désactivé, `null` si l'étape a échoué. */
	structure?: StructureEnforcementResult | null;
	/** `undefined` si le réglage `emptyFolders` est désactivé, `null` si l'étape a échoué. */
	emptyFolders?: EmptyFoldersResult | null;
}

export async function runGeneralMaintenance(): Promise<GeneralMaintenanceResult> {
	const settings = await getSettings();

	const desktop = await isDesktop();
	const rotateLog = async (fileName: string) => (desktop
		? runProfileLogMaintenance(fileName, settings.logMaxSizeBytes, settings.logMaxArchiveCount, settings.logArchiveDir)
		: undefined);

	const profileLog = await rotateLog(JOPLIN_LOG_FILE_NAME);
	const pluginLog = await rotateLog(PLUGIN_LOG_FILE_NAME);
	const clipperLog = await rotateLog(CLIPPER_LOG_FILE_NAME);

	// Avant la synchronisation, pour que les notes rattachées partent dans la même synchro.
	const orphanNotes = settings.orphanNotes ? await moveOrphanNotes(settings.orphanNotesFolder) : undefined;
	// Avant la synchronisation déclenchée ci-dessous (qui n'est pas attendue) : la ligne reflète
	// l'état à l'issue de la synchro précédente.
	// Avant la synchronisation et la liste des carnets, pour que les carnets déplacés y figurent.
	const structure = settings.structureEnforcement
		? await enforceStructure().catch(async (error: unknown) => {
			await logWarn('Structure enforcement : échec', error);
			return null;
		})
		: undefined;
	// Après Structure enforcement, qui déplace des carnets sans en vider aucun.
	const emptyFolders = settings.emptyFolders
		? await deleteEmptyFolders(false).catch(async (error: unknown) => {
			await logWarn('Carnets vides : échec', error);
			return null;
		})
		: undefined;
	const profileManagement = desktop && settings.profileManagement ? await updateProfileManagement() : undefined;
	const pluginsInventoryFolderId = desktop && settings.pluginsInventory ? await createPluginsInventory() : undefined;
	// Après les étapes qui créent ou déplacent des notes, pour que les nombres soient exacts, et avant
	// la synchronisation, pour que les notes mises à jour en fassent partie.
	const notebookList = settings.notebookList ? await updateNotebookList() : undefined;
	const sync = settings.triggerSyncOnRun ? await triggerSynchronization() : undefined;
	return { profileLog, pluginLog, clipperLog, sync, pluginsInventoryFolderId, orphanNotes, structure, emptyFolders, profileManagement, notebookList };
}
