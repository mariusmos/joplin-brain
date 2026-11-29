// Portage direct des tests Python correspondants :
// - ExtractResourceIdsTests (tests/test_joplin_check_resources.py)
// - ClassifyReferencesTests (tests/test_joplin_check_resources.py)
// - JoplinClientResourceTests / classify_joplin_reference (tests/test_joplin_utils.py)
//
// Aucun serveur factice ici (contrairement aux tests Python) : `classifyReference`/
// `classifyReferences` ne dépendent que de l'interface `ReferenceChecker` (livrable 3), mockée
// directement en mémoire. Le client réel adossé à l'API Data de Joplin (livrable 4) aura ses
// propres tests d'intégration séparés.

import {
	classifyReference,
	classifyReferences,
	extractResourceIds,
	REFERENCE_NOTE_LINK,
	REFERENCE_RESOURCE_FOUND,
	REFERENCE_RESOURCE_MISSING,
	ReferenceChecker,
	ReferenceStatusCache,
	metadataOnlyChecker,
} from './classification';

// Ids de 32 caractères hexadécimaux, seule forme reconnue par JOPLIN_RESOURCE_REF_RE.
const RES_PRESENT = 'a'.repeat(32); // resource existante, fichier récupérable
const RES_MISSING = 'b'.repeat(32); // id inconnu de Joplin
const NOTE_LINKED = 'c'.repeat(32); // note existante, citée en lien interne
const RES_NOFILE = 'd'.repeat(32); // resource existante en métadonnée, fichier non récupérable

describe('extractResourceIds', () => {
	test('aucune référence -> liste vide', () => {
		expect(extractResourceIds('Un texte tout à fait normal.')).toEqual([]);
	});

	test('corps vide ou absent -> liste vide', () => {
		expect(extractResourceIds('')).toEqual([]);
		expect(extractResourceIds(null)).toEqual([]);
		expect(extractResourceIds(undefined)).toEqual([]);
	});

	test('référence dupliquée comptée une seule fois', () => {
		const body = `![a](:/${RES_PRESENT}) puis encore ![a](:/${RES_PRESENT})`;
		expect(extractResourceIds(body)).toEqual([RES_PRESENT]);
	});

	test("ordre d'apparition conservé", () => {
		const body = `![a](:/${RES_MISSING}) puis ![b](:/${RES_PRESENT})`;
		expect(extractResourceIds(body)).toEqual([RES_MISSING, RES_PRESENT]);
	});

	test('lien Markdown sans point d\'exclamation reconnu (lien vers une note)', () => {
		expect(extractResourceIds(`Voir [mon autre note](:/${NOTE_LINKED}) pour la suite.`)).toEqual([NOTE_LINKED]);
	});

	test('balise HTML brute (src=":/id") reconnue', () => {
		expect(extractResourceIds(`<img src=":/${RES_PRESENT}" alt="capture">`)).toEqual([RES_PRESENT]);
	});
});

/** Faux `ReferenceChecker` en mémoire : RES_PRESENT est une resource au fichier récupérable,
 * RES_NOFILE une resource dont le fichier est absent, NOTE_LINKED une note, RES_MISSING ne
 * correspond à rien. Compte les appels pour vérifier le partage du cache entre deux
 * classifications successives. */
function createFakeChecker(): ReferenceChecker & { callCount: number } {
	const checker = {
		callCount: 0,
		async resourceExists(id: string) {
			checker.callCount++;
			return id === RES_PRESENT || id === RES_NOFILE;
		},
		async resourceFileAvailable(id: string) {
			checker.callCount++;
			return id === RES_PRESENT;
		},
		async noteExists(id: string) {
			checker.callCount++;
			return id === NOTE_LINKED;
		},
	};
	return checker;
}

