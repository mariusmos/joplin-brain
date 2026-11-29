// Isolé de joplinDataClient.ts pour rester testable unitairement sans dépendre du module `api`
// (qui ne fait que déclarer `joplin` en ambient — `declare const joplin: Joplin` dans
// api/index.ts — sans aucune valeur réelle en dehors du processus des plugins Joplin ; un simple
// `import joplin from 'api'` y échoue donc au chargement du module sous Jest/Node, voir
// joplinDataClient.test.ts).

/**
 * Vrai si l'erreur rejetée par `joplin.data.*` correspond à un élément introuvable (classe
 * ErrorNotFound côté Joplin — voir packages/lib/services/rest/utils/errors.ts du dépôt
 * laurent22/joplin, `httpCode = 404`). Toute autre erreur doit être laissée à la charge de
 * l'appelant (voir joplinDataClient.resourceExists/noteExists), jamais interprétée comme "absent".
 *
 * Constaté en conditions réelles (voir specs/joplin_check_resources_plugin_plan.md) : sur Joplin
 * Desktop, l'appel `joplin.data.get(...)` traverse une frontière IPC Electron entre le bac à sable
 * du plugin et le processus qui héberge réellement `Api.route()` (visible dans la pile d'appel :
 * `getOneModel -> Api.route -> IpcRenderer.<anonymous>`). Cette frontière ne préserve **pas** les
 * propriétés personnalisées de l'erreur d'origine — `httpCode` est un *getter* sur la classe
 * `ApiError`, perdu à la sérialisation IPC : l'erreur reçue côté plugin est un `Error` générique
 * (`name === "Error"`, pas d'`httpCode`) dont seul `message` a survécu, avec la valeur par défaut
 * `"Not Found"` d'`ErrorNotFound` (jamais personnalisée par les appels de ce module). D'où la
 * vérification sur `.message` en repli, qui est en pratique le seul signal fiable disponible.
 */
export function isNotFoundError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	if ((error as { httpCode?: unknown }).httpCode === 404) return true;
	return (error as { message?: unknown }).message === 'Not Found';
}
