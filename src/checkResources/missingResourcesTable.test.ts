import { buildTableBody, formatRow, MissingResourceRow, TABLE_HEADER } from './missingResourcesTable';

const row = (resourceName: string, noteTitle = 'Note'): MissingResourceRow => ({
	date: '14/11/2026 18:00:00',
	device: 'PC',
	resourceName,
	resourceId: 'cb1ec549566b4bd485c1a41eda6658b6',
	noteTitle,
	noteId: '8c112d62b9b8421a803c05237c95551a',
});

describe('formatRow', () => {
	test('colonnes dans l\'ordre, lien vers la note source, | et [] échappés', () => {
		expect(formatRow(row('a|b.jpg', 'First [PERL] conference'))).toBe(
			'| 14/11/2026 18:00:00 | PC | a\\|b.jpg | cb1ec549566b4bd485c1a41eda6658b6 | '
			+ '[First \\[PERL\\] conference](:/8c112d62b9b8421a803c05237c95551a) |',
		);
	});
});

describe('buildTableBody', () => {
	test('note nouvelle : en-tête puis lignes', () => {
		expect(buildTableBody('', [row('x.jpg')])).toBe(`${TABLE_HEADER}\n${formatRow(row('x.jpg'))}\n`);
	});

	test('nouvelles lignes en tête, anciennes gardées, limite respectée', () => {
		const previous = buildTableBody('', [row('ancienne-1'), row('ancienne-2')]);
		const body = buildTableBody(previous, [row('nouvelle')], 2);
		expect(body.split('\n').slice(2, 4)).toEqual([formatRow(row('nouvelle')), formatRow(row('ancienne-1'))]);
		expect(body).not.toContain('ancienne-2');
	});
});