describe('classifyReference', () => {
	test('resource présente -> REFERENCE_RESOURCE_FOUND', async () => {
		const status = await classifyReference(RES_PRESENT, createFakeChecker(), new Map());
		expect(status).toBe(REFERENCE_RESOURCE_FOUND);
	});

	test('resource sans fichier récupérable -> REFERENCE_RESOURCE_MISSING', async () => {
		const status = await classifyReference(RES_NOFILE, createFakeChecker(), new Map());
		expect(status).toBe(REFERENCE_RESOURCE_MISSING);
	});

	test('id inconnu (ni resource ni note) -> REFERENCE_RESOURCE_MISSING', async () => {
		const status = await classifyReference(RES_MISSING, createFakeChecker(), new Map());
		expect(status).toBe(REFERENCE_RESOURCE_MISSING);
	});

	test('lien vers une note -> REFERENCE_NOTE_LINK (pas une resource manquante)', async () => {
		// Cœur de la correction déjà appliquée côté script Python (voir
		// joplin_check_resources_specification.md, section 4) : un id qui désigne en réalité une
		// note ne doit jamais être compté comme une pièce jointe manquante.
		const status = await classifyReference(NOTE_LINKED, createFakeChecker(), new Map());
		expect(status).toBe(REFERENCE_NOTE_LINK);
	});

	test('cache partagé : un id déjà classé ne redéclenche aucun appel', async () => {
		const checker = createFakeChecker();
		const cache: ReferenceStatusCache = new Map();
		await classifyReference(RES_PRESENT, checker, cache);
		const callsAfterFirst = checker.callCount;
		await classifyReference(RES_PRESENT, checker, cache);
		expect(checker.callCount).toBe(callsAfterFirst);
	});

	test("n'appelle noteExists que si l'id n'est pas une resource", async () => {
		let noteExistsCalled = false;
		const checker: ReferenceChecker = {
			async resourceExists() {
				return true;
			},
			async resourceFileAvailable() {
				return true;
			},
			async noteExists() {
				noteExistsCalled = true;
				return true;
			},
		};
		await classifyReference(RES_PRESENT, checker, new Map());
		expect(noteExistsCalled).toBe(false);
	});
});

describe('metadataOnlyChecker', () => {
	test('resource sans fichier récupérable -> REFERENCE_RESOURCE_FOUND', async () => {
		const status = await classifyReference(RES_NOFILE, metadataOnlyChecker(createFakeChecker()), new Map());
		expect(status).toBe(REFERENCE_RESOURCE_FOUND);
	});

	test('id inconnu et lien vers une note restent classés comme en contrôle complet', async () => {
		const checker = metadataOnlyChecker(createFakeChecker());
		expect(await classifyReference(RES_MISSING, checker, new Map())).toBe(REFERENCE_RESOURCE_MISSING);
		expect(await classifyReference(NOTE_LINKED, checker, new Map())).toBe(REFERENCE_NOTE_LINK);
	});
});

describe('classifyReferences', () => {
	test('répartit resources trouvées / manquantes / liens de notes, dans l\'ordre', async () => {
		const refs = [NOTE_LINKED, RES_PRESENT, RES_MISSING, RES_NOFILE];
		const result = await classifyReferences(refs, createFakeChecker(), new Map());
		expect(result).toEqual({
			found: [RES_PRESENT],
			missing: [RES_MISSING, RES_NOFILE],
			noteLinks: [NOTE_LINKED],
		});
	});

	test('liste vide -> trois listes vides', async () => {
		const result = await classifyReferences([], createFakeChecker(), new Map());
		expect(result).toEqual({ found: [], missing: [], noteLinks: [] });
	});

	test('cache partagé entre plusieurs appels (id réutilisé entre deux notes)', async () => {
		const checker = createFakeChecker();
		const cache: ReferenceStatusCache = new Map();
		await classifyReferences([RES_PRESENT], checker, cache);
		const callsAfterFirstNote = checker.callCount;
		await classifyReferences([RES_PRESENT], checker, cache);
		expect(checker.callCount).toBe(callsAfterFirstNote);
	});
});
