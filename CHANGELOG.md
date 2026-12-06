# Changelog

Numérotation `MAJEUR.MINEUR.CORRECTIF` :

- **correctif** : correction sans effet visible sur l'usage (`npm run version:patch`) ;
- **mineur** : nouvelle option ou fonction, sans rien casser (`npm run version:minor`) ;
- **majeur** : changement qui casse l'existant, par exemple des étiquettes renommées (`npm run version:major`).

La version se change uniquement dans `package.json` : le build la recopie dans `src/manifest.json`. Chaque commande ci-dessus incrémente la version puis reconstruit le `.jpl`.

## 3.6.0 — 06/12/2026

### Ajouts
- Replier le carnet : clic droit sur un carnet (toutes ses notes), ou sur les notes sélectionnées (bouton de la barre de la note, menu contextuel de la liste, Outils > Organisation, panneau mobile). Chaque note reçoit l'étiquette `ntbk: <carnet>` et remonte dans le carnet parent.
- Transfert d'un carnet (bureau) : clic droit sur un carnet, ou bouton « Transférer le carnet » dans la barre de la note. Choix du Joplin actuel ou secondaire, puis du profil cible ; le carnet est exporté en JEX dans la boîte d'arrivée de ce profil, qui l'importe à son ouverture (ou dans les 30 s s'il est ouvert). Le carnet d'origine reçoit le suffixe « _exporté ».
- Archivage : case « Activer l'archivage » (cochée par défaut) dans la section Archivage. Décochée, le bouton « Archiver » et ses entrées de menu disparaissent après redémarrage de Joplin ; « Supprimer » reste.
- Archivage : chaque note archivée reçoit l'étiquette `ntbk: <carnet d'origine>` (nom du carnet qu'elle quittait), pour garder trace de sa provenance.

## 3.5.0 — 29/11/2026

### Changements
- Contrôle des ressources : l'étiquette « resources OK » (`/auto/rsrcs ok`) n'est plus posée. Seules les notes dont une resource manque sont étiquetées (`/auto/rsrcs manquantes`) ; le déroulement est suivi dans `organisation-tools.log`. L'ancienne étiquette est supprimée au premier contrôle, et son réglage disparaît.
- Contrôle des ressources : le périmètre ne dépend plus des étiquettes, mais de la liste des notes déjà contrôlées sur l'appareil (fichier local sur ordinateur, réglage masqué sur mobile). Sur mobile, ou sur un appareil qui n'a jamais lancé la 3.3.1 ou plus, le premier contrôle porte donc sur toutes les notes.
- Déduplication : l'étiquette `/auto/dedup ok` n'est posée que si la nouvelle case « Étiqueter les notes examinées » est cochée (décochée par défaut). Les étiquettes déjà posées restent.

### Ajouts
- Bouton « Supprimer » dans la barre de la note, à côté d'« Archiver » (aussi dans Outils > Organisation et le panneau mobile) : envoie la note à la Corbeille sans confirmation, et le note dans le journal. Prévu pour la 3.4.0, mais publié après elle.

## 3.4.0 — 29/11/2026

### Changements
- Notebook par défaut des notes sans notebook (et de Carnet recovery) : « ! Inbox » au lieu de « ! Desk ». Pour garder « ! Desk », le saisir dans Options > Plugins > Organisation Tools > Maintenance générale > « Notebook des notes sans notebook ».
- Publication : README en anglais pour les utilisateurs (l'ancien devient DEVELOPMENT.md), licence GPL-3.0, dépôt public https://github.com/mariusmos/joplin-brain.

## 3.3.1 — 28/11/2026

### Corrections
- Contrôle des ressources : une note étiquetée « resources OK » (ou « resources manquantes ») sur un autre appareil est recontrôlée une fois sur l'ordinateur, qui peut ne pas avoir reçu ses resources. Avant, l'étiquette synchronisée faisait foi et la note restait « OK » malgré une resource absente. Chaque ordinateur garde la liste des notes qu'il a contrôlées (`checked-notes.json`) ; le premier contrôle après la mise à jour recontrôle donc toutes les notes classifiées.

## 3.3.0 — 28/11/2026

### Ajouts
- Archivage : bouton « Archiver » dans la barre de la note (et menu contextuel de la liste de notes, Outils > Organisation, panneau mobile) qui déplace la note dans `Archives/archive_<année>`. Chemin et date utilisée (archivage, création ou modification) réglables dans la nouvelle section « Archivage ». Le carnet racine des archives n'est jamais déplacé par Structure enforcement.

## 3.2.0 — 15/11/2026

### Ajouts
- Recherche locale : un fichier nommé d'après l'identifiant de la ressource (`<id>.<ext>`, ou `<id>` seul) est aussi retenu s'il a la taille exacte. Une ressource sans nom ni titre peut donc être retrouvée, par exemple depuis le dossier préparé par la commande `restore` du script `ressources-locales`.

## 3.1.0 — 15/11/2026

### Ajouts
- Contrôle des ressources : réglage « Recherche locale » (bureau, désactivé par défaut). Pour chaque ressource introuvable, cherche dans les dossiers configurés un fichier de même nom et de même taille, et le remet en place sous le même identifiant : la note la retrouve sans modification. Un fichier de même nom mais d'une autre taille est seulement signalé dans « Ressources introuvables ».
- Recontrôle forcé (étiquette `/auto/force control ressources`) : la recherche locale est toujours faite pour les notes qui portent l'étiquette (sur ordinateur), et leur résultat est ajouté dans une nouvelle note « Forced check ». L'étiquette est retirée après la recherche, et conservée si la note n'a pas pu être contrôlée.

## 3.0.0 — 14/11/2026

### Changements qui cassent l'existant
- Notebook du profil : il s'appelle « Organisation - <compte de synchro> » (l'email pour Joplin Cloud et Joplin Server) sur tous les appareils quand la synchro utilise un compte, sinon « Organisation - <nom du profil> » comme avant. Sur un appareil synchronisé, les notes de rapport sont désormais écrites dans ce nouveau notebook : déplacer à la main les notes utiles de l'ancien (dont « Structure »), puis le supprimer.
- Contrôle des ressources : la note « Ressources introuvables », un tableau Date, Appareil, Resource name, Ressource ID, Source note name, remplace la note « Ressources manquantes ». L'ancienne n'est plus mise à jour et peut être supprimée.

### Ajouts
- Structure enforcement : range dans le carnet « Inbox » les carnets racine absents de la note « Structure ». Disponible depuis le menu, et dans Maintenance générale par un réglage désactivé par défaut.
- Supprimer les carnets vides : envoie à la Corbeille les carnets sans note dont les sous-carnets sont vides, sauf les carnets du plugin et ceux de la note « Structure ». Disponible depuis le menu, et dans Maintenance générale par un réglage désactivé par défaut.
  - Garde-fou synchro : ne se lance pas pendant une synchronisation, ni après une synchronisation en erreur. La commande manuelle lance d'abord une synchronisation si aucune n'a eu lieu depuis le démarrage. L'opération s'arrête si une synchronisation démarre en cours de route.
- Note « Journal organisation » dans le notebook du profil : une ligne par opération qui modifie les carnets ou les notes (Structure enforcement, carnets vides, notes sans notebook, Carnet recovery), avec la date et l'appareil.
- Contrôle des ressources : réglage « Recontrôler toutes les notes au prochain contrôle », qui se décoche tout seul après ce contrôle.

### Corrections
- Contrôle des ressources : un fichier de ressource remplacé par une réponse d'erreur du serveur de synchro (`{"error":"Not found…"}`), ou dont la taille ne correspond pas, est désormais compté comme manquant. Avant, la note recevait « resources OK ». Pour corriger les notes déjà étiquetées, cocher « Recontrôler toutes les notes au prochain contrôle ».
- Changelog 2.0.0 : noms des étiquettes imposées corrigés (`/auto/rsrcs ok`, `/auto/rsrcs manquantes`).

## 2.1.0 — 08/11/2026

### Ajouts
- Liste des plugins : plugins intégrés à Joplin (Backup, Freehand Drawing) avec leurs paramètres, et colonnes « Origine » et « Activé ».

## 2.0.0 — 08/11/2026

### Changements qui cassent l'existant
- Contrôle des ressources : étiquettes « resources OK » et « resource manquante » imposées (`/auto/rsrcs ok`, `/auto/rsrcs manquantes`). Les notes marquées avec d'anciennes étiquettes seront contrôlées une nouvelle fois.
- Intervalle de notifications et taille des lots : minimum 50, valeur inférieure remplacée par 50.

### Ajouts
- Compatibilité Android : panneau « Organisation » à la place du menu, journal de Joplin à la place du fichier de log. Rotation des logs, inventaire des plugins et Gestion de profile restent réservés au bureau.
- Contrôle des ressources : réglage « Type de contrôle » (complet, ou métadonnées seulement).
- Déduplication : étiquette `/auto/dedup ok` sur chaque note examinée.
- Maintenance générale :
  - « Gestion de profile » : historique du statut de synchronisation par appareil et par catégorie ;
  - « Liste des carnets » : tableau numéroté des carnets, avec chemin et nombre de notes ;
  - « Rattacher les notes sans notebook », vers « ! Desk » par défaut ;
  - « Liste des plugins » : note par profil et par ordinateur, avec le contexte d'exécution.
- Carnet recovery : déplace un carnet, choisi par son nom, sous « ! Desk ».
- Version du plugin écrite dans le log au démarrage.

### Corrections
- Contrôle des ressources et Déduplication : toast de fin au lieu d'une boîte bloquante.
- Notes de rapport : plus de doublons. Les passages automatiques attendent la première synchronisation, les copies en conflit sont ignorées, et les doublons existants de « Gestion de profile » sont fusionnés.
- Carnet recovery sur Android : plus d'erreur si le dialogue est fermé sans ses boutons.

## 1.0.0

Version initiale : Contrôle des ressources, Déduplication, Maintenance générale (rotation des logs, synchronisation).
