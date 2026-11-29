// Livrable 5 (voir specs/joplin_check_resources_plugin_plan.md, dépôt racine) : orchestrateur —
// portage direct de `run_check_resources` (joplin_check_resources.py), sans la partie rapport CSV
// (éliminée, décision actée dans le plan section 1) ni le `batch_size` du script Python (flush du
// CSV/cadence des logs, disparu avec le CSV, et il n'y a pas de campagne répartie entre plusieurs
// lancements à reprendre ici, contrairement au script CLI). Les notes sont en revanche bien
// traitées par lots concurrents (NOTE_PROCESSING_CONCURRENCY, voir plus bas) — un mécanisme de
// vitesse, sans rapport avec l'ancien `batch_size`. La restitution se fait par les compteurs
// retournés, affichés en notification par l'appelant (voir index.ts), avec des toasts de
// progression en cours de route.

import joplin from 'api';
import { ToastType } from 'api/types';
import { CHECK_MODE_METADATA, CheckResourcesSettings, KEY_RECHECK_ALL } from './settings';
import {
	classifyReferences,
	metadataOnlyChecker,
	extractResourceIds,
	REFERENCE_NOTE_LINK,
	ReferenceStatusCache,
} from '../classification';
import {
	addTagToNote,
	fetchNoteBody,
	fetchNoteSummaries,
	fetchTagsCache,
	getNotesWithTag,
	getOrCreateTag,
	referenceChecker,
	removeTagFromNote,
} from '../joplinDataClient';
import { computeScope } from './scope';
import { processWithConcurrency } from '../concurrency';
import { logError, logInfo } from '../pluginLogger';
import { createMissingResourcesReport, MissingResourceRecord, formatDateCET, resourceName } from './missingResourcesReport';
import { LocalSearchResult, searchAndRepair } from './localSearch';
import { isDesktop } from '../platform';
import { deviceName } from '../maintenance/journal';
import { appendForcedCheckReport } from './forcedCheckReport';
import { ForcedCheckEntry } from './forcedCheckTable';
import { loadCheckedHere, saveCheckedHere } from './checkedNotesStore';

/** Note portant l'étiquette de recontrôle forcé, pour la note "Forced check". */
interface ForcedNote {
	title: string;
	resourceCount: number;
	/** Resources introuvables au contrôle, avant la recherche locale. */
	missing: string[];
	error?: string;
}

// Nombre de notes traitées en parallèle (voir processWithConcurrency) : un compromis entre
// vitesse (le traitement séquentiel d'origine attend chaque appel IPC l'un après l'autre — lent
// sur un espace de plusieurs milliers de notes) et le risque de saturer le pont IPC avec un trop
// grand nombre d'appels simultanés. Valeur empirique, à ajuster si besoin.
const NOTE_PROCESSING_CONCURRENCY = 8;

export interface CheckResourcesCounters {
	/** Notes dont toutes les resources référencées sont présentes (ou qui n'en référencent
	 * aucune). */
	ok: number;
	/** Notes ayant au moins une resource manquante ou non récupérable. */
	missing: number;
	/** Ids de resources distincts vérifiés (hors liens vers d'autres notes). */
	resourcesChecked: number;
	/** Ids distincts reconnus comme liens vers d'autres notes, écartés du contrôle. */
	noteLinksIgnored: number;
	/** Notes déjà classifiées (ok ou missing) mais recontrôlées de force via tagTrigger. */
	forcedRecheck: number;
	/** Notes déjà classifiées, non recontrôlées (hors périmètre de cette exécution). */
	alreadyClassifiedSkipped: number;
	/** Notes étiquetées sur un autre appareil, contrôlées pour la première fois sur celui-ci. */
	classifiedElsewhere: number;
	/** Notes candidates dont le traitement a échoué de façon imprévue (ex. note supprimée entre le
	 * listage et son traitement) — ni ok ni missing, ignorées plutôt que d'interrompre le contrôle
	 * des autres notes du périmètre. Le détail (laquelle, pourquoi) est journalisé via `logError`
	 * (voir ../pluginLogger.ts), pas dans ce compteur. */
	errors: number;
	/** Resources réparées par la recherche locale (voir localSearch.ts) ; undefined si elle n'a pas
	 * eu lieu (réglage désactivé, mobile, ou aucune resource introuvable). */
	repairedLocally?: number;
}

