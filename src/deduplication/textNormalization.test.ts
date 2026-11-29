// Portage direct des scénarios de TextNormalizationTests/ContentFingerprintTests
// (tests/test_joplin_dedup.py, dépôt racine) : mêmes entrées, mêmes sorties attendues pour
// normalizeText (les valeurs de hachage elles-mêmes ne sont, elles, pas comparées à celles du
// script Python — voir la documentation de contentFingerprint dans textNormalization.ts).

import { contentFingerprint, fingerprintSource, normalizeText } from './textNormalization';

describe('normalizeText', () => {
	test('réduit les espaces multiples et met en minuscule', () => {
		expect(normalizeText('  Le  CHAT   dort  ')).toBe('le chat dort');
	});

	test('retire une référence Joplin de type image', () => {
		const raw = 'Voici une image ![c248f18a6af418a451fb12bbd2ab111b.jpeg]'
			+ '(:/6edd32ede7a64af6b14a44db8016c2a5) et du texte.';
		expect(normalizeText(raw)).toBe('voici une image et du texte.');
	});

	test('retire un lien interne Joplin', () => {
		const raw = 'Voir aussi [Autre note](:/6edd32ede7a64af6b14a44db8016c2a5) pour plus de détails.';
		expect(normalizeText(raw)).toBe('voir aussi pour plus de détails.');
	});

	test('laisse un texte ordinaire inchangé (hors casse/espaces)', () => {
		expect(normalizeText('Un texte tout à fait normal.')).toBe('un texte tout à fait normal.');
	});

	test('entrée vide ou absente -> chaîne vide', () => {
		expect(normalizeText('')).toBe('');
		expect(normalizeText(null)).toBe('');
		expect(normalizeText(undefined)).toBe('');
	});

	test('replie une apostrophe typographique et un caractère de remplacement à l\'identique', () => {
		// Incident réel (voir textNormalization.ts) : deux copies d'une même note, l'une avec une
		// apostrophe typographique correcte (U+2019), l'autre avec la même apostrophe corrompue en
		// trois caractères de remplacement U+FFFD — doivent normaliser à l'identique.
		const correct = 'you’ll be able';
		const corrupted = 'you���ll be able';
		expect(normalizeText(correct)).toBe(normalizeText(corrupted));
		expect(normalizeText(correct)).toBe('youll be able');
	});

	test('empreintes identiques malgré la corruption d\'apostrophe', () => {
		const correct = 'you’ll be able';
		const corrupted = 'you���ll be able';
		const fp1 = contentFingerprint(fingerprintSource('Titre', normalizeText(correct)));
		const fp2 = contentFingerprint(fingerprintSource('Titre', normalizeText(corrupted)));
		expect(fp1).toBe(fp2);
	});

	test('retire les diverses variantes de guillemets/apostrophes', () => {
		const raw = '‘a’ “ b” ‚‛ „‟ \'c\' "d"';
		expect(normalizeText(raw)).toBe('a b c d');
	});

	test('retire une référence de resource intégrée en HTML brut', () => {
		// Seul l'id volatil (src=:/hash) est retiré, pas le reste de la balise/du lien englobant.
		const raw = 'Un article [<img width=48 height=48 src=:/a8ecdd66fca34ceba9e0d9fd641b2a69/>](https://x) intéressant.';
		expect(normalizeText(raw)).toBe('un article [<img width=48 height=48 />](https://x) intéressant.');
	});

	test('deux réimports du même article avec des ids de resource différents normalisent à l\'identique', () => {
		const import1 = 'Titre [<img src=:/11111111111111111111111111111111/>](u) suite du texte.';
		const import2 = 'Titre [<img src=:/22222222222222222222222222222222/>](u) suite du texte.';
		expect(normalizeText(import1)).toBe(normalizeText(import2));

		const fp1 = contentFingerprint(fingerprintSource('Article', normalizeText(import1)));
		const fp2 = contentFingerprint(fingerprintSource('Article', normalizeText(import2)));
		expect(fp1).toBe(fp2);
	});
});

describe('contentFingerprint', () => {
	test('même texte -> même empreinte', () => {
		expect(contentFingerprint('bonjour le monde')).toBe(contentFingerprint('bonjour le monde'));
	});

	test('texte différent -> empreinte différente', () => {
		expect(contentFingerprint('a')).not.toBe(contentFingerprint('b'));
	});

	test('empreinte : chaîne hexadécimale courte (16 caractères, 8 octets)', () => {
		const fingerprint = contentFingerprint('un texte quelconque');
		expect(fingerprint).toHaveLength(16);
		expect(fingerprint).toMatch(/^[0-9a-f]{16}$/);
	});
});

describe('fingerprintSource', () => {
	test('concatène titre normalisé et corps normalisé', () => {
		expect(fingerprintSource('Mon Titre', 'corps normalise')).toBe('mon titre corps normalise');
	});

	test('note sans corps textuel (ex. une seule image) : le titre seul distingue les notes', () => {
		// Sans le titre dans l'empreinte, deux notes à corps vide partageraient la même empreinte
		// et seraient à tort regroupées comme doublons.
		const source1 = fingerprintSource('Note A', '');
		const source2 = fingerprintSource('Note B', '');
		expect(contentFingerprint(source1)).not.toBe(contentFingerprint(source2));
	});
});
