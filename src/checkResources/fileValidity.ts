// Validité du fichier local d'une resource : logique pure (sans `api`), testable isolément.
//
// Un fichier présent n'est pas forcément la resource : quand le serveur de synchro n'a plus le
// fichier, Joplin peut enregistrer sa réponse d'erreur à la place, par exemple
// `{"error":"Not found: root:/.resource/<id>:"}` (72 octets au lieu d'une image de 180 Ko), et
// marquer le téléchargement comme réussi. Constaté sur 361 resources d'un profil réel.

/** Taille en dessous de laquelle le début du fichier est lu pour y chercher une réponse d'erreur.
 * Une réponse d'erreur du serveur fait moins de 200 octets ; un fichier plus gros n'est jamais lu. */
export const SMALL_FILE_BYTES = 1024;

const ERROR_RESPONSE_PREFIX = '{"error"';

export interface ResourceFileFacts {
	/** Taille du fichier sur le disque. */
	actualSize: number;
	/** Taille enregistrée dans les métadonnées de la resource ; 0 ou moins si inconnue. */
	expectedSize: number;
	/** Fichier encore chiffré (chiffrement de bout en bout) : sa taille diffère légitimement. */
	encrypted: boolean;
	/** Début du fichier, lu seulement s'il fait moins de SMALL_FILE_BYTES. */
	head?: string;
}

/** Raison pour laquelle le fichier n'est pas la resource attendue, ou null s'il est valide. */
export function fileInvalidReason(facts: ResourceFileFacts): string | null {
	if (facts.head?.trimStart().startsWith(ERROR_RESPONSE_PREFIX)) return 'réponse d\'erreur du serveur à la place du fichier';
	if (!facts.encrypted && facts.expectedSize > 0 && facts.actualSize !== facts.expectedSize) {
		return `taille ${facts.actualSize} octets au lieu de ${facts.expectedSize}`;
	}
	return null;
}
