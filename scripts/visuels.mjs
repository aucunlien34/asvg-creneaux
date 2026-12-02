// Visuels « Résultats de la semaine » pour les réseaux sociaux (1080×1350, format portrait Instagram)
// Une série FSGT et une série FFVB par semaine (lundi → dimanche), au plus 4 matchs par image
// (au-delà : plusieurs images). Rendu : page HTML capturée par Chrome sans interface.
// Adapté de Garby Volley (scripts/visuels.mjs).
//   node scripts/visuels.mjs                → semaine écoulée (lancé le lundi par l'Action)
//   node scripts/visuels.mjs 2026-11-23     → semaine commençant ce lundi-là
//   node scripts/visuels.mjs --demo         → planches de propositions (2, 3, 4 matchs) dans visuels/demo
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { norm, esc, addDays, weekday, todayParis, saisonLabel, MOIS, JOURS } from '../js/core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX = 4;
const LARGEUR = 1080, HAUTEUR = 1350;

// ---------- Polices (OFL, paquets @fontsource) et logo, intégrés dans la page ----------
const police = (pkg, fichier) => `data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'node_modules', '@fontsource', pkg, 'files', fichier)).toString('base64')}`;
let polices = null;
const css = () => (polices ||= `
@font-face{font-family:Anton;src:url(${police('anton', 'anton-latin-400-normal.woff2')})}
@font-face{font-family:Barlow;font-weight:600;src:url(${police('barlow-condensed', 'barlow-condensed-latin-600-normal.woff2')})}
@font-face{font-family:Barlow;font-weight:800;src:url(${police('barlow-condensed', 'barlow-condensed-latin-800-normal.woff2')})}`);
let logo = null;
const logoAsvg = () => (logo ||= `data:image/png;base64,${fs.readFileSync(path.join(ROOT, 'icons', 'logo-asvg.png')).toString('base64')}`);

