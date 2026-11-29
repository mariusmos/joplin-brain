import joplin from 'api';
import { SettingItemSubType, SettingItemType } from 'api/types';
import { isDesktop } from '../platform';

// Réglages du module Maintenance générale — deux opérations pour l'instant : rotation de logs de
// profil (profileLogMaintenance.ts, appliquée à la fois à log.txt de Joplin et à
// organisation-tools.log de ce plugin, voir maintenance/orchestrator.ts) et déclenchement d'une
// synchronisation (triggerSynchronization.ts). D'autres opérations de maintenance viendront
// s'ajouter à ce module par la suite ; leurs réglages rejoindront cette même section plutôt que
// d'en créer une par opération, comme Check Resources regroupe déjà plusieurs réglages sans lien
// direct entre eux dans une seule section.

const SECTION_NAME = 'maintenance';

export const KEY_LOG_MAX_SIZE_MB = 'logMaxSizeMb';
export const KEY_LOG_MAX_ARCHIVE_COUNT = 'logMaxArchiveCount';
export const KEY_LOG_ARCHIVE_DIR = 'logArchiveDir';
export const KEY_TRIGGER_SYNC = 'triggerSyncOnRun';
export const KEY_RUN_ON_STARTUP = 'runOnStartup';
export const KEY_PLUGINS_INVENTORY = 'pluginsInventory';
export const KEY_ORPHAN_NOTES = 'orphanNotes';
export const KEY_PROFILE_MANAGEMENT = 'profileManagement';
export const KEY_NOTEBOOK_LIST = 'notebookList';
export const KEY_ORPHAN_NOTES_FOLDER = 'orphanNotesFolder';
export const KEY_STRUCTURE_ENFORCEMENT = 'structureEnforcement';
export const KEY_EMPTY_FOLDERS = 'emptyFolders';

export const DEFAULT_LOG_MAX_SIZE_MB = 5;
export const DEFAULT_LOG_MAX_ARCHIVE_COUNT = 5;
// Vide = pas de dossier choisi par l'utilisateur, repli sur `<profileDir>/profileLogArchives` (voir
// profileLogMaintenance.ts, resolveArchiveDir) — impossible d'inscrire ce chemin ici en valeur par
// défaut statique : `profileDir` n'est connu qu'à l'exécution (joplin.settings.globalValue).
export const DEFAULT_LOG_ARCHIVE_DIR = '';
export const DEFAULT_TRIGGER_SYNC = true;
// Désactivé par défaut, contrairement à `triggerSyncOnRun` : un déclenchement automatique change le
// comportement de Joplin à chaque démarrage (archivage de fichiers, synchronisation réseau) — un
// choix qui doit rester explicite, jamais une surprise après une mise à jour du plugin.
export const DEFAULT_RUN_ON_STARTUP = false;
export const DEFAULT_PLUGINS_INVENTORY = false;
export const DEFAULT_ORPHAN_NOTES = false;
export const DEFAULT_PROFILE_MANAGEMENT = true;
export const DEFAULT_NOTEBOOK_LIST = true;
export const DEFAULT_ORPHAN_NOTES_FOLDER = '! Inbox';
// Désactivé par défaut, comme `orphanNotes` : déplace des carnets de l'utilisateur.
export const DEFAULT_STRUCTURE_ENFORCEMENT = false;
// Désactivé par défaut : supprime des carnets de l'utilisateur.
export const DEFAULT_EMPTY_FOLDERS = false;

