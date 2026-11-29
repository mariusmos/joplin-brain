// isNotFoundError est testée ici plutôt que dans joplinDataClient.test.ts : importer
// joplinDataClient.ts chargerait aussi `import joplin from 'api'`, qui échoue au chargement du
// module sous Jest/Node (voir joplinErrors.ts). Le reste de joplinDataClient.ts (appels
// joplin.data.*, fs.existsSync) nécessite un espace Joplin réel — validation manuelle au
// livrable 6 (voir specs/joplin_check_resources_plugin_plan.md, section 7 : "il n'existe pas de
// harnais officiel robuste pour tester un plugin Joplin de bout en bout").

import { isNotFoundError } from './joplinErrors';

describe('isNotFoundError', () => {
	test('httpCode 404 -> true', () => {
		expect(isNotFoundError({ httpCode: 404 })).toBe(true);
	});

	test('autre httpCode -> false (ne doit jamais être traité comme "absent")', () => {
		expect(isNotFoundError({ httpCode: 500 })).toBe(false);
		expect(isNotFoundError({ httpCode: 400 })).toBe(false);
	});

	test('erreur sans httpCode -> false', () => {
		expect(isNotFoundError(new Error('erreur réseau générique'))).toBe(false);
	});

	test(
		'erreur générique (sans httpCode) avec message "Not Found" -> true '
		+ '(cas réel : perte de httpCode à la traversée IPC Electron entre le bac à sable du '
		+ 'plugin et Api.route, seul le message par défaut d\'ErrorNotFound survit)',
		() => {
			expect(isNotFoundError(new Error('Not Found'))).toBe(true);
		},
	);

	test('message ressemblant sans être exact -> false (pas de correspondance approximative)', () => {
		expect(isNotFoundError(new Error('not found'))).toBe(false);
		expect(isNotFoundError(new Error('Resource Not Found'))).toBe(false);
	});

	test('valeurs non-objet -> false', () => {
		expect(isNotFoundError(null)).toBe(false);
		expect(isNotFoundError(undefined)).toBe(false);
		expect(isNotFoundError('404')).toBe(false);
	});
});
