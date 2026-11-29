import { nextGuardStep } from './syncGuardStep';

describe('nextGuardStep', () => {
	test('synchro en cours : attendre, commande manuelle ou non', () => {
		expect(nextGuardStep({ state: 'running', withErrors: false }, true).action).toBe('waitIdle');
		expect(nextGuardStep({ state: 'running', withErrors: true }, false).action).toBe('waitIdle');
	});

	test('aucune synchro terminée : synchro d\'abord en manuel, refus sinon', () => {
		expect(nextGuardStep({ state: 'unknown', withErrors: false }, true).action).toBe('syncFirst');
		expect(nextGuardStep({ state: 'unknown', withErrors: false }, false).action).toBe('refuse');
	});

	test('dernière synchro terminée : avec erreurs, refus ; sans erreur, on continue', () => {
		expect(nextGuardStep({ state: 'completed', withErrors: true }, true).action).toBe('refuse');
		expect(nextGuardStep({ state: 'completed', withErrors: false }, false).action).toBe('proceed');
	});
});
