// Détection des quasi-doublons — complément de groupByFingerprint.ts (empreinte exacte, "aucun
// calcul de similarité approximative", décision délibérée du plan initial). Ajouté après un cas
// réel rencontré : trois reclippages du même article web, identiques à une seule lettre
// diacritique près (accent perdu à l'import), jamais regroupés par l'empreinte exacte puisqu'un
// seul caractère différent suffit à produire un hachage totalement différent. Contrairement à
// groupByFingerprint.ts, ce module ne sert jamais à décider quoi que ce soit automatiquement
// (fusion de tags, déplacement en Corbeille) — seulement à signaler, via une étiquette, des notes
// à comparer manuellement (voir orchestrator.ts, runNearDuplicateDetection).

import { DedupCache, DedupCacheEntry } from './dedupCache';
import { normalizeText } from './textNormalization';

export interface NearDuplicateGroup {
	/** Similarité la plus faible parmi les paires directement responsables du regroupement
	 * (voir groupNearDuplicates) — purement indicatif, affiché dans le résumé pour aider à juger
	 * la fiabilité du groupe avant une fusion manuelle. */
	minSimilarity: number;
	entries: DedupCacheEntry[];
}

const SHINGLE_SIZE = 8;

// Un "seau" (notes au même titre normalisé, voir groupNearDuplicates) au-delà de cette taille est
// ignoré entièrement : la comparaison deux à deux est quadratique, et un titre partagé par autant
// de notes est de toute façon un signal trop faible pour ce détecteur, pensé pour de petits
// groupes de reclippages répétés de la même page (2-5 notes en pratique), pas une détection
// générale de similarité sur tout l'espace.
const MAX_BUCKET_SIZE = 100;

/** Ensemble des segments (shingles) de `size` caractères consécutifs du texte — portage direct de
 * la technique de "shingling" utilisée pour la détection de quasi-doublons (comparaison par
 * ensembles plutôt que par distance d'édition, bien moins coûteuse sur de longs textes : O(texte)
 * à construire, O(min(|a|,|b|)) à comparer deux ensembles, jamais O(texte1 x texte2)). */
export function computeShingles(text: string, size: number = SHINGLE_SIZE): Set<string> {
	if (text.length <= size) return text ? new Set([text]) : new Set();
	const shingles = new Set<string>();
	for (let i = 0; i <= text.length - size; i += 1) {
		shingles.add(text.slice(i, i + size));
	}
	return shingles;
}

/** Indice de Jaccard (taille de l'intersection / taille de l'union) entre deux ensembles de
 * shingles — 1 pour un texte identique, proche de 0 pour deux textes sans rapport (vérifié
 * empiriquement : ~0.999 pour trois reclippages d'un même article différant d'une lettre, contre
 * ~0.00-0.02 pour des notes sans rapport, sur un échantillon réel de ~6000 notes). */
export function jaccardSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
	if (a.size === 0 && b.size === 0) return 1;
	const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
	let intersection = 0;
	for (const shingle of smaller) {
		if (larger.has(shingle)) intersection += 1;
	}
	const union = a.size + b.size - intersection;
	return union === 0 ? 1 : intersection / union;
}

/**
 * Regroupe les notes vivantes dont le texte normalisé est quasi identique (similarité de Jaccard
 * sur shingles >= `threshold`) sans partager une empreinte de contenu exacte. Ne compare que les
 * notes partageant le même titre normalisé — hypothèse volontairement étroite (ce détecteur cible
 * les reclippages répétés de la même page, pas une similarité générale sur tout l'espace, ce qui
 * serait quadratique en nombre de notes) : deux notes à titres différents, même très proches par
 * le contenu, ne seront jamais comparées ici.
 *
 * `excludeIds` (typiquement les ids déjà présents dans un groupe de doublons exacts, voir
 * `groupByFingerprint`) sont ignorés : leur cas est déjà traité par `runDeduplicationExecution` —
 * les inclure ici referait doublon avec un mécanisme différent pour la même décision.
 */