// ---------- Noms ----------
const NOUS = /^ASVG\b|VOLLEY GIGEANAIS|^ASV GIGEAN|^GIGEAN\b/i;
const court = n => String(n || '')
  .replace(/^[^/]+\//, '')                       // FSGT : « CLAPIERS/What's the FOX » → « What's the FOX »
  .replace(/\bVolley[- ]?Ball Club\b/gi, 'VBC').replace(/\bVolley[- ]?Ball\b/gi, 'VB').replace(/\bV\.\s?B\b\.?/gi, 'VB')
  .replace(/\bUnion Sportive\b/gi, 'US').replace(/\bAssociation Sportive\b/gi, 'AS')
  .replace(/\s+/g, ' ').trim();
const initiales = n => {
  const mots = court(n).replace(/\b(de|du|des|la|le|les|d'|l')\b/gi, ' ').split(/[\s-]+/).map(w => w.replace(/['’].*$/, '')).filter(w => /\p{L}/u.test(w));
  return (mots.length > 1 ? mots.slice(0, 3).map(w => w[0]) : [...(mots[0] || '?').slice(0, 2)]).join('').toUpperCase();
};
// Catégorie courte d'une équipe du club : M11, M15 F, R2 F, 4x4 MIXTE N2…
export function categorie(eq, titre = '') {
  const t = `${eq.court} ${eq.poule || ''} ${titre}`;
  if (eq.fed === 'FSGT') {
    const f = /(Mixte|Masculin|Féminin)\w*\s*(\dx\d)?/i.exec(titre) || [];
    const niv = /Niveau\s*(\d)/i.exec(titre);
    return [f[2], f[1]?.toUpperCase(), niv && `N${niv[1]}`].filter(Boolean).join(' ') || 'FSGT';
  }
  const sexe = /f[ée]minin|ines\b|ettes\b|\bF\b/i.test(t) ? ' F' : /masculin|\bM\b/i.test(t) && !/mixte/i.test(t) ? ' M' : '';
  let c = /juniors?\s*cadet/i.test(t) ? 'M18-M21' : /pr[ée][- ]?nationale/i.test(t) ? 'PN'
    : /(r[ée]gionale|nationale|d[ée]partementale)\s*(\d)/i.exec(t)?.slice(1).reduce((a, b) => a[0].toUpperCase() + b)
    || /M\d\d/.exec(t)?.[0]
    || [['poussin', 'M11'], ['benjamin', 'M13'], ['minime', 'M15'], ['cadet', 'M18'], ['junior', 'M21']].find(([k]) => new RegExp(k, 'i').test(t))?.[1] || '';
  return (c + sexe).trim() || 'FFVB';
}
// FSGT : nom de l'équipe ; FFVB : « ASVG » + numéro éventuel (« GIGEAN 2 » → « ASVG 2 »)
// nom affiché choisi par un admin (config.equipes[code].nom) prioritaire
const nomNous = (eq, brut, config) => config?.equipes?.[eq.code]?.nom || (eq.fed === 'FSGT' ? eq.court : `ASVG${(/\s(\d)$/.exec(brut || '') || /\s(\d)$/.exec(eq.court) || [''])[0]}`);
const titreLieu = s => String(s || '').toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (a, b, c) => b + c.toUpperCase()).replace(/\b(De|Du|Des|La|Le|Les|Et)\b/g, w => w.toLowerCase());
const periodeTexte = dates => {
  const [a, b] = [dates[0], dates[dates.length - 1]];
  const [, ma, ja] = a.split('-').map(Number), [, mb, jb] = b.split('-').map(Number);
  if (a === b) return `${JOURS[weekday(a)]} ${ja} ${MOIS[ma - 1]}`;
  return ma === mb ? `du ${ja} au ${jb} ${MOIS[mb - 1]}` : `du ${ja} ${MOIS[ma - 1]} au ${jb} ${MOIS[mb - 1]}`;
};
const dateCourte = d => { const [, m, j] = d.split('-').map(Number); return `${JOURS[weekday(d)].slice(0, 3)}. ${j}/${String(m).padStart(2, '0')}`; };

/**
 * Lignes de résultats d'une fédération entre deux dates (incluses), toutes équipes du club.
 * Une ligne par score (une triangulaire de coupe donne deux lignes) ; doublons retirés
 * (derby entre deux équipes ASVG, plateau commun à deux équipes).
 */
export function lignesResultats({ saisonData, resultats, config = {}, fed, debut, fin }) {
  const eqs = new Map(saisonData.equipes.map(e => [e.code, e]));
  const parCode = new Map(saisonData.matchs.map(m => [m.code, m]));
  const vus = new Set(), lignes = [];
  for (const [codeEq, entrees] of Object.entries(resultats.equipes || {})) {
    for (const en of entrees) {
      for (const r of en.matchs || []) {
        if (!r.date || r.date < debut || r.date > fin || !Number.isFinite(r.sd) || !Number.isFinite(r.se)) continue;
        const m = parCode.get(r.code);
        const eq = (m && [m.dom?.code, m.ext?.code].map(c => eqs.get(c)).find(Boolean)) || eqs.get(codeEq);
        if (!eq || eq.fed !== fed) continue;
        const cle = [r.code, r.date, norm(r.dom), norm(r.ext), r.sd, r.se].join('|');
        if (vus.has(cle)) continue;
        vus.add(cle);
        const nd = NOUS.test(r.dom), ne = NOUS.test(r.ext);
        const nousDom = nd || (!ne && m?.dom?.code === eq.code), nousExt = ne || !nousDom;
        const eqDe = c => (m && eqs.get(m[c]?.code)) || eq;   // derby : chaque côté son équipe
        const cote = (c, brut, nous) => nous ? { nom: nomNous(eqDe(c), brut, config), nous: true } : { nom: court(brut), nous: false };
        const competition = /coupe|challenge/i.test(en.titre) ? en.titre.replace(/\s*\(.*\)$/, '')
          : fed === 'FSGT' ? (/Poule\s*\w+/i.exec(en.titre)?.[0] || '') : titreLieu(en.titre.replace(/\s*1ère phase|\s*2e(me)? phase/i, ''));
        lignes.push({
          date: r.date, heure: r.heure || m?.heure || '', competition, lieu: titreLieu(m?.lieu || ''),
          categorie: categorie(eq, en.titre),
          dom: cote('dom', r.dom, nousDom), ext: cote('ext', r.ext, nousExt),
          sd: r.sd, se: r.se, forfait: /forfait/i.test(r.brut || ''), detail: r.detail || '',
          gagne: nousDom && nousExt ? true : nousDom ? r.sd > r.se : r.se > r.sd,
        });
      }
    }
  }
  return lignes.sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')));
}

// ---------- Page HTML d'un visuel ----------
const ACCENT = { bleu: { a: '#1971c2', b: '#4dabf7', clair: '#d0ebff' }, rouge: { a: '#d6202f', b: '#ff6b6b', clair: '#ffe3e3' } };
export const COULEUR_DEFAUT = { FFVB: 'bleu', FSGT: 'rouge' };

export function htmlVisuel({ fed, lignes, saison, style = 'clair', couleur = COULEUR_DEFAUT[fed], page = '' }) {
  const c = ACCENT[couleur] || ACCENT.bleu;
  const n = lignes.length;
  const hZone = HAUTEUR - 430 - 50;             // en-tête 430, marge basse 50
  const hLigne = Math.min(300, Math.floor((hZone - (n - 1) * 26) / n));
  const grand = hLigne >= 260;
  const z = grand ? { haut: 28, cat: 24, logo: 104, ini: 36, score: 84, bas: 25, nom: 52, pad: '18px 30px 14px' }
    : n === 3 ? { haut: 24, cat: 21, logo: 84, ini: 30, score: 70, bas: 22, nom: 46, pad: '16px 30px 12px' }
    : { haut: 22, cat: 19, logo: 68, ini: 25, score: 56, bas: 19, nom: 40, pad: '12px 28px 8px' };
  const dates = [...new Set(lignes.map(l => l.date))].sort();
  const sombre = style === 'sombre';
  const fond = sombre ? '#0f1522' : '#f5f8fc', texte = sombre ? '#f1f4f9' : '#14234a', carte = sombre ? '#182033' : '#ffffff';
  const equipe = (e, cote) => {
    const pastille = e.nous ? `<div class="logo club"><img src="${logoAsvg()}" alt=""></div>` : '';
    return `<div class="eq ${cote}${e.nous ? ' nous' : ''}">${pastille}<div class="nom">${esc(e.nom.toUpperCase())}</div></div>`;
  };
  const cartes = lignes.map(l => `
    <div class="carte" style="height:${hLigne}px">
      <div class="haut">
        <span class="cat">${esc(l.categorie)}</span>
        <span class="comp">${esc(l.competition)}</span>
        <span class="quand">${esc(dateCourte(l.date))}</span>
      </div>
      <div class="milieu">
        ${equipe(l.dom, 'g')}
        <div class="score ${l.gagne ? 'gagne' : 'perdu'}"><span>${l.sd}</span><i>-</i><span>${l.se}</span></div>
        ${equipe(l.ext, 'd')}
      </div>
      <div class="bas"><span class="lieu">${esc(l.lieu)}</span><span class="sets">${l.forfait ? 'forfait' : esc(l.detail.split(' ').join(' · '))}</span></div>
    </div>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${css()}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${LARGEUR}px;height:${HAUTEUR}px;overflow:hidden}
body{background:${fond};color:${texte};font-family:Barlow,sans-serif;font-weight:600;position:relative}
.trait{position:absolute;z-index:0;border-radius:40px;transform:rotate(-24deg);opacity:${sombre ? .35 : .9}}
.t1{width:820px;height:70px;left:-300px;top:120px;background:${sombre ? c.a : c.clair}}
.t2{width:520px;height:38px;left:-210px;top:250px;background:${c.b}}
.t3{width:900px;height:80px;right:-380px;bottom:90px;background:${sombre ? c.a : c.clair}}
.t4{width:520px;height:34px;right:-180px;bottom:30px;background:${c.b}}
header{position:relative;z-index:1;height:430px;text-align:center;padding-top:40px}
.marque{display:inline-flex;align-items:center;gap:16px;font-weight:800;letter-spacing:5px;font-size:26px;padding:6px 22px 6px 8px;border-radius:40px;background:${sombre ? '#182033' : '#fff'};box-shadow:0 4px 14px rgba(20,35,74,.12)}
.marque img{height:56px;border-radius:30px;background:#fff;padding:2px 8px}
.marque b{color:${sombre ? c.b : c.a}}
h1{font-family:Anton;font-weight:400;font-size:150px;line-height:1;margin-top:14px;letter-spacing:2px}
.ruban{display:inline-block;margin-top:20px;background:${c.a};color:#fff;font-family:Anton;font-size:44px;letter-spacing:2px;
  padding:10px 42px;transform:skewX(-12deg)}
.ruban span{display:inline-block;transform:skewX(12deg)}
.periode{margin-top:16px;font-weight:800;font-size:32px;letter-spacing:1px;text-transform:uppercase;opacity:.85}
main{position:relative;z-index:1;height:${hZone}px;padding:0 50px;display:flex;flex-direction:column;justify-content:center;gap:26px}
.carte{background:${carte};border-radius:28px;box-shadow:0 10px 30px rgba(20,35,74,${sombre ? .5 : .12});
  padding:${z.pad};display:flex;flex-direction:column;justify-content:space-between;border-left:10px solid ${c.a}}
.haut{display:flex;align-items:center;gap:12px;font-size:${z.haut}px;font-weight:800;text-transform:uppercase;letter-spacing:.5px}
.cat{flex:none;color:#fff;background:${c.a};border-radius:20px;padding:2px 14px;font-size:${z.cat}px;letter-spacing:1px}
.comp{color:${sombre ? c.b : c.a};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.quand{flex:none;margin-left:auto;opacity:.6}
.milieu{display:flex;align-items:center;gap:30px}
.eq{flex:1;display:flex;align-items:center;gap:16px;min-width:0}
.eq.d{flex-direction:row-reverse;text-align:right}
.logo{flex:none;width:${z.logo}px;height:${z.logo}px;border-radius:50%;display:grid;place-items:center;
  font-family:Anton;font-size:${z.ini}px;letter-spacing:1px}
.logo.club{background:#fff;box-shadow:0 0 0 3px ${c.a};overflow:hidden}
.logo.club img{width:92%;height:auto}
.nom{flex:1;font-family:Anton;font-weight:400;font-size:${z.nom}px;line-height:1.1;min-width:0;white-space:nowrap;overflow:hidden}
.eq:not(.nous) .nom{opacity:.78}
.score{flex:none;display:flex;align-items:center;gap:10px;font-family:Anton;font-size:${z.score}px;color:#fff;
  padding:4px 34px;transform:skewX(-12deg);border-radius:8px}
.score>*{transform:skewX(12deg)}
.score i{font-style:normal;opacity:.7;font-size:.7em}
.score.gagne{background:linear-gradient(135deg,${c.a},${c.b})}
.score.perdu{background:${sombre ? '#3b465c' : '#5c6b85'}}
.bas{display:flex;gap:20px;font-size:${z.bas}px;opacity:.6;letter-spacing:.5px}
.lieu{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.sets{flex:none;letter-spacing:1px}
</style></head><body>
<div class="trait t1"></div><div class="trait t2"></div><div class="trait t3"></div><div class="trait t4"></div>
<header>
  <div class="marque"><img src="${logoAsvg()}" alt=""><span><b>ASVG</b> GIGEAN · SAISON ${esc(saisonLabel(saison).replace(/20(\d\d)/g, '$1'))}</span></div>
  <h1>RÉSULTATS</h1>
  <div class="ruban"><span>${fed === 'FFVB' ? 'CHAMPIONNATS &amp; COUPES FFVB' : 'CHAMPIONNAT FSGT'}</span></div>
  <div class="periode">${esc(periodeTexte(dates))}${page ? ` · ${esc(page)}` : ''}</div>
</header>
<main>${cartes}</main>
<script>
// noms trop longs : police réduite jusqu'à tenir sur une ligne
document.fonts.ready.then(() => { for (const el of document.querySelectorAll('.nom')) { let t = parseFloat(getComputedStyle(el).fontSize); while (el.scrollWidth > el.clientWidth && t > 22) el.style.fontSize = --t + 'px'; } });
</script></body></html>`;
}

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

// Découpe en images de MAX matchs au plus (5 → 3 + 2, plutôt que 4 + 1)
export function paquets(lignes) {
  const nb = Math.ceil(lignes.length / MAX);
  const t = Math.ceil(lignes.length / nb);
  return Array.from({ length: nb }, (_, i) => lignes.slice(i * t, (i + 1) * t)).filter(p => p.length);
}

/**
 * Visuels d'une semaine (lundi → dimanche) : visuels/<lundi>-<fed>[-k].png
 * Renvoie { semaine, fin, genere, empreinte, images } ou null si rien n'a changé.
 */
// 4 variantes générées (fond clair/sombre × couleur rouge/bleu) : l'admin choisit à l'export
export const VARIANTES = ['sombre-rouge', 'sombre-bleu', 'clair-rouge', 'clair-bleu'];
export function genererSemaine({ lundi, saisonData, resultats, config = {}, precedent = null }) {
  const fin = addDays(lundi, 6);
  const parFed = Object.fromEntries(['FSGT', 'FFVB'].map(fed => [fed, lignesResultats({ saisonData, resultats, config, fed, debut: lundi, fin })]));
  const empreinte = crypto.createHash('sha1').update(JSON.stringify(parFed)).digest('hex').slice(0, 16);
  if (precedent?.semaine === lundi && precedent.empreinte === empreinte) return null;
  // seules les images de la dernière semaine sont gardées dans le dépôt
  const dir = path.join(ROOT, 'visuels');
  if (fs.existsSync(dir)) for (const x of fs.readdirSync(dir)) if (x.endsWith('.png')) fs.rmSync(path.join(dir, x));
  const images = [];
  for (const fed of ['FSGT', 'FFVB']) {
    const pq = paquets(parFed[fed]);
    pq.forEach((p, i) => {
      const base = `visuels/${lundi}-${fed.toLowerCase()}${pq.length > 1 ? `-${i + 1}` : ''}`;
      const fichiers = {};
      for (const v of VARIANTES) {
        const [style, couleur] = v.split('-');
        fichiers[v] = `${base}-${v}.png`;
        rendre(htmlVisuel({ fed, lignes: p, saison: saisonData.saison, style, couleur, page: pq.length > 1 ? `${i + 1}/${pq.length}` : '' }), path.join(ROOT, fichiers[v]));
      }
      images.push({ fed, fichiers, matchs: p.length });
    });
  }
  return { semaine: lundi, fin, genere: todayParis(), empreinte, images };
}

// ---------- Ligne de commande ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lire = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
  const meta = lire('meta.json');
  const saisonData = lire(`saison-${meta.saisonCourante}.json`);
  const resultats = lire(`resultats-${meta.saisonCourante}.json`);
  const config = lire('config.json');
  if (process.argv.includes('--demo')) {
    const tout = fed => lignesResultats({ saisonData, resultats, config, fed, debut: '2000-01-01', fin: '2100-01-01' }).reverse();
    const ffvb = tout('FFVB'), fsgt = tout('FSGT');
    for (const st of ['clair', 'sombre']) {
      for (const n of [2, 3, 4]) {
        rendre(htmlVisuel({ fed: 'FFVB', lignes: ffvb.slice(0, n).reverse(), saison: saisonData.saison, style: st }), path.join(ROOT, 'visuels', 'demo', `${st}-ffvb-${n}.png`));
        if (n <= fsgt.length) rendre(htmlVisuel({ fed: 'FSGT', lignes: fsgt.slice(0, n).reverse(), saison: saisonData.saison, style: st }), path.join(ROOT, 'visuels', 'demo', `${st}-fsgt-${n}.png`));
      }
    }
    console.log('Propositions dans visuels/demo');
  } else {
    const arg = process.argv.find(a => /^\d{4}-\d\d-\d\d$/.test(a));
    const auj = todayParis();
    const lundi = arg || addDays(auj, -((weekday(auj) + 6) % 7) - 7);   // lundi de la semaine écoulée
    const fJson = path.join(ROOT, 'data', 'visuels.json');
    const precedent = fs.existsSync(fJson) && !arg && !process.env.VISUELS_FORCE ? JSON.parse(fs.readFileSync(fJson, 'utf8')) : null;
    const r = genererSemaine({ lundi, saisonData, resultats, config, precedent });
    if (!r) { console.log(`Visuels de la semaine du ${lundi} : inchangés`); process.exit(0); }
    fs.writeFileSync(fJson, JSON.stringify(r, null, 1) + '\n');
    console.log(`Visuels de la semaine du ${lundi} : ${r.images.map(i => Object.values(i.fichiers).join(', ')).join(', ') || 'aucun match'}`);
  }
}
