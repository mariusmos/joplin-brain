# Organisation Tools — notes de développement

Plugin Joplin regroupant plusieurs outils d'organisation des notes, sous
un sous-menu unique **Outils > Organisation** :

- **Check Resources** — contrôle des resources (pièces jointes)
  référencées par les notes, détection de celles manquantes ou non
  récupérables. Portage de
  [`joplin_check_resources.py`](../joplin_check_resources.py) (dépôt
  racine `joplin-utils`). **Terminé et validé** sur un espace réel
  (~8000 notes) — voir
  [`specs/joplin_check_resources_plugin_plan.md`](../specs/joplin_check_resources_plugin_plan.md).
- **Deduplication** — détection et fusion des notes en double. Portage
  de [`joplin_dedup.py`](../joplin_dedup.py) (modes `caching` +
  `deduplication` ; le mode `thematisation` reste hors périmètre).
  **Fonctionnellement complet, en attente de validation manuelle sur un
  espace réel** — voir
  [`specs/joplin_organisation_tools_plugin_plan.md`](../specs/joplin_organisation_tools_plugin_plan.md)
  pour le plan de portage complet (décisions, livrables, inconnues à
  lever).
- **Maintenance générale** — opérations d'entretien technique du profil
  Joplin (par opposition aux notes elles-mêmes) : rotation des fichiers
  de log de profil (`log.txt`, `organisation-tools.log`,
  `log-clipper.txt`) et déclenchement d'une synchronisation.
  Déclenchement manuel ou automatique au démarrage de Joplin (réglage
  `runOnStartup`, désactivé par défaut). **En attente de validation
  manuelle** — la clé
  `joplin.settings.globalValue('profileDir')` utilisée pour localiser
  `log.txt` n'a pas été vérifiée contre une instance Joplin réelle (voir
  `maintenance/profileLogMaintenance.ts`). Le nettoyage du backlog de
  synchro dans `database.sqlite` (voir plus bas) est un script séparé,
  pas une opération de ce module — un plugin ne peut pas le faire sans
  risque.

Anciennement `joplin-plugin-check-resources` (id
`com.mariusmos.joplin-check-resources`) : renommé lors de l'ajout du
second module. L'id du plugin ayant changé, les réglages d'une
installation précédente ne sont pas repris automatiquement (à
reconfigurer une fois dans Options > Plugins > Organisation Tools après
mise à jour) ; les étiquettes déjà posées dans Joplin ne sont pas
affectées.

## Garde-fou commun aux trois opérations

Chaque commande (manuelle ou déclenchement automatique de Check
Resources) passe par `runGuardedOperation` (`index.ts`) : un toast
"Opération *nom* démarre." au lancement, un toast "Opération *nom*
terminée." à la fin, et un blocage de toute exécution simultanée de la
même opération (toast "déjà en cours", rien ne démarre une seconde
fois) — y compris entre un lancement manuel et un déclenchement
automatique de Check Resources, qui partagent la même clé de garde.

**Limite connue de l'API Joplin** : l'entrée de menu elle-même ne peut
pas être grisée pendant l'exécution. La seule façon documentée
d'activer/désactiver une commande est `Command.enabledCondition`, une
expression "when-clause" évaluée contre un jeu fixe d'une quarantaine de
variables d'état de l'application (sélection de note, écran courant,
statut de synchronisation… voir
`packages/lib/services/commands/stateToWhenClauseContext.ts` côté
source Joplin, vérifié directement) — aucune variable personnalisée
exposée par un plugin ne peut y être injectée, et il n'existe aucune API
`setEnabled`/`update` sur une commande ou une entrée de menu déjà
enregistrée. Le garde-fou ci-dessus en est l'équivalent fonctionnel
(aucune double exécution possible, avec message explicite) sans le
rendu visuel "grisé".

## Suivre l'exécution : fichier de log partagé

[`src/pluginLogger.ts`](./src/pluginLogger.ts) (`logInfo`/`logWarn`/
`logError`) écrit dans **`<profileDir>/organisation-tools.log`** — à
côté de `log.txt`, pas dans le dossier de données du plugin (choix
revu : `dataDir()` dans une première version) — consultable pendant ou
après une exécution avec un simple éditeur de texte. Pour le trouver :
Aide > Ouvrir le dossier de profil. Contient les messages de résumé
(début/fin de chaque phase, chaque lot, chaque groupe de doublons ou
quasi-doublons) et toutes les erreurs — jamais une ligne par note
individuelle (voir `checkResources/orchestrator.ts`, où ces lignes-là
restent volontairement en `console.info` seul).

