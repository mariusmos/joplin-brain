// Portage des scénarios de select_initiale/note_missing_resources — les trois règles de sélection
// (note la plus ancienne par défaut, repli sur la première note aux resources complètes, repli
// final sur la plus récemment modifiée) et la non-pénalisation des liens internes vers d'autres
// notes.

import { ReferenceChecker } from '../classification';
import { DedupCacheEntry } from './dedupCache';
import { noteMissingResources, selectInitiale, SelectInitialeDeps } from './selectInitiale';

const RES_PRESENT = 'a'.repeat(32);
const RES_MISSING = 'b'.repeat(32);
const NOTE_LINKED = 'c'.repeat(32);

const entry = (overrides: Partial<DedupCacheEntry> & { id: string }): DedupCacheEntry => ({
	title: overrides.id,
	normalizedText: 'texte normalise',
	createdTime: 1000,
	updatedTime: 1000,
	...overrides,
});

/** Faux service : chaque note a un corps prédéfini (bodies), RES_PRESENT est une resource
 * récupérable, NOTE_LINKED est une note, RES_MISSING ne correspond à rien. */
function createDeps(bodies: Record<string, string>): SelectInitialeDeps {
	const checker: ReferenceChecker = {
		async resourceExists(id) {
			return id === RES_PRESENT;
		},
		async resourceFileAvailable(id) {
			return id === RES_PRESENT;
		},
		async noteExists(id) {
			return id === NOTE_LINKED;
		},
	};
	return {
		checker,
		async fetchNoteBody(noteId: string) {
			return bodies[noteId] ?? '';
		},
	};
}

describe('noteMissingResources', () => {
	test('note sans référence -> false', async () => {
		const deps = createDeps({ 'note-1': 'texte sans reference' });
		expect(await noteMissingResources('note-1', deps, new Map())).toBe(false);
	});

	test('note avec une resource présente -> false', async () => {
		const deps = createDeps({ 'note-1': `![img](:/${RES_PRESENT})` });
		expect(await noteMissingResources('note-1', deps, new Map())).toBe(false);
	});

	test('note avec une resource manquante -> true', async () => {
		const deps = createDeps({ 'note-1': `![img](:/${RES_MISSING})` });
		expect(await noteMissingResources('note-1', deps, new Map())).toBe(true);
	});

	test('un lien interne vers une autre note ne compte pas comme resource manquante', async () => {
		// Cœur de la correction déjà appliquée côté script Python : une note ne citant que d'autres
		// notes ne doit jamais être écartée à tort du rôle de note initiale.
		const deps = createDeps({ 'note-1': `[autre note](:/${NOTE_LINKED})` });
		expect(await noteMissingResources('note-1', deps, new Map())).toBe(false);
	});

	test('lien interne + resource manquante -> true (le lien ne masque pas le vrai problème)', async () => {
		const deps = createDeps({ 'note-1': `[autre](:/${NOTE_LINKED}) et ![img](:/${RES_MISSING})` });
		expect(await noteMissingResources('note-1', deps, new Map())).toBe(true);
	});

	test('utilise le cache de statuts partagé (pas de revérification)', async () => {
		let resourceExistsCalls = 0;
		const deps: SelectInitialeDeps = {
			checker: {
				async resourceExists() {
					resourceExistsCalls += 1;
					return true;
				},
				async resourceFileAvailable() {
					return true;
				},
				async noteExists() {
					return false;
				},
			},
			async fetchNoteBody() {
				return `![img](:/${RES_PRESENT})`;
			},
		};
		const cache = new Map();
		await noteMissingResources('note-1', deps, cache);
		await noteMissingResources('note-2', deps, cache);
		expect(resourceExistsCalls).toBe(1);
	});
});

describe('selectInitiale', () => {
	test('règle 1 : la note la plus ancienne (première du groupe trié) est retenue par défaut', async () => {
		const deps = createDeps({ 'note-ancienne': 'ok', 'note-recente': 'ok' });
		const group = [entry({ id: 'note-ancienne', createdTime: 100 }), entry({ id: 'note-recente', createdTime: 200 })];

		const initiale = await selectInitiale(group, deps, new Map());

		expect(initiale.id).toBe('note-ancienne');
	});

	test('règle 2 : repli sur la première note suivante aux resources complètes', async () => {
		const deps = createDeps({
			'note-ancienne': `![img](:/${RES_MISSING})`,
			'note-intermediaire': `![img](:/${RES_MISSING})`,
			'note-recente': `![img](:/${RES_PRESENT})`,
		});
		const group = [
			entry({ id: 'note-ancienne', createdTime: 100, updatedTime: 100 }),
			entry({ id: 'note-intermediaire', createdTime: 200, updatedTime: 200 }),
			entry({ id: 'note-recente', createdTime: 300, updatedTime: 300 }),
		];

		const initiale = await selectInitiale(group, deps, new Map());

		expect(initiale.id).toBe('note-recente');
	});

	test('règle 3 : aucune note complète -> la plus récemment modifiée (updatedTime) l\'emporte', async () => {
		const deps = createDeps({
			'note-a': `![img](:/${RES_MISSING})`,
			'note-b': `![img](:/${RES_MISSING})`,
		});
		const group = [
			entry({ id: 'note-a', createdTime: 100, updatedTime: 500 }),
			entry({ id: 'note-b', createdTime: 200, updatedTime: 900 }),
		];

		const initiale = await selectInitiale(group, deps, new Map());

		expect(initiale.id).toBe('note-b');
	});

	test('règle 3, égalité de updatedTime -> la première rencontrée l\'emporte', async () => {
		const deps = createDeps({
			'note-a': `![img](:/${RES_MISSING})`,
			'note-b': `![img](:/${RES_MISSING})`,
		});
		const group = [
			entry({ id: 'note-a', createdTime: 100, updatedTime: 500 }),
			entry({ id: 'note-b', createdTime: 200, updatedTime: 500 }),
		];

		const initiale = await selectInitiale(group, deps, new Map());

		expect(initiale.id).toBe('note-a');
	});

	test('un lien interne vers une note n\'empêche pas la note par défaut d\'être retenue', async () => {
		const deps = createDeps({
			'note-ancienne': `[autre](:/${NOTE_LINKED})`,
			'note-recente': 'ok',
		});
		const group = [entry({ id: 'note-ancienne', createdTime: 100 }), entry({ id: 'note-recente', createdTime: 200 })];

		const initiale = await selectInitiale(group, deps, new Map());

		expect(initiale.id).toBe('note-ancienne');
	});
});
