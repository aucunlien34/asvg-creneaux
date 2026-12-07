// Visuels pour les réseaux sociaux du club (1080×1350, portrait Instagram), à la charte graphique ASVG :
// rouge vif majoritaire, bleu cyan / bleu clair, gris ; Anton (titres), Sedgwick Ave Display (graffiti), Oswald (texte).
//  - Résultats de la semaine écoulée (une série FSGT, une série FFVB ; 4 matchs au plus par image)
//  - Annonces de la semaine en cours : un récapitulatif + une affiche par match
// Thème de saison (octobre rose, Halloween, Noël, nouvel an, fin de saison) choisi selon la date, ou imposé
// par un administrateur (config.visuels.theme). 4 variantes par image : fond clair/sombre × couleur rouge/bleu.
// Rendu : page HTML capturée par Chrome sans interface. Les images vont dans visuels/ (hors du dépôt principal :
// l'Action les publie sur la branche « visuels », écrasée à chaque fois) et l'index dans data/visuels.json.
//   node scripts/visuels.mjs                → semaine écoulée (résultats) + semaine en cours (annonces)
//   node scripts/visuels.mjs 2026-11-30     → annonces de la semaine de ce lundi-là, résultats de la précédente
//   node scripts/visuels.mjs --demo         → planches d'essai dans visuels/demo
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { norm, addDays, weekday, todayParis, cleLogo } from '../js/core.js';
import { configurerRessources, themeDu, nbMatchs, MAX, LARGEUR, HAUTEUR, THEMES, VARIANTES, lignesResultats, lignesAnnonces, htmlResultats, htmlRecap, htmlAffiche, paquets } from '../js/visuels-gabarits.js';
export { themeDu, categorie, lignesResultats, lignesAnnonces, THEMES, COULEUR_DEFAUT, VARIANTES, htmlResultats, htmlRecap, htmlAffiche, paquets } from '../js/visuels-gabarits.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- Polices (OFL, paquets @fontsource) et logo, intégrés dans la page ----------
const police = (pkg, fichier) => `data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'node_modules', '@fontsource', pkg, 'files', fichier)).toString('base64')}`;
let polices = null;
const css = () => (polices ||= `
@font-face{font-family:Anton;src:url(${police('anton', 'anton-latin-400-normal.woff2')})}
@font-face{font-family:Oswald;font-weight:400;src:url(${police('oswald', 'oswald-latin-400-normal.woff2')})}
@font-face{font-family:Oswald;font-weight:600;src:url(${police('oswald', 'oswald-latin-600-normal.woff2')})}
@font-face{font-family:Graffiti;src:url(${police('sedgwick-ave-display', 'sedgwick-ave-display-latin-400-normal.woff2')})}`);
let logo = null;
const logoAsvg = () => (logo ||= `data:image/png;base64,${fs.readFileSync(path.join(ROOT, 'icons', 'logo-asvg.png')).toString('base64')}`);
// Logos des clubs adverses : logos/<clé>.png|jpg (volley34 automatiquement, ou ajoutés par un administrateur)
const logosCache = new Map();
function logoClub(nom) {
  const k = cleLogo(nom);
  if (!k) return '';
  if (!logosCache.has(k)) {
    const f = ['png', 'jpg', 'webp'].map(x => path.join(ROOT, 'logos', `${k}.${x}`)).find(x => fs.existsSync(x));
    logosCache.set(k, f ? `data:image/${path.extname(f).slice(1).replace('jpg', 'jpeg')};base64,${fs.readFileSync(f).toString('base64')}` : '');
  }
  return logosCache.get(k);
}
configurerRessources({ get css() { return css(); }, get logoAsvg() { return logoAsvg(); }, logoClub });

// ---------- Rendu PNG par Chrome / Edge sans interface ----------
function navigateur() {
  const candidats = process.env.CHROME_PATH ? [process.env.CHROME_PATH] : process.platform === 'win32'
    ? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']
    : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium'];
  const c = candidats.find(f => fs.existsSync(f));
  if (!c) throw new Error('Chrome introuvable (variable CHROME_PATH)');
  return c;
}
export function rendre(html, png) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asvg-visuel-'));
  const f = path.join(dir, 'v.html');
  fs.writeFileSync(f, html);
  fs.mkdirSync(path.dirname(png), { recursive: true });
  execFileSync(navigateur(), ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-sandbox', '--force-device-scale-factor=1',
    `--user-data-dir=${path.join(dir, 'profil')}`, `--window-size=${LARGEUR},${HAUTEUR}`, '--virtual-time-budget=3000',
    `--screenshot=${path.resolve(png)}`, pathToFileURL(f).href], { stdio: 'ignore' });
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* profil encore verrouillé */ }
}

// Une image dans les 4 variantes : { variante: chemin }
function quatre(base, fabrique) {
  const fichiers = {};
  for (const v of VARIANTES) {
    const [style, couleur] = v.split('-');
    fichiers[v] = `${base}-${v}.png`;
    rendre(fabrique(style, couleur), path.join(ROOT, fichiers[v]));
  }
  return fichiers;
}

/**
 * Résultats de la semaine écoulée (lundiRes → +6) et annonces de la semaine en cours (lundiAnn → +6).
 * Tout est régénéré dès que l'empreinte change (scores, matchs, thème, noms affichés).
 * Renvoie l'index (data/visuels.json) ou null si rien n'a changé.
 */