export interface MaintenanceSettings {
	/** Toujours >= 1 Mo, converti en octets (voir getSettings). */
	logMaxSizeBytes: number;
	/** Toujours >= 1 (voir getSettings). */
	logMaxArchiveCount: number;
	/** Chemin absolu choisi par l'utilisateur pour les archives de log, ou chaîne vide pour le
	 * repli par défaut (voir DEFAULT_LOG_ARCHIVE_DIR ci-dessus). */
	logArchiveDir: string;
	/** Déclenche ou non une synchronisation à chaque passage de Maintenance générale (voir
	 * triggerSynchronization.ts) — activé par défaut, y compris lors d'un passage automatique
	 * (voir runOnStartup) : décision actée, le but explicite de ce réglage est justement de garder
	 * le suivi des suppressions de la cible de synchro active proche de zéro en continu. */
	triggerSyncOnRun: boolean;
	/** Lance Maintenance générale automatiquement à chaque démarrage de Joplin (voir
	 * `setupMaintenanceAutoRun`, index.ts) — désactivé par défaut. Contrairement à Check Resources,
	 * pas de mode "à intervalle régulier" : seulement un déclenchement au démarrage, comme demandé. */
	runOnStartup: boolean;
	/** Crée ou met à jour une note "Liste des plugins - <id du profil> - <ordinateur>" avec
	 * l'inventaire des plugins installés (voir pluginsInventory.ts). */
	pluginsInventory: boolean;
	/** Déplace les notes sans notebook dans `orphanNotesFolder` (voir orphanNotes.ts). */
	orphanNotes: boolean;
	/** Met à jour la note "Gestion de profile" (voir profileManagement.ts) — activé par défaut. */
	profileManagement: boolean;
	/** Met à jour la note "Liste des carnets" (voir notebookList.ts) — activé par défaut. */
	notebookList: boolean;
	/** Titre du notebook de destination, jamais vide (repli sur DEFAULT_ORPHAN_NOTES_FOLDER). */
	orphanNotesFolder: string;
	/** Range les carnets racine selon la note "Structure" (voir structureEnforcement.ts). */
	structureEnforcement: boolean;
	/** Envoie les carnets vides à la Corbeille (voir emptyFolders.ts). */
	emptyFolders: boolean;
}

/** Enregistre la section de réglages et ses clés. À appeler à chaque démarrage du plugin
 * (onStart), comme pour les autres modules (voir checkResources/settings.ts). */
