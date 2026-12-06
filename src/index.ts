import joplin from 'api';
import { MenuItemLocation, ToastType, ToolbarButtonLocation } from 'api/types';
import { archiveNotes, archiveSummary } from './archive/archive';
import { trashNotes, trashSummary } from './archive/trash';
import { transferFolder } from './transfer/transfer';
import { foldNotes, foldSummary } from './fold/fold';
import { startInboxWatch } from './transfer/inbox';
import { getSettings as getArchiveSettings, registerSettings as registerArchiveSettings } from './archive/settings';
import {
	AUTO_RUN_MODE_DISABLED,
	AUTO_RUN_MODE_INTERVAL,
	AUTO_RUN_MODE_ON_STARTUP,
	CheckResourcesSettings,
	getSettings as getCheckResourcesSettings,
	FIXED_TAG_MISSING,
	KEY_PROGRESS_TOAST_COUNT,
	KEY_TAG_MISSING,
	registerSettings as registerCheckResourcesSettings,
} from './checkResources/settings';
import { CheckResourcesCounters, runCheckResources } from './checkResources/orchestrator';
import { DedupCycleResult, runDedupCycle, TAG_DEDUP_OK } from './deduplication/orchestrator';
import { KEY_BATCH_SIZE, registerSettings as registerDeduplicationSettings } from './deduplication/settings';
import { guardNotificationIntervals } from './notificationInterval';
import { guardFixedSettings } from './fixedSettings';
import { startWatchingFirstSync, waitForFirstSync } from './syncWait';
import * as manifest from './manifest.json';
import { GeneralMaintenanceResult, runGeneralMaintenance } from './maintenance/orchestrator';
import {
	getSettings as getMaintenanceSettings,
	MaintenanceSettings,
	registerSettings as registerMaintenanceSettings,
} from './maintenance/settings';
import { askCarnetName, recoverCarnet } from './maintenance/carnetRecovery';
import { enforceStructure, structureSummary } from './maintenance/structureEnforcement';
import { deleteEmptyFolders, emptyFoldersSummary } from './maintenance/emptyFolders';
import { createMobilePanel } from './mobilePanel/mobilePanel';
import { isDesktop } from './platform';
import { logError, logInfo, logLocation } from './pluginLogger';

// Point d'entrée du plugin "Organisation Tools" (voir
// specs/joplin_organisation_tools_plugin_plan.md, dépôt racine) : enregistre les commandes et le
// sous-menu Outils > Organisation de chacun des modules qu'héberge ce plugin.
// - **Check Resources** (voir specs/joplin_check_resources_plugin_plan.md, terminé) : contrôle
//   les resources référencées par les notes, voir checkResources/orchestrator.ts.
// - **Deduplication** (terminé) : détection/fusion des notes en double, portage de
//   joplin_dedup.py (modes caching + deduplication), voir deduplication/orchestrator.ts. Toujours
//   déclenchée manuellement, sans mode simulation (décisions actées, plan section 6).
// - **Maintenance générale** : opérations d'entretien technique du profil Joplin, en dehors des
//   notes elles-mêmes (rotation des fichiers de log, déclenchement d'une synchronisation — voir
//   maintenance/orchestrator.ts). Déclenchement manuel (menu) ou automatique au démarrage de
//   Joplin (réglage "Lancer au démarrage de Joplin", désactivé par défaut) — même mécanisme que
//   Check Resources, voir setupMaintenanceAutoRun plus bas.

/**
 * Empêche deux exécutions simultanées d'une même opération (double-clic sur l'entrée de menu,
 * ou lancement manuel pendant qu'un déclenchement automatique tourne déjà pour Check Resources),
 * et affiche un toast au démarrage. La fin n'est pas signalée ici : chaque `runAndReport*` rapporte
 * déjà son propre résultat (boîte de dialogue ou toast, succès ou erreur).
 *
 * **Limite connue de l'API Joplin — pas de grisage réel de l'entrée de menu** : la seule façon
 * documentée d'activer/désactiver une commande (et donc l'entrée de menu associée) est
 * `Command.enabledCondition`, une expression "when-clause" évaluée contre un jeu **fixe** de
 * variables d'état de l'application (sélection de note, écran courant, statut de synchronisation…
 * voir packages/lib/services/commands/stateToWhenClauseContext.ts côté source Joplin, vérifié
 * directement) — aucune variable personnalisée exposée par un plugin ne peut y être injectée, et
 * il n'existe aucune API `setEnabled`/`update` sur une commande ou une entrée de menu déjà
 * enregistrée. Concrètement, l'entrée de menu reste visuellement active pendant toute
 * l'exécution ; ce garde-fou en est l'équivalent fonctionnel (bloque toute exécution simultanée,
 * avec un message explicite) sans le rendu visuel "grisé" demandé.
 */
