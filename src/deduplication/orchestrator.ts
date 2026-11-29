// Livrable 6 (voir specs/joplin_organisation_tools_plugin_plan.md, dépôt racine) : orchestrateur
// du module Deduplication — enchaîne automatiquement caching → exécution → caching (section 5 du
// plan), portage de `run_caching`/`run_deduplication` (joplin_dedup.py), sans la partie rapport
// CSV (éliminée) ni mode simulation (décision actée : pas de dry-run pour ce module).
//
// Concurrence : la phase de caching (téléchargement/normalisation du corps des notes, aucune
// écriture de tag) parallélise ses notes candidates (processWithConcurrency), comme Check
// Resources. La phase d'exécution (fusion de tags depuis un doublon vers l'initiale) reste
// délibérément **séquentielle** groupe par groupe : les tags à recopier sont arbitraires (pas
// connus à l'avance comme tagOk/tagMissing côté Check Resources), donc impossibles à pré-résoudre
// avant la boucle — paralléliser risquerait de créer deux fois la même étiquette si deux groupes
// différents découvraient simultanément qu'elle n'existe pas encore (le risque déjà rencontré et
// corrigé pour Check Resources, section correspondante de son propre plan).
//
// Notification de progression : un toast à la fin de chaque lot (voir `chunk`, concurrency.ts),
// aussi bien pendant le caching que l'exécution — portage de la cadence "Lot i/N" du script
// Python, adaptée en notification utilisateur plutôt qu'en ligne de log. Taille des lots et
// affichage des toasts sont réglables (voir settings.ts) : demandé après le livrable 6, un lot
// fixe de 50 produisant environ 166 notifications sur un premier passage de ~8000 notes.

import joplin from 'api';
import { ToastType } from 'api/types';
import { ReferenceStatusCache } from '../classification';
import { chunk, processWithConcurrency } from '../concurrency';
import {
	addTagToNote,
	fetchNoteBody,
	fetchNoteCachingInfo,
	fetchNoteSummaries,
	fetchTagsCache,
	getNoteTags,
	getNotesWithTag,
	getOrCreateTag,
	moveNoteToTrash,
	referenceChecker,
	removeTagFromNote,
} from '../joplinDataClient';
import {
	CACHING_ACTION_CREATED,
	DedupCache,
	determineCachingCandidates,
	pruneCache,
} from './dedupCache';
import { loadCache, saveCache } from './dedupCacheStore';
import { groupByFingerprint } from './groupByFingerprint';
import { groupNearDuplicates } from './groupNearDuplicates';
import { selectInitiale } from './selectInitiale';
import { DeduplicationSettings, getSettings } from './settings';
import { normalizeText } from './textNormalization';
import { logError, logInfo } from '../pluginLogger';

// Notes traitées en parallèle pendant le caching (voir l'en-tête de ce fichier). Même valeur que
// Check Resources (NOTE_PROCESSING_CONCURRENCY) : aucune raison objective d'en changer — seuls la
// taille des lots et l'affichage des toasts sont réglables (voir settings.ts), pas la concurrence.
const NOTE_PROCESSING_CONCURRENCY = 8;