**Même rotation que `log.txt`** : ce fichier n'a plus de plafond de
taille propre (l'ancienne troncature immédiate à 5 Mo, sans archivage, a
été retirée) — il est désormais pris en charge par le module Maintenance
générale exactement comme `log.txt`, avec les mêmes réglages
(`logMaxSizeMb`/`logMaxArchiveCount`/`logArchiveDir`), voir plus bas.
Sans exécution occasionnelle de Maintenance générale, ce fichier
grossit sans limite — exactement le même compromis déjà accepté pour
`log.txt`, volontairement étendu ici plutôt que traité différemment.

**Pourquoi ce fichier existe** : vérifié directement dans le code source
de Joplin (`PluginRunner.ts`/`BasePluginRunner.ts`, branche `dev` du
dépôt laurent22/joplin) — le script d'un plugin s'exécute dans une
`BrowserWindow` Electron **cachée** (`show: false`), dont les DevTools
ne s'ouvrent automatiquement que si le plugin est chargé en mode
développeur (`--plugins-dev`), jamais pour un plugin installé
normalement via un `.jpl`. Concrètement, avant l'ajout de ce fichier,
tous les appels `console.info`/`console.error` des orchestrateurs
étaient strictement invisibles pour un utilisateur normal : ni dans les
DevTools de la fenêtre principale de Joplin (Aide > Basculer les outils
de développement — inspecte une fenêtre différente), ni dans `log.txt`
(aucune interception de `console` vers le Logger de Joplin, vérifié
dans `BasePluginRunner.ts`/`sandboxProxy.js`). Les appels `console.*`
sont conservés en complément (jamais retirés) : sans coût, et toujours
utiles en mode développeur.

## Structure du code

```
src/
  index.ts                  # enregistre les commandes et le sous-menu Outils > Organisation
  manifest.json              # id com.mariusmos.joplin-organisation-tools
  joplinDataClient.ts         # client API Data, partagé entre les modules
  classification.ts           # extraction/classification des références internes, partagé
  concurrency.ts               # pool de tâches à concurrence bornée, partagé
  joplinErrors.ts               # détection "introuvable" (voir Check Resources ci-dessous), partagé
  pluginLogger.ts                # fichier de log partagé (voir "Suivre l'exécution" plus haut)
  checkResources/
    settings.ts, orchestrator.ts, scope.ts (+ tests)
  deduplication/
    textNormalization.ts, dedupCache.ts, dedupCacheStore.ts,
    groupByFingerprint.ts, groupNearDuplicates.ts, selectInitiale.ts,
    orchestrator.ts (+ tests)
  maintenance/
    settings.ts, logRotation.ts, profileLogMaintenance.ts,
    triggerSynchronization.ts, orchestrator.ts (+ tests)
```

## Module Check Resources

