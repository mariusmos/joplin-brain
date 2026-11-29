// Rotation d'un fichier de log du dossier de profil Joplin — générique par rapport au fichier
// concerné (voir `logFileName`, paramètre de `runProfileLogMaintenance`) : utilisée à la fois pour
// `log.txt` (Joplin lui-même, visible depuis Aide > Ouvrir le dossier de profil dans Joplin) et
// pour `organisation-tools.log` (le fichier de log de ce plugin, voir ../pluginLogger.ts) —
// demandé explicitement : appliquer la même logique et le même paramétrage aux deux fichiers,
// plutôt que d'inventer un mécanisme séparé pour le second. Première opération du module
// Maintenance générale (voir specs/organisation_tools_plugin_plan.md pour le module Deduplication,
// dont le découpage pur/impur est repris ici — logRotation.ts pour la logique testable, ce fichier
// pour l'accès disque/API Joplin).
//
// Décisions :
// - Emplacement des archives : par défaut `<profileDir>/profileLogArchives` — un sous-dossier
//   dédié du dossier de profil Joplin lui-même (celui qui contient `log.txt`), pour rester à côté
//   des fichiers archivés plutôt que dans le dossier de données du plugin (`dataDir()`, utilisé par
//   dedup-cache.json côté Deduplication — écarté ici : moins visible/évident pour l'utilisateur qui
//   irait chercher ses archives de log là où se trouvent déjà `log.txt`/`organisation-tools.log`).
//   Rendu paramétrable (réglage `logArchiveDir`, voir settings.ts) : un dossier vide utilise ce
//   repli par défaut, sinon le chemin choisi par l'utilisateur est utilisé tel quel (voir
//   `resolveArchiveDir` ci-dessous). **Un seul dossier d'archives pour les deux fichiers** : leurs
//   archives sont distinguées par un préfixe dans le nom de fichier (voir `logRotation.ts`,
//   `buildArchiveFileName`) — la purge par ancienneté (`maxArchiveCount`) ne considère donc que les
//   archives du fichier en cours de traitement, jamais celles de l'autre.
// - Chemin du dossier de profil : `joplin.settings.globalValue('profileDir')` — clé interne de
//   Joplin (packages/lib/models/settings/builtInMetadata.ts côté source Joplin), non documentée
//   dans le typage `JoplinSettings.globalValue` de ce dépôt (voir api/JoplinSettings.d.ts) mais
//   d'usage courant dans l'écosystème des plugins Joplin pour ce besoin précis. **Non vérifiée
//   empiriquement dans ce dépôt** (contrairement à `moveNoteToTrash`, plan Deduplication section 7)
//   — à confirmer contre une instance réelle avant une validation complète de ce module, même
//   filet que pour les autres inconnues listées dans les plans précédents.
// - Technique de rotation : "copy-then-truncate", jamais renommer/supprimer le fichier original.
//   Joplin garde `log.txt` ouvert en écriture pendant toute son exécution (et ce plugin garde
//   `organisation-tools.log` ouvert en ajout à chaque `logInfo`/`logWarn`/`logError`, voir
//   ../pluginLogger.ts) ; renommer ou supprimer l'un ou l'autre risquerait un verrou de fichier (en
//   particulier sous Windows) ou, pire, une perte silencieuse des lignes écrites après coup si
//   l'écrivain ne rouvre jamais le chemin d'origine (cas classique documenté par les outils de
//   rotation de logs Unix, ex. l'option `copytruncate` de logrotate, conçue pour exactement ce
//   scénario : un processus qui garde le fichier ouvert).
//
//   **Bug réel rencontré en conditions réelles** (Windows, sur `log.txt`) : `fs.truncateSync` seul
//   échoue avec `UNKNOWN: unknown error, ftruncate` — Joplin garde une poignée ouverte sur ce
//   fichier dont le mode de partage Windows autorise notre propre ouverture en lecture/écriture
//   (sinon `fs.truncateSync` échouerait dès l'ouverture, pas à l'appel `ftruncate` qui suit), mais
//   refuse apparemment l'opération `SetEndOfFile` sous-jacente — cause exacte non confirmée
//   (verrou par plage d'octets posé par Joplin, ou logiciel tiers). D'où `truncateLogFile`
//   ci-dessous, qui retente via `fs.writeFileSync(path, '', { flag: 'w' })` — un chemin Windows
//   différent (`CreateFile` avec disposition TRUNCATE_EXISTING en un seul appel, plutôt
//   qu'ouverture puis `SetEndOfFile` séparé) — avant d'abandonner proprement (résultat renvoyé avec
//   `truncated: false`, jamais d'exception qui ferait échouer tout le module) si aucune des deux
//   méthodes ne fonctionne. Dans tous les cas, l'archive est déjà créée avant cette étape : un
//   échec de purge ne fait perdre aucune donnée, seulement une croissance continue du fichier
//   jusqu'au prochain lancement où la purge réussira peut-être.

import joplin from 'api';
import * as path from 'path';
import { fs } from '../platform';
// `adm-zip` s'exporte en `export =` (style CommonJS) : import require, comme le veut le typage
// (tsconfig.json de ce plugin n'active pas `esModuleInterop`, voir les autres imports de ce dépôt).
import { buildArchiveFileName, exceedsMaxSize, selectArchivesToDelete } from './logRotation';
import { logError, logWarn } from '../pluginLogger';

const ARCHIVE_DIR_NAME = 'profileLogArchives';