// Étiquettes internes (voir joplin_dedup.py) : TAG_NOTE_INITIALE, TAG_NEAR_DUPLICATE et TAG_DEDUP_OK
// sont posées par ce module ; les trois autres sont des étiquettes historiques, jamais reposées ni par ce plugin ni
// par le script Python actuel, conservées uniquement pour ne pas les recopier depuis un doublon
// qui en porterait encore une d'avant leur retrait.
export const TAG_NOTE_INITIALE = 'dedup-note initiale';
// Posée sur toutes les notes d'un groupe de quasi-doublons (voir groupNearDuplicates.ts) — jamais
// de fusion de tags ni de déplacement en Corbeille associé, contrairement à TAG_NOTE_INITIALE :
// une similarité élevée mais non exacte reste une décision humaine, pas automatisable sans risque
// de faux positif (voir runNearDuplicateDetection).
export const TAG_NEAR_DUPLICATE = 'dedup-quasi-doublon';
const TAG_A_SUPPRIMER = 'dedup-a supprimer';
const TAG_A_COMPARER = 'dedup-a comparer';
const TAG_DEDUP_CACHED = 'dedup-cached';
// Posée sur chaque note examinée par un cycle complet (voir tagExaminedNotes). Indique que la note a
// été comparée aux autres au moins une fois, pas qu'elle n'a aucun doublon : une note modifiée
// depuis garde l'étiquette jusqu'au cycle suivant, qui la réexamine.
export const TAG_DEDUP_OK = '/auto/dedup ok';
const INTERNAL_TAG_TITLES = new Set([
	TAG_NOTE_INITIALE, TAG_NEAR_DUPLICATE, TAG_A_SUPPRIMER, TAG_A_COMPARER, TAG_DEDUP_CACHED, TAG_DEDUP_OK,
]);
// Les étiquettes de thème (mode "thematisation" du script Python, hors périmètre de ce plugin —
// voir le plan, introduction) ne sont jamais recopiées sur l'initiale, même si l'espace Joplin en
// porte encore d'anciennes : une note ne devrait jamais porter deux étiquettes "theme: ..." à la
// fois, et l'initiale garde la sienne (déjà classifiée ou non), jamais celle d'un doublon.
const THEME_TAG_PREFIX = 'theme: ';

export interface DedupCachingCounters {
	created: number;
	recalculated: number;
	errors: number;
}

export interface DedupExecutionCounters {
	duplicatesFound: number;
	duplicatesTrashed: number;
	duplicatesAlreadyTriaged: number;
	errors: number;
}

export interface NearDuplicateCounters {
	groupsFound: number;
	notesTagged: number;
	errors: number;
}

export interface ExaminedTagCounters {
	notesTagged: number;
	errors: number;
}

export interface DedupCycleResult {
	caching: DedupCachingCounters;
	execution: DedupExecutionCounters;
	nearDuplicates: NearDuplicateCounters;
	examinedTag: ExaminedTagCounters;
	/** Réglage tagExamined au moment du cycle. */
	examinedTagEnabled: boolean;
}

/**
 * Phase de caching : calcule/actualise le texte normalisé des notes nouvelles ou modifiées
 * (portage de `run_caching`, joplin_dedup.py). Retourne le cache mis à jour (purgé des entrées
 * dont l'id n'est plus une note vivante) ainsi que les compteurs de l'exécution.
 */
async function runCaching(
	cache: DedupCache,
	settings: DeduplicationSettings,
): Promise<{ cache: DedupCache; counters: DedupCachingCounters }> {
	const notes = await fetchNoteCachingInfo();
	const liveIds = new Set(notes.map((note) => note.id));
	const candidates = determineCachingCandidates(cache, notes);

	await logInfo(`Déduplication (cache) : ${candidates.length} note(s) à (re)calculer sur ${notes.length}.`);

	const updatedCache: DedupCache = new Map(cache);
	const counters: DedupCachingCounters = { created: 0, recalculated: 0, errors: 0 };

	const batches = chunk(candidates, settings.batchSize);
	for (const [batchIndex, batch] of batches.entries()) {
		await processWithConcurrency(batch, NOTE_PROCESSING_CONCURRENCY, async (candidate) => {
			try {
				const body = await fetchNoteBody(candidate.note.id);
				updatedCache.set(candidate.note.id, {
					id: candidate.note.id,
					title: candidate.note.title,
					normalizedText: normalizeText(body),
					createdTime: candidate.note.createdTime,
					updatedTime: candidate.note.updatedTime,
				});
				if (candidate.action === CACHING_ACTION_CREATED) counters.created += 1;
				else counters.recalculated += 1;
			} catch (error) {
				// Une note en erreur (ex. supprimée entre le listage et sa mise en cache) est
				// journalisée et comptée à part, sans interrompre la mise en cache des autres notes
				// du lot — même principe de résilience que Check Resources.
				counters.errors += 1;
				await logError(`Déduplication (cache) : erreur sur "${candidate.note.title}" (${candidate.note.id})`, error);
			}
		});

		await logInfo(`Déduplication (cache) : lot ${batchIndex + 1}/${batches.length} terminé (${batch.length} note(s)).`);
		if (settings.showBatchToasts && batches.length > 1) {
			await joplin.views.dialogs.showToast({
				message: `Déduplication (cache) : lot ${batchIndex + 1}/${batches.length} terminé.`,
				type: ToastType.Info,
			});
		}
	}

	return { cache: pruneCache(updatedCache, liveIds), counters };
}