Contrôle les notes jamais contrôlées sur cet appareil (plus celles
qui portent l'étiquette de recontrôle forcé), pose ou retire
l'étiquette `tagMissing` (`/auto/rsrcs manquantes`), et affiche un
résumé. Depuis 3.5.0, aucune étiquette ne marque une note correcte :
l'ancienne étiquette `/auto/rsrcs ok` est supprimée au premier contrôle,
et le déroulement est suivi dans le fichier de log partagé (résumé et
erreurs, jamais une ligne par note).

**Bug trouvé et corrigé pendant la validation** (voir le plan Check
Resources, section 6, point 2) : `isNotFoundError`
(`src/joplinErrors.ts`) ne détectait jamais une resource/note manquante
en conditions réelles sur Desktop, faisant planter tout le contrôle dès
la première note posant problème. Cause : `joplin.data.get` traverse une
frontière IPC Electron qui ne préserve pas la propriété `httpCode` des
erreurs Joplin (un *getter*, perdu à la sérialisation) — seul
`error.message` ("Not Found") survit. La boucle de contrôle est aussi
devenue résiliente (`checkResources/orchestrator.ts`) : une note dont le
traitement échoue de façon imprévue est comptée à part (`counters.errors`)
et journalisée, sans jamais interrompre le contrôle des autres notes.

**Fichier présent mais faux** : quand le serveur de synchro n'a plus le
fichier d'une resource, Joplin peut enregistrer sa réponse d'erreur
(`{"error":"Not found: root:/.resource/<id>:"}`, 72 octets) à la place
du fichier, et marquer le téléchargement comme réussi. Constaté sur 361
resources d'un profil réel, dont les notes avaient reçu « resources OK ».
Le contrôle complet, sur bureau, ne se contente donc plus de l'existence
du fichier : il le juge manquant si sa taille diffère de celle des
métadonnées (sauf fichier encore chiffré), ou si un petit fichier
(moins de 1 Ko) commence par `{"error"`. Voir
`checkResources/fileValidity.ts`. Sur mobile, cette vérification n'est
pas faite.

**Recontrôler toutes les notes** (réglage `recheckAll`) : le prochain
contrôle porte aussi sur les notes déjà étiquetées, puis le réglage se
décoche tout seul. À utiliser après une correction du contrôle comme
celle ci-dessus.

**Périmètre : notes contrôlées sur cet appareil** : les étiquettes
sont synchronisées, les fichiers des resources pas toujours. Chaque
appareil garde donc la liste des notes qu'il a lui-même contrôlées
(`checked-notes.json` dans le dossier de données du plugin sur bureau,
réglage masqué `checkedNotesMobile` sur mobile, jamais synchronisés) :
seules les notes absentes de cette liste sont contrôlées. Code :
`checkResources/checkedNotesStore.ts`, périmètre dans
`checkResources/scope.ts`.

**Recherche locale** (réglages `localSearch` et `localSearchDirs`,
bureau uniquement, désactivée par défaut) : à la fin d'un contrôle, pour
chaque resource introuvable connue de Joplin, cherche dans les dossiers
configurés un fichier de même nom (nom de fichier d'origine, titre de
la resource, ou son identifiant : `<id>.<ext>` ou `<id>`) et de même
taille. Par défaut : Documents, Downloads,
Pictures, Desktop et SynologyDrive du profil utilisateur ; node_modules,
.git et AppData sont ignorés.
- Fichier exact trouvé : il remplace le fichier de la resource, qui
  garde son identifiant (`PUT /resources/:id` avec le fichier). Les notes
  la retrouvent sans modification, la prochaine synchronisation renvoie
  le fichier au serveur, et une note dont toutes les resources sont
  réparées perd l'étiquette « resources manquantes ». Chaque réparation est notée dans
  le journal.
- Fichier de même nom mais d'une autre taille : jamais utilisé, signalé
  dans la colonne « Resource name » de « Ressources introuvables ».
- Seules les notes du contrôle en cours sont concernées : pour les notes
  déjà étiquetées « resource manquante », cocher aussi « Recontrôler
  toutes les notes au prochain contrôle ».

Code : `checkResources/localSearch.ts`, logique de correspondance dans
`checkResources/localSearchMatch.ts`. Sur le profil où le problème a été
constaté, 47 des 361 resources remplacées par une erreur du serveur
avaient une copie de même nom et de même taille dans ces dossiers.

**Recontrôle forcé** (étiquette `tagTrigger`, par défaut
`/auto/force control ressources`) : posée sur une note, elle la fait
recontrôler au prochain contrôle, même si elle est déjà classifiée. Sur
ordinateur, la recherche locale est toujours faite pour ses resources
introuvables, même si le réglage « Recherche locale » est décoché.
L'étiquette est retirée après la recherche ; elle est conservée si la
note n'a pas pu être contrôlée (erreur), pour qu'elle soit recontrôlée.
Le résultat est ajouté en tête de la note **« Forced check »** (notebook
"Organisation - <nom>") : `Date | Appareil | Note | Résultat | Détail`,
le résultat étant `OK`, `OK après recherche locale`, `Ressources
manquantes : n` ou `Erreur`, et le détail donnant, pour chaque resource
introuvable, le fichier qui l'a réparée ou les fichiers de même nom
mais d'une autre taille. Code : `checkResources/forcedCheckReport.ts`,
logique pure dans `checkResources/forcedCheckTable.ts`.

**Note « Ressources introuvables »** (notebook "Organisation - <nom>") :
un tableau `Date | Appareil | Resource name | Ressource ID | Source note
name`, une ligne par resource introuvable et par note qui la
référence, avec un lien vers la note. Les lignes de chaque contrôle
s'ajoutent en tête, 2 000 lignes au plus. Elle remplace l'ancienne note
« Ressources manquantes », qui n'est plus mise à jour et peut être
supprimée.

Composants :
- Réglages (Options > Plugins > Organisation Tools) :
  `tagTrigger`/`tagMissing` (mêmes valeurs par défaut que
  `joplin_check_resources.ini`) ; `progressToastCount` (nombre
  approximatif de notifications de progression sur toute l'exécution, 40
  par défaut) ; `autoRunMode` (désactivé par défaut / au démarrage de
  Joplin / à intervalle régulier) et `autoRunIntervalHours` (minimum 4h,
  utilisé seulement en mode intervalle) — voir
  `checkResources/settings.ts`. Un changement de démarrage automatique ne
  prend effet qu'au prochain démarrage de Joplin.
- [`src/classification.ts`](./src/classification.ts) — extraction des
  références, classification resource trouvée / manquante / lien de note
  (portage de `extract_resource_ids`/`classify_references`/
  `classify_joplin_reference`) ; les références d'une même note sont
  classées en parallèle.
- [`src/checkResources/scope.ts`](./src/checkResources/scope.ts) —
  calcul du périmètre (`computeScope`, portage de la sélection de
  `run_check_resources`).
- [`src/joplinDataClient.ts`](./src/joplinDataClient.ts) — client API
  Data (resources/notes/tags), portage de `JoplinClient`, adossé à
  `joplin.data.*`.
- [`src/concurrency.ts`](./src/concurrency.ts) — pool de tâches à
  concurrence bornée (`processWithConcurrency`), générique.
- [`src/checkResources/orchestrator.ts`](./src/checkResources/orchestrator.ts)
  — `runCheckResources`, assemble les modules ci-dessus en une exécution
  complète : notes traitées par lots de 8 en parallèle
  (`NOTE_PROCESSING_CONCURRENCY`), toasts de progression réguliers
  pendant l'exécution (fréquence pilotée par le réglage
  `progressToastCount`).
