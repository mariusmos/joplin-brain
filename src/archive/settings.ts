import joplin from 'api';
import { SettingItemType } from 'api/types';
import { DEFAULT_ARCHIVE_FORMAT } from './archivePlan';

// Réglages de l'archivage des notes (voir archive.ts).

const SECTION_NAME = 'archive';

export const KEY_ARCHIVE_ENABLED = 'archiveEnabled';
export const KEY_ARCHIVE_FORMAT = 'archiveFolderFormat';
export const KEY_ARCHIVE_DATE = 'archiveDateSource';

export type ArchiveDateSource = 'archive' | 'created' | 'updated';

export interface ArchiveSettings {
	/** Fonction Archiver activée (bouton, menus). */
	enabled: boolean;
	/** Format du chemin du carnet d'archive, jamais vide. */
	format: string;
	/** Date qui donne l'année (et le mois, le jour) du chemin. */
	dateSource: ArchiveDateSource;
}

export async function registerSettings(): Promise<void> {
	await joplin.settings.registerSection(SECTION_NAME, {
		label: 'Archivage',
		iconName: 'fas fa-archive',
		description:
			'Le bouton "Archiver" (barre de la note, menu contextuel de la liste de notes, Outils > Organisation) '
			+ 'déplace la note, ou les notes sélectionnées, dans le carnet d\'archive ci-dessous, créé au besoin.',
	});
	await joplin.settings.registerSettings({
		[KEY_ARCHIVE_ENABLED]: {
			value: true,
			type: SettingItemType.Bool,
			section: SECTION_NAME,
			public: true,
			label: "Activer l'archivage",
			description:
				'Décoché : le bouton "Archiver" et ses entrées de menu ne sont plus affichés (après redémarrage de '
				+ 'Joplin), et la commande ne fait plus rien. Le bouton "Supprimer" n\'est pas concerné.',
		},
		[KEY_ARCHIVE_FORMAT]: {
			value: DEFAULT_ARCHIVE_FORMAT,
			type: SettingItemType.String,
			section: SECTION_NAME,
			public: true,
			label: 'Carnet d\'archive',
			description:
				'Chemin depuis la racine, carnets séparés par "/". Variables : {YYYY} (année), {YY}, {MM} (mois), '
				+ `{DD} (jour). Vide : "${DEFAULT_ARCHIVE_FORMAT}". Le premier carnet (ex. Archives) n'est jamais `
				+ 'déplacé par Structure enforcement.',
		},
		[KEY_ARCHIVE_DATE]: {
			value: 'archive',
			type: SettingItemType.String,
			isEnum: true,
			options: {
				archive: 'Date d\'archivage',
				created: 'Date de création de la note',
				updated: 'Date de dernière modification de la note',
			},
			section: SECTION_NAME,
			public: true,
			label: 'Date utilisée pour le chemin',
		},
	});
}

export async function getSettings(): Promise<ArchiveSettings> {
	const values = await joplin.settings.values([KEY_ARCHIVE_ENABLED, KEY_ARCHIVE_FORMAT, KEY_ARCHIVE_DATE]);
	const source = values[KEY_ARCHIVE_DATE] as string;
	return {
		enabled: values[KEY_ARCHIVE_ENABLED] !== false,
		format: ((values[KEY_ARCHIVE_FORMAT] as string) || '').trim() || DEFAULT_ARCHIVE_FORMAT,
		dateSource: source === 'created' || source === 'updated' ? source : 'archive',
	};
}
