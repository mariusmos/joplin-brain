import { findFoldersByName, moveRefusal } from './carnetRecoveryPlan';
import { NotebookFolder } from './notebookTable';

const folder = (id: string, title: string, parent_id = ''): NotebookFolder => ({ id, title, parent_id });

describe('findFoldersByName', () => {
	const folders = [folder('a', 'Été'), folder('b', 'été ', 'a'), folder('c', 'Été 2026')];

	test('correspondance exacte, sans tenir compte de la casse ni des espaces', () => {
		expect(findFoldersByName(folders, '  ÉTÉ ').map((f) => f.id)).toEqual(['a', 'b']);
	});

	test('nom vide ou inconnu : aucun résultat', () => {
		expect(findFoldersByName(folders, '   ')).toEqual([]);
		expect(findFoldersByName(folders, 'Ét')).toEqual([]);
	});
});

describe('moveRefusal', () => {
	const desk = folder('desk', '! Desk', 'parent');
	const folders = [folder('parent', 'Parent', 'root'), folder('root', 'Racine'), desk, folder('child', 'Enfant', 'desk'), folder('other', 'Autre', 'absent')];

	test('carnet déplaçable, y compris avec un parent introuvable', () => {
		expect(moveRefusal(folders[4], 'desk', folders)).toBeNull();
	});

	test('refuse le carnet cible lui-même', () => {
		expect(moveRefusal(desk, 'desk', folders)).toBe('isTarget');
	});

	test('signale un carnet déjà sous la cible', () => {
		expect(moveRefusal(folders[3], 'desk', folders)).toBe('alreadyInTarget');
	});

	test('refuse un carnet qui contient la cible', () => {
		expect(moveRefusal(folders[0], 'desk', folders)).toBe('containsTarget');
		expect(moveRefusal(folders[1], 'desk', folders)).toBe('containsTarget');
	});

	test('supporte un cycle et une cible encore inconnue', () => {
		const cycle = [folder('x', 'X', 'y'), folder('y', 'Y', 'x'), folder('z', 'Z')];
		expect(moveRefusal(cycle[2], 'x', cycle)).toBeNull();
		expect(moveRefusal(cycle[2], 'nouveau', cycle)).toBeNull();
	});
});
