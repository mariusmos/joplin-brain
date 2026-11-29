// Pool de tâches à concurrence bornée : exécute `worker` sur chaque élément de `items`, avec au
// plus `concurrency` exécutions en vol simultanément. Ni strictement séquentiel (une note à la
// fois, lent sur un espace de plusieurs milliers de notes — voir orchestrator.ts) ni totalement
// parallèle (risque de saturer le pont IPC avec des milliers d'appels simultanés d'un coup).
// Fonction pure/générique, testable sans dépendre de `api`.

export async function processWithConcurrency<T>(
	items: readonly T[],
	concurrency: number,
	worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
	if (items.length === 0) return;

	let nextIndex = 0;

	async function runWorker(): Promise<void> {
		for (;;) {
			const index = nextIndex;
			if (index >= items.length) return;
			// Réservation de l'index avant tout `await` : deux "workers" ne peuvent jamais se voir
			// attribuer le même élément (JavaScript est mono-thread, cette section ne peut pas être
			// interrompue par un autre worker avant le prochain point d'attente).
			nextIndex += 1;
			await worker(items[index], index);
		}
	}

	const workerCount = Math.max(1, Math.min(concurrency, items.length));
	await Promise.all(Array.from({ length: workerCount }, runWorker));
}

/**
 * Découpe `items` en lots consécutifs d'au plus `size` éléments — portage de la logique de
 * lotissement du script Python (`range(0, total, batch_size)`), utilisé par le module
 * Deduplication pour signaler la complétion de chaque lot (voir deduplication/orchestrator.ts) :
 * la cadence des lots gouverne uniquement la fréquence de ces notifications, pas la concurrence
 * du travail à l'intérieur d'un lot (voir `processWithConcurrency`, orthogonal).
 */
export function chunk<T>(items: readonly T[], size: number): T[][] {
	const chunks: T[][] = [];
	for (let i = 0; i < items.length; i += size) {
		chunks.push(items.slice(i, i + size));
	}
	return chunks;
}