export interface ProfileLogMaintenanceResult {
	logFileSizeBytes: number;
	rotated: boolean;
	/** `false` si l'archive a été créée mais que le fichier original n'a pas pu être vidé (voir
	 * `truncateLogFile`) — seulement significatif quand `rotated` est `true`. */
	truncated: boolean;
	archivesDeleted: number;
	/** Renseigné quand rien n'a été fait faute de fichier à traiter (ex. fichier absent) — pas une
	 * erreur, juste un diagnostic pour le résumé affiché à l'utilisateur. */
	skippedReason?: string;
}

/**
 * Résout le dossier des archives : celui choisi par l'utilisateur (réglage `logArchiveDir`, voir
 * settings.ts) si renseigné, sinon le repli par défaut `<profileDir>/profileLogArchives`. Créé
 * s'il n'existe pas encore (`recursive: true`, sans erreur s'il existe déjà) — y compris un
 * dossier choisi par l'utilisateur, pour rester cohérent avec le comportement précédent (dossier
 * par défaut toujours créé automatiquement) plutôt que d'exiger qu'il existe déjà.
 */
function resolveArchiveDir(profileDir: string, archiveDirOverride: string): string {
	const archiveDir = archiveDirOverride || path.join(profileDir, ARCHIVE_DIR_NAME);
	fs.mkdirSync(archiveDir, { recursive: true });
	return archiveDir;
}

/**
 * Vide `filePath` en place, avec repli si `fs.truncateSync` échoue (voir l'en-tête de ce fichier,
 * bug réel rencontré sous Windows : `UNKNOWN: unknown error, ftruncate` alors que le fichier est
 * toujours ouvert par son écrivain). Ne lève jamais : renvoie `true`/`false` selon qu'une des deux
 * méthodes a fonctionné, à l'appelant de décider quoi faire d'un échec (jamais fatal ici, voir
 * `runProfileLogMaintenance`).
 */
async function truncateLogFile(filePath: string, logFileName: string): Promise<boolean> {
	try {
		fs.truncateSync(filePath, 0);
		return true;
	} catch (truncateError) {
		await logWarn(
			`Maintenance générale : fs.truncateSync a échoué sur ${logFileName}, tentative de repli.`,
			truncateError,
		);
	}

	try {
		fs.writeFileSync(filePath, '', { flag: 'w' });
		return true;
	} catch (writeError) {
		await logError(
			`Maintenance générale : impossible de vider ${logFileName} (les deux méthodes ont échoué) `
				+ '— l\'archive a tout de même été créée, réessai au prochain lancement.',
			writeError,
		);
		return false;
	}
}

/**
 * Vérifie la taille de `logFileName` dans le dossier de profil ; si elle dépasse `maxSizeBytes`,
 * en archive une copie horodatée et compressée (zip) dans le dossier d'archives (voir
 * `resolveArchiveDir` — par défaut `<profileDir>/profileLogArchives`, ou `archiveDirOverride` si
 * renseigné), puis vide le fichier original en place (voir l'en-tête de ce fichier pour la
 * technique et son justificatif). Purge ensuite les archives de CE fichier les plus anciennes
 * au-delà de `maxArchiveCount` (jamais celles d'un autre fichier partageant le même dossier
 * d'archives, voir l'en-tête). Ordre imposé (comme demandé) : vérification de taille -> horodatage
 * + compression -> purge des archives excédentaires.
 */
export async function runProfileLogMaintenance(
	logFileName: string,
	maxSizeBytes: number,
	maxArchiveCount: number,
	archiveDirOverride: string,
): Promise<ProfileLogMaintenanceResult> {
	const profileDir = (await joplin.settings.globalValue('profileDir')) as string;
	const logFilePath = path.join(profileDir, logFileName);

	let stat: import('fs').Stats;
	try {
		stat = fs.statSync(logFilePath);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			return {
				logFileSizeBytes: 0,
				rotated: false,
				truncated: false,
				archivesDeleted: 0,
				skippedReason: `${logFileName} introuvable`,
			};
		}
		throw error;
	}

	if (!exceedsMaxSize(stat.size, maxSizeBytes)) {
		return { logFileSizeBytes: stat.size, rotated: false, truncated: false, archivesDeleted: 0 };
	}

	// Préfixe distinctif (nom du fichier sans extension, ex. "log" ou "organisation-tools") : voir
	// l'en-tête de ce fichier — plusieurs fichiers source partagent le même dossier d'archives.
	const archivePrefix = path.parse(logFileName).name;
	const archiveDir = resolveArchiveDir(profileDir, archiveDirOverride);
	const archiveFileName = buildArchiveFileName(new Date(), archivePrefix);
	// Chargé ici et non en tête de fichier : adm-zip charge `fs`, absent sur mobile.
	const AdmZip: typeof import('adm-zip') = require('adm-zip');
	const zip = new AdmZip();
	zip.addLocalFile(logFilePath, '', logFileName);
	zip.writeZip(path.join(archiveDir, archiveFileName));
	const truncated = await truncateLogFile(logFilePath, logFileName);

	const existingArchives = fs.readdirSync(archiveDir).filter((name) => name.startsWith(`${archivePrefix}-`));
	const archivesToDelete = selectArchivesToDelete(existingArchives, maxArchiveCount);
	for (const fileName of archivesToDelete) {
		fs.unlinkSync(path.join(archiveDir, fileName));
	}

	return { logFileSizeBytes: stat.size, rotated: true, truncated, archivesDeleted: archivesToDelete.length };
}
