import joplin from 'api';
import { ToastType } from 'api/types';
import { logInfo } from './pluginLogger';

// Réglages à valeur imposée, affichés pour information. L'API Joplin n'a pas de champ en lecture
// seule : une valeur modifiée est remise à la valeur imposée, avec un toast. Les modules lisent de
// toute façon la valeur imposée, jamais la valeur enregistrée (voir checkResources/settings.ts).

export interface FixedSetting {
	label: string;
	value: string;
}

export async function guardFixedSettings(settings: Record<string, FixedSetting>): Promise<void> {
	// Valeurs enregistrées avant que le réglage soit imposé : corrigées au démarrage, sans toast.
	for (const [key, { label, value }] of Object.entries(settings)) {
		const stored = await joplin.settings.value(key);
		if (stored !== value) {
			await joplin.settings.setValue(key, value);
			await logInfo(`« ${label} » : valeur "${stored}" remplacée par la valeur imposée "${value}".`);
		}
	}

	await joplin.settings.onChange(async (event) => {
		for (const changedKey of event.keys) {
			// Selon la version de Joplin, la clé peut arriver préfixée (`plugin-<id>.<clé>`).
			const key = Object.keys(settings).find((k) => changedKey === k || changedKey.endsWith(`.${k}`));
			if (!key) continue;

			const { label, value } = settings[key];
			if ((await joplin.settings.value(key)) === value) continue;

			await joplin.settings.setValue(key, value);
			await joplin.views.dialogs.showToast({
				message: `« ${label} » n'est pas modifiable : la valeur "${value}" est rétablie.`,
				type: ToastType.Error,
				duration: 8000,
			});
		}
	});
}
