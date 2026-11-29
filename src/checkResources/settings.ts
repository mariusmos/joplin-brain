import joplin from 'api';
import { SettingItemType } from 'api/types';
import { clampNotificationInterval, NOTIFICATION_INTERVAL } from '../notificationInterval';
import { isDesktop, os } from '../platform';
import * as path from 'path';

// Livrable 2 (voir specs/joplin_check_resources_plugin_plan.md, dépôt racine) : réglages du
// plugin, équivalents des clés [tags] tag_trigger/tag_ok/tag_missing de joplin_check_resources.ini
// (voir joplin_check_resources.py, DEFAULT_TAG_TRIGGER/DEFAULT_TAG_OK/DEFAULT_TAG_MISSING) —
// mêmes valeurs par défaut, pour qu'un espace Joplin déjà étiqueté par le script Python garde un
// sens immédiat une fois le plugin installé. Complété depuis par la fréquence des toasts de
// progression (orchestrator.ts) et le démarrage automatique (index.ts), sans équivalent côté
// script Python (un plugin peut tourner en tâche de fond, contrairement à un script CLI).

const SECTION_NAME = 'checkResources';

export const KEY_TAG_TRIGGER = 'tagTrigger';
/** Liste des notes contrôlées sur cet appareil, sur mobile (réglage masqué, voir checkedNotesStore.ts). */
export const KEY_CHECKED_NOTES = 'checkedNotesMobile';
export const KEY_TAG_MISSING = 'tagMissing';
export const KEY_PROGRESS_TOAST_COUNT = 'progressToastCount';
export const KEY_CHECK_MODE = 'checkMode';
export const KEY_RECHECK_ALL = 'recheckAll';
export const KEY_LOCAL_SEARCH = 'localSearch';
export const KEY_LOCAL_SEARCH_DIRS = 'localSearchDirs';

// Dossiers usuels du profil Windows/macOS/Linux, proposés par défaut pour la recherche locale.
const DEFAULT_LOCAL_SEARCH_SUBDIRS = ['Documents', 'Downloads', 'Pictures', 'Desktop', 'SynologyDrive'];

export const KEY_AUTO_RUN_MODE = 'autoRunMode';
export const KEY_AUTO_RUN_INTERVAL_HOURS = 'autoRunIntervalHours';

export const DEFAULT_TAG_TRIGGER = '/auto/force control ressources';
// Valeurs imposées, non modifiables (voir fixedSettings.ts).
/** Ancienne étiquette "OK", plus posée depuis 3.5.0 : supprimée au premier contrôle (voir orchestrator.ts). */
export const LEGACY_TAG_OK = '/auto/rsrcs ok';
export const FIXED_TAG_MISSING = '/auto/rsrcs manquantes';
export const DEFAULT_PROGRESS_TOAST_COUNT = NOTIFICATION_INTERVAL;

export const CHECK_MODE_FULL = 'full';
export const CHECK_MODE_METADATA = 'metadata';
export type CheckMode = typeof CHECK_MODE_FULL | typeof CHECK_MODE_METADATA;
export const DEFAULT_CHECK_MODE: CheckMode = CHECK_MODE_FULL;

export const AUTO_RUN_MODE_DISABLED = 'disabled';
export const AUTO_RUN_MODE_ON_STARTUP = 'onStartup';
export const AUTO_RUN_MODE_INTERVAL = 'interval';
export type AutoRunMode =
	| typeof AUTO_RUN_MODE_DISABLED
	| typeof AUTO_RUN_MODE_ON_STARTUP
	| typeof AUTO_RUN_MODE_INTERVAL;
export const DEFAULT_AUTO_RUN_MODE: AutoRunMode = AUTO_RUN_MODE_DISABLED;

// Minimum imposé (y compris si une valeur inférieure est stockée, ex. réglage édité à la main
// dans le fichier de config de Joplin) : un intervalle trop court transformerait un contrôle sur
// un gros espace en quasi-permanence en tâche de fond.
export const MIN_AUTO_RUN_INTERVAL_HOURS = 4;
export const DEFAULT_AUTO_RUN_INTERVAL_HOURS = 24;

export interface CheckResourcesSettings {
	tagTrigger: string;
	tagMissing: string;
	/** Intervalle, en nombre de notes contrôlées, entre deux toasts de progression (voir
	 * orchestrator.ts, progressInterval). */
	progressToastCount: number;
	checkMode: CheckMode;
	/** Recontrôle aussi les notes déjà classifiées, une seule fois : le réglage est remis à faux à la
	 * fin du contrôle (voir orchestrator.ts). */
	recheckAll: boolean;
	/** Recherche locale des resources introuvables (bureau uniquement, voir localSearch.ts). */
	localSearch: boolean;
	/** Dossiers de la recherche locale, jamais vide de dossiers vides. */
	localSearchDirs: string[];