export async function registerSettings(): Promise<void> {
	// Réglages des opérations propres au bureau, masqués sur mobile (voir orchestrator.ts).
	const desktop = await isDesktop();
	await joplin.settings.registerSection(SECTION_NAME, {
		label: 'Maintenance générale',
		iconName: 'fas fa-toolbox',
		description: "Opérations d'entretien technique du profil Joplin — rotation des fichiers de log (Joplin, ce plugin et Web Clipper), déclenchement d'une synchronisation, inventaire des plugins installés, rattachement des notes sans notebook, gestion de profile (statut de synchronisation), liste des carnets, structure enforcement, suppression des carnets vides. Le notebook du profil s'appelle « Organisation - <compte de synchro> » (l'email pour Joplin Cloud et Joplin Server) si la synchro utilise un compte, sinon « Organisation - <nom du profil> ».",
	});

	await joplin.settings.registerSettings({
		[KEY_LOG_MAX_SIZE_MB]: {
			value: DEFAULT_LOG_MAX_SIZE_MB,
			type: SettingItemType.Int,
			section: SECTION_NAME,
			public: desktop,
			minimum: 1,
			label: 'Taille limite des logs (Mo)',
			description:
				'Au-delà de cette taille, le fichier de log de profil Joplin (log.txt) ET le fichier de '
				+ 'log de ce plugin (organisation-tools.log) sont chacun horodatés, compressés (zip) puis '
				+ 'vidés — même limite appliquée séparément aux deux fichiers.',
		},
		[KEY_LOG_MAX_ARCHIVE_COUNT]: {
			value: DEFAULT_LOG_MAX_ARCHIVE_COUNT,
			type: SettingItemType.Int,
			section: SECTION_NAME,
			public: desktop,
			minimum: 1,
			label: 'Nombre d\'archives de log à conserver',
			description:
				'Par fichier (log.txt et organisation-tools.log comptés séparément) : les archives les '
				+ 'plus anciennes au-delà de cette limite sont supprimées.',
		},
		[KEY_LOG_ARCHIVE_DIR]: {
			value: DEFAULT_LOG_ARCHIVE_DIR,
			type: SettingItemType.String,
			subType: SettingItemSubType.DirectoryPath,
			section: SECTION_NAME,
			public: desktop,
			label: 'Dossier des archives de log',
			description:
				'Partagé par les deux fichiers (archives distinguées par leur nom). Laisser vide pour '
				+ 'utiliser l\'emplacement par défaut (sous-dossier "profileLogArchives" du dossier de '
				+ 'profil Joplin, celui qui contient log.txt). Un dossier différent est créé '
				+ 'automatiquement s\'il n\'existe pas encore.',
		},
		[KEY_TRIGGER_SYNC]: {
			value: DEFAULT_TRIGGER_SYNC,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Déclencher une synchronisation',
			description:
				'Lance une synchronisation (commande native "synchronize") à chaque passage de Maintenance '
				+ 'générale. Ne fait qu\'initier la synchro (comme un clic sur le bouton dédié), sans attendre '
				+ 'sa fin. Utile car Joplin ne purge le suivi des suppressions ("deleted_items") de la cible '
				+ 'de synchro active qu\'après une synchronisation réellement effectuée.',
		},
		[KEY_PLUGINS_INVENTORY]: {
			value: DEFAULT_PLUGINS_INVENTORY,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: desktop,
			label: 'Inventaire des plugins',
			description:
				'Crée ou met à jour une note "Liste des plugins - <id du profil> - <ordinateur>" dans le notebook du profil '
				+ '(Organisation - <nom du profil>) avec la liste des plugins installés pour ce profil.',
		},
		[KEY_NOTEBOOK_LIST]: {
			value: DEFAULT_NOTEBOOK_LIST,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Liste des carnets',
			description:
				'Crée ou met à jour une note "Liste des carnets" dans le notebook du profil (Organisation - '
				+ '<nom du profil>) : un tableau avec le nom de chaque carnet, son chemin et le nombre de notes '
				+ 'directement dans le carnet.',
		},
		[KEY_PROFILE_MANAGEMENT]: {
			value: DEFAULT_PROFILE_MANAGEMENT,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: desktop,
			label: 'Gestion de profile',
			description:
				'Ajoute une ligne (ordinateur, date, notes synchronisées / total) au tableau "Statut synchro '
				+ '/ total" de la note "Gestion de profile", dans le notebook du profil (Organisation - <nom '
				+ "du profil>). Les compteurs sont ceux de l'écran 'Statut de la synchronisation' de Joplin.",
		},
		[KEY_ORPHAN_NOTES]: {
			value: DEFAULT_ORPHAN_NOTES,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Rattacher les notes sans notebook',
			description:
				'Cherche les notes qui ne sont rattachées à aucun notebook (aucun notebook parent, ou '
				+ "notebook supprimé ou introuvable) et les déplace dans le notebook indiqué ci-dessous, créé "
				+ "s'il n'existe pas. Les notes en conflit ne sont pas concernées.",
		},
		[KEY_ORPHAN_NOTES_FOLDER]: {
			value: DEFAULT_ORPHAN_NOTES_FOLDER,
			type: SettingItemType.String,
			section: SECTION_NAME,
			public: true,
			label: 'Notebook des notes sans notebook',
			description:
				'Nom du notebook qui reçoit les notes sans notebook. Laisser vide pour utiliser '
				+ `"${DEFAULT_ORPHAN_NOTES_FOLDER}".`,
		},
		[KEY_STRUCTURE_ENFORCEMENT]: {
			value: DEFAULT_STRUCTURE_ENFORCEMENT,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Structure enforcement',
			description:
				'Lit la note "Structure" du notebook du profil (Organisation - <nom du profil>) : une ligne '
				+ '"Notebook: <nom>" par carnet autorisé à la racine, et une ligne "Inbox: <nom>". Tout autre '
				+ 'carnet racine est déplacé, avec son contenu, dans le carnet Inbox. Sans note Structure, '
				+ "rien n'est fait.",
		},
		[KEY_EMPTY_FOLDERS]: {
			value: DEFAULT_EMPTY_FOLDERS,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Supprimer les carnets vides',
			description:
				'Envoie à la Corbeille chaque carnet sans note dont les sous-carnets sont eux-mêmes vides. '
				+ 'Ne supprime jamais le notebook du profil, le notebook des notes sans notebook, ni l\'Inbox '
				+ 'et les carnets listés dans la note Structure. Chaque suppression est notée dans la note '
				+ '"Journal organisation" du notebook du profil.',
		},
		[KEY_RUN_ON_STARTUP]: {
			value: DEFAULT_RUN_ON_STARTUP,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: 'Lancer au démarrage de Joplin',
			description:
				'Exécute automatiquement Maintenance générale (rotation des logs, puis synchronisation si '
				+ 'activée ci-dessus) à chaque démarrage de Joplin, en plus du lancement manuel (menu Outils '
				+ '> Organisation). Pris en compte au prochain démarrage de Joplin si modifié en cours de '
				+ 'session. Jamais de boîte de dialogue bloquante dans ce cas : un toast et le fichier de '
				+ 'log (organisation-tools.log) suffisent, comme pour le Contrôle des ressources.',
		},
	});
}

