import { LocalSearchIndex, wantedNames } from './localSearchMatch';

describe('wantedNames', () => {
	test('nom de fichier et titre, en minuscules, titre complété par l\'extension', () => {
		expect(wantedNames('Photo plage', 'IMG_1234.JPG', 'jpg')).toEqual(['img_1234.jpg', 'photo plage', 'photo plage.jpg']);
	});

	test('rien à chercher sans titre ni nom de fichier', () => {
		expect(wantedNames('', '  ', 'jpg')).toEqual([]);
	});

	test('identifiant ajouté s\'il est valide', () => {
		const id = 'cb1ec549566b4bd485c1a41eda6658b6';
		expect(wantedNames('', '', 'jpg', id)).toEqual([id]);
		expect(wantedNames('', '', 'jpg', 'pas-un-id')).toEqual([]);
	});
});

describe('LocalSearchIndex, fichier <id>.<ext>', () => {
	const id = 'cb1ec549566b4bd485c1a41eda6658b6';
	const search = () => new LocalSearchIndex([{ id, names: [id], size: 184170 }]);

	test('trouvé par son identifiant, quelle que soit l\'extension', () => {
		const index = search();
		expect(index.wants(`${id}.JPG`)).toBe(true);
		// Sans extension : forme du dossier .resource d'une cible de synchronisation.
		expect(index.wants(`${id}`)).toBe(true);
		expect(index.wants('autre.jpg')).toBe(false);
		index.add({ path: `C:/r/${id}.JPG`, name: `${id}.JPG`, size: 184170 });
		expect(index.results.get(id)).toEqual({ exact: `C:/r/${id}.JPG`, sameNameOnly: [] });
	});

	test('fausse ressource de même identifiant : seulement signalée', () => {
		const index = search();
		index.add({ path: `C:/r/${id}.jpg`, name: `${id}.jpg`, size: 72 });
		expect(index.results.get(id)).toEqual({ sameNameOnly: [`C:/r/${id}.jpg`] });
	});
});

describe('LocalSearchIndex', () => {
	const index = () => new LocalSearchIndex([
		{ id: 'a', names: ['photo.jpg'], size: 100 },
		{ id: 'b', names: ['doc.pdf'], size: 0 },
	]);

	test('même nom et même taille : fichier exact, sans tenir compte de la casse', () => {
		const search = index();
		expect(search.wants('PHOTO.jpg')).toBe(true);
		search.add({ path: 'C:/x/PHOTO.jpg', name: 'PHOTO.jpg', size: 100 });
		search.add({ path: 'C:/y/photo.jpg', name: 'photo.jpg', size: 100 });
		expect(search.results.get('a')).toEqual({ exact: 'C:/x/PHOTO.jpg', sameNameOnly: [] });
	});

	test('même nom, autre taille : seulement signalé', () => {
		const search = index();
		search.add({ path: 'C:/x/photo.jpg', name: 'photo.jpg', size: 99 });
		expect(search.results.get('a')).toEqual({ sameNameOnly: ['C:/x/photo.jpg'] });
	});

	test('taille attendue inconnue : resource pas cherchée', () => {
		const search = index();
		expect(search.wants('doc.pdf')).toBe(false);
		search.add({ path: 'C:/x/doc.pdf', name: 'doc.pdf', size: 100 });
		expect(search.results.has('b')).toBe(false);
	});
});
