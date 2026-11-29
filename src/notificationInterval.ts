import joplin from 'api';
import { ToastType } from 'api/types';
import { logInfo } from './pluginLogger';

// Intervalle de notification commun à tous les modules : 50 par défaut, et 50 au minimum. En
// dessous, les toasts de progression se succèdent trop vite pour être lus sur un grand profil.
// Réglages concernés : « Intervalle de notifications (notes) » (Contrôle des ressources) et
// « Taille des lots » (Déduplication, un toast par lot).

export const NOTIFICATION_INTERVAL = 50;

/** Valeur effective d'un réglage d'intervalle : jamais sous NOTIFICATION_INTERVAL. */
export function clampNotificationInterval(value: unknown): number {
	const number = typeof value === 'number' && Number.isFinite(value) ? value : NOTIFICATION_INTERVAL;
	return Math.max(NOTIFICATION_INTERVAL, number);
}

/**
 * Surveille les réglages d'intervalle (`labels` : clé → libellé affiché) : une valeur saisie sous
 * NOTIFICATION_INTERVAL est remise à NOTIFICATION_INTERVAL, avec un toast d'avertissement.
 * `minimum` dans registerSettings ne suffit pas : Joplin ne l'impose pas à l'enregistrement.
 */
export async function guardNotificationIntervals(labels: Record<string, string>): Promise<void> {
	// Valeurs enregistrées avant l'introduction de ce minimum (ex. ancien défaut 40) : corrigées
	// au démarrage, sans toast — l'utilisateur ne vient pas de les saisir.
	for (const key of Object.keys(labels)) {
		const value = await joplin.settings.value(key);
		if (typeof value !== 'number' || value < NOTIFICATION_INTERVAL) {
			await joplin.settings.setValue(key, NOTIFICATION_INTERVAL);
			await logInfo(`« ${labels[key]} » : valeur ${value} remplacée par ${NOTIFICATION_INTERVAL} (minimum).`);
		}
	}

	await joplin.settings.onChange(async (event) => {
		for (const changedKey of event.keys) {
			// Selon la version de Joplin, la clé peut arriver préfixée (`plugin-<id>.<clé>`).
			const key = Object.keys(labels).find((k) => changedKey === k || changedKey.endsWith(`.${k}`));
			if (!key) continue;

			const value = await joplin.settings.value(key);
			if (typeof value === 'number' && value >= NOTIFICATION_INTERVAL) continue;

			await joplin.settings.setValue(key, NOTIFICATION_INTERVAL);
			await joplin.views.dialogs.showToast({
				message: `« ${labels[key]} » : minimum ${NOTIFICATION_INTERVAL} — la valeur ${value} a été remplacée par `
					+ `${NOTIFICATION_INTERVAL}.`,
				type: ToastType.Error,
				duration: 8000,
			});
		}
	});
}
