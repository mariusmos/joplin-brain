import { planFold } from './foldPlan';

const folders = [
	{ id: 'racine', title: 'Projets', parent_id: '' },
	{ id: 'sous', title: ' Alpha ', parent_id: 'racine' },
];

describe('planFold', () => {
	test('étiquette du carnet et remontée dans le parent', () => {
		const plan = planFold([{ id: 'n1', title: 'N1', parent_id: 'sous' }], folders);
		expect(plan.moves).toEqual([
			{ note: { id: 'n1', title: 'N1', parent_id: 'sous' }, tag: 'ntbk: Alpha', targetFolderId: 'racine', fromTitle: ' Alpha ', toTitle: 'Projets' },
		]);
		expect(plan.atRoot).toEqual([]);
	});

	test('carnet à la racine ou inconnu : note laissée en place', () => {
		const plan = planFold([{ id: 'n2', title: 'N2', parent_id: 'racine' }, { id: 'n3', title: 'N3', parent_id: 'x' }], folders);
		expect(plan.moves).toEqual([]);
		expect(plan.atRoot.map((n) => n.id)).toEqual(['n2', 'n3']);
	});
});
