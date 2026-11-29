import { buildNotebookTable, NotebookFolder } from './notebookTable';

const folder = (id: string, title: string, parent_id = ''): NotebookFolder => ({ id, title, parent_id });
const dataRows = (table: string) => table.trim().split('\n').slice(2);

describe('buildNotebookTable', () => {
	test('affiche le nom, le chemin complet et le nombre de notes directes', () => {
		const table = buildNotebookTable(
			[folder('c', 'Alpha', 'b'), folder('b', 'Projets', 'a'), folder('a', 'Travail')],
			new Map([['a', 2], ['c', 7]]),
		);
		expect(table.split('\n').slice(0, 2)).toEqual([
			'| # | Nom de carnet | Path | Nombre des notes dans le carnet |',
			'|---|---|---|---|',
		]);
		expect(dataRows(table)).toEqual([
			'| 1 | Alpha | Travail / Projets / Alpha | 7 |',
			'| 2 | Projets | Travail / Projets | 0 |',
			'| 3 | Travail | Travail | 2 |',
		]);
	});

	test('départage les homonymes par leur chemin', () => {
		const table = buildNotebookTable([folder('z', 'Zèbre'), folder('p', 'Perso'), folder('a2', 'Archives', 'z'), folder('a1', 'Archives', 'p')], new Map());
		expect(dataRows(table)).toEqual([
			'| 1 | Archives | Perso / Archives | 0 |',
			'| 2 | Archives | Zèbre / Archives | 0 |',
			'| 3 | Perso | Perso | 0 |',
			'| 4 | Zèbre | Zèbre | 0 |',
		]);
	});

	test('échappe les caractères qui casseraient le tableau', () => {
		expect(dataRows(buildNotebookTable([folder('a', 'A|B')], new Map()))).toEqual(['| 1 | A\\|B | A\\|B | 0 |']);
	});

	test('supporte un parent introuvable et un cycle', () => {
		const table = buildNotebookTable([folder('a', 'Orphelin', 'absent'), folder('b', 'B', 'c'), folder('c', 'C', 'b')], new Map());
		expect(dataRows(table)).toEqual(['| 1 | B | C / B | 0 |', '| 2 | C | B / C | 0 |', '| 3 | Orphelin | Orphelin | 0 |']);
	});

	test('sans carnet : seulement l\'en-tête', () => {
		expect(dataRows(buildNotebookTable([], new Map()))).toEqual([]);
	});
});