const RUNNING_OPERATIONS = new Set<string>();

async function runGuardedOperation(operationName: string, run: () => Promise<void>): Promise<void> {
	if (RUNNING_OPERATIONS.has(operationName)) {
		await joplin.views.dialogs.showToast({
			message: `Opération ${operationName} déjà en cours — patientez qu'elle se termine.`,
			type: ToastType.Info,
			duration: 4000,
		});
		return;
	}

	RUNNING_OPERATIONS.add(operationName);
	await joplin.views.dialogs.showToast({
		message: `Opération ${operationName} démarre.`,
		type: ToastType.Info,
		duration: 3000,
	});
	try {
		await run();
	} finally {
		RUNNING_OPERATIONS.delete(operationName);
	}
}

/** Résumé lisible d'une erreur, pour l'afficher dans une boîte de dialogue — canal immédiat
 * garanti visible par l'utilisateur, en complément du fichier de log (voir pluginLogger.ts) :
 * `console.info`/`console.error` seuls ne suffisent pas, leur sortie part dans les DevTools d'une
 * fenêtre Electron cachée, jamais ouverte pour un plugin installé normalement (voir
 * pluginLogger.ts pour le détail vérifié dans le code source de Joplin). Partagé par les trois
 * modules. */
function describeError(error: unknown): string {
	if (error instanceof Error) {
		const httpCode = (error as { httpCode?: unknown }).httpCode;
		const noteContext = (error as { noteContext?: unknown }).noteContext;
		const header = httpCode ? `${error.name} [HTTP ${httpCode}]: ${error.message}` : `${error.name}: ${error.message}`;
		const parts = [
			typeof noteContext === 'string' ? noteContext : undefined,
			header,
			error.stack ? `\n${error.stack}` : undefined,
		];
		return parts.filter((part): part is string => Boolean(part)).join('\n');
	}
	return String(error);
}

// ---------------------------------------------------------------------------
// Module Check Resources
// ---------------------------------------------------------------------------

function checkResourcesSummaryLines(counters: CheckResourcesCounters, settings: CheckResourcesSettings): string[] {
	return [
		`Notes OK : ${counters.ok}`,
		`Notes avec resource(s) manquante(s) : ${counters.missing}`,
		`Resources distinctes vérifiées : ${counters.resourcesChecked}`,
		`Liens internes vers notes ignorés : ${counters.noteLinksIgnored}`,
		`Recontrôles forcés ("${settings.tagTrigger}" ou "Recontrôler toutes les notes") : ${counters.forcedRecheck}`,
		`Notes déjà contrôlées sur cet appareil, non recontrôlées : ${counters.alreadyCheckedSkipped}`,
		`Notes en erreur (ignorées, voir organisation-tools.log) : ${counters.errors}`,
		...(counters.repairedLocally === undefined ? [] : [`Ressources réparées par la recherche locale : ${counters.repairedLocally}`]),
	];
}

/**
 * Lance un contrôle complet et en rapporte le résultat. En cas de succès, toujours un toast (le
 * détail complet va dans le fichier de log), y compris pour la commande manuelle — pas de boîte de
 * fin, comme Maintenance générale. `interactive` ne change que le libellé (« (auto) ») et le
 * traitement d'une erreur : boîte de dialogue pour la commande manuelle (sous-menu Organisation),
 * toast pour un déclenchement automatique (voir `setupCheckResourcesAutoRun`), où une boîte
 * bloquante serait intrusive.
 */
async function runAndReportCheckResources(interactive: boolean): Promise<void> {
	try {
		const settings = await getCheckResourcesSettings();
		const counters = await runCheckResources(settings);
		const lines = checkResourcesSummaryLines(counters, settings);
		const label = interactive ? 'Contrôle des ressources' : 'Contrôle des ressources (auto)';

		await logInfo([`${label} : contrôle terminé.`, ...lines].join('\n'));
		await joplin.views.dialogs.showToast({
			message: `${label} : terminé — ${counters.ok} OK, ${counters.missing} manquante(s), `
				+ `${counters.errors} erreur(s).`,
			type: ToastType.Info,
			duration: 8000,
		});
	} catch (error) {
		// Sans ce filet, une exception ici (ex. appel joplin.data.* qui échoue) fait échouer
		// silencieusement tout le contrôle : aucun message, aucune étiquette posée, sans le moindre
		// signe visible pour l'utilisateur.
		await logError('Contrôle des ressources : erreur pendant le contrôle', error);
		if (interactive) {
			await joplin.views.dialogs.showMessageBox(
				`Contrôle des ressources : erreur pendant le contrôle.\n\n${describeError(error)}`,
			);
		} else {
			await joplin.views.dialogs.showToast({
				message: `Contrôle des ressources (auto) : erreur pendant le contrôle — ${describeError(error)}`,
				type: ToastType.Error,
				duration: 8000,
			});
		}
	}
}