- [`src/index.ts`](./src/index.ts) — `runAndReportCheckResources`
  (commande manuelle ou déclenchement automatique, restitution adaptée :
  boîte de dialogue bloquante pour la commande manuelle, toast discret
  pour un lancement automatique) et `setupCheckResourcesAutoRun` (au
  démarrage / à intervalle régulier, selon le réglage `autoRunMode`).

Manifeste (`src/manifest.json`) : `"platforms": ["desktop"]` déclaré
explicitement — `resourceFileAvailable` (`joplinDataClient.ts`) dépend de
l'accès filesystem local (`fs.existsSync`), indisponible sur Joplin
Mobile.

## Module Deduplication

La commande "Deduplication" (sous-menu Outils > Organisation) enchaîne
automatiquement trois phases en un seul déclenchement — là où le script
Python exige deux commandes manuelles séparées (`caching` puis
`deduplication`) :
1. **Caching** : normalise et met en cache le texte des notes nouvelles
   ou modifiées (notes traitées en parallèle, comme Check Resources).
2. **Fusion** : regroupe les notes par empreinte de contenu exacte,
   choisit la note initiale de chaque groupe (resources complètes en
   priorité, sinon la plus récemment modifiée), recopie les étiquettes
   des doublons sur l'initiale, déplace les doublons en Corbeille.
   Traité **séquentiellement** groupe par groupe (pas de parallélisation
   ici) : les étiquettes à recopier sont arbitraires, donc impossibles à
   pré-résoudre avant la boucle comme `tagOk`/`tagMissing` côté Check
   Resources — paralléliser risquerait de créer deux fois la même
   étiquette si deux groupes la découvraient simultanément absente.
