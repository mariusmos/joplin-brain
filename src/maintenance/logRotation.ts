// Rotation d'un fichier de log du dossier de profil Joplin — logique pure et testable, séparée de
// l'accès fichier/API Joplin (voir profileLogMaintenance.ts), même découpage que dedupCache.ts/
// dedupCacheStore.ts (module Deduplication). Générique par rapport au fichier concerné : utilisée
// aussi bien pour `log.txt` (Joplin lui-même) que pour `organisation-tools.log` (ce plugin, voir
// ../pluginLogger.ts) — les deux partagent le même dossier d'archives, d'où le `prefix` distinctif
// dans `buildArchiveFileName`/`selectArchivesToDelete`, pour ne jamais confondre ni purger les
// archives de l'un en comptant celles de l'autre.

/** Le log dépasse-t-il la taille limite configurée ? */
export function exceedsMaxSize(currentSizeBytes: number, maxSizeBytes: number): boolean {
	return currentSizeBytes > maxSizeBytes;
}

/**
 * Nom de fichier d'archive horodaté à la seconde, ex. "log-20260927-153045.zip" ou
 * "organisation-tools-20260927-153045.zip" selon `prefix`. Le format de l'horodatage
 * (année-mois-jour puis heure-minute-seconde, sans séparateurs) fait qu'un tri lexicographique des
 * noms de fichiers correspond exactement à un tri chronologique — utilisé par
 * `selectArchivesToDelete` pour repérer les plus anciennes archives sans avoir à relire leurs
 * dates de modification sur le disque.
 */
export function buildArchiveFileName(date: Date, prefix: string): string {
	const pad = (value: number): string => String(value).padStart(2, '0');
	const datePart = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
	const timePart = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
	return `${prefix}-${datePart}-${timePart}.zip`;
}

/**
 * Parmi les noms d'archive existants (déjà filtrés par l'appelant sur le `prefix` du fichier
 * concerné — voir l'en-tête de ce fichier, plusieurs fichiers source partagent le même dossier
 * d'archives), retourne ceux à supprimer pour ne garder que les `maxArchiveCount` plus récents
 * (triés grâce au format de `buildArchiveFileName` ci-dessus). Pure : ne touche pas au disque, à
 * l'appelant de supprimer effectivement les fichiers retournés (voir profileLogMaintenance.ts).
 */
export function selectArchivesToDelete(archiveFileNames: string[], maxArchiveCount: number): string[] {
	if (archiveFileNames.length <= maxArchiveCount) return [];
	const sorted = [...archiveFileNames].sort();
	const excessCount = sorted.length - maxArchiveCount;
	return sorted.slice(0, excessCount);
}