/**
 * Met en place le démarrage automatique selon le réglage "Démarrage automatique"
 * (checkResources/settings.ts) : rien (lancement manuel uniquement), un contrôle au démarrage de
 * Joplin, ou un contrôle répété à intervalle régulier (minimum 4h, voir
 * MIN_AUTO_RUN_INTERVAL_HOURS). Le mode est lu une seule fois au démarrage du plugin : un
 * changement de réglage en cours de session ne prend effet qu'au prochain démarrage de Joplin.
 * Propre au module Check Resources — le module Deduplication n'a volontairement pas
 * d'équivalent, voir specs/joplin_organisation_tools_plugin_plan.md, section 6.
 */
function setupCheckResourcesAutoRun(settings: CheckResourcesSettings): void {
	if (settings.autoRunMode === AUTO_RUN_MODE_DISABLED) {
		return;
	}

	if (settings.autoRunMode === AUTO_RUN_MODE_ON_STARTUP) {
		// Fire-and-forget : ne bloque pas onStart (qui doit finir d'enregistrer les commandes et le
		// menu rapidement), le contrôle tourne en tâche de fond. Passe par le même garde-fou que la
		// commande manuelle (même clé "Contrôle des ressources") pour ne jamais tourner deux fois en même
		// temps — un lancement manuel pendant qu'un déclenchement automatique est en cours est ainsi
		// aussi refusé, pas seulement deux déclenchements automatiques qui se chevaucheraient.
		// Après la première synchro : la note de rapport d'un autre appareil doit déjà être là.
		void waitForFirstSync().then(() => runGuardedOperation('Contrôle des ressources', () => runAndReportCheckResources(false)));
		return;
	}

	if (settings.autoRunMode === AUTO_RUN_MODE_INTERVAL) {
		const intervalMs = settings.autoRunIntervalHours * 60 * 60 * 1000;
		setInterval(() => void runGuardedOperation('Contrôle des ressources', () => runAndReportCheckResources(false)), intervalMs);
	}
}

// ---------------------------------------------------------------------------
// Module Deduplication — aucun démarrage automatique (décision actée dans le plan, section 6) :
// déclenchement manuel uniquement. Fin signalée par un toast (détail dans le log) ; boîte de
// dialogue seulement en cas d'erreur.
// ---------------------------------------------------------------------------

const DEDUPLICATION_COMMAND = 'deduplication.run';

function dedupSummaryLines(result: DedupCycleResult): string[] {
	return [
		`Notes mises en cache (nouvelles) : ${result.caching.created}`,
		`Notes mises en cache (modifiées) : ${result.caching.recalculated}`,
		`Erreurs de mise en cache (ignorées, voir organisation-tools.log) : ${result.caching.errors}`,
		'',
		`Doublons trouvés : ${result.execution.duplicatesFound}`,
		`Doublons déplacés en Corbeille : ${result.execution.duplicatesTrashed}`,
		`Doublons déjà triés (étiquette historique, non supprimés) : ${result.execution.duplicatesAlreadyTriaged}`,
		`Erreurs pendant la fusion (ignorées, voir organisation-tools.log) : ${result.execution.errors}`,
		'',
		`Groupes de quasi-doublons détectés (étiquetés "dedup-quasi-doublon", jamais fusionnés `
			+ `automatiquement) : ${result.nearDuplicates.groupsFound}`,
		`Notes nouvellement étiquetées : ${result.nearDuplicates.notesTagged}`,
		`Erreurs pendant la détection (ignorées, voir organisation-tools.log) : ${result.nearDuplicates.errors}`,
		...(result.examinedTagEnabled ? [
			'',
			`Notes nouvellement étiquetées "${TAG_DEDUP_OK}" : ${result.examinedTag.notesTagged}`,
			`Erreurs d'étiquetage (ignorées, voir organisation-tools.log) : ${result.examinedTag.errors}`,
		] : []),
	];
}

async function runAndReportDeduplication(): Promise<void> {
	try {
		const result = await runDedupCycle();
		await logInfo(['Déduplication : cycle terminé (caching → fusion → caching).', ...dedupSummaryLines(result)].join('\n'));
		const cached = result.caching.created + result.caching.recalculated;
		await joplin.views.dialogs.showToast({
			message: `Déduplication : cycle terminé — ${cached} note(s) en cache, `
				+ `${result.execution.duplicatesTrashed} doublon(s) exact(s) mis à la Corbeille, `
				+ `${result.nearDuplicates.notesTagged} quasi-doublon(s) tagué(s) — voir ${await logLocation()}.`,
			type: ToastType.Info,
			duration: 8000,
		});
	} catch (error) {
		// Même filet que Check Resources : sans lui, une exception ici échouerait en silence, sans
		// le moindre signe visible pour l'utilisateur.
		await logError('Déduplication : erreur pendant le cycle', error);
		await joplin.views.dialogs.showMessageBox(
			`Déduplication : erreur pendant le cycle.\n\n${describeError(error)}`,
		);
	}
}

