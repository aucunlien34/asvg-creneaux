# Robot de synchro sur le Synology (système supplémentaire)

Le robot GitHub (`.github/workflows/sync.yml`) reste le robot principal de Gigean Volley : l'appli ne dépend
pas du NAS. Le NAS relance la même synchro chaque heure depuis une connexion de particulier, ce qui couvre
les heures où GitHub saute ses passages, ou un éventuel blocage des serveurs GitHub par les sites sources.
Il sert aussi Garby Volley (dépôt aucunlien34/garby-volley, même script `outils/robot-nas.sh`).

Si le NAS est éteint ou la clé expirée, rien ne casse : le robot GitHub continue seul.

## Installation (faite le 2026-12-19)

- Paquets déjà présents : Git (Git Server) et Node.js (v26 utilisé, la plus récente installée est prise).
- Tâche « Robot volley » dans le Planificateur de tâches (créée par l'API DSM, id 4) : script défini par
  l'utilisateur, compte **aucunlien** (DSM ne propose pas root dans la liste), tous les jours, chaque heure de 00:47 à 23:47.
- Dossier de travail : /volume1/homes/aucunlien/.robot-volley (dossier personnel caché), journal du dernier
  passage dans .robot-volley/journal.txt (File Station → home → afficher les fichiers cachés).
- Clé GitHub : fine-grained, dépôts asvg-creneaux et garby-volley seulement, **Contents : Read and write**,
  collée à la place de COLLER_ICI_LA_CLE dans la tâche (Modifier → Paramètres de tâche). À renouveler à son expiration.

Script de la tâche :

```sh
export PATH="/usr/local/bin:/var/packages/Git/target/bin:$PATH"
for N in /var/packages/Node.js_v*/target/usr/local/bin; do PATH="$N:$PATH"; done
export GH_TOKEN="COLLER_ICI_LA_CLE"
export HOME=/volume1/homes/aucunlien
D=$HOME/.robot-volley
mkdir -p "$D"
echo "Robot volley $(date '+%Y-%m-%d %H:%M') : node $(node -v 2>&1), $(git --version 2>&1)" > "$D/journal.txt"
for R in asvg-creneaux garby-volley; do
  U="https://github.com/aucunlien34/$R.git"
  [ -d "$D/$R/.git" ] || git clone -q "$U" "$D/$R"
  ( cd "$D/$R" && git fetch -q "$U" main && git reset -q --hard FETCH_HEAD \
      && git clean -qfd -e node_modules && sh outils/robot-nas.sh ) >> "$D/journal.txt" 2>&1
  echo "$R : code $?" >> "$D/journal.txt"
done
```

Les dépôts sont publics : la clé ne sert qu'à publier, elle n'est jamais écrite dans les dossiers du NAS.