3. **Détection des quasi-doublons** (`groupNearDuplicates.ts`) : parmi
   les notes non concernées par la fusion exacte ci-dessus, celles de
   même titre normalisé dont le texte est très similaire (indice de
   Jaccard sur segments de 8 caractères, seuil réglable — voir plus bas)
   sans être identique sont étiquetées `dedup-quasi-doublon`. **Jamais
   fusionnées ni déplacées en Corbeille automatiquement** — une revue
   manuelle reste nécessaire, une similarité même très élevée n'étant
   jamais une certitude d'identité contrairement à une empreinte exacte.
   Ajouté après un cas réel rencontré : trois reclippages du même
   article web, différant chacun d'une seule lettre diacritique (accent
   perdu à l'import), jamais détectés par l'empreinte exacte — vérifié
   empiriquement que cette technique de "shingling" les détecte
   correctement (similarité mesurée : 99,9 %) tout en restant à moins de
   2 % pour des notes sans rapport, sur un échantillon réel de ~6000
   notes (marge confortable de part et d'autre du seuil par défaut, 99 %).
4. **Caching à nouveau** : purge les entrées de cache dont l'id vient
   d'être déplacé en Corbeille, capture toute modification faite sur les
   initiales pendant la fusion.

Un toast de progression signale la complétion de chaque lot (`chunk`,
`concurrency.ts`), pendant le caching comme pendant la fusion. **Aucun
mode simulation (dry-run)** et **volontairement pas de démarrage
automatique** (contrairement à Check Resources) : ce module déplace des
notes en Corbeille, une action plus impactante qui mérite un
déclenchement manuel — décisions actées dans le plan, section 6. Les
étiquettes internes (`dedup-note initiale`, `dedup-quasi-doublon`, etc.)
restent des constantes, comme côté script Python, mais des réglages ont
été ajoutés (Options > Plugins > Organisation Tools > Deduplication) :
`batchSize` (taille des lots, défaut 50) et `showBatchToasts` (affichage
des notifications, activé par défaut) — un lot fixe de 50 produit
environ 166 notifications sur un premier passage de ~8000 notes, d'où
ces deux réglages ajoutés après le premier essai réel ; et
`nearDuplicateThresholdPercent` (seuil de similarité des quasi-doublons,
défaut 99 %, minimum 50 %).

Le cache de texte normalisé (équivalent du `joplin_dedup_cache.sqlite`
du script Python, sans les colonnes liées au mode `thematisation` ni au
rapport CSV, tous deux hors périmètre) est stocké en JSON local dans
`joplin.plugins.dataDir()` plutôt qu'en SQLite — décision actée dans le
plan, section 4. Contrairement au script Python, l'empreinte de contenu
utilise `sha256` (tronqué à 8 octets) plutôt que `blake2b(digest_size=8)`
— écart assumé, sans conséquence puisque ce cache est propre au plugin
(voir `textNormalization.ts`). Un premier choix, `blake2b512`, s'est
révélé indisponible dans le runtime Node/Electron réel de Joplin malgré
sa présence dans l'environnement de développement (`Failed to construct
'Hash': Digest method not supported`) — corrigé après le livrable 7.

## Module Maintenance générale

La commande "Maintenance générale" (sous-menu Outils > Organisation)
enchaîne deux opérations — d'autres viendront s'y ajouter par la suite
(`maintenance/orchestrator.ts`, une fonction par opération) :
1. **Rotation des logs de profil** (`profileLogMaintenance.ts`) : vérifie
   la taille de **trois fichiers** — `log.txt` (Joplin lui-même),
   `organisation-tools.log` (ce plugin, voir `../pluginLogger.ts`) et
   `log-clipper.txt` (service Web Clipper de Joplin, présent seulement
   s'il a déjà été activé au moins une fois — sinon traité comme les
   autres fichiers absents, voir plus bas) — même logique, mêmes
   réglages, appliquée séparément à chacun
   (`maintenance/orchestrator.ts` appelle la même fonction trois fois).
   Pour chaque fichier qui dépasse la limite configurée : une copie
   horodatée est compressée (zip) dans
   `<profileDir>/profileLogArchives/` (les trois fichiers partagent ce
   même dossier d'archives, leurs archives distinguées par un préfixe —
   `log-...`, `organisation-tools-...`, `log-clipper-...` — pour ne
   jamais compter les archives de l'un en purgeant celles d'un autre),
   puis le fichier original est vidé en place (`fs.truncateSync`, jamais
   renommé ni supprimé) — technique "copy-then-truncate" (même principe
   que l'option `copytruncate` de logrotate côté Unix), nécessaire car
   Joplin garde `log.txt`/`log-clipper.txt` ouverts en écriture pendant
   toute son exécution (et ce plugin rouvre `organisation-tools.log` à
   chaque ligne de log) ; renommer ou supprimer l'un ou l'autre
   risquerait un verrou de fichier (Windows) ou une perte silencieuse
   des lignes écrites après coup. Les archives les plus anciennes
   au-delà du nombre configuré sont ensuite supprimées, par fichier.
   Un fichier absent (Web Clipper jamais activé, le cas le plus probable
   pour `log-clipper.txt`) est traité comme "rien à faire", pas comme
   une erreur — même comportement pour les trois fichiers, aucune
   vérification d'existence séparée nécessaire dans l'orchestrateur.
2. **Déclenchement d'une synchronisation** (`triggerSynchronization.ts`)
   : appelle la commande interne native `synchronize` (portage direct,
   argument `syncStarted: false`) — ne fait qu'initier la synchro, sans
   attendre sa fin. Entièrement via l'API plugin, sans toucher au
   disque : aucun risque de concurrence avec la connexion SQLite de
   Joplin, contrairement à `database.sqlite` lui-même (voir plus bas).
   Activable/désactivable (`triggerSyncOnRun`, activé par défaut).

Réglages (Options > Plugins > Organisation Tools > Maintenance
générale), partagés entre les trois fichiers (`log.txt`,
`organisation-tools.log`, `log-clipper.txt`) :
`logMaxSizeMb` (taille limite en Mo, défaut 5), `logMaxArchiveCount`
(nombre d'archives à conserver **par fichier**, défaut 5),
`logArchiveDir` (dossier des archives, sélecteur de dossier natif —
laissé vide par défaut, ce qui retombe sur
`<profileDir>/profileLogArchives` ; un dossier différent est créé
automatiquement s'il n'existe pas encore), `triggerSyncOnRun` (déclenche
une synchronisation à chaque passage, activé par défaut) et
`runOnStartup` (lance Maintenance générale automatiquement à chaque
démarrage de Joplin, **désactivé par défaut**) — voir
`maintenance/settings.ts`. **Aucun mode simulation**, comme
Deduplication.

**Démarrage automatique** (`runOnStartup`) : même mécanisme que Check
Resources (`setupMaintenanceAutoRun`, `index.ts`) — fire-and-forget au
démarrage du plugin (ne bloque pas l'enregistrement des commandes/menu),
via le même garde-fou anti-double-exécution que la commande manuelle
(un lancement manuel pendant un passage automatique est refusé, pas
exécuté en double), restitution non bloquante (toast + fichier de log,
jamais de boîte de dialogue qui apparaîtrait à chaque ouverture de
Joplin). Contrairement à Check Resources, pas de mode "à intervalle
régulier" — seulement au démarrage, comme demandé. `triggerSyncOnRun`
s'applique aussi au passage automatique si activé (décision actée :
c'est précisément le but de ce réglage, garder le suivi des suppressions
de la cible de synchro active proche de zéro en continu) — à désactiver
soi-même si une synchronisation réseau à chaque démarrage de Joplin
n'est pas souhaitée.

### Archivage

Bouton « Archiver » dans la barre de la note (à gauche de la date), aussi
dans le menu contextuel de la liste de notes (plusieurs notes à la fois),
dans Outils > Organisation et dans le panneau mobile. Déplace la note, ou
les notes sélectionnées, dans le carnet d'archive, créé avec ses parents
s'il n'existe pas. Chaque note déplacée reçoit l'étiquette
`ntbk: <carnet d'origine>` (titre du carnet direct, pas le chemin) ; une
note déjà dans le carnet d'archive n'est pas réétiquetée.

Réglages (section « Archivage ») :
- `archiveEnabled`, « Activer l'archivage » (coché par défaut) : décoché,
  le bouton et les entrées de menu d'Archiver ne sont pas créés au
  démarrage (effet après redémarrage de Joplin), et la commande affiche
  seulement un message. Supprimer n'est pas concerné.
- `archiveFolderFormat`, « Carnet d'archive » : chemin depuis la racine,
  carnets séparés par `/`, par défaut `Archives/archive_{YYYY}`. Variables
  `{YYYY}`, `{YY}`, `{MM}`, `{DD}` (ou `<YYYY>`…). Les carnets existants
  sont retrouvés sans tenir compte de la casse.
- `archiveDateSource`, « Date utilisée pour le chemin » : date
  d'archivage (défaut), de création ou de dernière modification de la note.

Le premier carnet du chemin (ex. `Archives`) n'est jamais déplacé par
Structure enforcement, même s'il n'est pas listé dans la note Structure.
Chaque archivage est noté dans le « Journal organisation ». Code :
`archive/archive.ts`, logique pure dans `archive/archivePlan.ts`.

### Supprimer

Bouton « Supprimer » dans la barre de la note, à côté d'« Archiver », aussi dans Outils >
Organisation et dans le panneau mobile. Envoie la note, ou les notes sélectionnées, à la Corbeille,
sans boîte de confirmation ; chaque suppression est notée dans le « Journal organisation ». Pas
d'entrée dans le menu contextuel de la liste de notes, qui a déjà « Supprimer » de Joplin. Code :
`archive/trash.ts`.

### Replier le carnet

Commande « Replier le carnet » (`fold.notes`). Elle reçoit soit l'id d'un
carnet (menu contextuel des carnets : toutes ses notes directes, pas
celles des sous-carnets), soit des ids de notes (menu contextuel de la
liste de notes), soit rien (bouton de la barre de la note, Outils >
Organisation, panneau mobile : notes sélectionnées). Chaque note reçoit
l'étiquette `ntbk: <carnet>` (même forme que l'archivage) puis est
déplacée dans le carnet parent de son carnet. Une note dont le carnet est
à la racine reste en place. Le carnet replié n'est pas supprimé. API Data
seulement, donc aussi sur mobile. Code : `fold/fold.ts`, logique pure dans
`fold/foldPlan.ts`.

