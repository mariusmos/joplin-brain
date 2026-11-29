// Tableau de la note "Ressources introuvables" : logique pure (sans `api`), testable isolément
// comme notebookTable.ts. Une ligne par resource introuvable et par note qui la référence, les plus
// récentes en tête, dans la limite de MAX_ROWS.

export const MAX_ROWS = 2000;

export const TABLE_HEADER = [
	'| Date | Appareil | Resource name | Ressource ID | Source note name |',
	'|---|---|---|---|---|',
].join('\n');

export interface MissingResourceRow {
	date: string;
	device: string;
	resourceName: string;
	resourceId: string;
	noteTitle: string;
	noteId: string;
}

export function cell(text: string): string {
	return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function linkText(text: string): string {
	return cell(text).replace(/[[\]]/g, (char) => `\\${char}`);
}

/** Lien Joplin vers une note, utilisable dans une cellule de tableau. */
export function noteLink(title: string, noteId: string): string {
	return `[${linkText(title)}](:/${noteId})`;
}

export function formatRow(row: MissingResourceRow): string {
	return `| ${[row.date, row.device, row.resourceName, row.resourceId].map(cell).join(' | ')} | ${noteLink(row.noteTitle, row.noteId)} |`;
}

/** Corps d'une note tableau : `header`, nouvelles lignes, puis lignes existantes (lues dans
 * `previousBody`), tronqué à `maxRows` lignes. Le texte hors tableau de `previousBody` n'est pas
 * conservé. */
export function prependTableRows(header: string, previousBody: string, lines: string[], maxRows = MAX_ROWS): string {
	const headerLines = new Set(header.split('\n'));
	const previousRows = previousBody
		.split(/\r?\n/)
		.filter((line) => line.startsWith('|') && !headerLines.has(line.trim()));
	const allRows = [...lines, ...previousRows].slice(0, maxRows);
	return `${header}\n${allRows.join('\n')}\n`;
}

export function buildTableBody(previousBody: string, rows: MissingResourceRow[], maxRows = MAX_ROWS): string {
	return prependTableRows(TABLE_HEADER, previousBody, rows.map(formatRow), maxRows);
}
