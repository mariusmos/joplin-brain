// Périmètre du contrôle des ressources (computeScope) : notes jamais contrôlées sur cet appareil,
// recontrôle forcé par étiquette, recontrôle de toutes les notes.

import { computeScope, NoteRef } from './scope';

const note = (id: string): NoteRef => ({ id, title: id });

const ALL_NOTES: NoteRef[] = ['nouvelle-1', 'nouvelle-2', 'controlee-1', 'controlee-2', 'controlee-forcee'].map(note);
const CHECKED_HERE = new Set(['controlee-1', 'controlee-2', 'controlee-forcee', 'supprimee']);
const TRIGGER = new Set(['controlee-forcee']);

const ids = (notes: NoteRef[]) => notes.map((n) => n.id);

describe('computeScope', () => {
	test('notes jamais contrôlées ici, plus le recontrôle forcé', () => {
		const { candidates, forcedRecheck, alreadyCheckedSkipped } = computeScope(ALL_NOTES, CHECKED_HERE, TRIGGER);
		expect(ids(candidates)).toEqual(['nouvelle-1', 'nouvelle-2', 'controlee-forcee']);
		expect(forcedRecheck).toBe(1);
		expect(alreadyCheckedSkipped).toBe(2);
	});

	test("une note contrôlée puis supprimée n'est pas comptée", () => {
		const { alreadyCheckedSkipped } = computeScope(ALL_NOTES, CHECKED_HERE, new Set());
		expect(alreadyCheckedSkipped).toBe(3);
	});

	test('premier contrôle sur cet appareil : toutes les notes', () => {
		const { candidates, forcedRecheck, alreadyCheckedSkipped } = computeScope(ALL_NOTES, new Set(), TRIGGER);
		expect(candidates).toHaveLength(ALL_NOTES.length);
		expect(forcedRecheck).toBe(0);
		expect(alreadyCheckedSkipped).toBe(0);
	});

	test('recontrôler toutes les notes', () => {
		const { candidates, forcedRecheck, alreadyCheckedSkipped } = computeScope(ALL_NOTES, CHECKED_HERE, new Set(), true);
		expect(candidates).toHaveLength(ALL_NOTES.length);
		expect(forcedRecheck).toBe(3);
		expect(alreadyCheckedSkipped).toBe(0);
	});
});