/**
 * Phase d'exécution : détecte les groupes de doublons à partir du cache (empreinte de contenu
 * exacte), fusionne les étiquettes de chaque doublon sur la note initiale du groupe, déplace les
 * doublons en Corbeille — portage de `run_deduplication` (joplin_dedup.py).
 */
async function runDeduplicationExecution(
	cache: DedupCache,
	settings: DeduplicationSettings,
): Promise<DedupExecutionCounters> {
	const tagsCache = await fetchTagsCache();
	const allNotes = await fetchNoteSummaries();
	const liveIds = new Set(allNotes.map((note) => note.id));

	// Notes déjà étiquetées "note initiale" lors d'une exécution précédente : évite de reposer
	// l'étiquette à chaque passage. "a supprimer" est une étiquette historique (voir l'en-tête de
	// ce fichier) : jamais posée par ce plugin, mais si une note en porte encore une d'un ancien
	// mode de fonctionnement du script Python, la décision qu'elle représente (note déjà triée,
	// suppression en attente de revue manuelle) n'est jamais reconsidérée automatiquement — voir
	// plus bas.
	const initialeTaggedIds = await getNotesWithTag(TAG_NOTE_INITIALE, tagsCache);
	const alreadyTriagedIds = await getNotesWithTag(TAG_A_SUPPRIMER, tagsCache);

	const groups = groupByFingerprint(cache, liveIds);
	await logInfo(`Déduplication (fusion) : ${groups.length} groupe(s) de doublons potentiels.`);

	const counters: DedupExecutionCounters = {
		duplicatesFound: 0,
		duplicatesTrashed: 0,
		duplicatesAlreadyTriaged: 0,
		errors: 0,
	};
	// Cache de classification partagé {ref_id: statut} pour selectInitiale, sur toute l'exécution
	// (jamais reclasser deux fois le même id) — voir specs/joplin_check_resources_plugin_plan.md.
	const resourceStatusCache: ReferenceStatusCache = new Map();

	const batches = chunk(groups, settings.batchSize);
	for (const [batchIndex, batch] of batches.entries()) {
		// Séquentiel, jamais processWithConcurrency ici : voir l'en-tête de ce fichier (risque de
		// double création de tag si deux groupes différents étaient traités en parallèle).
		for (const group of batch) {
			try {
				const initiale = await selectInitiale(
					group.entries,
					{ fetchNoteBody, checker: referenceChecker },
					resourceStatusCache,
				);
				const duplicates = group.entries.filter((entry) => entry.id !== initiale.id);

				await logInfo(`Déduplication (fusion) : groupe "${initiale.title}" -> note initiale (${initiale.id}), `
					+ `${duplicates.length} doublon(s).`);

				if (!initialeTaggedIds.has(initiale.id)) {
					const initialeTagId = await getOrCreateTag(TAG_NOTE_INITIALE, tagsCache);
					await addTagToNote(initialeTagId, initiale.id);
					initialeTaggedIds.add(initiale.id);
				}

				for (const duplicate of duplicates) {
					counters.duplicatesFound += 1;

					// Les étiquettes du doublon sont toujours recopiées sur l'initiale, même si ce
					// doublon a déjà été trié par une exécution précédente (voir plus bas) : une
					// étiquette ajoutée après son triage doit quand même finir sur l'initiale, seule
					// note appelée à survivre.
					for (const tag of await getNoteTags(duplicate.id)) {
						if (INTERNAL_TAG_TITLES.has(tag.title)) continue;
						if (tag.title.toLowerCase().startsWith(THEME_TAG_PREFIX)) continue;
						const tagId = await getOrCreateTag(tag.title, tagsCache);
						await addTagToNote(tagId, initiale.id);
					}

					if (alreadyTriagedIds.has(duplicate.id)) {
						// Décision historique jamais reconsidérée automatiquement (voir l'en-tête) :
						// les étiquettes courantes viennent d'être recopiées ci-dessus, mais la note
						// elle-même n'est pas déplacée en Corbeille ici.
						counters.duplicatesAlreadyTriaged += 1;
						continue;
					}

					await moveNoteToTrash(duplicate.id);
					counters.duplicatesTrashed += 1;
				}
			} catch (error) {
				// Un groupe en erreur (ex. note supprimée entre le regroupement et son traitement)
				// est journalisé et compté à part, sans interrompre le traitement des autres groupes
				// du lot — même principe de résilience que Check Resources.
				counters.errors += 1;
				await logError(`Déduplication (fusion) : erreur sur le groupe "${group.fingerprint}"`, error);
			}
		}

		await logInfo(`Déduplication (fusion) : lot ${batchIndex + 1}/${batches.length} terminé (${batch.length} groupe(s)).`);
		if (settings.showBatchToasts && batches.length > 1) {
			await joplin.views.dialogs.showToast({
				message: `Déduplication (fusion) : lot ${batchIndex + 1}/${batches.length} terminé.`,
				type: ToastType.Info,
			});
		}
	}

	return counters;
}