export function generer({ lundiRes, lundiAnn, saisonData, resultats, config = {}, precedent = null }) {
  const finRes = addDays(lundiRes, 6), finAnn = addDays(lundiAnn, 6);
  const theme = themeDu(addDays(lundiAnn, 3), config);   // thème du milieu de la semaine annoncée
  const parFed = Object.fromEntries(['FSGT', 'FFVB'].map(fed => [fed, lignesResultats({ saisonData, resultats, config, fed, debut: lundiRes, fin: finRes })]));
  const annonces = lignesAnnonces({ saisonData, config, debut: lundiAnn, fin: finAnn });
  const empreinte = crypto.createHash('sha1').update(JSON.stringify({ v: 2, parFed, annonces, theme })).digest('hex').slice(0, 16);
  if (precedent?.empreinte === empreinte && precedent.v === 2) return null;
  const dir = path.join(ROOT, 'visuels');
  if (fs.existsSync(dir)) for (const x of fs.readdirSync(dir)) if (x.endsWith('.png')) fs.rmSync(path.join(dir, x));
  const saison = saisonData.saison;
  // résultats
  const images = [];
  for (const fed of ['FSGT', 'FFVB']) {
    const pq = paquets(parFed[fed]);
    pq.forEach((p, i) => {
      const pg = pq.length > 1 ? `${i + 1}/${pq.length}` : '';
      const fichiers = quatre(`visuels/res-${lundiRes}-${fed.toLowerCase()}${pq.length > 1 ? `-${i + 1}` : ''}`, (style, couleur) => htmlResultats({ fed, lignes: p, saison, style, couleur, theme, page: pg }));
      images.push({ fed, fichiers, matchs: nbMatchs(p) });
    });
  }
  // annonces : récapitulatif puis une affiche par match
  const recap = [];
  const pqA = paquets(annonces);
  pqA.forEach((p, i) => {
    const pg = pqA.length > 1 ? `${i + 1}/${pqA.length}` : '';
    recap.push({ fichiers: quatre(`visuels/ann-${lundiAnn}-recap${pqA.length > 1 ? `-${i + 1}` : ''}`, (style, couleur) => htmlRecap({ lignes: p, saison, style, couleur, theme, page: pg })), matchs: p.length });
  });
  const affiches = annonces.map(l => ({
    code: l.code, date: l.date, heure: l.heure, titre: `${l.categorie} · ${l.dom.nom} – ${l.ext.nom}`,
    fichiers: quatre(`visuels/ann-${lundiAnn}-${norm(l.code).replace(/[^a-z0-9]+/g, '-')}`, (style, couleur) => htmlAffiche({ ligne: l, saison, style, couleur, theme })),
  }));
  return {
    v: 2, genere: todayParis(), empreinte, theme, themeNom: THEMES[theme].nom,
    semaine: lundiRes, fin: finRes, images,
    annonces: { semaine: lundiAnn, fin: finAnn, recap, affiches },
  };
}

// ---------- Ligne de commande ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lire = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
  const meta = lire('meta.json');
  const saisonData = lire(`saison-${meta.saisonCourante}.json`);
  const resultats = lire(`resultats-${meta.saisonCourante}.json`);
  const config = lire('config.json');
  const auj = todayParis();
  const arg = process.argv.find(a => /^\d{4}-\d\d-\d\d$/.test(a));
  const lundiAnn = arg || addDays(auj, -((weekday(auj) + 6) % 7));
  const lundiRes = addDays(lundiAnn, -7);
  if (process.argv.includes('--demo')) {
    const d = (n, html) => { rendre(html, path.join(ROOT, 'visuels', 'demo', n)); console.log(n); };
    const theme = process.argv.find(a => THEMES[a]) || themeDu(addDays(lundiAnn, 3), config);
    const ann = lignesAnnonces({ saisonData, config, debut: lundiAnn, fin: addDays(lundiAnn, 6) });
    const res = lignesResultats({ saisonData, resultats, config, fed: 'FFVB', debut: '2000-01-01', fin: '2100-01-01' }).slice(-3);
    for (const v of ['clair-rouge', 'sombre-bleu']) {
      const [style, couleur] = v.split('-');
      d(`recap-${v}.png`, htmlRecap({ lignes: ann.slice(0, 4), saison: saisonData.saison, style, couleur, theme }));
      if (ann[0]) d(`affiche-${v}.png`, htmlAffiche({ ligne: ann.find(l => !l.plateau && l.fed === 'FFVB') || ann[0], saison: saisonData.saison, style, couleur, theme }));
      d(`resultats-${v}.png`, htmlResultats({ fed: 'FFVB', lignes: res, saison: saisonData.saison, style, couleur, theme }));
    }
  } else {
    const fJson = path.join(ROOT, 'data', 'visuels.json');
    const precedent = fs.existsSync(fJson) && !arg && !process.env.VISUELS_FORCE ? JSON.parse(fs.readFileSync(fJson, 'utf8')) : null;
    const r = generer({ lundiRes, lundiAnn, saisonData, resultats, config, precedent });
    if (!r) { console.log(`Visuels (résultats du ${lundiRes}, annonces du ${lundiAnn}) : inchangés`); process.exit(0); }
    fs.writeFileSync(fJson, JSON.stringify(r, null, 1) + '\n');
    fs.writeFileSync(path.join(ROOT, 'visuels', '.nouveau'), r.empreinte);
    console.log(`Visuels : ${r.images.length} image(s) de résultats (semaine du ${lundiRes}), ${r.annonces.recap.length} récapitulatif(s) et ${r.annonces.affiches.length} affiche(s) (semaine du ${lundiAnn}), thème ${r.themeNom}`);
  }
}
