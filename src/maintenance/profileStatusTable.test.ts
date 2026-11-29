import { COLUMNS, MAX_HISTORY_ROWS, mergeBodies, parseRows, SECTION_HEADING, SyncStatusRow, updateBody } from './profileStatusTable';

const row = (System: string, Date: string, Note: string): SyncStatusRow => ({
	System, Profile: 'profile-bppmlvzn', Date, Note, Folder: '284/284', Resource: '2278/2278', Tag: '791/791',
	NoteTag: '46064/46064', Revision: '7178/7178', Total: '80218/80218',
});

describe('profileStatusTable', () => {
	test('crée la section dans une note vide', () => {
		const body = updateBody('', row('Zorin', '02/11/2025', '23623/23623'));
		expect(body).toBe([
			SECTION_HEADING,
			'',
			'| System | Profile | Date | Note | Folder | Resource | Tag | NoteTag | Revision | Total |',
			'|---|---|---|---|---|---|---|---|---|---|',
			'| Zorin | profile-bppmlvzn | 02/11/2025 | 23623/23623 | 284/284 | 2278/2278 | 791/791 | 46064/46064 | 7178/7178 | 80218/80218 |',
			'',
		].join('\n'));
	});

	test('ajoute la nouvelle ligne en tête de l\'historique', () => {
		const first = updateBody('', row('Zorin', '14/09/2025', '26275/26275'));
		const second = updateBody(first, row('GANDITORU', '02/11/2025', '23623/23623'));
		expect(parseRows(second)).toEqual([
			row('GANDITORU', '02/11/2025', '23623/23623'),
			row('Zorin', '14/09/2025', '26275/26275'),
		]);
	});

	test('reprend un ancien tableau à trois colonnes, saisi avec tabulations', () => {
		const body = `${SECTION_HEADING}\n|System\t| Date\t| Note |\n|---|---|--|\n|Zorin\t|01/01/2026\t|5328/5328 |\n`;
		expect(parseRows(body)).toEqual([{ System: 'Zorin', Date: '01/01/2026', Note: '5328/5328' }]);

		const updated = updateBody(body, row('GANDITORU', '02/11/2025', '23623/23623'));
		expect(updated).toContain(`| Zorin |  | 01/01/2026 | 5328/5328 |${'  |'.repeat(COLUMNS.length - 4)}`);
	});

	test('conserve les autres sections de la note', () => {
		const body = `# Notes perso\n\nà garder\n\n${SECTION_HEADING}\n\n| System | Date | Note |\n|---|---|---|\n| A | d1 | 1/1 |\n\n# Fin\n\naussi`;
		const updated = updateBody(body, row('B', 'd2', '2/2'));
		expect(updated.startsWith('# Notes perso\n\nà garder\n\n')).toBe(true);
		expect(updated.endsWith('# Fin\n\naussi')).toBe(true);
		expect(parseRows(updated)).toEqual([row('B', 'd2', '2/2'), { System: 'A', Date: 'd1', Note: '1/1' }]);
	});

	test('limite l\'historique', () => {
		let body = '';
		for (let i = 0; i < MAX_HISTORY_ROWS + 5; i++) body = updateBody(body, row('S', `d${i}`, '1/1'));
		const rows = parseRows(body);
		expect(rows).toHaveLength(MAX_HISTORY_ROWS);
		expect(rows[0].Date).toBe(`d${MAX_HISTORY_ROWS + 4}`);
	});

	test('fusionne les historiques de notes en double, du plus récent au plus ancien', () => {
		const kept = updateBody(updateBody('# Perso\n\nà garder\n', row('A', '01/10/2026 08:00:00', '1/1')), row('A', '05/10/2026 08:00:00', '2/2'));
		const duplicate = updateBody(updateBody('', row('A', '01/10/2026 08:00:00', '1/1')), row('B', '03/10/2026 09:30:00', '3/3'));
		const merged = mergeBodies(kept, [duplicate, `${SECTION_HEADING}\n| System | Date | Note |\n|---|---|---|\n| C | illisible | 4/4 |\n`]);
		expect(parseRows(merged).map((r) => `${r.System} ${r.Date}`)).toEqual([
			'A 05/10/2026 08:00:00',
			'B 03/10/2026 09:30:00',
			'A 01/10/2026 08:00:00',
			'C illisible',
		]);
		expect(merged).toContain('# Perso\n\nà garder');
	});
});
