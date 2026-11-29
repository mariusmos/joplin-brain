// Portage des scénarios de périmètre de RunCheckResourcesTests
// (tests/test_joplin_check_resources.py) : notes sans statut connu, notes déjà classifiées sans
// tagTrigger (jamais recontrôlées), notes déjà classifiées avec tagTrigger (recontrôle forcé).
//
// Teste directement scope.ts (computeScope), pas orchestrator.ts : ce dernier importe
// joplinDataClient.ts, qui échoue au chargement sous Jest (voir joplinErrors.test.ts). Le reste
// de runCheckResources (fetchNoteSummaries, fetchNoteBody, classifyReferences, étiquetage)
// nécessite un espace Joplin réel — validation manuelle au livrable 6.

import { computeScope, NoteRef } from './scope';

const note = (id: string, title = id): NoteRef => ({ id, title });

// Même espace que le scénario Python : 5 notes sans statut connu, 2 déjà classifiées sans
// tagTrigger, 2 déjà classifiées avec tagTrigger (recontrôle forcé).
const ALL_NOTES: NoteRef[] = [
	note('note-sans-ref'),
	note('note-lien'),
	note('note-image-ok'),
	note('note-image-cassee'),
	note('note-mixte'),
	note('note-deja-ok'),
	note('note-deja-missing'),
	note('note-recheck-ok-vers-missing'),
	note('note-recheck-missing-vers-ok'),
];

const OK_TAGGED = new Set(['note-deja-ok', 'note-recheck-ok-vers-missing']);
const MISSING_TAGGED = new Set(['note-deja-missing', 'note-recheck-missing-vers-ok']);
const TRIGGER_TAGGED = new Set(['note-recheck-ok-vers-missing', 'note-recheck-missing-vers-ok']);

describe('computeScope', () => {
	test('les notes sans statut connu sont toutes candidates', () => {
		const { candidates } = computeScope(ALL_NOTES, OK_TAGGED, MISSING_TAGGED, TRIGGER_TAGGED);
		const candidateIds = new Set(candidates.map((n) => n.id));
		expect(candidateIds).toEqual(
			new Set([
				'note-sans-ref',
				'note-lien',
				'note-image-ok',
				'note-image-cassee',
				'note-mixte',
				'note-recheck-ok-vers-missing',
				'note-recheck-missing-vers-ok',
			]),
		);
	});

	test('les notes déjà classifiées sans tagTrigger sont exclues du périmètre', () => {
		const { candidates } = computeScope(ALL_NOTES, OK_TAGGED, MISSING_TAGGED, TRIGGER_TAGGED);
		const candidateIds = new Set(candidates.map((n) => n.id));
		expect(candidateIds.has('note-deja-ok')).toBe(false);
		expect(candidateIds.has('note-deja-missing')).toBe(false);
	});

	test('les notes déjà classifiées avec tagTrigger restent candidates (recontrôle forcé)', () => {
		const { candidates } = computeScope(ALL_NOTES, OK_TAGGED, MISSING_TAGGED, TRIGGER_TAGGED);
		const candidateIds = new Set(candidates.map((n) => n.id));
		expect(candidateIds.has('note-recheck-ok-vers-missing')).toBe(true);
		expect(candidateIds.has('note-recheck-missing-vers-ok')).toBe(true);
	});

	test('compteurs forcedRecheck / alreadyClassifiedSkipped corrects', () => {
		const { candidates, forcedRecheck, alreadyClassifiedSkipped } = computeScope(
			ALL_NOTES,
			OK_TAGGED,
			MISSING_TAGGED,
			TRIGGER_TAGGED,
		);
		expect(candidates).toHaveLength(7);
		expect(forcedRecheck).toBe(2);
		expect(alreadyClassifiedSkipped).toBe(2);
	});

	test('aucune étiquette posée nulle part -> toutes les notes sont candidates', () => {
		const { candidates, forcedRecheck, alreadyClassifiedSkipped } = computeScope(
			ALL_NOTES,
			new Set(),
			new Set(),
			new Set(),
		);
		expect(candidates).toHaveLength(ALL_NOTES.length);
		expect(forcedRecheck).toBe(0);
		expect(alreadyClassifiedSkipped).toBe(0);
	});

	test("une note déjà classifiée mais supprimée depuis (absente de allNotes) n'est pas comptée", () => {
		// alreadyClassifiedIds peut référencer un id qui n'est plus une note vivante (les ensembles
		// tagOk/tagMissing viennent d'une requête séparée de allNotes) : ne doit pas fausser
		// alreadyClassifiedSkipped.
		const notes = ALL_NOTES.filter((n) => n.id !== 'note-deja-ok');
		const { alreadyClassifiedSkipped } = computeScope(notes, OK_TAGGED, MISSING_TAGGED, TRIGGER_TAGGED);
		expect(alreadyClassifiedSkipped).toBe(1); // seule note-deja-missing reste vivante et exclue
	});

	test('recontrôler toutes les notes : les notes déjà classifiées sont candidates aussi', () => {
		const { candidates, forcedRecheck, alreadyClassifiedSkipped } = computeScope(
			ALL_NOTES,
			OK_TAGGED,
			MISSING_TAGGED,
			TRIGGER_TAGGED,
			true,
		);
		expect(candidates).toHaveLength(ALL_NOTES.length);
		expect(forcedRecheck).toBe(4);
		expect(alreadyClassifiedSkipped).toBe(0);
	});
});

describe('computeScope : notes contrôlées sur cet appareil', () => {
	test("une note étiquetée sur un autre appareil est recontrôlée une fois", () => {
		// note-deja-ok porte "/auto/rsrcs ok" (posée ailleurs) mais n'a jamais été contrôlée ici.
		const checkedHere = new Set(['note-deja-missing']);
		const { candidates, forcedRecheck, alreadyClassifiedSkipped, classifiedElsewhere } = computeScope(
			ALL_NOTES, OK_TAGGED, MISSING_TAGGED, TRIGGER_TAGGED, false, checkedHere,
		);
		const ids = new Set(candidates.map((n) => n.id));
		expect(ids.has('note-deja-ok')).toBe(true);
		expect(ids.has('note-deja-missing')).toBe(false);
		expect(forcedRecheck).toBe(2);
		expect(classifiedElsewhere).toBe(1);
		expect(alreadyClassifiedSkipped).toBe(1);
	});

	test('toutes les notes classifiées déjà contrôlées ici : même périmètre que sans le fichier', () => {
		const checkedHere = new Set([...OK_TAGGED, ...MISSING_TAGGED]);
		const withFile = computeScope(ALL_NOTES, OK_TAGGED, MISSING_TAGGED, TRIGGER_TAGGED, false, checkedHere);
		const without = computeScope(ALL_NOTES, OK_TAGGED, MISSING_TAGGED, TRIGGER_TAGGED);
		expect(withFile.candidates).toEqual(without.candidates);
		expect(withFile.classifiedElsewhere).toBe(0);
		expect(without.classifiedElsewhere).toBe(0);
	});
});
