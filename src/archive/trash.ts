// Suppression directe : envoie les notes à la Corbeille de Joplin, sans boîte de confirmation (elles
// restent restaurables depuis la Corbeille). Chaque suppression est notée dans le journal.

import joplin from 'api';
import { moveNoteToTrash } from '../joplinDataClient';
import { logInfo, logWarn } from '../pluginLogger';
import { appendJournal } from '../maintenance/journal';

export interface TrashResult {
	trashed: string[];
	errors: number;
}

export async function trashNotes(noteIds: string[]): Promise<TrashResult> {
	const result: TrashResult = { trashed: [], errors: 0 };
	for (const noteId of noteIds) {
		try {
			const note = (await joplin.data.get(['notes', noteId], { fields: ['id', 'title'] })) as { id: string; title: string };
			await moveNoteToTrash(note.id);
			result.trashed.push(note.title);
			await logInfo(`Suppression : "${note.title}" (${note.id}) envoyée à la Corbeille.`);
		} catch (error) {
			result.errors += 1;
			await logWarn(`Suppression : note ${noteId} non supprimée`, error);
		}
	}
	if (result.trashed.length) {
		await appendJournal(
			'Suppression',
			`${result.trashed.length} note(s) envoyée(s) à la Corbeille : ${result.trashed.map((t) => `"${t}"`).join(', ')}`,
		);
	}
	return result;
}

export function trashSummary(result: TrashResult): string {
	const parts: string[] = [];
	if (result.trashed.length === 1) parts.push(`"${result.trashed[0]}" envoyée à la Corbeille`);
	else if (result.trashed.length > 1) parts.push(`${result.trashed.length} notes envoyées à la Corbeille`);
	if (result.errors) parts.push(`${result.errors} erreur(s), voir organisation-tools.log`);
	return parts.join(' ; ') || 'aucune note supprimée';
}
