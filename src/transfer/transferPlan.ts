// Transfert d'un carnet : logique pure (sans `api` ni `fs`), testée dans transferPlan.test.ts.
//
// Une installation de Joplin bureau range ses profils dans un dossier racine, ex.
// ~/.config/joplin-desktop : le profil "default" est le dossier racine lui-même, les autres sont
// dans `profile-<id>`, et profiles.json les liste. Une seconde instance (option
// --alt-instance-id=1) utilise le dossier voisin `joplin-desktop-alt1`.

export interface JoplinProfile {
	id: string;
	name: string;
}

/** Suffixe ajouté au carnet d'origine une fois l'export déposé. */
export const EXPORTED_SUFFIX = '_exporté';

/** Sous-dossier du dossier de données du plugin où arrivent les exports à importer. */
export const INBOX_DIR_NAME = 'transfer-inbox';

/** Dossier racine de l'instance à partir du dossier du profil ouvert. */
export function rootDirOf(profileDir: string, sep = '/'): string {
	const parts = profileDir.replace(/[\\/]+$/, '').split(/[\\/]/);
	if (/^profile-/.test(parts[parts.length - 1])) parts.pop();
	return parts.join(sep);
}

/** Dossier racine de l'autre instance : `<nom>-alt1` pour l'instance principale, `<nom>` pour une
 * instance secondaire (`<nom>-altN`). */
export function secondaryRootDir(rootDir: string, sep = '/'): string {
	const parts = rootDir.replace(/[\\/]+$/, '').split(/[\\/]/);
	const base = parts.pop() ?? '';
	const alt = /^(.*)-alt\d+$/.exec(base);
	return [...parts, alt ? alt[1] : `${base}-alt1`].join(sep);
}

/** Dossier d'un profil dans un dossier racine. */
export function profileDirOf(rootDir: string, profileId: string, sep = '/'): string {
	return profileId === 'default' ? rootDir : `${rootDir}${sep}profile-${profileId}`;
}

/** Profils lus dans le contenu de profiles.json. Sans fichier (installation à un seul profil), le
 * seul profil est "default". */
export function parseProfiles(json: string | null): { currentId: string; profiles: JoplinProfile[] } {
	if (json === null) return { currentId: 'default', profiles: [{ id: 'default', name: 'Profil par défaut' }] };
	const data = JSON.parse(json) as { currentProfileId?: string; profiles?: JoplinProfile[] };
	const profiles = (data.profiles ?? []).filter((p) => p && typeof p.id === 'string');
	return { currentId: data.currentProfileId ?? 'default', profiles };
}

/** Titre du carnet d'origine après le transfert ; inchangé s'il porte déjà le suffixe. */
export function exportedTitle(title: string): string {
	return title.endsWith(EXPORTED_SUFFIX) ? title : `${title}${EXPORTED_SUFFIX}`;
}

/** Nom du fichier déposé : horodatage (ordre d'import) puis titre sans caractères interdits. */
export function inboxFileName(title: string, date: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
	const safe = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80) || 'carnet';
	return `${stamp}-${safe}.jex`;
}
