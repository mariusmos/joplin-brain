// Recherche locale des resources introuvables : logique pure (sans `api` ni `fs`), testable
// isolément. Un fichier trouvé sur le disque est accepté comme étant la resource si son nom ET sa
// taille correspondent exactement ; un fichier de même nom mais d'une autre taille est seulement
// signalé (candidat), jamais utilisé.

export interface WantedResource {
	id: string;
	/** Titre et nom de fichier d'origine de la resource (voir wantedNames). */
	names: string[];
	/** Taille attendue, d'après les métadonnées ; toujours > 0 (sinon la resource n'est pas cherchée). */
	size: number;
}

export interface LocalFile {
	path: string;
	/** Nom du fichier, sans le dossier. */
	name: string;
	size: number;
}

export interface LocalSearchResult {
	/** Fichier de même nom et de même taille : utilisable pour réparer la resource. */
	exact?: string;
	/** Fichiers de même nom mais d'une autre taille : signalés, jamais utilisés. */
	sameNameOnly: string[];
}

const RESOURCE_ID = /^[0-9a-f]{32}$/;

/** Clés de recherche d'un fichier trouvé sur le disque : son nom, et son nom sans extension s'il
 * s'agit d'un identifiant de resource (fichier <id>.<ext>, quelle que soit l'extension). Un fichier
 * nommé <id> sans extension (dossier .resource d'une cible de synchronisation) correspond aussi. */
function fileKeys(name: string): string[] {
	const lower = name.toLowerCase();
	const stem = lower.replace(/\.[^.]*$/, '');
	return stem !== lower && RESOURCE_ID.test(stem) ? [lower, stem] : [lower];
}

/** Noms sous lesquels chercher une resource : son nom de fichier d'origine, son titre, le titre
 * suivi de l'extension s'il n'en a pas, et son identifiant (fichier <id>.<ext>, voir fileKeys).
 * Comparés sans tenir compte de la casse. */
export function wantedNames(title: string, filename: string, extension: string, id = ''): string[] {
	const names = new Set<string>();
	if (RESOURCE_ID.test(id)) names.add(id);
	for (const name of [filename, title]) {
		const trimmed = (name ?? '').trim();
		if (!trimmed) continue;
		names.add(trimmed.toLowerCase());
		if (extension && !trimmed.includes('.')) names.add(`${trimmed}.${extension}`.toLowerCase());
	}
	return [...names];
}

export class LocalSearchIndex {
	private readonly byName = new Map<string, WantedResource[]>();
	readonly results = new Map<string, LocalSearchResult>();

	constructor(resources: WantedResource[]) {
		for (const resource of resources) {
			if (resource.size <= 0) continue;
			for (const name of resource.names) {
				const list = this.byName.get(name) ?? [];
				list.push(resource);
				this.byName.set(name, list);
			}
		}
	}

	get isEmpty(): boolean {
		return this.byName.size === 0;
	}

	/** Vrai si un fichier de ce nom intéresse au moins une resource : évite de lire la taille des
	 * autres fichiers. */
	wants(name: string): boolean {
		return fileKeys(name).some((key) => this.byName.has(key));
	}

	/** Enregistre un fichier trouvé sur le disque. Le premier fichier exact trouvé est gardé. */
	add(file: LocalFile): void {
		const resources = new Set(fileKeys(file.name).flatMap((key) => this.byName.get(key) ?? []));
		for (const resource of resources) {
			const result = this.results.get(resource.id) ?? { sameNameOnly: [] };
			if (file.size === resource.size) {
				if (!result.exact) result.exact = file.path;
			} else if (result.sameNameOnly.length < 3) {
				result.sameNameOnly.push(file.path);
			}
			this.results.set(resource.id, result);
		}
	}
}
