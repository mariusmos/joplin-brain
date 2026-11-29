import { DedupCache, DedupCacheEntry } from './dedupCache';
import { groupByFingerprint } from './groupByFingerprint';
import { contentFingerprint, fingerprintSource } from './textNormalization';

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

describe('groupByFingerprint', () => {
	test('deux notes au même titre et corps normalisés forment un groupe', () => {
		const a = entry({ id: 'note-a', title: 'Même titre', normalizedText: 'meme corps' });
		const b = entry({ id: 'note-b', title: 'Même titre', normalizedText: 'meme corps' });
		const cache = cacheOf(a, b);

		const groups = groupByFingerprint(cache, ALL_IDS(cache));

		expect(groups).toHaveLength(1);
		expect(groups[0].entries.map((e) => e.id).sort()).toEqual(['note-a', 'note-b']);
	});

	test('une note seule (empreinte unique) ne forme pas de groupe', () => {
		const cache = cacheOf(entry({ id: 'note-a', normalizedText: 'contenu unique' }));

		expect(groupByFingerprint(cache, ALL_IDS(cache))).toEqual([]);
	});

	test('des notes à contenu différent ne sont jamais regroupées', () => {
		const cache = cacheOf(
			entry({ id: 'note-a', title: 'A', normalizedText: 'contenu a' }),
			entry({ id: 'note-b', title: 'B', normalizedText: 'contenu b' }),
		);

		expect(groupByFingerprint(cache, ALL_IDS(cache))).toEqual([]);
	});

	test('les notes non vivantes (absentes de liveNoteIds) sont exclues du regroupement', () => {
		const a = entry({ id: 'note-a', title: 'Même titre', normalizedText: 'meme corps' });
		const b = entry({ id: 'note-b', title: 'Même titre', normalizedText: 'meme corps' });
		const c = entry({ id: 'note-c', title: 'Même titre', normalizedText: 'meme corps' });
		const cache = cacheOf(a, b, c);

		// note-c est encore dans le cache (pas encore purgé) mais n'est plus une note vivante.
		const groups = groupByFingerprint(cache, new Set(['note-a', 'note-b']));

		expect(groups).toHaveLength(1);
		expect(groups[0].entries.map((e) => e.id).sort()).toEqual(['note-a', 'note-b']);
	});

	test('un groupe est trié par date de création croissante', () => {
		const recent = entry({ id: 'note-recente', title: 'T', normalizedText: 'c', createdTime: 300 });
		const ancienne = entry({ id: 'note-ancienne', title: 'T', normalizedText: 'c', createdTime: 100 });
		const intermediaire = entry({ id: 'note-intermediaire', title: 'T', normalizedText: 'c', createdTime: 200 });
		const cache = cacheOf(recent, ancienne, intermediaire);

		const groups = groupByFingerprint(cache, ALL_IDS(cache));

		expect(groups[0].entries.map((e) => e.id)).toEqual(['note-ancienne', 'note-intermediaire', 'note-recente']);
	});

	test('le titre fait partie de l\'empreinte : même corps mais titre différent -> pas de doublon', () => {
		// Sans le titre dans l'empreinte, deux notes à corps vide (ex. une seule image) seraient à
		// tort regroupées (voir fingerprintSource).
		const cache = cacheOf(
			entry({ id: 'note-a', title: 'Titre A', normalizedText: '' }),
			entry({ id: 'note-b', title: 'Titre B', normalizedText: '' }),
		);

		expect(groupByFingerprint(cache, ALL_IDS(cache))).toEqual([]);
	});

	test('la clé de regroupement retournée correspond à contentFingerprint(fingerprintSource(...))', () => {
		const a = entry({ id: 'note-a', title: 'T', normalizedText: 'c' });
		const b = entry({ id: 'note-b', title: 'T', normalizedText: 'c' });
		const cache = cacheOf(a, b);

		const groups = groupByFingerprint(cache, ALL_IDS(cache));

		expect(groups[0].fingerprint).toBe(contentFingerprint(fingerprintSource('T', 'c')));
	});

	test('cache vide -> aucun groupe', () => {
		expect(groupByFingerprint(new Map(), new Set())).toEqual([]);
	});
});