/** Lit les valeurs courantes en un seul appel (voir JoplinSettings.values). */
export async function getSettings(): Promise<MaintenanceSettings> {
	const values = await joplin.settings.values([
		KEY_LOG_MAX_SIZE_MB,
		KEY_LOG_MAX_ARCHIVE_COUNT,
		KEY_LOG_ARCHIVE_DIR,
		KEY_TRIGGER_SYNC,
		KEY_RUN_ON_STARTUP,
		KEY_PLUGINS_INVENTORY,
		KEY_ORPHAN_NOTES,
		KEY_ORPHAN_NOTES_FOLDER,
		KEY_PROFILE_MANAGEMENT,
		KEY_NOTEBOOK_LIST,
		KEY_STRUCTURE_ENFORCEMENT,
		KEY_EMPTY_FOLDERS,
	]);
	const maxSizeMb = Math.max(1, (values[KEY_LOG_MAX_SIZE_MB] as number) || DEFAULT_LOG_MAX_SIZE_MB);
	return {
		logMaxSizeBytes: maxSizeMb * 1024 * 1024,
		logMaxArchiveCount: Math.max(1, (values[KEY_LOG_MAX_ARCHIVE_COUNT] as number) || DEFAULT_LOG_MAX_ARCHIVE_COUNT),
		logArchiveDir: ((values[KEY_LOG_ARCHIVE_DIR] as string) || DEFAULT_LOG_ARCHIVE_DIR).trim(),
		triggerSyncOnRun: values[KEY_TRIGGER_SYNC] as boolean,
		runOnStartup: values[KEY_RUN_ON_STARTUP] as boolean,
		pluginsInventory: values[KEY_PLUGINS_INVENTORY] as boolean,
		orphanNotes: values[KEY_ORPHAN_NOTES] as boolean,
		profileManagement: values[KEY_PROFILE_MANAGEMENT] as boolean,
		notebookList: values[KEY_NOTEBOOK_LIST] as boolean,
		structureEnforcement: values[KEY_STRUCTURE_ENFORCEMENT] as boolean,
		emptyFolders: values[KEY_EMPTY_FOLDERS] as boolean,
		orphanNotesFolder: ((values[KEY_ORPHAN_NOTES_FOLDER] as string) || '').trim() || DEFAULT_ORPHAN_NOTES_FOLDER,
	};
}
