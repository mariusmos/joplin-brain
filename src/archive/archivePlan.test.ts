import { archivePathSegments, originNotebookTag, resolveFolderPath } from './archivePlan';

const date = new Date(2026, 10, 20, 12, 43);

describe('archivePathSegments', () => {
	test('format par défaut : Archives/archive_<année>', () => {
		expect(archivePathSegments('', date)).toEqual(['Archives', 'archive_2026']);
	});

	test('variables entre accolades ou chevrons, segments vides ignorés', () => {
		expect(archivePathSegments(' Archives / {YYYY} / <MM>-{DD} / ', date)).toEqual(['Archives', '2026', '11-20']);
		expect(archivePathSegments('Old/arch_{YY}', date)).toEqual(['Old', 'arch_26']);
	});
});

describe('originNotebookTag', () => {
	test("nom du carnet d'origine, espaces retirés", () => {
		expect(originNotebookTag(' Projets ')).toBe('ntbk: Projets');
	});

	test("pas de carnet : pas d'étiquette", () => {
		expect(originNotebookTag('')).toBeNull();
		expect(originNotebookTag(undefined)).toBeNull();
	});
});

describe('resolveFolderPath', () => {
	const folders = [
		{ id: 'b', title: 'archives', parent_id: '' },
		{ id: 'a', title: 'Archives ', parent_id: '' },
		{ id: 'c', title: 'archive_2025', parent_id: 'a' },
		{ id: 'd', title: 'archive_2026', parent_id: 'b' },
	];

	test('chemin existant, casse et espaces ignorés, premier frère par id', () => {
		expect(resolveFolderPath(folders, ['Archives', 'ARCHIVE_2025'])).toEqual({ folderId: 'c', existingDepth: 2, parentId: 'c' });
	});

	test('segment manquant : profondeur atteinte et parent où créer', () => {
		expect(resolveFolderPath(folders, ['Archives', 'archive_2026'])).toEqual({ existingDepth: 1, parentId: 'a' });
		expect(resolveFolderPath(folders, ['Nouveau', 'x'])).toEqual({ existingDepth: 0, parentId: '' });
	});
});
