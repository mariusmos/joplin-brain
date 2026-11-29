// Carnet recovery : demande le nom d'un carnet et le déplace, avec ses notes et sous-carnets, sous
// le notebook configuré pour "Rattacher les notes sans notebook" ("! Inbox" par défaut). Passe
// uniquement par l'API Data et les dialogues : disponible aussi sur mobile.

import joplin from 'api';
import { ToastType } from 'api/types';
import { fetchFoldersWithParent, getOrCreateFolder, moveFolder } from '../joplinDataClient';
import { escapeHtml } from '../mobilePanel/mobilePanel';
import { logInfo } from '../pluginLogger';
import { findFoldersByName, moveRefusal } from './carnetRecoveryPlan';
import { folderPath, NotebookFolder } from './notebookTable';
import { getSettings } from './settings';
import { appendJournal } from './journal';

let dialogHandle: Promise<string> | undefined;

/** Le dialogue ne peut être créé qu'une fois par identifiant. */
function getDialog(): Promise<string> {
	if (!dialogHandle) dialogHandle = joplin.views.dialogs.create('organisationTools.carnetRecovery');
	return dialogHandle;
}

/** Valeur du champ `field`, ou null si l'utilisateur a annulé. */
async function askField(html: string, field: string): Promise<string | null> {
	const dialog = await getDialog();
	await joplin.views.dialogs.setHtml(dialog, `<form name="carnet">${html}</form>`);
	await joplin.views.dialogs.setButtons(dialog, [{ id: 'ok', title: 'OK' }, { id: 'cancel', title: 'Annuler' }]);
	const result = await joplin.views.dialogs.open(dialog);
	// Sur mobile, `open` renvoie null si le dialogue est fermé sans ses boutons (toucher à côté, retour).
	if (!result) await logInfo('Carnet recovery : dialogue fermé sans passer par ses boutons.');
	if (result?.id !== 'ok') return null;
	return result.formData?.carnet?.[field] ?? '';
}

function toast(message: string, type: ToastType = ToastType.Info): Promise<void> {
	return joplin.views.dialogs.showToast({ message, type, duration: 8000 }) as unknown as Promise<void>;
}

/** Plusieurs carnets portent ce nom : l'utilisateur choisit d'après leur chemin. */
async function chooseFolder(matches: NotebookFolder[], folders: NotebookFolder[]): Promise<NotebookFolder | null> {
	const byId = new Map(folders.map((folder) => [folder.id, folder]));
	const options = matches
		.map((folder) => `<option value="${escapeHtml(folder.id)}">${escapeHtml(folderPath(folder, byId))}</option>`)
		.join('');
	const id = await askField(
		`<p>Plusieurs carnets portent ce nom. Lequel déplacer ?</p><select name="id">${options}</select>`,
		'id',
	);
	return matches.find((folder) => folder.id === id) ?? null;
}

/** Demande le nom du carnet ; à appeler hors du garde-fou, pour ne pas le bloquer pendant la saisie. */
export async function askCarnetName(): Promise<string | null> {
	return askField(
		'<p>Nom du carnet à déplacer :</p><input type="text" name="name" autofocus style="width: 100%">',
		'name',
	);
}

export async function recoverCarnet(name: string): Promise<void> {
	const folders = await fetchFoldersWithParent();
	const matches = findFoldersByName(folders, name);
	if (matches.length === 0) {
		await toast(`Carnet recovery : aucun carnet nommé "${name.trim()}".`, ToastType.Error);
		return;
	}

	const folder = matches.length === 1 ? matches[0] : await chooseFolder(matches, folders);
	if (!folder) return;

	const { orphanNotesFolder } = await getSettings();
	const targetId = await getOrCreateFolder(orphanNotesFolder);
	const refusal = moveRefusal(folder, targetId, folders);
	if (refusal === 'alreadyInTarget') {
		await toast(`Carnet recovery : "${folder.title}" est déjà dans "${orphanNotesFolder}".`);
	} else if (refusal) {
		await toast(
			refusal === 'isTarget'
				? `Carnet recovery : "${folder.title}" est le carnet de destination, il ne peut pas être déplacé.`
				: `Carnet recovery : "${folder.title}" contient "${orphanNotesFolder}", il ne peut pas être déplacé dedans.`,
			ToastType.Error,
		);
	} else {
		await moveFolder(folder.id, targetId);
		await logInfo(`Carnet recovery : "${folder.title}" (${folder.id}) déplacé dans "${orphanNotesFolder}".`);
		await appendJournal('Carnet recovery', `"${folderPath(folder, new Map(folders.map((item) => [item.id, item])))}" déplacé dans "${orphanNotesFolder}"`);
		await toast(`Carnet recovery : "${folder.title}" déplacé dans "${orphanNotesFolder}".`);
	}
}