// ---------------------------------------------------------------------------
// Module Maintenance générale — démarrage automatique optionnel (réglage "Lancer au démarrage de
// Joplin", désactivé par défaut), même mécanisme que Check Resources : fire-and-forget au
// démarrage du plugin, via le même garde-fou que la commande manuelle (voir
// setupMaintenanceAutoRun). Contrairement à Check Resources, pas de mode "à intervalle régulier" —
// seulement au démarrage, comme demandé.
// ---------------------------------------------------------------------------

const MAINTENANCE_COMMAND = 'maintenance.run';
const CARNET_RECOVERY_COMMAND = 'carnetRecovery.run';
const STRUCTURE_COMMAND = 'structureEnforcement.run';
const EMPTY_FOLDERS_COMMAND = 'emptyFolders.run';
const ARCHIVE_COMMAND = 'archive.notes';
const TRASH_COMMAND = 'archive.trashNotes';
const TRANSFER_COMMAND = 'transfer.folder';
const FOLD_COMMAND = 'fold.notes';

/** Commande Archiver : les notes passées par le menu contextuel de la liste de notes, sinon les
 * notes sélectionnées (bouton de la barre de la note, menu Outils, panneau mobile). */
async function runAndReportArchive(noteIds?: string[]): Promise<void> {
	try {
		if (!(await getArchiveSettings()).enabled) {
			await joplin.views.dialogs.showToast({ message: 'Archivage désactivé dans les réglages (section Archivage).', type: ToastType.Info });
			return;
		}
		const ids = Array.isArray(noteIds) && noteIds.length ? noteIds : await joplin.workspace.selectedNoteIds();
		if (!ids.length) {
			await joplin.views.dialogs.showToast({ message: 'Archivage : aucune note sélectionnée.', type: ToastType.Info });
			return;
		}
		const result = await archiveNotes(ids);
		const message = `Archivage : ${archiveSummary(result)}`;
		await logInfo(message);
		await joplin.views.dialogs.showToast({ message, type: result.errors ? ToastType.Error : ToastType.Success, duration: 6000 });
	} catch (error) {
		await logError('Archivage : erreur', error);
		await joplin.views.dialogs.showMessageBox(`Archivage : erreur.\n\n${describeError(error)}`);
	}
}

/** Commande Supprimer : comme Archiver, mais envoie les notes à la Corbeille, sans confirmation. */
async function runAndReportTrash(noteIds?: string[]): Promise<void> {
	try {
		const ids = Array.isArray(noteIds) && noteIds.length ? noteIds : await joplin.workspace.selectedNoteIds();
		if (!ids.length) {
			await joplin.views.dialogs.showToast({ message: 'Suppression : aucune note sélectionnée.', type: ToastType.Info });
			return;
		}
		const result = await trashNotes(ids);
		const message = `Suppression : ${trashSummary(result)}`;
		await logInfo(message);
		await joplin.views.dialogs.showToast({ message, type: result.errors ? ToastType.Error : ToastType.Success, duration: 6000 });
	} catch (error) {
		await logError('Suppression : erreur', error);
		await joplin.views.dialogs.showMessageBox(`Suppression : erreur.

${describeError(error)}`);
	}
}

/** Commande manuelle Supprimer les carnets vides : toujours un toast, détail dans le log. Le
 * réglage du même nom ne concerne que Maintenance générale. */
async function runAndReportEmptyFolders(): Promise<void> {
	try {
		const result = await deleteEmptyFolders(true, async (wait) => {
			await joplin.views.dialogs.showToast({ message: `Carnets vides : ${wait}`, type: ToastType.Info, duration: 8000 });
		});
		const message = `Carnets vides : ${emptyFoldersSummary(result)}`;
		await logInfo(message);
		await joplin.views.dialogs.showToast({
			message,
			type: result.errors || result.skippedReason ? ToastType.Error : ToastType.Info,
			duration: 10000,
		});
	} catch (error) {
		await logError('Carnets vides : erreur', error);
		await joplin.views.dialogs.showMessageBox(`Carnets vides : erreur.\n\n${describeError(error)}`);
	}
}

/** Commande manuelle Structure enforcement : toujours un toast, détail dans le log. Le réglage
 * "Structure enforcement" ne concerne que Maintenance générale. */
