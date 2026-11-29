// Inventaire des plugins installés et intégrés à Joplin (ex. Backup) : note "Liste des plugins - <id du profil> - <ordinateur>" dans le
// notebook "Organisation - <profil>", avec le contexte d'exécution (dossier du profil) et, pour
// chaque plugin, ses paramètres et leurs valeurs effectives. Une note par profil et par ordinateur :
// un même profil synchronisé sur plusieurs postes n'écrase pas l'inventaire d'un autre poste.
//
// Joplin n'expose aucune API pour énumérer les réglages d'un autre plugin, et les stocke dans la
// base SQLite du profil (uniquement ceux modifiés par rapport au défaut) — settings.json n'en
// contient presque aucun. Les clés sont donc extraites du code du plugin (index.js dans le .jpl,
// une archive TAR), puis chaque valeur est lue via `globalValue('plugin-<id>.<clé>')`, qui renvoie
// la valeur effective (défaut inclus). Les candidats non enregistrés sont écartés à la lecture.

import joplin from 'api';
import * as path from 'path';
import { fs, os, url } from '../platform';
import {
	createNote,
	findNoteInFolder,
	getCurrentProfileName,
	getOrCreateFolder,
	updateNoteBody,
} from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { formatDateCET } from '../checkResources/missingResourcesReport';
import { processWithConcurrency } from '../concurrency';

const NOTE_TITLE_PREFIX = 'Liste des plugins';
const MAX_CANDIDATES_PER_PLUGIN = 300;
const PROBE_CONCURRENCY = 16;
const MAX_VALUE_LENGTH = 200;
const SENSITIVE_KEY = /(password|passwd|secret|token|api[-_]?key|credential)/i;

interface PluginSetting {
	key: string;
	value: unknown;
	sensitive: boolean;
}

/** `installé` : dossier `plugins` du profil ; `intégré` : livré avec Joplin (ex. Backup). */
type PluginSource = 'installé' | 'intégré';

interface PluginInfo {
	id: string;
	name: string;
	version: string;
	source: PluginSource;
	/** null si l'état n'a pas pu être lu (réglage `plugins.states`). */
	enabled: boolean | null;
	settings: PluginSetting[];
	candidateCount: number;
}

