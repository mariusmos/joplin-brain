import {
	CACHING_ACTION_CREATED,
	CACHING_ACTION_RECALCULATED,
	DedupCache,
	DedupCacheEntry,
	determineCachingCandidates,
	NoteCachingInfo,
	pruneCache,
} from './dedupCache';

const cacheEntry = (overrides: Partial<DedupCacheEntry> & { id: string }): DedupCacheEntry => ({
	title: overrides.id,
	normalizedText: 'texte normalise',
	createdTime: 1000,
	updatedTime: 1000,
	...overrides,
});

const noteInfo = (overrides: Partial<NoteCachingInfo> & { id: string }): NoteCachingInfo => ({
	title: overrides.id,
	createdTime: 1000,
	updatedTime: 1000,
	...overrides,
});

describe('determineCachingCandidates', () => {
	test('une note absente du cache est "created"', () => {
		const cache: DedupCache = new Map();
		const notes = [noteInfo({ id: 'note-1' })];

		const candidates = determineCachingCandidates(cache, notes);

		expect(candidates).toEqual([{ note: notes[0], action: CACHING_ACTION_CREATED }]);
	});

	test('une note déjà en cache et inchangée (même updatedTime) n\'est pas candidate', () => {
		const cache: DedupCache = new Map([['note-1', cacheEntry({ id: 'note-1', updatedTime: 500 })]]);
		const notes = [noteInfo({ id: 'note-1', updatedTime: 500 })];

		expect(determineCachingCandidates(cache, notes)).toEqual([]);
	});

	test('une note modifiée depuis (updatedTime plus récent) est "recalculated"', () => {
		const cache: DedupCache = new Map([['note-1', cacheEntry({ id: 'note-1', updatedTime: 500 })]]);
		const notes = [noteInfo({ id: 'note-1', updatedTime: 600 })];

		const candidates = determineCachingCandidates(cache, notes);

		expect(candidates).toEqual([{ note: notes[0], action: CACHING_ACTION_RECALCULATED }]);
	});

	test('une note en cache mais plus ancienne que le cache (horloge incohérente) n\'est pas candidate', () => {
		// Cas limite : cached.updatedTime doit être strictement supérieur à note.updatedTime pour
		// ne PAS être candidate (comparaison stricte "<", comme côté script Python).
		const cache: DedupCache = new Map([['note-1', cacheEntry({ id: 'note-1', updatedTime: 600 })]]);
		const notes = [noteInfo({ id: 'note-1', updatedTime: 500 })];

		expect(determineCachingCandidates(cache, notes)).toEqual([]);
	});

	test('mélange de notes nouvelles, modifiées et inchangées, dans l\'ordre d\'entrée', () => {
		const cache: DedupCache = new Map([
			['note-inchangee', cacheEntry({ id: 'note-inchangee', updatedTime: 500 })],
			['note-modifiee', cacheEntry({ id: 'note-modifiee', updatedTime: 500 })],
		]);
		const notes = [
			noteInfo({ id: 'note-inchangee', updatedTime: 500 }),
			noteInfo({ id: 'note-modifiee', updatedTime: 700 }),
			noteInfo({ id: 'note-nouvelle', updatedTime: 900 }),
		];

		const candidates = determineCachingCandidates(cache, notes);

		expect(candidates.map((c) => [c.note.id, c.action])).toEqual([
			['note-modifiee', CACHING_ACTION_RECALCULATED],
			['note-nouvelle', CACHING_ACTION_CREATED],
		]);
	});

	test('aucune note -> aucune candidate', () => {
		expect(determineCachingCandidates(new Map(), [])).toEqual([]);
	});
});

describe('pruneCache', () => {
	test('retire les entrées dont l\'id n\'est plus une note vivante', () => {
		const cache: DedupCache = new Map([
			['note-vivante', cacheEntry({ id: 'note-vivante' })],
			['note-supprimee', cacheEntry({ id: 'note-supprimee' })],
		]);

		const pruned = pruneCache(cache, new Set(['note-vivante']));

		expect([...pruned.keys()]).toEqual(['note-vivante']);
	});

	test('ne modifie pas le cache d\'origine (retourne une copie)', () => {
		const cache: DedupCache = new Map([['note-1', cacheEntry({ id: 'note-1' })]]);

		pruneCache(cache, new Set());

		expect(cache.size).toBe(1);
	});

	test('toutes les notes vivantes -> cache inchangé', () => {
		const cache: DedupCache = new Map([
			['note-1', cacheEntry({ id: 'note-1' })],
			['note-2', cacheEntry({ id: 'note-2' })],
		]);

		const pruned = pruneCache(cache, new Set(['note-1', 'note-2']));

		expect(pruned).toEqual(cache);
	});

	test('cache vide -> reste vide', () => {
		expect(pruneCache(new Map(), new Set(['note-1']))).toEqual(new Map());
	});
});