async function runAndReportStructure(): Promise<void> {
	try {
		const result = await enforceStructure();
		const message = `Structure enforcement : ${structureSummary(result)}`;
		await logInfo(message);
		await joplin.views.dialogs.showToast({
			message,
			type: result.status === 'done' && !result.errors ? ToastType.Info : ToastType.Error,
			duration: 10000,
		});
	} catch (error) {
		await logError('Structure enforcement : erreur', error);
		await joplin.views.dialogs.showMessageBox(`Structure enforcement : erreur.

${describeError(error)}`);
	}
}

async function runAndReportCarnetRecovery(): Promise<void> {
	try {
		const name = await askCarnetName();
		if (name === null) return;
		await runGuardedOperation('Carnet recovery', () => recoverCarnet(name));
	} catch (error) {
		await logError('Carnet recovery : erreur', error);
		await joplin.views.dialogs.showMessageBox(`Carnet recovery : erreur.\n\n${describeError(error)}`);
	}
}

function logRotationSummaryLines(label: string, result: GeneralMaintenanceResult['profileLog']): string[] {
	// Rotation absente sur mobile (voir maintenance/orchestrator.ts).
	if (!result) return [];
	const sizeMb = (result.logFileSizeBytes / (1024 * 1024)).toFixed(2);

	if (result.skippedReason) {
		return [`${label} : ${result.skippedReason}, rien à faire.`];
	}
	if (!result.rotated) {
		return [`${label} : taille actuelle ${sizeMb} Mo, sous la limite — pas d'archivage.`];
	}
	return [
		result.truncated
			? `${label} : taille ${sizeMb} Mo, limite dépassée — archivé (horodaté + zip) et vidé.`
			: `${label} : taille ${sizeMb} Mo, limite dépassée — archivé (horodaté + zip), mais pas vidé `
				+ '(fichier verrouillé par un autre processus, voir organisation-tools.log) : sera réessayé '
				+ 'au prochain lancement.',
		`Archives supprimées (limite de nombre dépassée) : ${result.archivesDeleted}`,
	];
}

function maintenanceSummaryLines(result: GeneralMaintenanceResult): string[] {
	const { profileLog, pluginLog, clipperLog, sync, orphanNotes, structure, emptyFolders, profileManagement, notebookList } = result;
	const lines: string[] = [
		...logRotationSummaryLines('Log Joplin (log.txt)', profileLog),
		'',
		...logRotationSummaryLines('Log du plugin (organisation-tools.log)', pluginLog),
		'',
		...logRotationSummaryLines('Log Web Clipper (log-clipper.txt)', clipperLog),
		'',
	];

	if (!orphanNotes) {
		lines.push('Notes sans notebook : désactivé (réglage "Rattacher les notes sans notebook").');
	} else if (orphanNotes.found === 0) {
		lines.push('Notes sans notebook : aucune.');
	} else {
		lines.push(
			`Notes sans notebook : ${orphanNotes.found} trouvée(s), ${orphanNotes.moved} déplacée(s) dans `
				+ `"${orphanNotes.folderTitle}", ${orphanNotes.errors} erreur(s).`,
		);
	}
	lines.push('');

	if (structure === undefined) {
		lines.push('Structure enforcement : désactivé (réglage "Structure enforcement").');
	} else if (structure === null) {
		lines.push("Structure enforcement : échec (voir l'avertissement ci-dessus dans ce log).");
	} else {
		lines.push(`Structure enforcement : ${structureSummary(structure)}`);
	}
	lines.push('');

	if (emptyFolders === undefined) {
		lines.push('Carnets vides : désactivé (réglage "Supprimer les carnets vides").');
	} else if (emptyFolders === null) {
		lines.push("Carnets vides : échec (voir l'avertissement ci-dessus dans ce log).");
	} else {
		lines.push(`Carnets vides : ${emptyFoldersSummary(emptyFolders)}`);
	}
	lines.push('');

	if (profileManagement === undefined) {
		lines.push('Gestion de profile : désactivée ou indisponible sur cette plateforme.');
	} else if (profileManagement === null) {
		lines.push("Gestion de profile : échec (voir l'avertissement ci-dessus dans ce log).");
	} else {
		lines.push(`Gestion de profile : éléments synchronisés/total = ${profileManagement.row.Total}.`);
	}
	lines.push('');

	if (notebookList === undefined) {
		lines.push('Liste des carnets : désactivée (réglage "Liste des carnets").');
	} else if (notebookList === null) {
		lines.push("Liste des carnets : échec (voir l'avertissement ci-dessus dans ce log).");
	} else {
		lines.push(`Liste des carnets : ${notebookList.notebookCount} carnet(s).`);
	}
	lines.push('');

	if (!sync) {
		lines.push('Synchronisation : désactivée (réglage "Déclencher une synchronisation").');
	} else if (sync.triggered) {
		lines.push('Synchronisation : déclenchée (se poursuit en tâche de fond).');
	} else {
		lines.push(`Synchronisation : échec du déclenchement — ${sync.skippedReason}`);
	}

	return lines;
}

