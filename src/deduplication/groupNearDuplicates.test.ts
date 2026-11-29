import { DedupCache, DedupCacheEntry } from './dedupCache';
import { computeShingles, groupNearDuplicates, jaccardSimilarity } from './groupNearDuplicates';

const entry = (overrides: Partial<DedupCacheEntry> & { id: string }): DedupCacheEntry => ({
	title: 'Titre',
	normalizedText: 'corps normalise',
	createdTime: 1000,
	updatedTime: 1000,
	...overrides,
});

function cacheOf(...entries: DedupCacheEntry[]): DedupCache {
	return new Map(entries.map((e) => [e.id, e]));
}

const ALL_IDS = (cache: DedupCache): Set<string> => new Set(cache.keys());
const NONE = new Set<string>();

describe('computeShingles', () => {
	test('texte plus court que la taille de segment -> un seul segment (le texte entier)', () => {
		expect(computeShingles('abc', 8)).toEqual(new Set(['abc']));
	});

	test('texte vide -> ensemble vide', () => {
		expect(computeShingles('', 8)).toEqual(new Set());
	});

	test('segmente en fenêtres glissantes de la taille demandée', () => {
		expect(computeShingles('abcde', 3)).toEqual(new Set(['abc', 'bcd', 'cde']));
	});
});

describe('jaccardSimilarity', () => {
	test('deux ensembles identiques -> 1', () => {
		const a = new Set(['x', 'y', 'z']);
		expect(jaccardSimilarity(a, new Set(a))).toBe(1);
	});

	test('deux ensembles disjoints -> 0', () => {
		expect(jaccardSimilarity(new Set(['a']), new Set(['b']))).toBe(0);
	});

	test('deux ensembles vides -> 1 (par convention, pas de division par zéro)', () => {
		expect(jaccardSimilarity(new Set(), new Set())).toBe(1);
	});

	test('cas partiel : intersection/union', () => {
		// {a,b,c} vs {b,c,d} : intersection {b,c} = 2, union {a,b,c,d} = 4
		expect(jaccardSimilarity(new Set(['a', 'b', 'c']), new Set(['b', 'c', 'd']))).toBe(0.5);
	});
});

describe('groupNearDuplicates', () => {
	test('deux notes au même titre, texte quasi identique (une lettre près) -> regroupées', () => {
		const a = entry({
			id: 'note-a', title: 'Même titre',
			normalizedText: 'un long texte a peu pres identique pour verifier la similarite calculee',
		});
		const b = entry({
			id: 'note-b', title: 'Même titre',
			// une seule lettre changée ("verifier" -> "verifie")
			normalizedText: 'un long texte a peu pres identique pour verifie la similarite calculee',
		});
		const cache = cacheOf(a, b);

		const groups = groupNearDuplicates(cache, ALL_IDS(cache), NONE, 0.7);

		expect(groups).toHaveLength(1);
		expect(groups[0].entries.map((e) => e.id).sort()).toEqual(['note-a', 'note-b']);
	});

	test('titres différents -> jamais comparées, même si le corps est identique', () => {
		const cache = cacheOf(
			entry({ id: 'note-a', title: 'Titre A', normalizedText: 'contenu identique' }),
			entry({ id: 'note-b', title: 'Titre B', normalizedText: 'contenu identique' }),
		);

		expect(groupNearDuplicates(cache, ALL_IDS(cache), NONE, 0.5)).toEqual([]);
	});

	test('similarité sous le seuil -> pas de regroupement', () => {
		const cache = cacheOf(
			entry({ id: 'note-a', title: 'T', normalizedText: 'contenu totalement different ici' }),
			entry({ id: 'note-b', title: 'T', normalizedText: 'autre chose sans aucun rapport la' }),
		);

		expect(groupNearDuplicates(cache, ALL_IDS(cache), NONE, 0.9)).toEqual([]);
	});

	test('notes déjà dans excludeIds (doublons exacts) ignorées', () => {
		const a = entry({ id: 'note-a', title: 'T', normalizedText: 'contenu presque identique un' });
		const b = entry({ id: 'note-b', title: 'T', normalizedText: 'contenu presque identique deux' });
		const cache = cacheOf(a, b);

		expect(groupNearDuplicates(cache, ALL_IDS(cache), new Set(['note-a']), 0.5)).toEqual([]);
	});

	test('notes non vivantes ignorées', () => {
		const a = entry({ id: 'note-a', title: 'T', normalizedText: 'contenu presque identique un' });
		const b = entry({ id: 'note-b', title: 'T', normalizedText: 'contenu presque identique deux' });
		const cache = cacheOf(a, b);

		expect(groupNearDuplicates(cache, new Set(['note-a']), NONE, 0.5)).toEqual([]);
	});

	test('titre vide (après normalisation) -> jamais comparées', () => {
		const cache = cacheOf(
			entry({ id: 'note-a', title: '', normalizedText: 'contenu identique' }),
			entry({ id: 'note-b', title: '   ', normalizedText: 'contenu identique' }),
		);

		expect(groupNearDuplicates(cache, ALL_IDS(cache), NONE, 0.5)).toEqual([]);
	});

	test('chaîne transitive : A~B et B~C au-delà du seuil regroupent les trois, même si A~C n\'atteint pas seul le seuil', () => {
		// Long suffixe partagé, préfixe distinctif par note (vérifié empiriquement : A~B ≈ B~C ≈
		// 0.8995, A~C ≈ 0.8952 — un seuil de 0.898 exclut la paire A~C prise isolément, tout en
		// acceptant A~B et B~C, ce qui doit quand même regrouper les trois via la transitivité de
		// l'union-find (B sert de pont entre A et C).
		const shared = 'ceci est un texte partage suffisamment long pour que la difference au debut ne '
			+ 'compte que pour une petite fraction des segments compares les uns aux autres dans cet '
			+ 'exemple de test';
		const a = entry({ id: 'note-a', title: 'T', normalizedText: `version alpha du document ${shared}` });
		const b = entry({ id: 'note-b', title: 'T', normalizedText: `version beta du document ${shared}` });
		const c = entry({ id: 'note-c', title: 'T', normalizedText: `version gamma du document ${shared}` });
		const cache = cacheOf(a, b, c);

		const groups = groupNearDuplicates(cache, ALL_IDS(cache), NONE, 0.898);

		expect(groups).toHaveLength(1);
		expect(groups[0].entries.map((e) => e.id).sort()).toEqual(['note-a', 'note-b', 'note-c']);
	});

	test('un groupe est trié par date de création croissante', () => {
		const recent = entry({ id: 'note-recente', title: 'T', normalizedText: 'contenu presque identique un', createdTime: 300 });
		const ancienne = entry({ id: 'note-ancienne', title: 'T', normalizedText: 'contenu presque identique deux', createdTime: 100 });
		const cache = cacheOf(recent, ancienne);

		const groups = groupNearDuplicates(cache, ALL_IDS(cache), NONE, 0.5);

		expect(groups[0].entries.map((e) => e.id)).toEqual(['note-ancienne', 'note-recente']);
	});

	test('cache vide -> aucun groupe', () => {
		expect(groupNearDuplicates(new Map(), new Set(), NONE, 0.9)).toEqual([]);
	});
});