export function groupNearDuplicates(
	cache: DedupCache,
	liveNoteIds: ReadonlySet<string>,
	excludeIds: ReadonlySet<string>,
	threshold: number,
): NearDuplicateGroup[] {
	const buckets = new Map<string, DedupCacheEntry[]>();
	for (const entry of cache.values()) {
		if (!liveNoteIds.has(entry.id) || excludeIds.has(entry.id)) continue;
		const key = normalizeText(entry.title);
		if (!key) continue;
		const bucket = buckets.get(key);
		if (bucket) bucket.push(entry);
		else buckets.set(key, [entry]);
	}

	const groups: NearDuplicateGroup[] = [];
	for (const bucket of buckets.values()) {
		if (bucket.length < 2 || bucket.length > MAX_BUCKET_SIZE) continue;
		groups.push(...groupBucketBySimilarity(bucket, threshold));
	}
	return groups;
}

/** Sous-routine de groupNearDuplicates pour un seul seau (notes de même titre normalisé) :
 * union-find sur les paires dont la similarité atteint le seuil, transitif (A~B et B~C au-delà du
 * seuil regroupent A/B/C même si A~C tombe juste en-dessous — cohérent avec l'esprit de
 * groupByFingerprint, où l'égalité d'empreinte est elle aussi transitive par construction). */
function groupBucketBySimilarity(bucket: DedupCacheEntry[], threshold: number): NearDuplicateGroup[] {
	const shingleSets = bucket.map((entry) => computeShingles(entry.normalizedText));
	const parent = bucket.map((_, i) => i);
	const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
	const union = (i: number, j: number): void => {
		const rootI = find(i);
		const rootJ = find(j);
		if (rootI !== rootJ) parent[rootI] = rootJ;
	};

	// Deux passes délibérément séparées : toutes les unions d'abord, la répartition des
	// similarités par racine ensuite (voir plus bas). Les fusionner en une seule passe serait
	// incorrect dès qu'une chaîne de paires fusionne plus de deux composantes au sein d'un même
	// seau (A~B forme une composante, puis B~C la fusionne avec une troisième note) : la racine de
	// la composante de A~B, lue avant la fusion suivante, deviendrait obsolète une fois cette
	// fusion effectuée, et sa similarité serait alors classée sous une racine qui n'est plus celle
	// du groupe final.
	const edges: { i: number; j: number; similarity: number }[] = [];
	for (let i = 0; i < bucket.length; i += 1) {
		for (let j = i + 1; j < bucket.length; j += 1) {
			const similarity = jaccardSimilarity(shingleSets[i], shingleSets[j]);
			if (similarity < threshold) continue;
			union(i, j);
			edges.push({ i, j, similarity });
		}
	}

	const componentMembers = new Map<number, number[]>();
	for (let i = 0; i < bucket.length; i += 1) {
		const root = find(i);
		const members = componentMembers.get(root);
		if (members) members.push(i);
		else componentMembers.set(root, [i]);
	}

	// Toutes les unions sont maintenant finales : `find` renvoie ici la racine définitive de
	// chaque paire, celle du groupe qu'on s'apprête à construire ci-dessous.
	const componentSimilarities = new Map<number, number[]>();
	for (const edge of edges) {
		const root = find(edge.i);
		const list = componentSimilarities.get(root);
		if (list) list.push(edge.similarity);
		else componentSimilarities.set(root, [edge.similarity]);
	}

	const groups: NearDuplicateGroup[] = [];
	for (const [root, members] of componentMembers) {
		if (members.length < 2) continue;
		const similarities = componentSimilarities.get(root) ?? [1];
		groups.push({
			minSimilarity: Math.min(...similarities),
			entries: members.map((i) => bucket[i]).sort((a, b) => (a.createdTime ?? 0) - (b.createdTime ?? 0)),
		});
	}
	return groups;
}