/**
 * Lance Maintenance générale et en rapporte le résultat. En cas de succès, toujours un toast (le
 * détail va dans le fichier de log), y compris pour la commande manuelle — pas de boîte de fin,
 * à la demande. `interactive` ne change que le traitement d'une erreur : boîte de dialogue pour la
 * commande manuelle, toast pour le déclenchement automatique au démarrage (voir
 * `setupMaintenanceAutoRun`), où une boîte bloquante serait intrusive à chaque ouverture de Joplin.
 */
async function runAndReportMaintenance(interactive: boolean): Promise<void> {
	try {
		const result = await runGeneralMaintenance();
		const lines = maintenanceSummaryLines(result);
		const label = interactive ? 'Maintenance générale' : 'Maintenance générale (auto)';

		await logInfo([`${label} : terminée.`, ...lines].join('\n'));
		// Seule étape qui modifie les notes de l'utilisateur : son résultat mérite d'être visible
		// sans ouvrir le log.
		const orphans = result.orphanNotes?.moved
			? ` (${result.orphanNotes.moved} note(s) sans notebook déplacée(s) dans "${result.orphanNotes.folderTitle}")`
			: '';
		const movedNotebooks = result.structure?.status === 'done' ? result.structure.moved.length : 0;
		const structure = movedNotebooks
			? ` (${movedNotebooks} carnet(s) rangé(s) dans "${result.structure?.status === 'done' ? result.structure.inbox : ''}")`
			: '';
		const deletedFolders = result.emptyFolders?.deleted.length
			? ` (${result.emptyFolders.deleted.length} carnet(s) vide(s) envoyé(s) à la Corbeille)`
			: '';
		const missing = result.structure?.status === 'done' && result.structure.missing.length
			? ` Carnets de la structure introuvables à la racine : ${result.structure.missing.map((name) => `"${name}"`).join(', ')}.`
			: '';
		await joplin.views.dialogs.showToast({
			message: `${label} : terminée${orphans}${structure}${deletedFolders} — voir ${await logLocation()} pour le détail.${missing}`,
			type: ToastType.Info,
			duration: 8000,
		});
	} catch (error) {
		// Même filet que Check Resources/Deduplication : sans lui, une exception ici échouerait en
		// silence, sans le moindre signe visible pour l'utilisateur.
		await logError('Maintenance générale : erreur pendant l\'exécution', error);
		if (interactive) {
			await joplin.views.dialogs.showMessageBox(
				`Maintenance générale : erreur pendant l'exécution.\n\n${describeError(error)}`,
			);
		} else {
			await joplin.views.dialogs.showToast({
				message: `Maintenance générale (auto) : erreur pendant l'exécution — ${describeError(error)}`,
				type: ToastType.Error,
				duration: 8000,
			});
		}
	}
}

/**
 * Met en place le démarrage automatique selon le réglage "Lancer au démarrage de Joplin"
 * (maintenance/settings.ts, runOnStartup) : rien par défaut, ou un passage complet de Maintenance
 * générale à chaque démarrage de Joplin. Le réglage est lu une seule fois au démarrage du plugin :
 * un changement en cours de session ne prend effet qu'au prochain démarrage de Joplin. Même
 * mécanisme que `setupCheckResourcesAutoRun`, sans l'équivalent du mode "à intervalle régulier"
 * (non demandé pour ce module).
 */
function setupMaintenanceAutoRun(settings: MaintenanceSettings): void {
	if (!settings.runOnStartup) return;

	// Fire-and-forget : ne bloque pas onStart (qui doit finir d'enregistrer les commandes et le
	// menu rapidement). Passe par le même garde-fou que la commande manuelle (même clé
	// "Maintenance générale") pour ne jamais tourner deux fois en même temps.
	// Après la première synchro, sinon les notes de rapport créées par un autre appareil ne sont pas
	// encore là et seraient créées en double (voir syncWait.ts).
	void waitForFirstSync().then(() => runGuardedOperation('Maintenance générale', () => runAndReportMaintenance(false)));
}

// ---------------------------------------------------------------------------

