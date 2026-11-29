import { parseStructure, planStructure, Structure } from './structurePlan';
import { NotebookFolder } from './notebookTable';

const folder = (id: string, title: string, parent_id = ''): NotebookFolder => ({ id, title, parent_id });

describe('parseStructure', () => {
	test('lignes Notebook et Inbox, puces, casse, titres et lignes vides', () => {
		const body = [
			'# Structure',
			'',
			'Notebook: ! Desk',
			'- notebook :  Projets  ',
			'* NOTEBOOK: Archives',
			'Inbox: ! Desk',
			'Texte libre',
			'Notebook:',
		].join('\n');
		expect(parseStructure(body)).toEqual({
			notebooks: ['! Desk', 'Projets', 'Archives'],
			inboxes: ['! Desk'],
			ignored: ['Texte libre', 'Notebook:'],
		});
	});

	test('fins de ligne Windows', () => {
		expect(parseStructure('Notebook: A\r\nInbox: B\r\n')).toEqual({ notebooks: ['A'], inboxes: ['B'], ignored: [] });
	});
});

describe('planStructure', () => {
	const structure = (notebooks: string[]): Structure => ({ notebooks, inboxes: ['! Desk'], ignored: [] });

	test('déplace les carnets racine non listés, garde les listés et les exemptés', () => {
		const folders = [
			folder('desk', '! Desk'),
			folder('orga', 'Organisation - Perso'),
			folder('proj', 'projets '),
			folder('misc', 'Divers'),
			folder('sub', 'Sous-carnet', 'misc'),
		];
		const plan = planStructure(folders, structure(['Projets', 'Absent']), 'desk', ['desk', 'orga']);
		expect(plan.toMove.map((f) => f.id)).toEqual(['misc']);
		expect(plan.blocked).toEqual([]);
		expect(plan.missing).toEqual(['Absent']);
	});

	test('un carnet listé mais rangé sous un parent est signalé comme introuvable à la racine', () => {
		const folders = [folder('desk', '! Desk'), folder('a', 'A'), folder('b', 'B', 'a')];
		const plan = planStructure(folders, structure(['B']), 'desk', ['desk']);
		expect(plan.missing).toEqual(['B']);
		expect(plan.toMove.map((f) => f.id)).toEqual(['a']);
	});

	test('carnet au parent introuvable : traité comme racine', () => {
		const folders = [folder('desk', '! Desk'), folder('lost', 'Perdu', 'disparu')];
		expect(planStructure(folders, structure([]), 'desk', ['desk']).toMove.map((f) => f.id)).toEqual(['lost']);
	});

	test('carnet racine qui contient l\'Inbox : bloqué, pas déplacé', () => {
		const folders = [folder('top', 'Haut'), folder('desk', '! Desk', 'top')];
		const plan = planStructure(folders, structure([]), 'desk', ['desk']);
		expect(plan.toMove).toEqual([]);
		expect(plan.blocked.map((f) => f.id)).toEqual(['top']);
	});
});
