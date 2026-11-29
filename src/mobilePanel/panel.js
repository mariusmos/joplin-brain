// Script du panneau mobile : délégation d'événement, car le contenu HTML peut être injecté après
// le chargement de ce script.
document.addEventListener('click', (event) => {
	const button = event.target.closest('button[data-command]');
	if (button) webviewApi.postMessage({ command: button.dataset.command });
});
