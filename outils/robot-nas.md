# Robot de synchro sur le Synology (système supplémentaire)

Le robot GitHub (`.github/workflows/sync.yml`) reste le robot principal de Gigean Volley : l'appli ne dépend
pas du NAS. Le NAS relance la même synchro chaque heure depuis une connexion de particulier, ce qui couvre
les heures où GitHub saute ses passages, ou un éventuel blocage des serveurs GitHub par les sites sources.
Il sert aussi Garby Volley (dépôt aucunlien34/garby-volley, même script `outils/robot-nas.sh`).

Si le NAS est éteint ou la clé expirée, rien ne casse : le robot GitHub continue seul.

## Installation (une fois)

1. **Centre de paquets** : installer « Node.js » (v20 ou plus récent : la plus récente proposée) et « Git Server » (Git Server fournit la commande `git`).
2. **Clé GitHub** (github.com → Settings → Developer settings → Fine-grained tokens) :
   dépôts `asvg-creneaux` et `garby-volley` seulement, permission **Contents : Read and write**.
   Noter la date d'expiration : il faudra la renouveler et la recoller dans la tâche.
3. **Panneau de configuration → Planificateur de tâches → Créer → Tâche planifiée → Script défini par l'utilisateur** :
   - Général : nom « Robot volley », utilisateur **root** ;
   - Programmer : tous les jours, toutes les heures, première exécution à 00:47 (les robots GitHub visent :17 et :23) ;
   - Paramètres de la tâche : coller le script ci-dessous et remplacer `COLLER_ICI_LA_CLE` par la clé ;
     cocher « Enregistrer la sortie » (dossier au choix) pour garder le journal.
4. Sélectionner la tâche → **Exécuter**, puis vérifier le journal : une ligne « code 0 » par dépôt.

```sh
export PATH="/usr/local/bin:/var/packages/Git/target/bin:$PATH"
for N in /var/packages/Node.js_v*/target/usr/local/bin; do PATH="$N:$PATH"; done
export GH_TOKEN="COLLER_ICI_LA_CLE"
D=/volume1/@robot-volley
mkdir -p "$D"
for R in asvg-creneaux garby-volley; do
  U="https://github.com/aucunlien34/$R.git"
  [ -d "$D/$R/.git" ] || git clone -q "$U" "$D/$R"
  ( cd "$D/$R" && git fetch -q "$U" main && git reset -q --hard FETCH_HEAD \
      && git clean -qfd -e node_modules && sh outils/robot-nas.sh )
  echo "$R : code $?"
done
```

Les dépôts sont publics : la clé ne sert qu'à publier, elle n'est jamais écrite dans les dossiers du NAS.
Le dossier `/volume1/@robot-volley` n'est visible dans aucun partage.