joplin.plugins.register({
	onStart: async function() {
		try {
			startWatchingFirstSync();
			// Version dans le log, pour savoir laquelle tourne sur chaque appareil (installation manuelle).
			await logInfo(`Organisation Tools ${manifest.version} démarré (${(await joplin.versionInfo()).platform}).`);
			await registerCheckResourcesSettings();
			await registerDeduplicationSettings();
			await registerMaintenanceSettings();
			await registerArchiveSettings();
			await guardNotificationIntervals({
				[KEY_PROGRESS_TOAST_COUNT]: 'Intervalle de notifications (notes)',
				[KEY_BATCH_SIZE]: 'Taille des lots',
			});
			await guardFixedSettings({
				[KEY_TAG_MISSING]: { label: 'Étiquette "resource manquante"', value: FIXED_TAG_MISSING },
			});

			const checkResourcesCommand = 'checkResources.run';
			await joplin.commands.register({
				name: checkResourcesCommand,
				label: 'Contrôle des ressources',
				execute: async () => {
					await runGuardedOperation('Contrôle des ressources', () => runAndReportCheckResources(true));
				},
			});

			await joplin.commands.register({
				name: DEDUPLICATION_COMMAND,
				label: 'Déduplication',
				execute: async () => {
					await runGuardedOperation('Déduplication', runAndReportDeduplication);
				},
			});

			await joplin.commands.register({
				name: MAINTENANCE_COMMAND,
				label: 'Maintenance générale',
				execute: async () => {
					await runGuardedOperation('Maintenance générale', () => runAndReportMaintenance(true));
				},
			});

			await joplin.commands.register({
				name: STRUCTURE_COMMAND,
				label: 'Structure enforcement',
				execute: async () => {
					await runGuardedOperation('Structure enforcement', runAndReportStructure);
				},
			});

			await joplin.commands.register({
				name: EMPTY_FOLDERS_COMMAND,
				label: 'Supprimer les carnets vides',
				execute: async () => {
					await runGuardedOperation('Supprimer les carnets vides', runAndReportEmptyFolders);
				},
			});

			await joplin.commands.register({
				name: CARNET_RECOVERY_COMMAND,
				label: 'Carnet recovery',
				execute: async () => {
					await runAndReportCarnetRecovery();
				},
			});

			await joplin.commands.register({
				name: ARCHIVE_COMMAND,
				label: 'Archiver',
				iconName: 'fas fa-archive',
				execute: async (noteIds?: string[]) => {
					await runAndReportArchive(noteIds);
				},
			});
			await joplin.commands.register({
				name: TRASH_COMMAND,
				label: 'Supprimer',
				iconName: 'fas fa-trash-alt',
				execute: async (noteIds?: string[]) => {
					await runAndReportTrash(noteIds);
				},
			});
			// Bouton dans la barre de la note (à gauche de la date), et entrée du menu contextuel de la
			// liste de notes (plusieurs notes à la fois). Un échec n'empêche pas le reste du démarrage.
			// Archivage désactivé (réglage archiveEnabled) : ni bouton ni entrée de menu, lu au démarrage
			// seulement, car l'API ne permet pas de retirer un bouton déjà créé.
			const archiveEnabled = (await getArchiveSettings()).enabled;
			try {
				if (archiveEnabled) {
					await joplin.views.toolbarButtons.create('archive.noteToolbarButton', ARCHIVE_COMMAND, ToolbarButtonLocation.NoteToolbar);
				}
				await joplin.views.toolbarButtons.create('archive.trashToolbarButton', TRASH_COMMAND, ToolbarButtonLocation.NoteToolbar);
				if (archiveEnabled && (await isDesktop())) {
					await joplin.views.menuItems.create('archive.noteListMenuItem', ARCHIVE_COMMAND, MenuItemLocation.NoteListContextMenu);
				}
			} catch (error) {
				await logError('Archivage / Suppression : bouton ou menu non créé', error);
			}

			// Replier le carnet : un id de carnet (menu contextuel des carnets) ou des ids de notes
			// (menu contextuel de la liste de notes) ; sinon les notes sélectionnées (bouton, menus).
			await joplin.commands.register({
				name: FOLD_COMMAND,
				label: 'Replier le carnet',
				iconName: 'fas fa-level-up-alt',
				execute: async (target?: string | string[]) => {
					try {
						const result = await foldNotes(target);
						const message = `Replier : ${foldSummary(result)}`;
						await logInfo(message);
						await joplin.views.dialogs.showToast({ message, type: result.errors ? ToastType.Error : ToastType.Success, duration: 8000 });
					} catch (error) {
						await logError('Replier : erreur', error);
						await joplin.views.dialogs.showMessageBox(`Replier : erreur.\n\n${describeError(error)}`);
					}
				},
			});
			try {
				await joplin.views.toolbarButtons.create('fold.toolbarButton', FOLD_COMMAND, ToolbarButtonLocation.NoteToolbar);
				if (await isDesktop()) {
					await joplin.views.menuItems.create('fold.folderContextMenuItem', FOLD_COMMAND, MenuItemLocation.FolderContextMenu);
					await joplin.views.menuItems.create('fold.noteListMenuItem', FOLD_COMMAND, MenuItemLocation.NoteListContextMenu);
				}
			} catch (error) {
				await logError('Replier : bouton ou menu non créé', error);
			}

			// Transfert d'un carnet (bureau uniquement : fichiers et commandes export/import de Joplin) :
			// menu contextuel des carnets, bouton de la barre de la note, Outils > Organisation. La boîte
			// d'arrivée importe les carnets envoyés à ce profil.
			if (await isDesktop()) {
				await joplin.commands.register({
					name: TRANSFER_COMMAND,
					label: 'Transférer le carnet',
					iconName: 'fas fa-share-square',
					execute: async (folderId?: string) => {
						try {
							await transferFolder(folderId);
						} catch (error) {
							await logError('Transfert : erreur', error);
							await joplin.views.dialogs.showMessageBox(`Transfert : erreur.

${describeError(error)}`);
						}
					},
				});
				try {
					await joplin.views.menuItems.create('transfer.folderContextMenuItem', TRANSFER_COMMAND, MenuItemLocation.FolderContextMenu);
					await joplin.views.toolbarButtons.create('transfer.toolbarButton', TRANSFER_COMMAND, ToolbarButtonLocation.NoteToolbar);
				} catch (error) {
					await logError('Transfert : bouton ou menu non créé', error);
				}
				startInboxWatch();
			}

			// Sous-menu Outils > Organisation, une entrée par module (décision actée dans le plan,
			// section "Menu") : joplin.views.menus.create est la seule API permettant de créer un
			// sous-menu personnalisé (joplin.views.menuItems.create ne peut cibler que les menus
			// intégrés de Joplin) — toutes les entrées doivent donc être enregistrées ensemble ici,
			// pas ajoutées incrémentalement plus tard.
			if (await isDesktop()) {
				await joplin.views.menus.create(
					'organisationTools.menu',
					'Organisation',
					[
						{ commandName: checkResourcesCommand, label: 'Contrôle des ressources' },
						{ commandName: DEDUPLICATION_COMMAND, label: 'Déduplication' },
						{ commandName: MAINTENANCE_COMMAND, label: 'Maintenance générale' },
						{ commandName: STRUCTURE_COMMAND, label: 'Structure enforcement' },
						{ commandName: EMPTY_FOLDERS_COMMAND, label: 'Supprimer les carnets vides' },
						{ commandName: CARNET_RECOVERY_COMMAND, label: 'Carnet recovery' },
						...(archiveEnabled ? [{ commandName: ARCHIVE_COMMAND, label: 'Archiver la note' }] : []),
						{ commandName: TRASH_COMMAND, label: 'Supprimer la note' },
						{ commandName: TRANSFER_COMMAND, label: 'Transférer le carnet' },
						{ commandName: FOLD_COMMAND, label: 'Replier le carnet (notes sélectionnées)' },
					],
					MenuItemLocation.Tools,
				);
			} else {
				await createMobilePanel([
					{ name: checkResourcesCommand, label: 'Contrôle des ressources' },
					{ name: DEDUPLICATION_COMMAND, label: 'Déduplication' },
					{ name: MAINTENANCE_COMMAND, label: 'Maintenance générale' },
					{ name: STRUCTURE_COMMAND, label: 'Structure enforcement' },
					{ name: EMPTY_FOLDERS_COMMAND, label: 'Supprimer les carnets vides' },
					{ name: CARNET_RECOVERY_COMMAND, label: 'Carnet recovery' },
					...(archiveEnabled ? [{ name: ARCHIVE_COMMAND, label: 'Archiver la note' }] : []),
					{ name: TRASH_COMMAND, label: 'Supprimer la note' },
					{ name: FOLD_COMMAND, label: 'Replier le carnet (note)' },
				]);
			}

			setupCheckResourcesAutoRun(await getCheckResourcesSettings());
			setupMaintenanceAutoRun(await getMaintenanceSettings());
		} catch (error) {
			// Même filet pour le démarrage du plugin : si l'enregistrement des réglages, des
			// commandes ou du sous-menu échoue, rien n'existe côté interface — sans ce try/catch,
			// rien ne l'indique nulle part.
			await logError('Organisation Tools : erreur au démarrage du plugin', error);
			try {
				await joplin.views.dialogs.showMessageBox(
					`Organisation Tools : échec au démarrage du plugin.\n\n${describeError(error)}`,
				);
			} catch {
				// L'API dialogs elle-même est indisponible à ce stade : le `logError` ci-dessus reste
				// le seul signe accessible, voir dataDir()/organisation-tools.log (pluginLogger.ts).
			}
		}
	},
});
