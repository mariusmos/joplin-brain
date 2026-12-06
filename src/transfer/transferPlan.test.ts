import { exportedTitle, inboxFileName, parseProfiles, profileDirOf, rootDirOf, secondaryRootDir } from './transferPlan';

describe('dossiers des instances et des profils', () => {
	test('racine depuis le dossier du profil', () => {
		expect(rootDirOf('C:\\Users\\u\\.config\\joplin-desktop\\profile-abc')).toBe('C:/Users/u/.config/joplin-desktop');
		expect(rootDirOf('/home/u/.config/joplin-desktop')).toBe('/home/u/.config/joplin-desktop');
	});

	test('instance secondaire, dans les deux sens', () => {
		expect(secondaryRootDir('/c/joplin-desktop')).toBe('/c/joplin-desktop-alt1');
		expect(secondaryRootDir('/c/joplin-desktop-alt1/')).toBe('/c/joplin-desktop');
	});

	test('dossier du profil par défaut et des autres', () => {
		expect(profileDirOf('/r', 'default')).toBe('/r');
		expect(profileDirOf('/r', 'abc')).toBe('/r/profile-abc');
	});
});

describe('parseProfiles', () => {
	test('profil courant et liste', () => {
		const json = JSON.stringify({ currentProfileId: 'b', profiles: [{ id: 'default', name: 'D' }, { id: 'b', name: 'B' }] });
		expect(parseProfiles(json)).toEqual({ currentId: 'b', profiles: [{ id: 'default', name: 'D' }, { id: 'b', name: 'B' }] });
	});

	test('sans profiles.json : seul le profil par défaut', () => {
		expect(parseProfiles(null).profiles.map((p) => p.id)).toEqual(['default']);
	});
});

describe('noms', () => {
	test('suffixe ajouté une seule fois', () => {
		expect(exportedTitle('Projets')).toBe('Projets_exporté');
		expect(exportedTitle('Projets_exporté')).toBe('Projets_exporté');
	});

	test('fichier horodaté, caractères interdits remplacés', () => {
		expect(inboxFileName('A/B: c?', new Date(2026, 11, 6, 9, 5, 3))).toBe('20261206-090503-A_B_ c_.jex');
	});
});