	autoRunMode: AutoRunMode;
	/** Toujours >= MIN_AUTO_RUN_INTERVAL_HOURS (voir getSettings) ; utilisé uniquement si
	 * autoRunMode === AUTO_RUN_MODE_INTERVAL. */
	autoRunIntervalHours: number;
}

/** Enregistre la section de réglages et ses clés. À appeler à chaque démarrage du plugin
 * (onStart) : l'enregistrement est dynamique et ne persiste pas d'un lancement de Joplin à
 * l'autre, contrairement aux valeurs elles-mêmes (voir JoplinSettings.registerSettings). */
export async function registerSettings(): Promise<void> {
	const desktop = await isDesktop();
	await joplin.settings.registerSection(SECTION_NAME, {
		label: 'Contrôle des ressources',
		iconName: 'fas fa-paperclip',
		description:
			"Contrôle des resources (pièces jointes) référencées par les notes. Seules les notes dont une resource manque sont étiquetées ; le déroulement est suivi dans organisation-tools.log.",
	});

	await joplin.settings.registerSettings({
		[KEY_TAG_TRIGGER]: {
			value: DEFAULT_TAG_TRIGGER,
			type: SettingItemType.String,
			section: SECTION_NAME,
			public: true,
			label: 'Étiquette de recontrôle forcé',
			description:
				'Posée manuellement sur une note pour forcer un nouveau contrôle, même si elle a déjà été contrôlée. Sur '
				+ 'ordinateur, la recherche locale est toujours faite pour ses ressources introuvables. Le résultat est '
				+ 'ajouté dans la note "Forced check" ; l\'étiquette est retirée après la recherche.',
		},
		[KEY_CHECKED_NOTES]: {
			value: '[]',
			type: SettingItemType.String,
			section: SECTION_NAME,
			public: false,
			label: 'Notes contrôlées sur cet appareil (mobile)',
		},
		[KEY_TAG_MISSING]: {
			value: FIXED_TAG_MISSING,
			type: SettingItemType.String,
			section: SECTION_NAME,
			public: true,
			label: 'Étiquette "resource manquante"',
			description:
				'Posée quand au moins une resource référencée par la note est manquante ou non récupérable. '
				+ 'Valeur fixe, non modifiable.',
		},
		[KEY_PROGRESS_TOAST_COUNT]: {
			value: DEFAULT_PROGRESS_TOAST_COUNT,
			type: SettingItemType.Int,
			section: SECTION_NAME,
			public: true,
			minimum: NOTIFICATION_INTERVAL,
			label: 'Intervalle de notifications (notes)',
			description:
				'Intervalle en nombre de notes entre deux notifications de progression. Par exemple, 100 = 1 notification par 100 notes. '
				+ 'Pour 811 notes : 811÷100 ≈ 8 notifications. Plus petit = plus de notifications. '
				+ `Minimum ${NOTIFICATION_INTERVAL} : une valeur inférieure est remplacée par ${NOTIFICATION_INTERVAL}.`,
		},
		[KEY_CHECK_MODE]: {
			// Métadonnées par défaut sur mobile : le contrôle complet y lit chaque fichier en entier.
			value: (await isDesktop()) ? DEFAULT_CHECK_MODE : CHECK_MODE_METADATA,
			type: SettingItemType.String,
			isEnum: true,
			options: {
				[CHECK_MODE_FULL]: 'Contrôle complet (métadonnées et fichier)',
				[CHECK_MODE_METADATA]: 'Contrôle des métadonnées',
			},
			section: SECTION_NAME,
			public: true,
			label: 'Type de contrôle',
			description:
				"Contrôle complet : vérifie que la resource existe dans Joplin et que son fichier est présent. "
				+ "Contrôle des métadonnées : vérifie seulement que la resource existe dans Joplin ; plus rapide, "
				+ "mais un fichier absent n'est pas détecté et la note reçoit quand même l'étiquette "
				+ '"resources OK". Une note déjà classée n\'est pas recontrôlée en changeant ce réglage : poser '
				+ "l'étiquette de recontrôle forcé.",
		},
		[KEY_RECHECK_ALL]: {
			value: false,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Recontrôler toutes les notes au prochain contrôle',
			description:
				'Le prochain contrôle porte aussi sur les notes déjà étiquetées "resources OK" ou "resource '
				+ 'manquante", par exemple après une correction du contrôle. Se décoche tout seul une fois ce '
				+ 'contrôle terminé. Pour une seule note, poser plutôt l\'étiquette de recontrôle forcé.',
		},
		[KEY_LOCAL_SEARCH]: {
			value: false,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: desktop,
			label: 'Recherche locale',
			description:
				'Pour chaque resource introuvable, cherche dans les dossiers ci-dessous un fichier de même nom et de '
				+ 'même taille. S\'il est trouvé, il remplace le fichier de la resource, qui garde son identifiant : '
				+ 'la note la retrouve sans modification, et la prochaine synchronisation renvoie le fichier au serveur. '
				+ 'Un fichier de même nom mais d\'une autre taille est seulement signalé dans la note "Ressources '
				+ 'introuvables". Bureau uniquement.',
		},
		[KEY_LOCAL_SEARCH_DIRS]: {
			value: desktop ? DEFAULT_LOCAL_SEARCH_SUBDIRS.map((dir) => path.join(os.homedir(), dir)).join(';') : '',
			type: SettingItemType.String,
			section: SECTION_NAME,
			public: desktop,
			label: 'Dossiers de recherche locale',
			description:
				'Séparés par des points-virgules, parcourus avec leurs sous-dossiers. Les dossiers node_modules, .git '
				+ 'et AppData sont ignorés. Un dossier qui n\'existe pas est ignoré.',
		},
		[KEY_AUTO_RUN_MODE]: {
			value: DEFAULT_AUTO_RUN_MODE,
			type: SettingItemType.String,
			isEnum: true,
			options: {
				[AUTO_RUN_MODE_DISABLED]: 'Désactivé (lancement manuel uniquement)',
				[AUTO_RUN_MODE_ON_STARTUP]: 'Au démarrage de Joplin',
				[AUTO_RUN_MODE_INTERVAL]: 'À intervalle régulier',
			},
			section: SECTION_NAME,
			public: true,
			label: 'Démarrage automatique',
			description:
				'Contrôle si/quand le contrôle des resources se lance automatiquement, en plus du lancement '
				+ 'manuel (menu Outils > Organisation > Contrôle des ressources). Pris en compte au prochain démarrage de Joplin si '
				+ 'modifié en cours de session.',
		},
		[KEY_AUTO_RUN_INTERVAL_HOURS]: {
			value: DEFAULT_AUTO_RUN_INTERVAL_HOURS,
			type: SettingItemType.Int,
			section: SECTION_NAME,
			public: true,
			minimum: MIN_AUTO_RUN_INTERVAL_HOURS,
			label: 'Intervalle (heures)',
			description:
				`Utilisé uniquement si "Démarrage automatique" est réglé sur "À intervalle régulier". `
				+ `Minimum ${MIN_AUTO_RUN_INTERVAL_HOURS} heures (imposé même si une valeur inférieure est saisie).`,
		},
	});
}

