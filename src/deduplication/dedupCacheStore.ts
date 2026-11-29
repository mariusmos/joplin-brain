// Livrable 4 (voir specs/joplin_organisation_tools_plugin_plan.md, dépôt racine) : persistance du
// cache (dedupCache.ts) dans un fichier JSON local — décision actée dans le plan, section 4
// ("Cache persistant : la question centrale") : `joplin.plugins.dataDir()` (API confirmée,
// "any data stored here will be persisted") plutôt que `joplin.data.userDataSet`/`userDataGet`
// (pas de lecture groupée possible pour tout le cache en un seul appel — aussi coûteux que de ne
// pas cacher du tout) ou l'absence de cache (retélécharge/renormalise tout à chaque lancement).
//
// Ce module dépend de `api` (dataDir) : comme joplinDataClient.ts, il n'est pas testable
// unitairement sous Jest (voir joplinErrors.ts pour l'explication de cette contrainte) — seule la
// logique pure de dedupCache.ts (candidates, purge) est testée directement.

import joplin from 'api';
import * as path from 'path';
import { fs, isDesktop } from '../platform';
import { DedupCache, DedupCacheEntry } from './dedupCache';
import { logError } from '../pluginLogger';

const CACHE_FILE_NAME = 'dedup-cache.json';

// Sur mobile, pas de fichier possible : cache gardé en mémoire le temps de la session. `userData`
// ou un réglage masqué ne conviennent pas, car le cache contient le texte normalisé de chaque note.
let sessionCache: DedupCache = new Map();

async function getCacheFilePath(): Promise<string> {
	const dataDir = await joplin.plugins.dataDir();
	return path.join(dataDir, CACHE_FILE_NAME);
}

/**
 * Charge le cache depuis le fichier local, ou un cache vide si le fichier n'existe pas encore
 * (premier lancement du module — équivalent de `open_cache_db`, qui crée la table si besoin) ou
 * s'il est illisible/corrompu (défensif : une erreur ici dégraderait la performance de ce
 * lancement, jamais la correction du résultat — les notes seront simplement toutes traitées comme
 * nouvelles, comme une base SQLite qu'on recréerait de zéro).
 */
export async function loadCache(): Promise<DedupCache> {
	if (!(await isDesktop())) return new Map(sessionCache);

	const filePath = await getCacheFilePath();

	let raw: string;
	try {
		raw = fs.readFileSync(filePath, 'utf8');
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
			await logError('Déduplication : impossible de lire le fichier de cache, redémarrage à vide.', error);
		}
		return new Map();
	}

	try {
		const parsed = JSON.parse(raw) as Record<string, DedupCacheEntry>;
		return new Map(Object.entries(parsed));
	} catch (error) {
		await logError('Déduplication : fichier de cache corrompu, redémarrage à vide.', error);
		return new Map();
	}
}

/** Écrit le cache dans le fichier local, en un seul bloc (comme un commit SQLite côté script
 * Python) — jamais d'écriture incrémentale entrée par entrée. */
export async function saveCache(cache: DedupCache): Promise<void> {
	if (!(await isDesktop())) {
		sessionCache = new Map(cache);
		return;
	}

	const filePath = await getCacheFilePath();
	const serializable = Object.fromEntries(cache);
	fs.writeFileSync(filePath, JSON.stringify(serializable), 'utf8');
}
