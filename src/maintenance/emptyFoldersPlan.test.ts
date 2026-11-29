import { planEmptyFolders } from './emptyFoldersPlan';
import { NotebookFolder } from './notebookTable';

const folder = (id: string, title: string, parent_id = ''): NotebookFolder => ({ id, title, parent_id });
const ids = (plan: ReturnType<typeof planEmptyFolders>) => plan.map(({ folder: f }) => f.id);

describe('planEmptyFolders', () => {
	test('carnet sans note ni sous-carnet : supprimé ; avec une note : gardé', () => {
		const folders = [folder('a', 'A'), folder('b', 'B')];
		expect(ids(planEmptyFolders(folders, new Map([['b', 1]]), []))).toEqual(['a']);
	});

	test('carnet qui ne contient que des sous-carnets vides : supprimé après eux', () => {
		const folders = [folder('top', 'Haut'), folder('mid', 'Milieu', 'top'), folder('leaf', 'Feuille', 'mid')];
		const plan = planEmptyFolders(folders, new Map(), []);
		expect(ids(plan)).toEqual(['leaf', 'mid', 'top']);
		expect(plan[0].path).toBe('Haut / Milieu / Feuille');
	});

	test('un sous-carnet non vide garde tous ses parents, ses frères vides sont supprimés', () => {
		const folders = [folder('top', 'Haut'), folder('full', 'Plein', 'top'), folder('void', 'Vide', 'top')];
		expect(ids(planEmptyFolders(folders, new Map([['full', 2]]), []))).toEqual(['void']);
	});

	test('carnet protégé : ni lui ni ses parents ne sont supprimés', () => {
		const folders = [folder('top', 'Haut'), folder('desk', '! Desk', 'top'), folder('other', 'Autre')];
		expect(ids(planEmptyFolders(folders, new Map(), ['desk']))).toEqual(['other']);
	});

	test('cycle de parent_id : pas de boucle infinie, rien supprimé dans le cycle', () => {
		const folders = [folder('x', 'X', 'y'), folder('y', 'Y', 'x')];
		expect(ids(planEmptyFolders(folders, new Map(), []))).toEqual([]);
	});
});