### Transfert d'un carnet

Bureau uniquement. Commande « Transférer le carnet » : menu contextuel des
carnets (reçoit l'id du carnet), bouton de la barre de la note et Outils >
Organisation (carnet sélectionné). Code : `transfer/transfer.ts` (envoi),
`transfer/inbox.ts` (réception), logique pure dans `transfer/transferPlan.ts`.

1. Deux dialogues : Joplin actuel ou secondaire, puis le profil cible.
   Les instances sont des dossiers voisins : `joplin-desktop` et
   `joplin-desktop-alt1` (option `--alt-instance-id=1`). Les profils sont
   lus dans `profiles.json` ; le profil `default` est le dossier racine,
   les autres `profile-<id>`. Dans le Joplin actuel, le profil ouvert
   n'est pas proposé.
2. Export JEX par la commande Joplin `exportFolders` (sous-carnets
   compris) dans `<dataDir>/transfer-tmp`, puis copie dans
   `<profil cible>/plugin-data/<id du plugin>/transfer-inbox`, sous un nom
   `.part` renommé ensuite en `.jex`.
3. Le carnet d'origine est renommé avec le suffixe `_exporté`.

Un plugin ne peut ni ouvrir un autre profil, ni importer dans un profil
fermé : l'import est fait par Organisation Tools dans le profil cible. Au
démarrage (après 10 s) puis toutes les 30 s, `inbox.ts` importe chaque
`.jex` de sa boîte par la commande `importFrom` (format `jex`), puis le
range dans `done/` ou `failed/`. `importFrom` ne lève pas d'erreur en cas
d'échec (elle affiche sa propre boîte) : la réussite se vérifie par
l'apparition d'au moins un nouveau carnet.

### Structure enforcement

Commande "Structure enforcement" (sous-menu Outils > Organisation, ou
panneau Organisation sur mobile), aussi lancée par Maintenance générale
si le réglage `structureEnforcement` est activé (désactivé par défaut).
Code : `maintenance/structureEnforcement.ts`, logique pure dans
`maintenance/structurePlan.ts`.

La note "Structure" du notebook "Organisation - <profil>" décrit les
carnets autorisés à la racine :

```
Notebook: ! Inbox
Notebook: Projets
Inbox: ! Inbox
```

- Chaque carnet racine absent des lignes `Notebook:` est déplacé, avec
  son contenu, dans le carnet `Inbox:` (créé s'il n'existe pas).
  L'Inbox et le notebook "Organisation - <profil>" ne sont jamais
  déplacés. Un carnet racine qui contient l'Inbox n'est pas déplacé non
  plus, puisqu'un carnet ne peut pas aller dans l'un de ses
  sous-carnets.
- Les noms sont comparés sans tenir compte de la casse ni des espaces
  autour. Les puces `-`, `*` et `+` sont acceptées, les titres `#` et
  les lignes vides sont ignorés, et les autres lignes sont signalées
  dans le log.
- Rien n'est fait, avec un toast, s'il n'y a pas de note Structure, pas
  de ligne `Notebook:`, ou un nombre de lignes `Inbox:` autre que un.
- Un carnet listé mais absent de la racine est signalé dans le toast.
- Chaque passage qui déplace au moins un carnet ajoute une ligne au
  journal (voir "Journal organisation" plus bas).

### Supprimer les carnets vides

Commande "Supprimer les carnets vides" (sous-menu Outils > Organisation,
ou panneau Organisation sur mobile), aussi lancée par Maintenance
générale si le réglage `emptyFolders` est activé (désactivé par défaut).
Code : `maintenance/emptyFolders.ts`, logique pure dans
`maintenance/emptyFoldersPlan.ts`.

- Est vide un carnet sans aucune note, copies en conflit comprises, dont
  tous les sous-carnets sont eux-mêmes vides. Un carnet qui ne contient
  que des sous-carnets vides part donc avec eux.
- Les carnets vont à la Corbeille de Joplin, d'où ils peuvent être
  restaurés.
- Jamais supprimés : le notebook "Organisation - <nom>", le notebook des
  notes sans notebook ("! Inbox" par défaut) et, si la note Structure
  existe, son Inbox et les carnets racine qu'elle liste. Leurs carnets
  parents sont donc gardés aussi.
- Chaque passage qui supprime au moins un carnet ajoute une ligne au
  journal, avec les chemins des carnets supprimés.
- **Garde-fou synchro** (`maintenance/syncGuard.ts`) : pendant une
  synchro, Joplin reçoit souvent un carnet avant ses notes, qui paraît
  alors vide quelques secondes. Si une synchro est configurée :

  | Situation | Commande manuelle | Maintenance générale |
  |---|---|---|
  | Synchro en cours | attend sa fin (2 min au plus), sinon refus | attend sa fin (2 min au plus), sinon étape sautée |
  | Aucune synchro terminée depuis le démarrage | lance une synchro, attend sa fin (5 min au plus), puis supprime | étape sautée |
  | Dernière synchro terminée avec erreurs | refus | étape sautée |

  Pendant la suppression, l'opération s'arrête si une synchro démarre,
  et chaque carnet est revérifié juste avant de partir : s'il a reçu une
  note, il est gardé, avec ses carnets parents. L'état de la synchro est
  suivi par `onSyncStart` / `onSyncComplete` (`syncWait.ts`), qui ne
  voient que la synchro de cet appareil : un autre appareil qui envoie
  des notes au même moment n'est pas détectable, d'où la Corbeille et le
  journal.

### Journal organisation

Note "Journal organisation" du notebook "Organisation - <nom>", commune
à toutes les fonctions qui modifient les carnets ou les notes :
Structure enforcement, Supprimer les carnets vides, Notes sans notebook
et Carnet recovery. Chaque opération qui change quelque chose y ajoute
une ligne : date, appareil, fonction et détail. Tous les appareils
synchronisés écrivent dans la même note. Code :
`maintenance/journal.ts`.

### Nom du notebook "Organisation - <nom>"

Commun à toutes les notes de rapport (`getCurrentProfileName`,
`joplinDataClient.ts`), sur bureau comme sur mobile :
1. si la synchro utilise un compte (Joplin Cloud, Joplin Server,
   Nextcloud, WebDAV), le compte de synchro, c'est-à-dire l'email pour
   Joplin Cloud et Joplin Server ;
2. sinon, sur bureau, le nom du profil lu dans `profiles.json` ;
3. sinon "Joplin".

Ainsi, tous les appareils synchronisés sur le même compte partagent le
même notebook.

### Pourquoi le nettoyage de `database.sqlite` n'est PAS une opération de ce module

Joplin enregistre une ligne `deleted_items` par cible de synchro
**connue** (pas seulement celle utilisée) à chaque suppression — sur un
espace réel, constaté empiriquement : 645 357 lignes, dont 8/9 des
groupes identiques et vieux de plusieurs mois, correspondant à des
cibles de synchro abandonnées (Filesystem, OneDrive, Nextcloud, WebDAV,
Dropbox, Amazon S3, Joplin Cloud, Joplin Server SAML), jamais purgées
puisque jamais resynchronisées. Un nettoyage de ce backlog (suppression
ciblée + `VACUUM`) réduirait la taille de `database.sqlite`, mais
**ne peut pas** se faire depuis un plugin : un plugin ne s'exécute que
pendant que Joplin tourne, donc pendant que Joplin maintient sa propre
connexion d'écriture ouverte sur ce même fichier
(`journal_mode=delete`, pas WAL) — y écrire en concurrence, *a fortiori*
lancer un `VACUUM` (réécriture complète du fichier), risquerait de
corrompre l'intégralité des notes. Contrairement à `log.txt` (fichier
secondaire, dégradation possible sans casse si une opération échoue —
voir le bug `fs.truncateSync` plus bas), il n'y a pas d'équivalent sûr
pour `database.sqlite`.

