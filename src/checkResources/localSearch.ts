// Recherche locale des resources introuvables (réglage "Recherche locale", bureau uniquement) :
// cherche, dans les dossiers configurés, un fichier de même nom et de même taille que la resource
// (voir localSearchMatch.ts), puis remplace le fichier de la resource existante par celui-ci.
// L'identifiant ne change pas : la note et toutes celles qui utilisent cette resource la retrouvent
// sans modification, et Joplin envoie le nouveau fichier au serveur à la prochaine synchro.
//
// Remplacement par `PUT /resources/:id` avec un fichier : côté Joplin,
// `shim.createResourceFromPath(..., { destinationResourceId: id })` (routes/resources.ts).

import * as path from 'path';
import joplin from 'api';
import { getResourceMetadata, resourceFileAvailable } from '../joplinDataClient';
import { fs } from '../platform';
import { logInfo, logWarn } from '../pluginLogger';
import { appendJournal } from '../maintenance/journal';
import { LocalSearchIndex, WantedResource, wantedNames } from './localSearchMatch';

// Dossiers jamais parcourus : sans fichiers utilisateur, ou très volumineux.
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', 'appdata', '$recycle.bin', 'system volume information']);

export interface LocalSearchResult {
	/** Resources réparées : id -> fichier utilisé. */
	repaired: Map<string, string>;
	/** Fichiers de même nom mais d'une autre taille, signalés : id -> chemins. */
	candidates: Map<string, string[]>;
	/** Resources cherchées (connues de Joplin, avec un nom et une taille). */
	searched: number;
	filesScanned: number;
}

async function wantedResource(id: string): Promise<WantedResource | null> {
	const metadata = await getResourceMetadata(id, 'id,title,filename,file_extension,size');
	if (!metadata.id) return null;
	const names = wantedNames(
		String(metadata.title ?? ''),
		String(metadata.filename ?? ''),
		String(metadata.file_extension ?? ''),
		id,
	);
	const size = Number(metadata.size) || 0;
	return names.length && size > 0 ? { id, names, size } : null;
}

/** Parcourt `directories` récursivement, sans suivre les liens symboliques. */
function scan(directories: string[], index: LocalSearchIndex): number {
	let filesScanned = 0;
	const stack = directories.filter((dir) => fs.existsSync(dir));
	while (stack.length) {
		const dir = stack.pop() as string;
		let entries: import('fs').Dirent[];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			continue; // Dossier illisible (droits) : ignoré.
		}
		for (const entry of entries) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (!SKIPPED_DIRECTORIES.has(entry.name.toLowerCase())) stack.push(full);
			} else if (entry.isFile()) {
				filesScanned += 1;
				if (!index.wants(entry.name)) continue;
				try {
					index.add({ path: full, name: entry.name, size: fs.statSync(full).size });
				} catch {
					// Fichier disparu ou illisible entre-temps : ignoré.
				}
			}
		}
	}
	return filesScanned;
}

export async function searchAndRepair(missingIds: string[], directories: string[]): Promise<LocalSearchResult> {
	const result: LocalSearchResult = { repaired: new Map(), candidates: new Map(), searched: 0, filesScanned: 0 };
	const wanted: WantedResource[] = [];
	for (const id of new Set(missingIds)) {
		const resource = await wantedResource(id);
		if (resource) wanted.push(resource);
	}
	result.searched = wanted.length;
	const index = new LocalSearchIndex(wanted);
	if (index.isEmpty) return result;

	const start = Date.now();
	result.filesScanned = scan(directories, index);
	await logInfo(
		`Recherche locale : ${wanted.length} resource(s) cherchée(s), ${result.filesScanned} fichier(s) parcouru(s) `
		+ `en ${Math.round((Date.now() - start) / 1000)} s dans ${directories.join(' ; ')}.`,
	);

	for (const [id, found] of index.results) {
		if (!found.exact) {
			result.candidates.set(id, found.sameNameOnly);
			continue;
		}
		try {
			await joplin.data.put(['resources', id], null, {}, [{ path: found.exact }]);
			if (await resourceFileAvailable(id)) {
				result.repaired.set(id, found.exact);
				await logInfo(`Recherche locale : resource ${id} réparée depuis "${found.exact}".`);
			} else {
				await logWarn(`Recherche locale : resource ${id} toujours invalide après remplacement par "${found.exact}".`);
			}
		} catch (error) {
			await logWarn(`Recherche locale : remplacement de la resource ${id} par "${found.exact}" impossible`, error);
		}
	}

	if (result.repaired.size) {
		const files = [...result.repaired.values()].map((file) => `"${path.basename(file)}"`).join(', ');
		await appendJournal('Contrôle des ressources', `${result.repaired.size} ressource(s) réparée(s) par la recherche locale : ${files}`);
	}
	return result;
}