/**
 * Détecte les quasi-doublons (similarité élevée mais empreinte de contenu différente, voir
 * groupNearDuplicates.ts) parmi les notes vivantes non déjà couvertes par un groupe de doublons
 * exacts (celles-ci viennent d'être traitées par `runDeduplicationExecution`, y compris déplacées
 * en Corbeille pour la plupart). Étiquette (`TAG_NEAR_DUPLICATE`) toutes les notes de chaque
 * groupe trouvé, sans jamais rien fusionner ni supprimer — seule une revue manuelle décide, une
 * similarité même très élevée n'étant jamais une certitude d'identité contrairement à une
 * empreinte de contenu exacte.
 */
async function runNearDuplicateDetection(
	cache: DedupCache,
	settings: DeduplicationSettings,
): Promise<NearDuplicateCounters> {
	const tagsCache = await fetchTagsCache();
	const allNotes = await fetchNoteSummaries();
	const liveIds = new Set(allNotes.map((note) => note.id));

	const exactGroupedIds = new Set<string>();
	for (const group of groupByFingerprint(cache, liveIds)) {
		for (const entry of group.entries) exactGroupedIds.add(entry.id);
	}
	const alreadyTaggedIds = await getNotesWithTag(TAG_NEAR_DUPLICATE, tagsCache);

	const groups = groupNearDuplicates(cache, liveIds, exactGroupedIds, settings.nearDuplicateThreshold);
	await logInfo(`Déduplication (quasi-doublons) : ${groups.length} groupe(s) détecté(s).`);

	const counters: NearDuplicateCounters = { groupsFound: 0, notesTagged: 0, errors: 0 };
	for (const group of groups) {
		try {
			counters.groupsFound += 1;
			await logInfo(
				`Déduplication (quasi-doublons) : groupe "${group.entries[0].title}" `
				+ `(similarité min. ${(group.minSimilarity * 100).toFixed(2)}%), ${group.entries.length} note(s) : `
				+ group.entries.map((e) => e.id).join(', '),
			);

			const tagId = await getOrCreateTag(TAG_NEAR_DUPLICATE, tagsCache);
			for (const entry of group.entries) {
				if (alreadyTaggedIds.has(entry.id)) continue;
				await addTagToNote(tagId, entry.id);
				alreadyTaggedIds.add(entry.id);
				counters.notesTagged += 1;
			}
		} catch (error) {
			// Même principe de résilience que les autres phases : un groupe en erreur est journalisé
			// et compté à part, sans interrompre le traitement des autres groupes.
			counters.errors += 1;
			await logError(`Déduplication (quasi-doublons) : erreur sur le groupe "${group.entries[0]?.title}"`, error);
		}
	}
	return counters;
}