**Solution retenue** : un script autonome séparé,
[`joplin_db_maintenance.py`](../joplin_db_maintenance.py) (dépôt
racine `joplin-utils`, aucune dépendance externe), à lancer manuellement
**Joplin complètement fermé** — détecte les cibles de synchro
abandonnées (comptage largement supérieur à la cible active),
sauvegarde `database.sqlite` avant toute modification, purge les lignes
correspondantes puis `VACUUM`. Mode rapport seul par défaut (aucune
modification sans `--execute`), confirmation interactive obligatoire
sauf `--yes`. Voir l'en-tête du script pour le détail des garde-fous.

**Bug réel rencontré en conditions réelles (Windows)** : `fs.truncateSync`
seul échoue avec `UNKNOWN: unknown error, ftruncate` — Joplin garde une
poignée ouverte sur `log.txt` qui autorise notre propre ouverture en
lecture/écriture mais refuse apparemment l'opération `SetEndOfFile`
sous-jacente. Corrigé par `truncateLogFile`
(`maintenance/profileLogMaintenance.ts`) : repli sur
`fs.writeFileSync(path, '', { flag: 'w' })` (chemin Windows différent —
`TRUNCATE_EXISTING` en un seul appel `CreateFile`) ; si les deux méthodes
échouent, l'opération n'est plus fatale (`ProfileLogMaintenanceResult.
truncated: false`, message clair dans le résumé) au lieu de faire
planter tout le module — l'archive, elle, est créée avant cette étape et
n'est donc jamais perdue même si la purge échoue.

