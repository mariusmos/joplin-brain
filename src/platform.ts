import joplin from 'api';

// Plateforme d'exécution du plugin, et accès différé aux modules Node.
//
// Sur mobile, un plugin tourne dans une iframe de WebView, sans Node : seul `require('path')`
// répond, tout autre module lève une exception (pluginRunnerBackgroundPage.ts côté Joplin). Un
// `import * as fs from 'fs'` en tête de fichier, exécuté au chargement, empêcherait donc le plugin
// de démarrer. Les modules ci-dessous ne sont chargés qu'au premier accès, qui n'a lieu que sur
// bureau : tout appel doit être protégé par `isDesktop()`.

let cachedIsDesktop: Promise<boolean> | undefined;

export function isDesktop(): Promise<boolean> {
	if (!cachedIsDesktop) {
		cachedIsDesktop = joplin.versionInfo().then((info) => info.platform === 'desktop');
	}
	return cachedIsDesktop;
}

function lazyModule<T extends object>(load: () => T): T {
	return new Proxy({} as T, {
		get: (_target, property) => (load() as Record<string | symbol, unknown>)[property],
	});
}

export const fs = lazyModule<typeof import('fs')>(() => require('fs'));
export const os = lazyModule<typeof import('os')>(() => require('os'));
export const url = lazyModule<typeof import('url')>(() => require('url'));