/**
 * Contrôle les resources de toutes les notes du périmètre (voir `computeScope`), étiquette le
 * résultat (`tagOk`/`tagMissing`), retire `tagTrigger` des notes qui le portaient. Portage direct
 * de `run_check_resources` (joplin_check_resources.py). Si des ressources manquent, génère
 * automatiquement un notebook de rapport contenant le détail avec le nom exact du profil Joplin.
 */
export async function runCheckResources(
	settings: CheckResourcesSettings,
): Promise<CheckResourcesCounters> {
	const tagsCache = await fetchTagsCache();

	// Notes déjà étiquetées ok/missing lors d'une exécution précédente : évite un appel de lecture
	// des étiquettes par note pour savoir si l'étiquette opposée doit être retirée, et sert
	// directement à exclure ces notes du périmètre par défaut. Les trois lectures sont
	// indépendantes (aucune ne dépend du résultat d'une autre) : lancées en parallèle plutôt qu'en
	// séquence.
	const [okTaggedIds, missingTaggedIds, triggerTaggedIds] = await Promise.all([
		getNotesWithTag(settings.tagOk, tagsCache),
		getNotesWithTag(settings.tagMissing, tagsCache),
		getNotesWithTag(settings.tagTrigger, tagsCache),
	]);
	// Id de l'étiquette de recontrôle forcé, lu une seule fois (jamais créée ici : elle existe déjà
	// puisque triggerTaggedIds n'est non vide que si elle est dans tagsCache).
	const triggerTagId = tagsCache.get(settings.tagTrigger.toLowerCase());

	const allNotes = await fetchNoteSummaries();
	const checkedHere = await loadCheckedHere();
	const { candidates, forcedRecheck, alreadyClassifiedSkipped, classifiedElsewhere } = computeScope(
		allNotes,
		okTaggedIds,
		missingTaggedIds,
		triggerTaggedIds,
		settings.recheckAll,
		checkedHere,
	);

	await logInfo(
		`Contrôle des ressources : ${candidates.length} note(s) à contrôler `
		+ `(dont ${candidates.length - forcedRecheck - classifiedElsewhere} sans statut connu, `
		+ `${classifiedElsewhere} étiquetée(s) sur un autre appareil, ${forcedRecheck} recontrôlée(s) `
		+ `de force via "${settings.tagTrigger}"${settings.recheckAll ? ' ou "Recontrôler toutes les notes"' : ''}) ; `
		+ `${alreadyClassifiedSkipped} note(s) déjà `
		+ 'classifiée(s) non recontrôlée(s). '
		+ `Type de contrôle : ${settings.checkMode === CHECK_MODE_METADATA ? 'métadonnées' : 'complet'}.`,
	);

	const checker = settings.checkMode === CHECK_MODE_METADATA ? metadataOnlyChecker(referenceChecker) : referenceChecker;

	// Résolution unique de tagOk/tagMissing avant la boucle, plutôt que "get or create" paresseux
	// à la première note qui en a besoin (comme le fait le script Python, sans risque puisqu'il
	// est strictement séquentiel) : avec plusieurs notes traitées en parallèle
	// (NOTE_PROCESSING_CONCURRENCY), deux notes découvrant simultanément qu'un tag n'existe pas
	// encore pourraient sinon en créer deux exemplaires en double. Aucune écriture si le périmètre
	// est vide (rien à taguer).
	const [okTagId, missingTagId] = candidates.length > 0
		? await Promise.all([getOrCreateTag(settings.tagOk, tagsCache), getOrCreateTag(settings.tagMissing, tagsCache)])
		: [undefined, undefined];

	const statusCache: ReferenceStatusCache = new Map();
	const missingRecords: MissingResourceRecord[] = [];
	// Notes portant l'étiquette tagTrigger : toujours soumises à la recherche locale (sur ordinateur),
	// résultat dans la note "Forced check", étiquette retirée après la recherche.
	const forcedNotes = new Map<string, ForcedNote>();
	const counters: CheckResourcesCounters = {
		ok: 0,
		missing: 0,
		resourcesChecked: 0,
		noteLinksIgnored: 0,
		forcedRecheck,
		alreadyClassifiedSkipped,
		classifiedElsewhere,
		errors: 0,
	};

	// Notes traitées par lots de NOTE_PROCESSING_CONCURRENCY en parallèle plutôt qu'une par une :
	// chaque note est indépendante des autres (statusCache est le seul état partagé, en lecture
	// comme en écriture sans risque — voir sa définition), et le traitement séquentiel d'origine
	// attendait inutilement chaque appel IPC avant de démarrer le suivant.
	let processedCount = 0;
	// Fréquence des toasts de progression : le paramètre progressToastCount représente
	// l'intervalle en nombre de notes (ex: 100 = 1 toast par 100 notes).
	// Pour 811 notes et progressToastCount=100, on obtient ~8 toasts de progression.
	const progressInterval = Math.max(1, settings.progressToastCount);
	const expectedToastCount = Math.ceil(candidates.length / progressInterval);
	await logInfo(
		`Contrôle des ressources : ${candidates.length} note(s) à contrôler, intervalle = ${progressInterval} notes, `
		+ `~${expectedToastCount} toast(s) de progression attendus`,
	);

	await processWithConcurrency(candidates, NOTE_PROCESSING_CONCURRENCY, async (note, index) => {
		// Volontairement laissé en `console.info` seul (jamais dans le fichier de log, voir
		// pluginLogger.ts) : une ligne par note irait jusqu'à plusieurs milliers d'entrées par
		// exécution sur un gros espace, rendant le fichier illisible et déclenchant sa purge par
		// taille bien plus souvent qu'utile. Le résumé (ci-dessus) et les erreurs (ci-dessous)
		// suffisent à suivre le déroulement depuis le fichier de log.
		console.info(`Contrôle des ressources [${index + 1}/${candidates.length}] : "${note.title}" (${note.id})`);

		// Isole les erreurs par note (voir le catch plus bas) : sans ce try/catch, une erreur sur
		// une note précise (ex. note supprimée entre le listage et la lecture de son corps)
		// interromprait tout le contrôle, y compris pour les notes non encore traitées.
		try {
			const body = await fetchNoteBody(note.id);
			const refIds = extractResourceIds(body);
			// Ids encore jamais classés durant cette exécution : seuls ceux-là alimentent les
			// compteurs "distincts" du résumé final (voir classifyReferences, qui se charge
			// lui-même de ne jamais reclasser un id déjà présent dans statusCache).
			const newIds = refIds.filter((id) => !statusCache.has(id));

			const { missing, noteLinks } = await classifyReferences(refIds, checker, statusCache);

			counters.resourcesChecked += newIds.filter((id) => statusCache.get(id) !== REFERENCE_NOTE_LINK).length;
			counters.noteLinksIgnored += newIds.filter((id) => statusCache.get(id) === REFERENCE_NOTE_LINK).length;

			if (noteLinks.length > 0) {
				console.info(`  -> ${noteLinks.length} lien(s) interne(s) vers d'autres notes ignoré(s) (pas des resources)`);
			}

			if (missing.length > 0) {
				counters.missing += 1;
				console.info(`  -> ${missing.length} resource(s) manquante(s)`);
				if (!missingTaggedIds.has(note.id) && missingTagId) await addTagToNote(missingTagId, note.id);
				if (okTaggedIds.has(note.id) && okTagId) await removeTagFromNote(okTagId, note.id);
				missingRecords.push({
					noteId: note.id,
					noteTitle: note.title,
					missingIds: missing,
					checkTime: formatDateCET(new Date()),
				});
			} else {
				counters.ok += 1;
				console.info('  -> OK');
				if (!okTaggedIds.has(note.id) && okTagId) await addTagToNote(okTagId, note.id);
				if (missingTaggedIds.has(note.id) && missingTagId) await removeTagFromNote(missingTagId, note.id);
			}

			checkedHere?.add(note.id);
			if (triggerTaggedIds.has(note.id)) {
				forcedNotes.set(note.id, { title: note.title, resourceCount: refIds.length - noteLinks.length, missing: [...missing] });
			}
		} catch (error) {
			if (triggerTaggedIds.has(note.id)) {
				forcedNotes.set(note.id, {
					title: note.title,
					resourceCount: 0,
					missing: [],
					error: error instanceof Error ? error.message : String(error),
				});
			}
			// Une note en erreur (ex. supprimée entre le listage et son traitement) est journalisée
			// et comptée à part, mais n'interrompt jamais le contrôle des autres notes du périmètre
			// — sur un espace de plusieurs milliers de notes, faire échouer tout le contrôle pour
			// une seule note serait disproportionné. Voir index.ts, describeError, pour l'affichage
			// détaillé si l'appelant choisit de remonter une erreur individuelle.
			counters.errors += 1;
			await logError(
				`Contrôle des ressources : erreur en traitant "${note.title}" (${note.id}, ${index + 1}/${candidates.length})`,
				error,
			);
		}

		processedCount += 1;
		if (processedCount % progressInterval === 0 || processedCount === candidates.length) {
			const message = `Contrôle des ressources : ${processedCount}/${candidates.length} note(s) contrôlée(s)…`;
			await logInfo(`Toast de progression : ${message}`);
			await joplin.views.dialogs.showToast({
				message,
				type: ToastType.Info,
			});
		}
	});

	if (checkedHere) await saveCheckedHere(checkedHere, new Set(allNotes.map((note) => note.id)));

	// Recherche locale : répare ce qui peut l'être, puis rebascule en "resources OK" les notes dont
	// toutes les resources introuvables ont été réparées. Porte sur toutes les notes si le réglage
	// est coché, sinon seulement sur celles qui portent l'étiquette de recontrôle forcé.
	const desktop = await isDesktop();
	let sameNameFiles = new Map<string, string[]>();
	let local: LocalSearchResult | undefined;
	const searchIds = missingRecords
		.filter((record) => settings.localSearch || forcedNotes.has(record.noteId))
		.flatMap((record) => record.missingIds);
	if (searchIds.length > 0 && desktop) {
		local = await searchAndRepair(searchIds, settings.localSearchDirs);
		counters.repairedLocally = local.repaired.size;
		sameNameFiles = local.candidates;
		for (const record of [...missingRecords]) {
			record.missingIds = record.missingIds.filter((id) => !local.repaired.has(id));
			if (record.missingIds.length > 0) continue;
			missingRecords.splice(missingRecords.indexOf(record), 1);
			counters.missing -= 1;
			counters.ok += 1;
			if (okTagId) await addTagToNote(okTagId, record.noteId);
			if (missingTagId) await removeTagFromNote(missingTagId, record.noteId);
			await logInfo(`Recherche locale : "${record.noteTitle}" (${record.noteId}) repasse en "${settings.tagOk}".`);
		}
	}

	if (missingRecords.length > 0) {
		await createMissingResourcesReport(missingRecords, sameNameFiles);
	}

	// Recontrôles forcés : étiquette retirée une fois la recherche faite (conservée si la note est
	// en erreur, pour qu'elle soit recontrôlée), puis résultat dans la note "Forced check".
	if (forcedNotes.size > 0) {
		const date = formatDateCET(new Date());
		const device = await deviceName();
		const entries: ForcedCheckEntry[] = [];
		for (const [noteId, forced] of forcedNotes) {
			if (!forced.error && triggerTagId) await removeTagFromNote(triggerTagId, noteId);
			const missing = [];
			for (const id of forced.missing) {
				missing.push({
					id,
					name: await resourceName(id),
					repairedFrom: local?.repaired.get(id),
					sameNameOnly: local?.candidates.get(id),
				});
			}
			entries.push({
				date,
				device,
				noteTitle: forced.title,
				noteId,
				resourceCount: forced.resourceCount,
				error: forced.error,
				missing,
				localSearch: missing.length === 0 ? 'notNeeded' : desktop ? 'done' : 'unavailable',
			});
		}
		await appendForcedCheckReport(entries);
	}

	// Recontrôle complet demandé une seule fois : décoché une fois le contrôle terminé (une
	// exception plus haut le laisse coché, pour qu'il soit refait).
	if (settings.recheckAll) {
		await joplin.settings.setValue(KEY_RECHECK_ALL, false);
		await logInfo('Contrôle des ressources : recontrôle de toutes les notes terminé, réglage décoché.');
	}

	return counters;
}
