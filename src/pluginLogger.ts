// Fichier de log partagé par les trois modules — ajouté après un constat vérifié directement dans
// le code source de Joplin (PluginRunner.ts/BasePluginRunner.ts côté app-desktop/lib, branche
// `dev` du dépôt laurent22/joplin) : le script d'un plugin s'exécute dans une `BrowserWindow`
// Electron cachée (`show: false`, séparée de la fenêtre principale de Joplin), et ses appels
// `console.*` ne sont interceptés nulle part (aucun proxy sur `console`, vérifié dans
// BasePluginRunner.ts/sandboxProxy.js) — ils partent donc dans les DevTools de cette fenêtre
// cachée, dont l'ouverture automatique est conditionnée à `plugin.devMode` (uniquement pour un
// plugin chargé en mode développeur via `--plugins-dev`, jamais pour un plugin installé
// normalement via un `.jpl`). Concrètement, pour la quasi-totalité des installations, tout ce qui
// passait par `console.info`/`console.error` était strictement invisible — ni dans les DevTools de
// la fenêtre principale (Aide > Basculer les outils de développement, qui inspecte une fenêtre
// différente), ni dans `log.txt` (aucune redirection vers le Logger de Joplin).
//
// `logInfo`/`logError`/`logWarn` remplacent les appels `console.*` des orchestrateurs par une
// écriture dans un fichier texte (`LOG_FILE_NAME`, voir plus bas), consultable pendant ou après une
// exécution avec un simple éditeur de texte — même principe que les scripts Python du dépôt
// (`logs/*.log`). Les appels `console.*` sont conservés en complément (jamais retirés) : sans
// coût, et toujours utiles en mode développeur (`--plugins-dev`), où les DevTools de la fenêtre
// cachée s'ouvrent automatiquement.
//
// Emplacement et rotation : `<profileDir>/organisation-tools.log`, à côté de `log.txt` — pas dans
// `dataDir()` (premier choix, revu à la demande) : au même endroit que `log.txt`, ce fichier
// profite du même mécanisme de rotation que lui plutôt que d'en inventer un séparé — voir
// `maintenance/profileLogMaintenance.ts`, appelé pour les deux fichiers avec les mêmes réglages
// (`maintenance/settings.ts`, `logMaxSizeMb`/`logMaxArchiveCount`/`logArchiveDir`). Ce module ne
// gère donc plus lui-même de plafond de taille (l'ancienne troncature immédiate à 5 Mo a été
// retirée : elle aurait fait doublon avec cette rotation, en pire — une simple troncature sans
// archivage, qui aurait perdu le contenu au lieu de le conserver zippé) : sans exécution de
// Maintenance générale de temps en temps, ce fichier grossit sans limite, exactement comme
// `log.txt` grossirait sans limite sans ce même module — c'est le compromis déjà accepté pour
// `log.txt`, volontairement étendu ici plutôt que traité différemment.

import joplin from 'api';
import * as path from 'path';
import { fs, isDesktop } from './platform';

/** Partagé avec `maintenance/orchestrator.ts`, qui l'utilise comme `logFileName` pour appliquer la
 * rotation de `profileLogMaintenance.ts` à ce fichier — une seule source de vérité pour le nom,
 * plutôt que de dupliquer la chaîne littérale à deux endroits qui pourraient diverger. */
export const LOG_FILE_NAME = 'organisation-tools.log';

let cachedLogPath: Promise<string> | undefined;

function getLogFilePath(): Promise<string> {
	if (!cachedLogPath) {
		cachedLogPath = joplin.settings.globalValue('profileDir')
			.then((profileDir: string) => path.join(profileDir, LOG_FILE_NAME));
	}
	return cachedLogPath;
}

const timestampFormatter = new Intl.DateTimeFormat('fr-FR', {
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
	timeZone: 'Europe/Paris',
});

async function writeLine(level: 'INFO' | 'WARN' | 'ERROR', message: string): Promise<void> {
	try {
		// Pas de système de fichiers sur mobile : les appels `console.*` y sont relayés au journal de
		// Joplin (createOnLogHandler.ts côté Joplin).
		if (!(await isDesktop())) return;
		const logPath = await getLogFilePath();
		fs.appendFileSync(logPath, `${timestampFormatter.format(new Date())} [${level}] ${message}\n`, 'utf8');
	} catch (error) {
		// Ne doit jamais faire échouer l'opération en cours pour un problème d'écriture de log
		// (disque plein, permissions...) — dégradé en `console.error`, seul canal de repli.
		console.error('Organisation Tools : écriture du fichier de log impossible.', error);
	}
}

/** Détail d'une erreur pour le fichier de log — même format que `describeError` (index.ts), en
 * plus court (pas de pile d'appel, pour rester lisible ligne par ligne dans le fichier). */
function describeErrorShort(error: unknown): string {
	if (error instanceof Error) return `${error.name}: ${error.message}`;
	return String(error);
}

/** Où lire le détail d'une exécution, pour les messages à l'utilisateur. */
export async function logLocation(): Promise<string> {
	return (await isDesktop()) ? LOG_FILE_NAME : 'le journal de Joplin';
}

export async function logInfo(message: string): Promise<void> {
	console.info(message);
	await writeLine('INFO', message);
}

export async function logWarn(message: string, error?: unknown): Promise<void> {
	if (error === undefined) console.warn(message); else console.warn(message, error);
	await writeLine('WARN', error === undefined ? message : `${message} — ${describeErrorShort(error)}`);
}

export async function logError(message: string, error?: unknown): Promise<void> {
	if (error === undefined) console.error(message); else console.error(message, error);
	await writeLine('ERROR', error === undefined ? message : `${message} — ${describeErrorShort(error)}`);
}
