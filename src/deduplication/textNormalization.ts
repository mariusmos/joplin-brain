// Livrable 2 (voir specs/joplin_organisation_tools_plugin_plan.md, dépôt racine) : portage direct
// de normalize_text/content_fingerprint/fingerprint_source (joplin_dedup.py, section 6 de sa
// spécification) — normalisation commune de titre+corps, puis empreinte de contenu exacte
// (aucun calcul de similarité approximative). Module pur, sans dépendance à `api`, testable sans
// espace Joplin réel.

import { sha256Hex } from './sha256';
import { JOPLIN_RESOURCE_REF_RE } from '../classification';

/**
 * Guillemets/apostrophes (droits et typographiques, toutes variantes Unicode courantes) et
 * caractère de remplacement U+FFFD (séquelle d'une corruption d'encodage, ex. apostrophe
 * typographique mal décodée lors d'un import/copie) : retirés avant calcul de l'empreinte, pour
 * qu'une même note ré-encodée différemment produise toujours le même texte normalisé. Portage
 * exact de `_NOISE_PUNCTUATION_CHARS`/`_NOISE_PUNCTUATION_RE` (joplin_dedup.py) — incident
 * constaté côté script Python : deux copies d'une même note dont l'une avait son unique
 * apostrophe typographique (U+2019) corrompue en trois U+FFFD consécutifs avaient, avant ce
 * correctif, des empreintes entièrement différentes malgré un contenu identique à 99,99 % près.
 */
const NOISE_PUNCTUATION_CODEPOINTS = [
	0x27, 0x22, 0x2018, 0x2019, 0x201a, 0x201b, 0x201c, 0x201d, 0x201e, 0x201f, 0xfffd,
];
const NOISE_PUNCTUATION_RE = new RegExp(
	`[${NOISE_PUNCTUATION_CODEPOINTS.map((code) => String.fromCodePoint(code)).join('')}]`,
	'g',
);

/**
 * Normalisation du texte d'une note (section 6.1 de joplin_dedup_specification.md) : suppression
 * des références internes Joplin (images/ressources intégrées, liens internes — même motif
 * partagé que Check Resources, `JOPLIN_RESOURCE_REF_RE`), normalisation Unicode (NFKC),
 * suppression des guillemets/apostrophes et du caractère de remplacement U+FFFD, minuscules,
 * espaces multiples réduits à un seul. Portage exact de `normalize_text` (joplin_dedup.py). C'est
 * ce texte normalisé qui est mis en cache (voir dedupCache.ts, livrable 4).
 */
export function normalizeText(text: string | null | undefined): string {
	const withoutRefs = (text ?? '').replace(JOPLIN_RESOURCE_REF_RE, ' ');
	const canonical = withoutRefs.normalize('NFKC');
	const withoutNoisePunctuation = canonical.replace(NOISE_PUNCTUATION_RE, '');
	return withoutNoisePunctuation.toLowerCase().trim().split(/\s+/).join(' ');
}

// Nombre d'octets du condensé (voir contentFingerprint) : mêmes 8 octets (16 caractères
// hexadécimaux) que côté script Python, pour un identifiant court en pratique tout en restant
// négligeable en risque de collision à l'échelle d'un espace Joplin (quelques milliers de notes).
const FINGERPRINT_DIGEST_BYTES = 8;

/**
 * Empreinte de contenu (hachage court, section 6.4) : critère exact de regroupement des doublons
 * (voir groupByFingerprint.ts, livrable 4) — à appeler uniquement avec le texte renvoyé par
 * `fingerprintSource`, jamais avec le corps seul (voir sa documentation).
 *
 * Inspiré de `content_fingerprint` (joplin_dedup.py, `hashlib.blake2b(..., digest_size=8)`) sans
 * en reproduire la valeur bit à bit : BLAKE2b encode la longueur de sortie dans son bloc de
 * paramètres, donc un digest tronqué à 8 octets ne coïncide de toute façon pas avec un digest
 * calculé nativement en 8 octets. Sans conséquence ici — le cache de ce plugin est un fichier
 * JSON local qui lui est propre (`dedupCacheStore.ts`, livrable 4), jamais comparé aux empreintes
 * du cache SQLite du script Python. Seules comptent la déterminicité (même entrée -> même sortie)
 * et la résistance aux collisions.
 *
 * **`sha256`, pas `blake2b512`** : un premier choix pour `blake2b512` (disponible dans
 * `crypto.getHashes()` de l'environnement de développement utilisé pour écrire ce module) s'est
 * révélé indisponible en conditions réelles, avec l'erreur `Failed to construct 'Hash': Digest
 * method not supported` à l'exécution dans le processus des plugins Joplin (build Node/Electron
 * différent, sans BLAKE2 compilé). Même leçon que pour `isNotFoundError`
 * (joplinDataClient.ts/joplinErrors.ts, module Check Resources) : une vérification faite dans un
 * environnement Node "générique" ne garantit pas la disponibilité réelle dans le runtime Joplin.
 * `sha256` fait partie du socle minimal garanti par toute distribution OpenSSL/BoringSSL, quel que
 * soit l'environnement — aucune vérification a priori nécessaire pour ce choix.
 */
export function contentFingerprint(normalizedText: string): string {
	return sha256Hex(normalizedText).slice(0, FINGERPRINT_DIGEST_BYTES * 2);
}

/**
 * Texte utilisé pour le calcul de l'empreinte de contenu : titre normalisé concaténé au corps
 * normalisé. Sans le titre, deux notes à contenu textuel différent mais dont le corps se réduit
 * au même texte normalisé (ex. note ne contenant qu'une image, qui se normalise en chaîne vide)
 * partageraient la même empreinte et seraient à tort regroupées comme doublons. Portage exact de
 * `fingerprint_source` (joplin_dedup.py).
 */
export function fingerprintSource(title: string, normalizedText: string): string {
	return `${normalizeText(title)} ${normalizedText}`.trim();
}
