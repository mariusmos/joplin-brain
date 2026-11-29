import joplin from 'api';
import { SettingItemType } from 'api/types';
import { clampNotificationInterval, NOTIFICATION_INTERVAL } from '../notificationInterval';

// Réglages du module Deduplication (voir specs/joplin_organisation_tools_plugin_plan.md, dépôt
// racine) : contrairement à Check Resources, ce module n'a pas de tags configurables (les
// étiquettes internes restent des constantes, comme côté script Python — voir orchestrator.ts) ni
// de démarrage automatique (décision actée, section 6). La taille des lots et l'affichage des
// notifications de progression sont réglables — demandé explicitement après le livrable 6, le lot
// fixe de 50 produisant environ 166 notifications sur un premier passage de ~8000 notes. Le seuil
// de similarité des quasi-doublons (groupNearDuplicates.ts) a été ajouté après un cas réel
// rencontré (trois reclippages du même article différant chacun d'une seule lettre, jamais
// détectés par l'empreinte exacte).

const SECTION_NAME = 'deduplication';

export const KEY_BATCH_SIZE = 'batchSize';
export const KEY_SHOW_BATCH_TOASTS = 'showBatchToasts';
export const KEY_NEAR_DUPLICATE_THRESHOLD_PERCENT = 'nearDuplicateThresholdPercent';
export const KEY_TAG_EXAMINED = 'tagExaminedNotes';

export const DEFAULT_BATCH_SIZE = NOTIFICATION_INTERVAL;
export const DEFAULT_SHOW_BATCH_TOASTS = true;
export const DEFAULT_TAG_EXAMINED = false;
// Vérifié empiriquement (voir groupNearDuplicates.ts) : des reclippages quasi identiques d'un même
// article, différant d'une seule lettre diacritique, atteignent ~99,9 % ; des notes sans rapport
// entre elles, sur un échantillon réel de ~6000 notes, restent sous 2 %. 99 % laisse une marge de
// sécurité confortable des deux côtés.
export const DEFAULT_NEAR_DUPLICATE_THRESHOLD_PERCENT = 99;
const MIN_NEAR_DUPLICATE_THRESHOLD_PERCENT = 50;

export interface DeduplicationSettings {
	/** Nombre de notes (pendant la mise en cache) ou de groupes de doublons (pendant la fusion)
	 * traités par lot (voir `chunk`, concurrency.ts) — gouverne aussi la cadence des notifications
	 * de progression, une par lot terminé. Toujours >= 1 (voir getSettings). */
	batchSize: number;
	/** Affiche ou non un toast à la fin de chaque lot (voir orchestrator.ts). Désactivable sans
	 * toucher à `batchSize`, qui a aussi un effet sur la résilience (un lot est l'unité à laquelle
	 * les erreurs sont journalisées, indépendamment de l'affichage des notifications). */
	showBatchToasts: boolean;
	/** Seuil de similarité (0-1) au-delà duquel deux notes de même titre sont considérées
	 * quasi-doublons (voir groupNearDuplicates.ts) — jamais fusionnées ni déplacées en Corbeille
	 * automatiquement, seulement étiquetées pour révision manuelle (voir orchestrator.ts,
	 * TAG_NEAR_DUPLICATE). Toujours >= 0.5 (voir getSettings). */
	nearDuplicateThreshold: number;
	/** Pose "/auto/dedup ok" sur chaque note examinée (désactivé par défaut). */
	tagExamined: boolean;
}

/** Enregistre la section de réglages et ses clés. À appeler à chaque démarrage du plugin
 * (onStart), comme pour Check Resources (voir checkResources/settings.ts). */
export async function registerSettings(): Promise<void> {
	await joplin.settings.registerSection(SECTION_NAME, {
		label: 'Déduplication',
		iconName: 'fas fa-clone',
		description: 'Détection et fusion des notes en double — taille des lots et notifications de progression.',
	});

	await joplin.settings.registerSettings({
		[KEY_BATCH_SIZE]: {
			value: DEFAULT_BATCH_SIZE,
			type: SettingItemType.Int,
			section: SECTION_NAME,
			public: true,
			minimum: NOTIFICATION_INTERVAL,
			label: 'Taille des lots',
			description:
				'Nombre de notes (mise en cache) ou de groupes de doublons (fusion) traités par lot. '
				+ 'Une notification peut être affichée à la fin de chaque lot (voir ci-dessous) : augmenter '
				+ 'cette valeur réduit leur fréquence sur un grand espace Joplin. '
				+ `Minimum ${NOTIFICATION_INTERVAL} : une valeur inférieure est remplacée par ${NOTIFICATION_INTERVAL}.`,
		},
		[KEY_SHOW_BATCH_TOASTS]: {
			value: DEFAULT_SHOW_BATCH_TOASTS,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Notifier la fin de chaque lot',
			description:
				'Affiche une notification (toast) à la fin de chaque lot traité, pendant la mise en cache '
				+ 'comme pendant la fusion. Sans effet sur la taille des lots elle-même.',
		},
		[KEY_NEAR_DUPLICATE_THRESHOLD_PERCENT]: {
			value: DEFAULT_NEAR_DUPLICATE_THRESHOLD_PERCENT,
			type: SettingItemType.Int,
			section: SECTION_NAME,
			public: true,
			minimum: MIN_NEAR_DUPLICATE_THRESHOLD_PERCENT,
			label: 'Seuil de similarité des quasi-doublons (%)',
			description:
				'Deux notes de même titre dont le texte est similaire à au moins ce pourcentage (sans être '
				+ 'identiques) sont étiquetées pour révision manuelle — jamais fusionnées ni déplacées en '
				+ 'Corbeille automatiquement. Capte les reclippages web quasi identiques qu\'une seule lettre '
				+ 'différente empêche l\'empreinte exacte de détecter.',
		},
		[KEY_TAG_EXAMINED]: {
			value: DEFAULT_TAG_EXAMINED,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Étiqueter les notes examinées ("/auto/dedup ok")',
			description:
				'Pose l\'étiquette "/auto/dedup ok" sur chaque note examinée. Décoché : aucune étiquette n\'est '
				+ 'ajoutée (celles déjà posées restent), le déroulement est suivi dans organisation-tools.log.',
		},
	});
}

/** Lit les valeurs courantes en un seul appel (voir JoplinSettings.values). */
export async function getSettings(): Promise<DeduplicationSettings> {
	const values = await joplin.settings.values([
		KEY_BATCH_SIZE,
		KEY_SHOW_BATCH_TOASTS,
		KEY_NEAR_DUPLICATE_THRESHOLD_PERCENT,
		KEY_TAG_EXAMINED,
	]);
	const thresholdPercent = Math.max(
		MIN_NEAR_DUPLICATE_THRESHOLD_PERCENT,
		Math.min(100, (values[KEY_NEAR_DUPLICATE_THRESHOLD_PERCENT] as number) || DEFAULT_NEAR_DUPLICATE_THRESHOLD_PERCENT),
	);
	return {
		batchSize: clampNotificationInterval(values[KEY_BATCH_SIZE]),
		showBatchToasts: values[KEY_SHOW_BATCH_TOASTS] as boolean,
		nearDuplicateThreshold: thresholdPercent / 100,
		tagExamined: Boolean(values[KEY_TAG_EXAMINED]),
	};
}
