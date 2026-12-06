// Transfert d'un carnet vers un autre profil, de cette instance de Joplin ou de l'instance
// secondaire : exporte le carnet (avec ses sous-carnets) au format JEX, dépose le fichier dans la
// boîte d'arrivée du profil cible (voir inbox.ts, qui l'importe à l'ouverture de ce profil), puis
// ajoute "_exporté" au titre du carnet d'origine. Bureau uniquement (fichiers, commandes Joplin).

import joplin from 'api';
import * as path from 'path';
import { ToastType } from 'api/types';
import { escapeHtml } from '../mobilePanel/mobilePanel';
import { fs } from '../platform';
import { logInfo, logWarn } from '../pluginLogger';
import { appendJournal } from '../maintenance/journal';
import {
	exportedTitle,
	inboxFileName,
	INBOX_DIR_NAME,
	JoplinProfile,
	parseProfiles,
	profileDirOf,
	rootDirOf,
	secondaryRootDir,
} from './transferPlan';

let dialogHandle: Promise<string> | undefined;

function getDialog(): Promise<string> {
	if (!dialogHandle) dialogHandle = joplin.views.dialogs.create('organisationTools.transfer');
	return dialogHandle;
}

function toast(message: string, type: ToastType = ToastType.Info): Promise<void> {
	return joplin.views.dialogs.showToast({ message, type, duration: 8000 }) as unknown as Promise<void>;
}

/** Valeur du `<select name="choice">`, ou null si l'utilisateur annule. */
async function askChoice(intro: string, options: { value: string; label: string }[], okTitle: string): Promise<string | null> {
	const dialog = await getDialog();
	const items = options.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('');
	await joplin.views.dialogs.setHtml(dialog, `<form name="transfer"><p>${intro}</p><select name="choice" style="width: 100%">${items}</select></form>`);
	await joplin.views.dialogs.setButtons(dialog, [{ id: 'ok', title: okTitle }, { id: 'cancel', title: 'Annuler' }]);
	const result = await joplin.views.dialogs.open(dialog);
	if (result?.id !== 'ok') return null;
	return result.formData?.transfer?.choice ?? null;
}

function readProfiles(rootDir: string): { currentId: string; profiles: JoplinProfile[] } {
	const file = path.join(rootDir, 'profiles.json');
	return parseProfiles(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
}

/** Dossier de données de ce plugin dans un profil donné (même structure que `dataDir()`). */
async function pluginDataDirIn(profileDir: string): Promise<string> {
	const pluginId = path.basename(await joplin.plugins.dataDir());
	return path.join(profileDir, 'plugin-data', pluginId);
}

/** Commande "Transférer le carnet" : `folderId` vient du menu contextuel des carnets, sinon le
 * carnet sélectionné. */
export async function transferFolder(folderId?: string): Promise<void> {
	const id = typeof folderId === 'string' && folderId ? folderId : (await joplin.workspace.selectedFolder())?.id;
	if (!id) {
		await toast('Transfert : aucun carnet sélectionné.');
		return;
	}
	const folder = (await joplin.data.get(['folders', id], { fields: ['id', 'title'] })) as { id: string; title: string };

	const currentProfileDir = (await joplin.settings.globalValue('profileDir')) as string;
	const currentRoot = path.normalize(rootDirOf(currentProfileDir, path.sep));
	const secondaryRoot = path.normalize(secondaryRootDir(currentRoot, path.sep));

	const instance = await askChoice(
		`Transférer le carnet <b>${escapeHtml(folder.title)}</b> vers :`,
		[
			{ value: 'current', label: `Joplin actuel (${path.basename(currentRoot)})` },
			{ value: 'secondary', label: `Joplin secondaire (${path.basename(secondaryRoot)})` },
		],
		'Suivant',
	);
	if (!instance) return;
	const targetRoot = instance === 'secondary' ? secondaryRoot : currentRoot;
	if (!fs.existsSync(targetRoot)) {
		await toast(`Transfert : Joplin secondaire introuvable (${targetRoot}).`, ToastType.Error);
		return;
	}

	const { currentId, profiles } = readProfiles(targetRoot);
	// Dans cette instance, le profil ouvert est exclu : le carnet y est déjà.
	const candidates = instance === 'current'
		? profiles.filter((p) => path.normalize(profileDirOf(targetRoot, p.id, path.sep)) !== path.normalize(currentProfileDir))
		: profiles;
	if (!candidates.length) {
		await toast('Transfert : aucun autre profil dans ce Joplin.', ToastType.Error);
		return;
	}
	const profileId = await askChoice(
		'Profil cible :',
		candidates.map((p) => ({ value: p.id, label: p.id === currentId && instance === 'secondary' ? `${p.name} (ouvert)` : p.name })),
		'Transférer',
	);
	const profile = candidates.find((p) => p.id === profileId);
	if (!profile) return;

	const inboxDir = path.join(await pluginDataDirIn(profileDirOf(targetRoot, profile.id, path.sep)), INBOX_DIR_NAME);
	const fileName = inboxFileName(folder.title, new Date());
	const tmpDir = path.join(await joplin.plugins.dataDir(), 'transfer-tmp');
	const tmpFile = path.join(tmpDir, fileName);
	const target = `${instance === 'secondary' ? 'Joplin secondaire' : 'Joplin actuel'} / ${profile.name}`;
	try {
		fs.mkdirSync(tmpDir, { recursive: true });
		await joplin.commands.execute('exportFolders', [folder.id], 'jex', tmpFile);
		if (!fs.existsSync(tmpFile)) throw new Error('export JEX non créé');
		fs.mkdirSync(inboxDir, { recursive: true });
		// Copie sous un nom provisoire puis renommage : la boîte d'arrivée ne voit jamais un fichier
		// à moitié écrit.
		fs.copyFileSync(tmpFile, path.join(inboxDir, `${fileName}.part`));
		fs.renameSync(path.join(inboxDir, `${fileName}.part`), path.join(inboxDir, fileName));
	} catch (error) {
		await logWarn(`Transfert : "${folder.title}" (${folder.id}) non transféré vers ${target}`, error);
		await toast(`Transfert : échec de l'export de "${folder.title}", voir organisation-tools.log.`, ToastType.Error);
		return;
	} finally {
		try { fs.rmSync(tmpFile, { force: true }); } catch { /* fichier temporaire : sans conséquence */ }
	}

	const newTitle = exportedTitle(folder.title);
	if (newTitle !== folder.title) await joplin.data.put(['folders', folder.id], null, { title: newTitle });
	await logInfo(`Transfert : "${folder.title}" (${folder.id}) exporté vers ${target} (${path.join(inboxDir, fileName)}).`);
	await appendJournal('Transfert', `Carnet "${folder.title}" envoyé vers ${target}, renommé "${newTitle}"`);
	await toast(
		`Transfert : "${folder.title}" envoyé vers ${target}. Il sera importé à l'ouverture de ce profil (Organisation Tools doit y être installé).`,
		ToastType.Success,
	);
}
