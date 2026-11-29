import { buildArchiveFileName, exceedsMaxSize, selectArchivesToDelete } from './logRotation';

describe('exceedsMaxSize', () => {
	test('taille strictement supérieure à la limite : dépassement', () => {
		expect(exceedsMaxSize(11, 10)).toBe(true);
	});

	test('taille égale à la limite : pas de dépassement', () => {
		expect(exceedsMaxSize(10, 10)).toBe(false);
	});

	test('taille strictement inférieure à la limite : pas de dépassement', () => {
		expect(exceedsMaxSize(9, 10)).toBe(false);
	});
});

describe('buildArchiveFileName', () => {
	test('horodatage formaté sans séparateurs, triable lexicographiquement', () => {
		expect(buildArchiveFileName(new Date(2026, 8, 27, 15, 30, 45), 'log')).toBe('log-20260927-153045.zip');
	});

	test('mois/jour/heure/minute/seconde à un chiffre sont complétés à deux chiffres', () => {
		expect(buildArchiveFileName(new Date(2026, 0, 2, 3, 4, 5), 'log')).toBe('log-20260102-030405.zip');
	});

	test('le préfixe distingue les archives de deux fichiers source différents', () => {
		const date = new Date(2026, 8, 27, 15, 30, 45);
		expect(buildArchiveFileName(date, 'organisation-tools')).toBe('organisation-tools-20260927-153045.zip');
		expect(buildArchiveFileName(date, 'log')).not.toBe(buildArchiveFileName(date, 'organisation-tools'));
	});
});

describe('selectArchivesToDelete', () => {
	test('moins d\'archives que la limite : rien à supprimer', () => {
		expect(selectArchivesToDelete(['log-20260101-000000.zip', 'log-20260102-000000.zip'], 5)).toEqual([]);
	});

	test('exactement la limite : rien à supprimer', () => {
		expect(selectArchivesToDelete(['log-20260101-000000.zip', 'log-20260102-000000.zip'], 2)).toEqual([]);
	});

	test('plus d\'archives que la limite : les plus anciennes (triées par nom) sont retournées', () => {
		const archives = [
			'log-20260103-000000.zip',
			'log-20260101-000000.zip',
			'log-20260102-000000.zip',
		];

		expect(selectArchivesToDelete(archives, 1)).toEqual([
			'log-20260101-000000.zip',
			'log-20260102-000000.zip',
		]);
	});

	test('ne modifie pas le tableau reçu en entrée', () => {
		const archives = ['log-20260103-000000.zip', 'log-20260101-000000.zip'];
		selectArchivesToDelete(archives, 0);
		expect(archives).toEqual(['log-20260103-000000.zip', 'log-20260101-000000.zip']);
	});
});