/**
 * Pose TAG_DEDUP_OK sur les notes du cache qui ne la portent pas encore. Le cache ne contient que
 * des notes vivantes dont le texte a pu être lu : une note en erreur de mise en cache n'est pas
 * étiquetée. Le premier cycle étiquette donc toutes les notes, les suivants seulement les nouvelles.
 */
async function tagExaminedNotes(cache: DedupCache): Promise<ExaminedTagCounters> {
	const tagsCache = await fetchTagsCache();
	const alreadyTaggedIds = await getNotesWithTag(TAG_DEDUP_OK, tagsCache);
	const toTag = [...cache.keys()].filter((id) => !alreadyTaggedIds.has(id));
	const counters: ExaminedTagCounters = { notesTagged: 0, errors: 0 };
	if (toTag.length === 0) return counters;

	const tagId = await getOrCreateTag(TAG_DEDUP_OK, tagsCache);
	await processWithConcurrency(toTag, NOTE_PROCESSING_CONCURRENCY, async (noteId) => {
		try {
			await addTagToNote(tagId, noteId);
			counters.notesTagged += 1;
		} catch (error) {
			counters.errors += 1;
			await logError(`Déduplication : étiquette "${TAG_DEDUP_OK}" impossible à poser sur ${noteId}`, error);
		}
	});
	await logInfo(`Déduplication : étiquette "${TAG_DEDUP_OK}" posée sur ${counters.notesTagged} note(s).`);
	return counters;
}

function addCachingCounters(a: DedupCachingCounters, b: DedupCachingCounters): DedupCachingCounters {
	return {
		created: a.created + b.created,
		recalculated: a.recalculated + b.recalculated,
		errors: a.errors + b.errors,
	};
}

/**
 * Enchaîne les phases demandées (voir specs/joplin_organisation_tools_plugin_plan.md, section 5) :
 * caching (notes nouvelles/modifiées) → exécution (détection et fusion des doublons exacts,
 * déplacement en Corbeille) → détection des quasi-doublons (étiquetage seul, voir
 * `runNearDuplicateDetection`) → caching à nouveau (purge des entrées dont l'id vient d'être
 * déplacé en Corbeille, capture d'éventuelles modifications faites sur les initiales pendant
 * l'exécution). Une seule commande manuelle déclenche tout, contrairement au script CLI où
 * `caching` et `deduplication` sont deux commandes séparées (et qui n'a pas d'équivalent des
 * quasi-doublons, ajoutés uniquement côté plugin).
 *
 * La détection des quasi-doublons est placée après l'exécution (pas avant, pas en parallèle) :
 * elle a besoin de savoir quelles notes viennent d'être traitées comme doublons exacts
 * (`fetchNoteSummaries`, appelé à l'intérieur, reflète directement l'état vivant de Joplin — les
 * notes tout juste déplacées en Corbeille par `execution` n'y apparaissent déjà plus, sans
 * attendre le second caching).
 */
export async function runDedupCycle(): Promise<DedupCycleResult> {
	const settings = await getSettings();
	let cache = await loadCache();

	const firstCaching = await runCaching(cache, settings);
	cache = firstCaching.cache;
	await saveCache(cache);

	const execution = await runDeduplicationExecution(cache, settings);
	const nearDuplicates = await runNearDuplicateDetection(cache, settings);

	const secondCaching = await runCaching(cache, settings);
	cache = secondCaching.cache;
	await saveCache(cache);

	// Étiquette "/auto/dedup ok" facultative (réglage tagExamined) : sinon seul le log trace le cycle.
	const examinedTag = settings.tagExamined ? await tagExaminedNotes(cache) : { notesTagged: 0, errors: 0 };

	return {
		caching: addCachingCounters(firstCaching.counters, secondCaching.counters),
		execution,
		nearDuplicates,
		examinedTag,
		examinedTagEnabled: settings.tagExamined,
	};
}
