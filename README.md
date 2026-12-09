# Appli ASVG

Appli web installable (Android / iPhone) pour gérer les créneaux d'entraînement, les matchs et les reports des équipes de l'ASVG (championnat FSGT 34 et compétitions FFVB : comité de l'Hérault et Ligue Occitanie).

**En ligne :** https://aucunlien34.github.io/asvg-creneaux/

## Fonctionnement

- **Données des matchs FFVB** : la même Action retrouve chaque jour les poules où joue le club (n° FFVB 0340040) sur ffvbbeach.org (entités PTLR34, LILR et ACJEUNES pour les coupes/challenges de France jeunes, organisés en tours triangulaires), lit leurs calendriers CSV et l'annuaire PDF des clubs pour les adresses des salles (`data/salles-ffvb.json`, localisées via OpenStreetMap). Les plateaux (poussin·e·s) sont regroupés en un événement par équipe. Une rencontre régionale occupe toute la salle, une rencontre départementale 1 terrain. Les reports FFVB se gèrent hors de l'appli.
- **Données des matchs** : une GitHub Action (`.github/workflows/sync.yml`) interroge volley34.fr 4 fois par jour (`scripts/sync.mjs`). Elle publie `data/saison-AAAA.json`, la liste des salles (`data/gymnases.json`), l'historique des reports détectés (`data/changements.json`) et les agendas `ics/*.ics`.
- **Résultats et classements** : la même Action lit les pages Classements / Résultats de volley34.fr (championnat et coupe) et, pour la FFVB, les scores du CSV et le classement de chaque poule (ou de la triangulaire de chaque tour de coupe) → `data/resultats-AAAA.json`, affichés dans l'onglet Résultats.
- **Onglets** : Salle (occupation des créneaux, réservé aux administrateurs), Calendrier, Résultats, Reports, Ressources (documents officiels, agendas et PDF), Réglages. À l'ouverture, une fenêtre signale les changements du calendrier (date, heure, lieu, annulation, fermeture de salle) depuis la visite précédente, pour l'équipe choisie dans Réglages › Mon profil (ou tout le club).
- **Vacances scolaires** (zone C, académie de Montpellier) : récupérées par la même Action sur data.education.gouv.fr (`data/vacances.json`) et signalées en jaune sur les créneaux proposés pour un report.
- **Reports** : un administrateur propose directement (y compris une date hors créneau). Un capitaine choisit ses créneaux puis envoie une demande de validation (lien WhatsApp/SMS/mail) ; l'administrateur ouvre le lien, valide et publie ; le capitaine envoie alors le message à l'adversaire depuis l'onglet Reports.
- **Réglages du club** (`data/config.json`) : créneaux, fermetures, libellés d'équipes, suivi des reports. Ils sont modifiés dans l'appli par les administrateurs puis « Publiés ».
- **Données personnelles** : l'annuaire des responsables (PDF fédé) est importé sur chaque téléphone et n'est jamais publié.

## Installer l'appli

- **Android (Chrome)** : ouvrir le lien › menu ⋮ › « Installer l'application ».
- **iPhone (Safari)** : ouvrir le lien › Partager › « Sur l'écran d'accueil ». Importer ensuite l'annuaire **depuis l'appli installée** (iOS sépare ses données de celles de Safari).

## Agendas (abonnement, mis à jour automatiquement)

Équipes FSGT : l'appli propose l'**abonnement officiel volley34** (`https://www.volley34.fr/icalendar.aspx?equipe=<code>`, section Calendrier du site) plutôt qu'un calendrier en double. Nos fichiers `ics/<code>.ics` restent générés à chaque synchro, en secours si l'abonnement volley34 ne fonctionne plus (ils contiennent aussi les reports saisis dans l'appli). Équipes FFVB et « tout le club » : nos fichiers ci-dessous.


| Équipe | Lien |
|---|---|
| Club Dorothée | `webcal://aucunlien34.github.io/asvg-creneaux/ics/ASVGX2.ics` |
| NEW TEAM ON THE BLOCK | `webcal://aucunlien34.github.io/asvg-creneaux/ics/ASVGX6.ics` |
| Vachatak | `webcal://aucunlien34.github.io/asvg-creneaux/ics/ASVGX5.ics` |
| WASHS | `webcal://aucunlien34.github.io/asvg-creneaux/ics/ASVGX1.ics` |
| R2 Féminine (FFVB) | `webcal://aucunlien34.github.io/asvg-creneaux/ics/FFVB-RF.ics` |
| Juniors Cadettes (FFVB) | `webcal://aucunlien34.github.io/asvg-creneaux/ics/FFVB-CF.ics` |
| Minimes féminines (FFVB) | `webcal://aucunlien34.github.io/asvg-creneaux/ics/FFVB-MF.ics` |
| Coupe/Challenge de France M18 F (FFVB) | `webcal://aucunlien34.github.io/asvg-creneaux/ics/FFVB-CDF-M18FEMININ.ics` |
| Poussin·e·s 1 / 2 (FFVB) | `…/ics/FFVB-PF-1.ics`, `…/ics/FFVB-PF-2.ics` |
| Tout le club | `webcal://aucunlien34.github.io/asvg-creneaux/ics/ASVG.ics` |

## Devenir administrateur

1. GitHub › Settings › Developer settings › Personal access tokens › **Fine-grained tokens** › Generate new token.
2. Repository access : *Only select repositories* › `asvg-creneaux`. Permissions (bouton *Add permissions*) : **Contents : Read and write** et **Actions : Read and write**. Avec cette dernière, le bouton ⟳ du bandeau lance la mise à jour FFVB + volley34 et recharge l'appli quand elle est terminée.
3. Dans l'appli : Réglages › Accès administrateur › coller la clé › « Enregistrer et tester ».

Pour un autre administrateur, il faut l'ajouter comme collaborateur du dépôt, ou lui créer une clé.

## Nouvelle saison

Rien à faire : à partir d'août, la synchro bascule sur la nouvelle saison. Les saisons passées restent consultables (Réglages › Saison). Pensez à mettre à jour les libellés d'équipes et à réimporter l'annuaire.

## Développement

```
npm run sync    # interroge volley34.fr et régénère data/ et ics/
npm run serve   # http://localhost:8080
```

JavaScript natif, sans étape de build. `js/core.js` est partagé entre l'appli et le script de synchro.

## Charte graphique

Couleurs du club : rouge vif `#E00411` (majoritaire), bleu cyan `#009FE3`, bleu clair `#38B6FF`, cyan `#5CE1E6`, noir et gris. Polices : Knockout et Sprite Graffiti (charte du club) sont payantes ; l'appli et les visuels utilisent leurs équivalents libres (licence OFL, dossier `fonts/`) : **Anton** (titres), **Sedgwick Ave Display** (sous-titres « graffiti »), **Oswald** (texte). Affichage clair par défaut, sombre au choix (Réglages › Mon profil).

## Visuels réseaux sociaux

`scripts/visuels.mjs` fabrique, au format Instagram portrait 1080×1350 et à la charte du club :
- les **résultats** de la semaine écoulée (lundi → dimanche) : une série FSGT, une série FFVB, 4 matchs au plus par image (5 → 3 + 2) ;
- les **annonces** de la semaine en cours : un récapitulatif (4 matchs par image) et une **affiche par match** (plateaux d'un même jour regroupés, matchs annulés exclus).

- 4 variantes par image : fond clair ou sombre × rouge ou bleu. **Thème de saison** automatique (octobre rose, Halloween, Noël, nouvel an, fin de saison), ou imposé par un administrateur (`config.visuels.theme`, onglet Visuels) : le choix passe avant la date.
- Rendu : page HTML capturée par Chrome sans interface (`--headless=new --screenshot`) ; `CHROME_PATH` force le chemin. Pas d'emoji dans les images (pas de police emoji sur le runner).
- L'Action relance le script après chaque synchro ; tout est régénéré quand l'empreinte change (scores, matchs, thème, noms affichés). Les images sont publiées sur la **branche `visuels`**, écrasée à chaque fois (le dépôt ne grossit pas) ; l'index est `data/visuels.json`. L'appli les lit sur raw.githubusercontent.com.
- Onglet **Com** (administrateurs, ex-Visuels) : Annonces / Résultats, choix du fond, de la couleur et du thème, **Partager** (Instagram, WhatsApp…) ou **Télécharger**.
- Onglet Com : **message WhatsApp du club** à copier-coller (matchs FFVB et FSGT de la semaine ou de la suivante, triés par date, jour écrit une seule fois, matchs annulés exclus).
- Les autres utilisateurs voient, une fois par semaine, le récapitulatif des matchs et les résultats en écran d'accueil.
- **Logos des adversaires** (`logos/<clé>.png|jpg`) : clubs FSGT téléchargés depuis volley34 par la synchro (clé `v34-<code club>`) ; clubs FFVB ajoutés par un administrateur dans Réglages › Logos des adversaires (image réduite à 400 px, enregistrée directement dans le dépôt). Clé FFVB : mots distinctifs du nom, sans « volley », « ball », numéro d'équipe… (« ENTENTE CASTRIES VOLLEY BALL 2 » → `castries`).
- `node scripts/visuels.mjs --demo [theme]` produit des planches d'essai dans `visuels/demo`.

## Calendrier, reports et conflits

- Le calendrier est une liste compacte (date, équipe, adversaire, heure, salle) ; la fiche complète (adresse, Waze, contact, report, feuille de match) s'ouvre d'un tap.
- Report : choix **chez nous / chez eux** (un match à domicile peut se jouer chez l'adversaire et inversement) et de la **salle**, proposée selon l'équipe qui reçoit (la nôtre, ou les salles où l'adversaire a déjà reçu), avec la liste complète en secours.
- Un report saisi dans l'appli que volley34 contredit (match déplacé à une autre date) est signalé « Conflit FSGT » dans la liste, avec la comparaison des deux dates dans la fiche ; « Revenir à volley34 » abandonne le report.
- La synchro FSGT lit la date retenue après report (`FinalDate` de volley34). Une date antérieure à la saison (faute de frappe d'année sur volley34) est ramenée dans la saison et marquée « Date à confirmer avec la FSGT ».
- Créneau libre (admin) : onglet Salle, toucher un terrain « Libre » d'un créneau à venir : **Amical**, **Report** (un match FSGT de championnat ou de coupe est reporté sur ce créneau, à domicile, à l'heure du créneau ; report enregistré comme accepté) ou **Horaire** (horaire du créneau pour ce jour-là, `config.horaires` ; aussi via le bouton 🕗 de chaque créneau).
- Match du planning (admin) : toucher un match d'un créneau à venir (prévu, annulé ou report accepté) : **Reporter** (écran de report habituel), **Confirmer** (abandonne le report en cours, le match reste à sa date) ou **Annuler** (passe « À reporter » dans l'onglet Reports).
- Match amical : L'adversaire est saisi librement (suggestions : adversaires FSGT déjà rencontrés). Enregistré dans `config.amicaux`, à publier comme le reste du planning ; il apparaît dans le calendrier et les agendas de l'appli (pas sur volley34). Il est exclu des communications du club (message WhatsApp, annonces) : l'onglet Com propose « Inclure les amicaux » quand la période en contient. Modifier / supprimer depuis sa fiche.

## Messages aux membres

Onglet Com (admin) : message plein écran affiché à l'ouverture de l'appli, une fois par personne, jusqu'à sa date de fin (`config.messages`). Mode **normal** (📣) ou **important** (⚠️, reste aussi en bandeau rouge en haut de l'appli jusqu'à la fin). Enregistré directement, sans « Publier ».

## Publier ou enregistrer directement

« Publier » ne concerne que le planning (créneaux, fermetures, reports, matchs amicaux). Le thème des visuels, les noms affichés, les libellés et les logos sont enregistrés tout de suite dans le dépôt ; l'appli suit ensuite la fabrication des visuels et les affiche dès qu'ils sont prêts.

## Noms affichés des équipes

Réglages › Équipes : un administrateur peut donner à chaque équipe un **nom affiché** (`config.equipes[code].nom`). Il remplace le nom fédéral dans l'appli et sur les visuels ; codes, synchro, agendas et messages aux adversaires gardent le nom officiel.

## Changer l'adresse de l'appli (renommer le dépôt)

L'appli ne contient plus son adresse en dur : elle la déduit de la page, et le robot de synchro du nom du dépôt.
Les réglages des téléphones (équipe, annuaire, clé) sont conservés, car le domaine aucunlien34.github.io ne change pas.

1. **Attendre** que tout le monde ait ouvert l'appli au moins une fois en version 1.13 ou plus.
   Cette version sait détecter le changement d'adresse.
2. GitHub › Settings › General › *Repository name*.
   La nouvelle adresse sera https://aucunlien34.github.io/NOUVEAU-NOM/ (majuscules comprises).
3. Vérifier que Settings › Pages est toujours actif, puis lancer l'Action « sync » une fois.
4. Pour l'ancienne adresse :
   - créer un **nouveau** dépôt public `asvg-creneaux` ;
   - y copier le contenu de `outils/ancienne-adresse/`, après avoir vérifié la constante `NOUVEAU` (dans `index.html` et `sw.js`) ;
   - activer Pages.

   Les anciens liens et les applis installées sont alors renvoyés vers la nouvelle adresse.
5. Prévenir les membres :
   - réinstaller l'appli depuis la nouvelle adresse ;
   - refaire les abonnements agenda (webcal), car les anciens ne se mettent plus à jour.
   - L'appli affiche elle-même ces consignes.
6. Mettre à jour les adresses de ce README (tableau des agendas). La clé admin suit le dépôt renommé : rien à refaire.

## Applis des stores : Gigean Volley (Android et iOS)

L'appli porte le nom **Gigean Volley** (identifiant `fr.asvg.gigeanvolley`). Elle est publiée sur Google Play et sur l'App Store avec les comptes de VolleyCoach.
- **Projet Capacitor** : `app/`. `npm run build` (dans `app/`) copie l'interface (`index.html`, `css/`, `js/`, `fonts/`, `icons/`, `vendor/`) dans `app/www/`. Les données (`data/`, `logos/`, `visuels/`, `ics/`, `ressources/`) ne sont pas embarquées : l'appli les lit sur GitHub Pages (`C.NATIF`, `C.distant()` dans `js/core.js`).
- **Dans l'appli native** :
  - pas de service worker, ni de bandeau de mise à jour ou d'installation ;
  - le partage et l'enregistrement de fichiers passent par `@capacitor/filesystem` et `@capacitor/share` (`partageNatif`).
- **Version** : `VERSION` de `js/app.js` donne la version des stores (1.19.0 → versionCode 11900). Une nouvelle interface demande une nouvelle version dans les stores ; les données se mettent à jour seules.
- **Builds** : `codemagic.yaml`, lancés par un tag `store-v<VERSION>` (iOS et Android) ou `ios-v<VERSION>` (iOS seul).
- **Secrets** : clé d'envoi Android propre à Gigean Volley, rangée hors dépôt dans `~/gigean-volley-keys/` (`keystore.properties` et `upload.jks`). Sur Codemagic, elle s'appelle `gigeanvolley_upload`. Ne jamais la commiter.
