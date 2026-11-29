import { ForcedCheckEntry, forcedCheckDetail, forcedCheckResult, formatForcedCheckRow } from './forcedCheckTable';

const base: ForcedCheckEntry = {
	date: '15/11/2026 10:00:00',
	device: 'PC',
	noteTitle: 'First PERL conference',
	noteId: 'n1',
	resourceCount: 2,
	missing: [],
	localSearch: 'notNeeded',
};

describe('forcedCheckTable', () => {
	test('note sans resource manquante : OK', () => {
		expect(forcedCheckResult(base)).toBe('OK');
		expect(forcedCheckDetail(base)).toBe('2 ressource(s) vérifiée(s)');
	});

	test('toutes les resources réparées : OK après recherche locale', () => {
		const entry = { ...base, localSearch: 'done' as const, missing: [{ id: 'r1', name: 'a.jpg', repairedFrom: 'C:/x/a.jpg' }] };
		expect(forcedCheckResult(entry)).toBe('OK après recherche locale');
		expect(forcedCheckDetail(entry)).toContain('a.jpg (r1) : réparée depuis C:/x/a.jpg');
	});

	test('resources restantes : nombre et détail de chacune', () => {
		const entry = {
			...base,
			localSearch: 'done' as const,
			missing: [
				{ id: 'r1', name: 'a.jpg', repairedFrom: 'C:/x/a.jpg' },
				{ id: 'r2', name: 'b.jpg', sameNameOnly: ['C:/y/b.jpg'] },
				{ id: 'r3', name: 'c.pdf' },
			],
		};
		expect(forcedCheckResult(entry)).toBe('Ressources manquantes : 2');
		const detail = forcedCheckDetail(entry);
		expect(detail).toContain('b.jpg (r2) : introuvable ; même nom, autre taille : C:/y/b.jpg');
		expect(detail).toContain('c.pdf (r3) : introuvable, aucun fichier');
	});

	test('mobile : recherche locale impossible', () => {
		const entry = { ...base, localSearch: 'unavailable' as const, missing: [{ id: 'r1', name: 'a.jpg' }] };
		expect(forcedCheckDetail(entry)).toContain('recherche locale impossible sur mobile');
	});

	test('erreur : étiquette conservée', () => {
		const entry = { ...base, error: 'Note introuvable' };
		expect(forcedCheckResult(entry)).toBe('Erreur');
		expect(forcedCheckDetail(entry)).toContain('étiquette conservée');
	});

	test('ligne : lien vers la note, barres verticales échappées', () => {
		const row = formatForcedCheckRow({ ...base, noteTitle: 'A | [B]' });
		expect(row).toBe('| 15/11/2026 10:00:00 | PC | [A \\| \\[B\\]](:/n1) | OK | 2 ressource(s) vérifiée(s) |');
	});
});
