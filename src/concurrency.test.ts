import { chunk, processWithConcurrency } from './concurrency';

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('processWithConcurrency', () => {
	test('traite chaque élément exactement une fois', async () => {
		const items = Array.from({ length: 20 }, (_, i) => i);
		const processed: number[] = [];
		await processWithConcurrency(items, 4, async (item) => {
			processed.push(item);
		});
		expect(processed.sort((a, b) => a - b)).toEqual(items);
	});

	test('respecte la limite de concurrence (jamais plus de N en vol simultanément)', async () => {
		const items = Array.from({ length: 30 }, (_, i) => i);
		let inFlight = 0;
		let maxObserved = 0;

		await processWithConcurrency(items, 5, async () => {
			inFlight += 1;
			maxObserved = Math.max(maxObserved, inFlight);
			await delay(5);
			inFlight -= 1;
		});

		expect(maxObserved).toBeLessThanOrEqual(5);
		// Avec 30 éléments et une concurrence de 5, on doit effectivement atteindre 5 en vol au
		// moins une fois (sinon le test ne prouverait rien).
		expect(maxObserved).toBe(5);
	});

	test('concurrence supérieure au nombre d\'éléments : ne crée pas plus de workers que nécessaire', async () => {
		const items = [1, 2, 3];
		let inFlight = 0;
		let maxObserved = 0;

		await processWithConcurrency(items, 10, async () => {
			inFlight += 1;
			maxObserved = Math.max(maxObserved, inFlight);
			await delay(5);
			inFlight -= 1;
		});

		expect(maxObserved).toBe(3);
	});

	test('liste vide : ne fait rien, ne plante pas', async () => {
		const worker = jest.fn();
		await processWithConcurrency([], 5, worker);
		expect(worker).not.toHaveBeenCalled();
	});

	test('concurrence de 1 : équivalent à un traitement séquentiel', async () => {
		const items = [1, 2, 3, 4];
		const order: number[] = [];
		await processWithConcurrency(items, 1, async (item) => {
			order.push(item);
			await delay(1);
		});
		expect(order).toEqual(items);
	});

	test('une erreur dans un worker fait échouer processWithConcurrency (pas avalée en silence)', async () => {
		await expect(
			processWithConcurrency([1, 2, 3], 2, async (item) => {
				if (item === 2) throw new Error('échec du worker');
			}),
		).rejects.toThrow('échec du worker');
	});
});

describe('chunk', () => {
	test('découpe en lots de la taille demandée', () => {
		expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
	});

	test('taille de lot égale à la longueur -> un seul lot', () => {
		expect(chunk([1, 2, 3], 3)).toEqual([[1, 2, 3]]);
	});

	test('taille de lot supérieure à la longueur -> un seul lot incomplet', () => {
		expect(chunk([1, 2], 10)).toEqual([[1, 2]]);
	});

	test('liste vide -> aucun lot', () => {
		expect(chunk([], 5)).toEqual([]);
	});

	test('ne modifie pas le tableau d\'origine', () => {
		const items = [1, 2, 3];
		chunk(items, 2);
		expect(items).toEqual([1, 2, 3]);
	});
});
