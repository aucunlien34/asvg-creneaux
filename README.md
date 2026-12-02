# ASVG Créneaux

Appli web installable (Android / iPhone) pour gérer les créneaux d'entraînement, les matchs et les reports des équipes de l'ASVG (championnat FSGT 34 et compétitions FFVB : comité de l'Hérault et Ligue Occitanie).

**En ligne :** https://aucunlien34.github.io/asvg-creneaux/

## Fonctionnement

- **Données des matchs FFVB** : la même Action retrouve chaque jour les poules où joue le club (n° FFVB 0340040) sur ffvbbeach.org (entités PTLR34, LILR et ACJEUNES pour les coupes/challenges de France jeunes, organisés en tours triangulaires), lit leurs calendriers CSV et l'annuaire PDF des clubs pour les adresses des salles (`data/salles-ffvb.json`, localisées via OpenStreetMap). Les plateaux (poussin·e·s) sont regroupés en un événement par équipe. Une rencontre régionale occupe toute la salle, une rencontre départementale 1 terrain. Les reports FFVB se gèrent hors de l'appli.
- **Données des matchs** : une GitHub Action (`.github/workflows/sync.yml`) interroge volley34.fr 4 fois par jour (`scripts/sync.mjs`). Elle publie `data/saison-AAAA.json`, la liste des salles (`data/gymnases.json`), l'historique des reports détectés (`data/changements.json`) et les agendas `ics/*.ics`.
- **Résultats et classements** : la même Action lit les pages Classements / Résultats de volley34.fr (championnat et coupe) et, pour la FFVB, les scores du CSV et le classement de chaque poule (ou de la triangulaire de chaque tour de coupe) → `data/resultats-AAAA.json`, affichés dans l'onglet Résultats.
- **Onglets** : Salle (occupation des créneaux, réservé aux administrateurs), Calendrier, Résultats, Reports, Exports, Réglages. À l'ouverture, une fenêtre signale les changements du calendrier (date, heure, lieu, annulation, fermeture de salle) depuis la visite précédente, pour l'équipe choisie dans Réglages › Mon profil (ou tout le club).
- **Vacances scolaires** (zone C, académie de Montpellier) : récupérées par la même Action sur data.education.gouv.fr (`data/vacances.json`) et signalées en jaune sur les créneaux proposés pour un report.
- **Reports** : un administrateur propose directement (y compris une date hors créneau). Un capitaine choisit ses créneaux puis envoie une demande de validation (lien WhatsApp/SMS/mail) ; l'administrateur ouvre le lien, valide et publie ; le capitaine envoie alors le message à l'adversaire depuis l'onglet Reports.
- **Réglages du club** (`data/config.json`) : créneaux, fermetures, libellés d'équipes, suivi des reports. Ils sont modifiés dans l'appli par les administrateurs puis « Publiés ».
- **Données personnelles** : l'annuaire des responsables (PDF fédé) est importé sur chaque téléphone et n'est jamais publié.

## Installer l'appli

- **Android (Chrome)** : ouvrir le lien › menu ⋮ › « Installer l'application ».
- **iPhone (Safari)** : ouvrir le lien › Partager › « Sur l'écran d'accueil ». Importer ensuite l'annuaire **depuis l'appli installée** (iOS sépare ses données de celles de Safari).

## Agendas (abonnement, mis à jour automatiquement)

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

## Visuels réseaux sociaux

`scripts/visuels.mjs` fabrique chaque semaine (lundi → dimanche écoulés) les images « RÉSULTATS » au format Instagram portrait 1080×1350 : une série FSGT et une série FFVB, 4 matchs au plus par image (5 → 3 + 2).

- Rendu : page HTML capturée par Chrome sans interface (`--headless=new --screenshot`). Chrome est cherché sous Windows ou dans `/usr/bin/google-chrome` (runner GitHub) ; `CHROME_PATH` force le chemin.
- Polices Anton et Barlow Condensed (licence OFL, paquets `@fontsource`), intégrées dans la page. Pas d'emoji dans l'image (pas de police emoji sur le runner).
- 4 variantes par image : fond sombre ou clair × couleur rouge ou bleue. L'administrateur choisit dans l'onglet **Visuels** (réservé), puis **Partager** (Instagram, WhatsApp…) ou **Télécharger**.
- L'Action relance le script après chaque synchro : les images ne sont régénérées que si les scores de la semaine changent (empreinte dans `data/visuels.json`). Seule la dernière semaine est gardée dans `visuels/`.
- Les autres utilisateurs voient les images de la semaine en écran d'accueil plein écran, une seule fois par semaine (version sombre, rouge pour la FSGT, bleue pour la FFVB).
- `node scripts/visuels.mjs --demo` produit des planches de propositions dans `visuels/demo` (non publiées).

## Noms affichés des équipes

Réglages › Équipes : un administrateur peut donner à chaque équipe un **nom affiché** (`config.equipes[code].nom`). Il remplace le nom fédéral dans l'appli et sur les visuels ; codes, synchro, agendas et messages aux adversaires gardent le nom officiel.