/** Lit les fichiers d'une archive TAR (format ustar) en mémoire. */
function readTarEntries(buffer: Buffer): Map<string, Buffer> {
	const entries = new Map<string, Buffer>();
	let offset = 0;
	while (offset + 512 <= buffer.length) {
		const header = buffer.subarray(offset, offset + 512);
		if (header.every(b => b === 0)) break;

		const field = (start: number, length: number) =>
			header.toString('utf8', start, start + length).replace(/\0[\s\S]*$/, '');
		const prefix = field(345, 155);
		const name = (prefix ? `${prefix}/` : '') + field(0, 100);
		const size = parseInt(field(124, 12).trim() || '0', 8);
		const typeFlag = field(156, 1);

		const dataStart = offset + 512;
		if (typeFlag === '0' || typeFlag === '') {
			entries.set(name.replace(/^\.\//, ''), buffer.subarray(dataStart, dataStart + size));
		}
		offset = dataStart + Math.ceil(size / 512) * 512;
	}
	return entries;
}

interface SettingCandidate {
	key: string;
	secure: boolean;
}

/** Repère dans le code du plugin les clés déclarées via registerSettings/registerSetting. */
function extractSettingCandidates(source: string): SettingCandidate[] {
	const candidates = new Map<string, SettingCandidate>();
	const add = (key: string, window: string) => {
		const secure = /\bsecure\s*:\s*(!0|true)\b/.test(window);
		const existing = candidates.get(key);
		candidates.set(key, { key, secure: secure || !!existing?.secure });
	};

	// Forme `cle:{value:…,type:…,section:…}` (objet passé à registerSettings).
	const objectEntry = /["']?([A-Za-z_$][\w$.-]*)["']?\s*:\s*\{/g;
	let match: RegExpExecArray | null;
	while ((match = objectEntry.exec(source)) && candidates.size < MAX_CANDIDATES_PER_PLUGIN) {
		const window = source.substring(match.index, match.index + 800);
		if (/\bsection\s*:/.test(window) && /\btype\s*:/.test(window)) add(match[1], window);
	}

	// Forme `registerSetting("cle", {…})`.
	const singleCall = /registerSetting\(\s*["'`]([\w$.-]+)["'`]/g;
	while ((match = singleCall.exec(source))) {
		add(match[1], source.substring(match.index, match.index + 800));
	}

	// Clés calculées (`[CONSTANTE]:{…}`, objet de spécification construit à part...) : impossibles à
	// résoudre statiquement, donc toutes les chaînes littérales ressemblant à une clé deviennent
	// candidates — les faux positifs sont écartés à la lecture.
	const hasComputedKeys = /\]\s*:\s*\{[^{}]{0,400}\bsection\s*:/.test(source);
	const registersWithoutCandidates = candidates.size === 0 && /registerSettings?\s*\(/.test(source);
	if (hasComputedKeys || registersWithoutCandidates) {
		const literal = /["'`]([A-Za-z][\w.-]{1,60})["'`]/g;
		while ((match = literal.exec(source))) {
			if (!candidates.has(match[1])) candidates.set(match[1], { key: match[1], secure: false });
		}
	}

	return [...candidates.values()];
}

async function readPluginSettings(pluginId: string, candidates: SettingCandidate[]): Promise<PluginSetting[]> {
	const settings: PluginSetting[] = [];
	await processWithConcurrency(candidates, PROBE_CONCURRENCY, async (candidate) => {
		try {
			const value = await joplin.settings.globalValue(`plugin-${pluginId}.${candidate.key}`);
			if (value === undefined) return;
			settings.push({
				key: candidate.key,
				value,
				sensitive: candidate.secure || SENSITIVE_KEY.test(candidate.key),
			});
		} catch {
			// Clé non enregistrée (faux positif de l'extraction, ou plugin désactivé dans ce profil).
		}
	});
	return settings.sort((a, b) => a.key.localeCompare(b.key));
}

async function readPlugin(pluginsDir: string, jplFile: string, source: PluginSource): Promise<PluginInfo> {
	const id = jplFile.replace(/\.jpl$/, '');
	const info: PluginInfo = { id, name: id, version: '?', source, enabled: null, settings: [], candidateCount: 0 };

	try {
		const entries = readTarEntries(fs.readFileSync(path.join(pluginsDir, jplFile)));

		const manifestRaw = entries.get('manifest.json');
		if (manifestRaw) {
			const manifest = JSON.parse(manifestRaw.toString('utf8'));
			info.id = manifest.id || id;
			info.name = manifest.name || info.id;
			info.version = manifest.version || '?';
		}

		const indexJs = entries.get('index.js');
		if (indexJs) {
			const candidates = extractSettingCandidates(indexJs.toString('utf8'));
			info.candidateCount = candidates.length;
			info.settings = await readPluginSettings(info.id, candidates);
		}
	} catch (error) {
		await logWarn(`Inventaire des plugins : lecture de ${jplFile} impossible`, error);
	}

	return info;
}

function formatValue(setting: PluginSetting): string {
	if (setting.sensitive) return '••••••';
	const value = setting.value;
	let text = typeof value === 'string' ? value : JSON.stringify(value);
	if (text === '') return '_(vide)_';
	if (text.length > MAX_VALUE_LENGTH) text = `${text.substring(0, MAX_VALUE_LENGTH)}…`;
	return `\`${text.replace(/`/g, "'").replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')}\``;
}

interface RunningContext {
	profileName: string;
	/** Nom du dossier du profil (ex. `profile-rmpxmrd2`). */
	profileId: string;
	profileDir: string;
	computerName: string;
	joplinVersion: string;
	platform: string;
}

/** Nom de l'ordinateur : variable COMPUTERNAME sous Windows, nom d'hôte ailleurs. */
export function getComputerName(): string {
	return process.env.COMPUTERNAME || os.hostname() || 'inconnu';
}

function formatEnabled(enabled: boolean | null): string {
	return enabled === null ? '?' : enabled ? 'oui' : 'non';
}

/**
 * Dossier des plugins intégrés à Joplin (`<resources>/build/defaultPlugins`, voir
 * ElectronAppWrapper.buildDir côté Joplin), ou null s'il est introuvable. Le processus du plugin
 * est un processus Electron de Joplin : `resourcesPath` et `execPath` désignent son installation.
 */
function findDefaultPluginsDir(): string | null {
	const resourcesDirs = [
		(process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
		path.join(path.dirname(process.execPath), 'resources'),
	];
	for (const resourcesDir of resourcesDirs) {
		if (!resourcesDir) continue;
		const dir = path.join(resourcesDir, 'build', 'defaultPlugins');
		if (fs.existsSync(dir)) return dir;
	}
	return null;
}

/** État activé/désactivé de chaque plugin, tel que Joplin le tient (`plugins.states`). */
async function readEnabledStates(): Promise<Record<string, { enabled?: boolean }> | null> {
	try {
		const states = await joplin.settings.globalValue('plugins.states');
		return typeof states === 'string' ? JSON.parse(states) : states ?? {};
	} catch {
		return null;
	}
}

function buildNoteBody(plugins: PluginInfo[], context: RunningContext, timestamp: string): string {
	const lines: string[] = [
		'# Liste des plugins installés',
		'',
		`Profil : ${context.profileName}`,
		`Mis à jour : ${timestamp}`,
		`Nombre de plugins : ${plugins.length}`,
		'',
		'# Running contexte',
		'',
		// Lien `file://` : un chemin Windows brut (C:\…) n'est pas cliquable dans une note Joplin.
		`Path=[local path](${url.pathToFileURL(context.profileDir).href})`,
		'',
		`- Dossier du profil : \`${context.profileDir}\``,
		`- ID du profil : \`${context.profileId}\``,
		`- Ordinateur : ${context.computerName}`,
		`- Joplin : ${context.joplinVersion} (${context.platform})`,
		'',
		'# Plugins',
		'',
		'| Plugin | Version | Origine | Activé | Paramètres |',
		'|---|---|---|---|---|',
		...plugins.map(p => `| ${p.name} | ${p.version} | ${p.source} | ${formatEnabled(p.enabled)} | ${p.settings.length} |`),
		'',
		'---',
	];

	for (const plugin of plugins) {
		const origin = plugin.source === 'intégré' ? ', intégré à Joplin' : '';
		lines.push('', `## ${plugin.name} (v${plugin.version}${origin})`, '', `ID : \`${plugin.id}\``, '');
		if (plugin.settings.length === 0) {
			lines.push('_Aucun paramètre_');
			continue;
		}
		lines.push('| Paramètre | Valeur |', '|---|---|');
		for (const setting of plugin.settings) {
			lines.push(`| ${setting.key} | ${formatValue(setting)} |`);
		}
	}

	return `${lines.join('\n')}\n`;
}

/** Crée ou met à jour la note d'inventaire. Retourne l'ID du notebook, ou null en cas d'erreur. */
export async function createPluginsInventory(): Promise<string | null> {
	try {
		const timestamp = formatDateCET(new Date());
		const profileDir = (await joplin.settings.globalValue('profileDir')) as string;
		const configDir = path.dirname(profileDir);
		const pluginsDir = path.join(configDir, 'plugins');
		const profileName = await getCurrentProfileName();
		const versionInfo = await joplin.versionInfo();

		const defaultPluginsDir = findDefaultPluginsDir();

		await logInfo(
			`Inventaire des plugins : profil "${profileName}" (${profileDir}), `
			+ `profiles.json : ${path.join(configDir, 'profiles.json')}, plugins : ${pluginsDir}, `
			+ `plugins intégrés : ${defaultPluginsDir ?? 'introuvables'}, `
			+ `Joplin ${versionInfo.version} (${versionInfo.platform}).`,
		);

		const listJpl = (dir: string | null) => (dir && fs.existsSync(dir)
			? fs.readdirSync(dir).filter(f => f.endsWith('.jpl'))
			: []);
		const enabledStates = await readEnabledStates();

		const plugins: PluginInfo[] = [];
		const addPlugin = async (dir: string, jplFile: string, source: PluginSource) => {
			const plugin = await readPlugin(dir, jplFile, source);
			// Joplin n'enregistre l'état d'un plugin que s'il a changé : sans entrée, il est activé
			// (defaultPluginSetting, PluginService.ts). null seulement si `plugins.states` est illisible.
			const enabled = enabledStates === null ? null : enabledStates[plugin.id]?.enabled;
			plugin.enabled = typeof enabled === 'boolean' ? enabled : enabledStates === null ? null : true;
			plugins.push(plugin);
			await logInfo(
				`Inventaire des plugins : ${plugin.name} (${plugin.id}) v${plugin.version}, ${source} — `
				+ `${plugin.settings.length} paramètre(s) lu(s) sur ${plugin.candidateCount} candidat(s).`,
			);
		};

		for (const jplFile of listJpl(pluginsDir)) await addPlugin(pluginsDir, jplFile, 'installé');
		// Un plugin intégré que l'utilisateur a aussi installé n'est pas chargé par Joplin
		// (defaultPluginsUtils.ts) : seule la version installée figure dans l'inventaire.
		const installedIds = new Set(plugins.map((plugin) => plugin.id));
		for (const jplFile of listJpl(defaultPluginsDir)) {
			if (installedIds.has(jplFile.replace(/\.jpl$/, ''))) continue;
			await addPlugin(defaultPluginsDir as string, jplFile, 'intégré');
		}
		plugins.sort((a, b) => a.name.localeCompare(b.name, 'fr'));

		const context: RunningContext = {
			profileName,
			profileId: path.basename(profileDir),
			profileDir,
			computerName: getComputerName(),
			joplinVersion: versionInfo.version,
			platform: versionInfo.platform,
		};
		const noteTitle = `${NOTE_TITLE_PREFIX} - ${context.profileId} - ${context.computerName}`;

		const folderId = await getOrCreateFolder(`Organisation - ${profileName}`);
		const body = buildNoteBody(plugins, context, timestamp);
		const existingNoteId = await findNoteInFolder(folderId, noteTitle);

		if (existingNoteId) {
			await updateNoteBody(existingNoteId, body);
			await logInfo(`Inventaire des plugins : note "${noteTitle}" mise à jour (${existingNoteId}).`);
		} else {
			const noteId = await createNote(noteTitle, body, folderId);
			await logInfo(`Inventaire des plugins : note "${noteTitle}" créée (${noteId}).`);
		}

		return folderId;
	} catch (error) {
		await logWarn('Inventaire des plugins : échec', error);
		return null;
	}
}
