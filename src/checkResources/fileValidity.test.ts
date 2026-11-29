import { fileInvalidReason } from './fileValidity';

describe('fileInvalidReason', () => {
	test('réponse d\'erreur du serveur enregistrée à la place de l\'image', () => {
		const head = '{"error":"Not found: root:/.resource/cb1ec549566b4bd485c1a41eda6658b6:"}';
		expect(fileInvalidReason({ actualSize: 72, expectedSize: 184170, encrypted: false, head })).toMatch(/erreur/);
		// Même sans taille attendue connue.
		expect(fileInvalidReason({ actualSize: 72, expectedSize: 0, encrypted: false, head })).toMatch(/erreur/);
	});

	test('taille différente de celle des métadonnées', () => {
		expect(fileInvalidReason({ actualSize: 1000, expectedSize: 2000, encrypted: false })).toBe('taille 1000 octets au lieu de 2000');
	});

	test('fichier valide, taille inconnue ou fichier chiffré : pas de faux positif', () => {
		expect(fileInvalidReason({ actualSize: 2000, expectedSize: 2000, encrypted: false })).toBeNull();
		expect(fileInvalidReason({ actualSize: 2000, expectedSize: 0, encrypted: false })).toBeNull();
		expect(fileInvalidReason({ actualSize: 2100, expectedSize: 2000, encrypted: true })).toBeNull();
		expect(fileInvalidReason({ actualSize: 10, expectedSize: 10, encrypted: false, head: 'texte court' })).toBeNull();
	});
});
