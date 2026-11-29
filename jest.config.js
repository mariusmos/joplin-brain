/** @type {import('jest').Config} */
module.exports = {
	preset: 'ts-jest',
	testEnvironment: 'node',
	// N'exécute que les tests unitaires du code source du plugin : le dossier api/ (déclarations
	// de types fournies par le framework) et dist/publish (artefacts de build) sont hors périmètre.
	roots: ['<rootDir>/src'],
};