/** Lit les valeurs courantes en un seul appel (voir JoplinSettings.values, plus rapide que
 * plusieurs appels à value() séparés). */
export async function getSettings(): Promise<CheckResourcesSettings> {
	const values = await joplin.settings.values([
		KEY_TAG_TRIGGER,
		KEY_PROGRESS_TOAST_COUNT,
		KEY_CHECK_MODE,
		KEY_RECHECK_ALL,
		KEY_LOCAL_SEARCH,
		KEY_LOCAL_SEARCH_DIRS,
		KEY_AUTO_RUN_MODE,
		KEY_AUTO_RUN_INTERVAL_HOURS,
	]);
	return {
		tagTrigger: values[KEY_TAG_TRIGGER] as string,
		tagMissing: FIXED_TAG_MISSING,
		progressToastCount: clampNotificationInterval(values[KEY_PROGRESS_TOAST_COUNT]),
		checkMode: values[KEY_CHECK_MODE] === CHECK_MODE_METADATA ? CHECK_MODE_METADATA : CHECK_MODE_FULL,
		recheckAll: Boolean(values[KEY_RECHECK_ALL]),
		localSearch: Boolean(values[KEY_LOCAL_SEARCH]),
		localSearchDirs: String(values[KEY_LOCAL_SEARCH_DIRS] ?? '').split(';').map((dir) => dir.trim()).filter(Boolean),
		autoRunMode: values[KEY_AUTO_RUN_MODE] as AutoRunMode,
		autoRunIntervalHours: Math.max(MIN_AUTO_RUN_INTERVAL_HOURS, values[KEY_AUTO_RUN_INTERVAL_HOURS] as number),
	};
}
