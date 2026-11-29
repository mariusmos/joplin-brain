// Section "Statut synchro / total" de la note "Gestion de profile" : logique pure (sans `api`),
// testable isolément comme logRotation.ts. Le tableau est un historique, la ligne la plus récente
// en tête ; les autres sections de la note, éventuellement ajoutées à la main, sont conservées.
//
// Les lignes existantes sont lues d'après leur ligne d'en-tête : un tableau écrit avec un ancien
// jeu de colonnes (ex. `System | Date | Note`) est repris tel quel, les colonnes absentes restant
// vides.

export const SECTION_HEADING = '# Statut synchro / total';
export const MAX_HISTORY_ROWS = 50;

export const COLUMNS = [
	'System', 'Profile', 'Date', 'Note', 'Folder', 'Resource', 'Tag', 'NoteTag', 'Revision', 'Total',
] as const;
export type Column = typeof COLUMNS[number];

/** Une ligne du tableau, cellules déjà formatées (ex. `Note: '5328/5328'`). */
export type SyncStatusRow = Partial<Record<Column, string>>;

function cell(text: string | undefined): string {
	return (text ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function formatRow(row: SyncStatusRow): string {
	return `| ${COLUMNS.map((column) => cell(row[column])).join(' | ')} |`;
}

/** Bornes [début, fin[ de la section dans le corps, ou null si elle est absente. La section
 * s'arrête au titre de niveau 1 suivant. */
function findSection(body: string): { start: number; end: number } | null {
	const lines = body.split('\n');
	const startLine = lines.findIndex((line) => line.trim() === SECTION_HEADING);
	if (startLine < 0) return null;

	let endLine = lines.length;
	for (let i = startLine + 1; i < lines.length; i++) {
		if (/^# /.test(lines[i])) {
			endLine = i;
			break;
		}
	}
	const start = lines.slice(0, startLine).join('\n').length + (startLine > 0 ? 1 : 0);
	const end = lines.slice(0, endLine).join('\n').length;
	return { start, end };
}

function splitCells(line: string): string[] {
	return line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/** Lignes de données du tableau existant (en-tête et séparateur exclus). */
export function parseRows(body: string): SyncStatusRow[] {
	const section = findSection(body);
	if (!section) return [];

	let header: (Column | undefined)[] | null = null;
	const rows: SyncStatusRow[] = [];
	for (const line of body.substring(section.start, section.end).split('\n')) {
		if (!line.trim().startsWith('|')) continue;
		const cells = splitCells(line);
		if (cells.every((c) => /^:?-*:?$/.test(c))) continue;

		if (!header) {
			header = cells.map((name) => COLUMNS.find((column) => column.toLowerCase() === name.toLowerCase()));
			continue;
		}
		const row: SyncStatusRow = {};
		header.forEach((column, i) => {
			if (column && cells[i]) row[column] = cells[i];
		});
		rows.push(row);
	}
	return rows;
}

/** Clé de tri d'une date `JJ/MM/AAAA HH:MM:SS` (heure facultative), ou '' si illisible. */
function dateKey(date: string | undefined): string {
	const match = /^(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(date?.trim() ?? '');
	if (!match) return '';
	const [, day, month, year, hour = '00', minute = '00', second = '00'] = match;
	return `${year}${month}${day}${hour}${minute}${second}`;
}

/**
 * Regroupe les historiques de plusieurs notes "Gestion de profile" (créées en double par deux
 * appareils) dans `body`, la note conservée : lignes identiques fusionnées, de la plus récente à
 * la plus ancienne, au plus MAX_HISTORY_ROWS lignes. Les lignes à date illisible restent à la fin.
 */
export function mergeBodies(body: string, otherBodies: string[]): string {
	const seen = new Set<string>();
	const rows = [body, ...otherBodies]
		.flatMap(parseRows)
		.filter((row) => {
			const key = formatRow(row);
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		})
		.map((row, index) => ({ row, index, key: dateKey(row.Date) }))
		.sort((a, b) => (b.key && a.key ? b.key.localeCompare(a.key) : (a.key ? -1 : b.key ? 1 : 0)) || a.index - b.index)
		.map(({ row }) => row)
		.slice(0, MAX_HISTORY_ROWS);
	return replaceRows(body, rows);
}

/** Corps de note mis à jour : `newRow` en tête de l'historique, au plus MAX_HISTORY_ROWS lignes. */
export function updateBody(body: string, newRow: SyncStatusRow): string {
	return replaceRows(body, [newRow, ...parseRows(body)].slice(0, MAX_HISTORY_ROWS));
}

function replaceRows(body: string, rows: SyncStatusRow[]): string {
	const sectionText = [
		SECTION_HEADING,
		'',
		`| ${COLUMNS.join(' | ')} |`,
		`|${COLUMNS.map(() => '---').join('|')}|`,
		...rows.map(formatRow),
		'',
	].join('\n');

	const section = findSection(body);
	if (!section) {
		return body.trim() ? `${sectionText}\n${body}` : sectionText;
	}
	const after = body.substring(section.end);
	return body.substring(0, section.start) + sectionText + (after.startsWith('\n') ? after : after && `\n${after}`);
}