**Inconnue non vérifiée empiriquement** : la clé
`joplin.settings.globalValue('profileDir')` (chemin du dossier de
profil) n'est pas documentée dans le typage `JoplinSettings.globalValue`
de ce dépôt — d'usage courant dans l'écosystème des plugins Joplin pour
ce besoin, mais jamais confirmée ici contre une instance réelle
(contrairement à `moveNoteToTrash`, module Deduplication) — à faire
avant une validation complète de ce module.

## Tests et construction

Modules purs testés unitairement (`npm test`, 108 tests) :
`src/classification.ts`, `src/concurrency.ts`, `src/joplinErrors.ts`,
`src/checkResources/scope.ts`, dans `src/deduplication/` :
`textNormalization.ts`, `dedupCache.ts`, `groupByFingerprint.ts`,
`groupNearDuplicates.ts`, `selectInitiale.ts`, et
`src/maintenance/logRotation.ts`.
`src/joplinDataClient.ts`, `src/pluginLogger.ts`,
`src/deduplication/dedupCacheStore.ts`,
`src/maintenance/profileLogMaintenance.ts` et les orchestrateurs des
trois modules dépendent de `api` (Joplin réel) et sont validés
manuellement.

Pour la construction (`npm run dist`) et le chargement dans Joplin, voir
[GENERATOR_DOC.md](./GENERATOR_DOC.md).
