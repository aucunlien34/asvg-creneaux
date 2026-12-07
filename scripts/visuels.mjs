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
import { norm, esc, addDays, weekday, todayParis, saisonLabel, matchsAnnules, cleLogo, themeDu, MOIS, JOURS, avecAmicaux } from '../js/core.js';
export { themeDu };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX = 4;
const LARGEUR = 1080, HAUTEUR = 1350;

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
const logoDe = e => e.nous ? logoAsvg() : e.logo || '';

// ---------- Noms ----------
const NOUS = /^ASVG\b|VOLLEY GIGEANAIS|^ASV GIGEAN|^GIGEAN\b/i;
const court = n => String(n || '')
  .replace(/^[^/]+\//, '')                       // FSGT : « CLAPIERS/What's the FOX » → « What's the FOX »
  .replace(/\bVolley[- ]?Ball Club\b/gi, 'VBC').replace(/\bVolley[- ]?Ball\b/gi, 'VB').replace(/\bV\.\s?B\b\.?/gi, 'VB')
  .replace(/\bUnion Sportive\b/gi, 'US').replace(/\bAssociation Sportive\b/gi, 'AS')
  .replace(/\s+/g, ' ').trim();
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
  if (!dates.length) return '';
  const [a, b] = [dates[0], dates[dates.length - 1]];
  const [, ma, ja] = a.split('-').map(Number), [, mb, jb] = b.split('-').map(Number);
  if (a === b) return `${JOURS[weekday(a)]} ${ja} ${MOIS[ma - 1]}`;
  return ma === mb ? `du ${ja} au ${jb} ${MOIS[mb - 1]}` : `du ${ja} ${MOIS[ma - 1]} au ${jb} ${MOIS[mb - 1]}`;
};
const dateCourte = d => { const [, m, j] = d.split('-').map(Number); return `${JOURS[weekday(d)].slice(0, 3)}. ${j}/${String(m).padStart(2, '0')}`; };
const dateLongue = d => { const [, m, j] = d.split('-').map(Number); return `${JOURS[weekday(d)]} ${j} ${MOIS[m - 1]}`; };
const heureTxt = h => h ? h.replace(':', 'h') : '';

/**
 * Lignes de résultats d'une fédération entre deux dates (incluses), toutes équipes du club.
 * Une ligne par score (une triangulaire de coupe donne deux lignes) ; doublons retirés
 * (derby entre deux équipes ASVG, plateau commun à deux équipes).
 */
const choisies = config => config.visuels?.equipes?.length ? new Set(config.visuels.equipes) : null;
export function lignesResultats({ saisonData, resultats, config = {}, fed, debut, fin }) {
  const sel = choisies(config);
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
        if (sel && !sel.has(eq.code) && !(m && (sel.has(m.dom?.code) || sel.has(m.ext?.code)))) continue;
        const cle = [r.code, r.date, norm(r.dom), norm(r.ext), r.sd, r.se].join('|');
        if (vus.has(cle)) continue;
        vus.add(cle);
        const nd = NOUS.test(r.dom), ne = NOUS.test(r.ext);
        const nousDom = nd || (!ne && m?.dom?.code === eq.code), nousExt = ne || !nousDom;
        const eqDe = c => (m && eqs.get(m[c]?.code)) || eq;   // derby : chaque côté son équipe
        const cote = (c, brut, nous) => nous ? { nom: nomNous(eqDe(c), brut, config), nous: true } : { nom: court(brut), nous: false, logo: logoClub(m?.[c]?.nom && !m[c].nom.startsWith('ASVG/') ? m[c].nom : brut) };
        const competition = /potier/i.test(en.titre) ? `Coupe Robert Potier${/consolante/i.test(en.titre) ? ' · consolante' : ''}`
          : /coupe|challenge/i.test(en.titre) ? en.titre.replace(/\s*\(.*\)$/, '')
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

/**
 * Matchs à venir d'une période (annonces), FSGT et FFVB ensemble, sans les matchs annulés
 * (salle indisponible). Plateaux d'un même jour et d'un même lieu regroupés.
 */
export function lignesAnnonces({ saisonData, config = {}, debut, fin }) {
  // amicaux : exclus des annonces sauf option cochée dans l'onglet Com (config.visuels.amicaux) ; lieu repris d'un match officiel dans la même salle
  const lieuDe = gym => saisonData.matchs.find(x => x.gym === gym && !x.amical)?.lieu;
  saisonData = { ...saisonData, matchs: avecAmicaux(saisonData.matchs, config.visuels?.amicaux ? config : { ...config, amicaux: [] }, saisonData.equipes).map(m => m.amical ? { ...m, lieu: lieuDe(m.gym) || m.lieu } : m) };
  const eqs = new Map(saisonData.equipes.map(e => [e.code, e]));
  const parCode = new Map(saisonData.matchs.map(m => [m.code, m]));
  const annules = matchsAnnules(config, parCode);
  const sel = choisies(config);
  const vus = new Set(), lignes = [];
  for (const m of saisonData.matchs) {
    if (m.date < debut || m.date > fin || annules.has(m.code)) continue;
    if (sel && !sel.has(m.dom.code) && !sel.has(m.ext.code)) continue;
    const eqD = eqs.get(m.dom.code), eqE = eqs.get(m.ext.code);
    const eq = eqD || eqE;
    if (!eq) continue;
    const lieu = titreLieu(m.lieu);
    if (m.plateau) {
      const cle = `${m.date}|${norm(m.lieu)}|${m.poule}`;
      if (vus.has(cle)) continue;
      vus.add(cle);
    }
    const coupe = /coupe|challenge/i.test(`${eq.court} ${m.niveau || ''} ${m.ext.nom}`) || m.comp === 'CO';
    const adverses = m.plateau
      ? (m.ext.nom.split(':').slice(1).join(':') || '').split(',').map(x => court(x.replace(/^.*Poussin\w*\/Mixtes \d.*$/i, ''))).filter(Boolean)
      : [];
    const cote = (c, e) => e ? { nom: nomNous(e, m[c].nom, config), nous: true }
      : { nom: m.plateau ? (adverses.length > 2 ? 'PLATEAU' : adverses.join(' / ') || 'PLATEAU') : court(m[c].nom), nous: false, logo: m.plateau ? '' : logoClub(m[c].nom) };
    lignes.push({
      code: m.code, fed: m.fed, date: m.date, heure: m.heure || '', lieu,
      categorie: categorie(eq, `${m.niveau || ''} ${eq.poule || ''}`),
      competition: m.amical ? 'amical' : coupe ? (/challenge/i.test(m.ext.nom) ? 'challenge de france' : 'coupe') : m.plateau ? 'plateau' : 'championnat',
      dom: cote('dom', eqD), ext: cote('ext', eqE), plateau: !!m.plateau,
    });
  }
  return lignes.sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')));
}

// ---------- Thèmes de saison ----------
// traits : couleurs des bandes décoratives ; slogan : phrase graffiti en bas de l'image
export const THEMES = {
  saison: { nom: 'Saison', traits: null, slogan: '' },
  'octobre-rose': { nom: 'Octobre rose', traits: ['#E3427D', '#F7A8C4'], slogan: 'L\'ASVG se mobilise pour Octobre rose', mot: '#D81B60' },
  halloween: { nom: 'Halloween', traits: ['#F28C00', '#3B3B3B'], slogan: 'Joyeux Halloween !', mot: '#F28C00' },
  noel: { nom: 'Noël', traits: ['#C8102E', '#1E7B45'], slogan: 'Joyeux Noël à tous !', mot: '#2E9E5B' },
  'nouvel-an': { nom: 'Nouvel an', traits: ['#D4AF37', '#E00411'], slogan: 'Bonne année sportive !', mot: '#B8901E' },
  'fin-saison': { nom: 'Fin de saison', traits: ['#5CE1E6', '#38B6FF'], slogan: 'Merci à tous pour cette saison !', mot: '#009FE3' },
};

// ---------- Mise en page commune ----------
// rouge : rouge vif + graffiti bleu clair ; bleu : bleu cyan + graffiti cyan (pavés de score cyan, texte noir)
const ACCENT = {
  rouge: { a: '#E00411', pave: '#E00411', paveTxt: '#ffffff', graff: '#38B6FF', t1: '#E00411', t2: '#38B6FF' },
  bleu: { a: '#009FE3', pave: '#5CE1E6', paveTxt: '#111111', graff: '#009FE3', t1: '#38B6FF', t2: '#5CE1E6' },
};
export const COULEUR_DEFAUT = { FFVB: 'bleu', FSGT: 'rouge' };
export const VARIANTES = ['sombre-rouge', 'sombre-bleu', 'clair-rouge', 'clair-bleu'];

function page({ style, couleur, theme, saison, petit, grand, graff, periode = '', corps, cssEnPlus = '' }) {
  const c = ACCENT[couleur] || ACCENT.rouge;
  const th = THEMES[theme] || THEMES.saison;
  const sombre = style === 'sombre';
  const fond = sombre ? '#141414' : '#EFEFEF', texte = sombre ? '#f4f4f4' : '#111111';
  const [t1, t2] = th.traits || [c.t1, c.t2];
  const graffCouleur = th.mot && theme !== 'saison' ? th.mot : c.graff;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${css()}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${LARGEUR}px;height:${HAUTEUR}px;overflow:hidden}
body{background:${fond};color:${texte};font-family:Oswald,sans-serif;font-weight:600;position:relative}
.trait{position:absolute;z-index:0;border-radius:60px;transform:rotate(-14deg)}
.t1{width:980px;height:96px;left:-260px;top:150px;background:${t1};opacity:${sombre ? .5 : .28}}
.t2{width:640px;height:46px;left:-180px;top:290px;background:${t2};opacity:${sombre ? .45 : .35}}
.t3{width:880px;height:70px;right:-300px;top:60px;background:${t2};opacity:${sombre ? .35 : .25}}
.t4{width:1100px;height:110px;right:-380px;bottom:70px;background:${t2};opacity:${sombre ? .45 : .35}}
.t5{width:620px;height:44px;left:-200px;bottom:210px;background:${t1};opacity:${sombre ? .45 : .22}}
.points{position:absolute;z-index:0;width:260px;height:340px;background-image:radial-gradient(${c.a} 30%,transparent 32%);background-size:16px 16px;opacity:${sombre ? .35 : .5}}
.p1{right:0;top:0;-webkit-mask-image:linear-gradient(225deg,#000 20%,transparent 75%)}
.p2{left:0;bottom:120px;-webkit-mask-image:linear-gradient(45deg,#000 20%,transparent 75%)}
.haut{position:relative;z-index:1;display:flex;justify-content:space-between;align-items:center;padding:34px 46px 0}
.haut img{height:96px}
.haut .saison{font-family:Graffiti;font-size:46px;color:${c.graff}}
header{position:relative;z-index:1;text-align:center;line-height:1;margin-top:-14px}
header .petit{font-family:Anton;font-size:62px;color:#E00411;letter-spacing:1px;position:relative;z-index:2}
header .grand{font-family:Anton;font-size:${grand.length > 7 ? 150 : 172}px;letter-spacing:2px;line-height:1.02}
header .graff{font-family:Graffiti;font-size:80px;color:${graffCouleur};margin-top:-46px;position:relative;line-height:1.1}
header .periode{font-size:34px;letter-spacing:2px;text-transform:uppercase;opacity:.85;margin-top:4px;line-height:1.1}
.slogan{position:absolute;z-index:1;left:0;right:0;bottom:44px;text-align:center;font-family:Graffiti;font-size:44px;color:${graffCouleur}}
${cssEnPlus}
</style></head><body>
<div class="trait t1"></div><div class="trait t2"></div><div class="trait t3"></div><div class="trait t4"></div><div class="trait t5"></div>
<div class="points p1"></div><div class="points p2"></div>
<div class="haut"><img src="${logoAsvg()}" alt=""><span class="saison">saison ${esc(saisonLabel(saison).replace(/20(\d\d)/g, '$1'))}</span></div>
<header><div class="petit">${esc(petit)}</div><div class="grand">${esc(grand)}</div><div class="graff">${esc(graff)}</div>${periode ? `<div class="periode">${esc(periode)}</div>` : ''}</header>
${corps}
${th.slogan ? `<div class="slogan">${esc(th.slogan)}</div>` : ''}
<script>
// noms trop longs : police réduite jusqu'à tenir sur la place prévue
document.fonts.ready.then(() => { for (const el of document.querySelectorAll('.ajuste, .ajuste-h')) { const h = el.classList.contains('ajuste-h'); let t = parseFloat(getComputedStyle(el).fontSize); while ((el.scrollWidth > el.clientWidth + 1 || (h && el.scrollHeight > el.clientHeight + 2)) && t > 20) el.style.fontSize = --t + 'px'; } });
</script></body></html>`;
}

// Lignes « bandeau noir (date · lieu) + équipes de part et d'autre d'un pavé central » (résultats et récapitulatif)
function cartesLignes(lignes, { style, couleur, centre, slogan }) {
  const c = ACCENT[couleur] || ACCENT.rouge;
  const sombre = style === 'sombre';
  const n = lignes.length;
  const haut = 540, bas = slogan ? 120 : 60;
  const zone = HAUTEUR - haut - bas;
  const hL = Math.min(190, Math.floor((zone - (n - 1) * 26) / n));
  const equipe = (e, cote) => `<div class="eq ${cote}">${logoDe(e) ? `<img src="${logoDe(e)}" alt="">` : ''}<div class="nom ajuste">${esc(e.nom.toUpperCase())}</div></div>`;
  const cartes = lignes.map(l => `<div class="ligne" style="height:${hL}px">
    <div class="bandeau"><span>${esc(dateCourte(l.date).toUpperCase())}${l.heure ? ` · ${esc(heureTxt(l.heure).toUpperCase())}` : ''}</span><span class="lieu">${esc(l.lieu.toUpperCase())}</span></div>
    <div class="corps">${equipe(l.dom, 'g')}<div class="pave">${centre(l)}</div>${equipe(l.ext, 'd')}</div></div>`).join('');
  const cssL = `
main{position:absolute;z-index:1;left:60px;right:60px;top:${haut}px;height:${zone}px;display:flex;flex-direction:column;justify-content:flex-start;gap:26px}
.ligne{display:flex;flex-direction:column;filter:drop-shadow(0 8px 14px rgba(0,0,0,${sombre ? .5 : .16}))}
.bandeau{display:flex;justify-content:space-between;gap:20px;background:#111;color:#fff;font-size:${hL > 160 ? 26 : 22}px;padding:6px 18px;letter-spacing:1px;margin-right:60px}
.bandeau .lieu{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.corps{flex:1;display:flex;align-items:stretch;background:${sombre ? '#222' : '#fff'}}
.eq{flex:1;min-width:0;display:flex;align-items:center;gap:14px;padding:0 18px}
.eq.d{flex-direction:row-reverse}
.eq img{height:${Math.min(84, hL - 60)}px;max-width:130px;object-fit:contain;flex:none}
.nom{flex:1;font-family:Anton;font-size:${hL > 160 ? 50 : 42}px;line-height:1.25;text-align:center;white-space:nowrap;overflow:hidden}
.pave{flex:none;width:200px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${c.pave};color:${c.paveTxt};clip-path:polygon(0 0,100% 0,84% 100%,16% 100%);line-height:1}
.pave .score{font-family:Anton;font-size:${hL > 160 ? 70 : 58}px;letter-spacing:2px}
.pave .vs{font-family:Graffiti;font-size:${hL > 160 ? 64 : 52}px}
.pave .cat{font-family:Oswald;font-size:${hL > 160 ? 22 : 19}px;letter-spacing:1px;margin-top:2px}
.pave.perdu{background:${sombre ? '#555' : '#777'};color:#fff}`;
  return { html: `<main>${cartes}</main>`, css: cssL };
}

export function htmlResultats({ fed, lignes, saison, style = 'clair', couleur = COULEUR_DEFAUT[fed], theme = 'saison', page: pg = '' }) {
  const dates = [...new Set(lignes.map(l => l.date))].sort();
  const { html, css: cssL } = cartesLignes(lignes, {
    style, couleur, slogan: THEMES[theme]?.slogan,
    centre: l => `<span class="score">${l.sd}-${l.se}</span><span class="cat">${esc(l.categorie)}</span>`,
  });
  // pavé gris pour une défaite
  let i = 0;
  const corps2 = html.replace(/<div class="pave">/g, () => `<div class="pave${lignes[i++].gagne ? '' : ' perdu'}">`);
  return page({ style, couleur, theme, saison, petit: 'RÉSULTATS', grand: lignes.length > 1 ? 'MATCHS' : 'MATCH',
    graff: fed === 'FFVB' ? 'championnats ffvb' : 'championnat fsgt', periode: `${periodeTexte(dates)}${pg ? ` · ${pg}` : ''}`, corps: corps2, cssEnPlus: cssL });
}

export function htmlRecap({ lignes, saison, style = 'clair', couleur = 'rouge', theme = 'saison', page: pg = '' }) {
  const dates = [...new Set(lignes.map(l => l.date))].sort();
  const weekend = dates.every(d => [0, 6].includes(weekday(d)));
  const { html, css: cssL } = cartesLignes(lignes, {
    style, couleur, slogan: THEMES[theme]?.slogan,
    centre: l => `<span class="vs">vs</span><span class="cat">${esc(l.categorie)}</span>`,
  });
  return page({ style, couleur, theme, saison, petit: weekend ? 'WEEK-END DE' : 'SEMAINE DE', grand: 'MATCHS',
    graff: 'à domicile & extérieur', periode: `${periodeTexte(dates)}${pg ? ` · ${pg}` : ''}`, corps: html, cssEnPlus: cssL });
}

// Affiche d'un match : équipes face à face, « vs » graffiti, puis deux rubans rouges (date et heure, salle)
export function htmlAffiche({ ligne: l, saison, style = 'clair', couleur = 'rouge', theme = 'saison' }) {
  const c = ACCENT[couleur] || ACCENT.rouge;
  const sombre = style === 'sombre';
  const weekend = [0, 6].includes(weekday(l.date));
  const cote = e => logoDe(e) ? `<div class="cote"><img src="${logoDe(e)}" alt=""><div class="nom ajuste-h">${esc(e.nom.toUpperCase())}</div></div>`
    : `<div class="cote"><div class="nom grand-nom ajuste-h">${esc(e.nom.toUpperCase())}</div></div>`;
  const corps = `<section class="face">${cote(l.dom)}<div class="milieu"><span class="vs">vs</span><span class="cat">${esc(l.categorie)}</span></div>${cote(l.ext)}</section>
<div class="ruban r1"><span>${esc(`${dateLongue(l.date)}${l.heure ? ' ' + heureTxt(l.heure) : ''}`.toUpperCase())}</span></div>
<div class="ruban r2"><span class="ajuste">${esc(l.lieu.toUpperCase())}</span></div>`;
  const cssA = `
.face{position:absolute;z-index:1;left:40px;right:40px;top:560px;height:330px;display:flex;align-items:center;gap:10px}
.cote{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:18px}
.cote img{height:170px;max-width:300px;object-fit:contain}
.cote .grand-nom{height:308px;font-size:84px;line-height:1.05}
.cote .nom{width:100%;height:120px;font-family:Anton;font-size:62px;line-height:1.05;text-align:center;overflow:hidden;display:flex;align-items:center;justify-content:center;overflow-wrap:anywhere}
.milieu{flex:none;width:200px;display:flex;flex-direction:column;align-items:center}
.milieu .vs{font-family:Graffiti;font-size:150px;line-height:.9;color:${sombre ? '#fff' : '#111'}}
.milieu .cat{font-family:Anton;font-size:40px;letter-spacing:1px}
.ruban{position:absolute;z-index:1;background:#E00411;color:#fff;font-family:Anton;letter-spacing:1px;display:flex;align-items:center;padding:0 34px;white-space:nowrap;overflow:hidden}
.ruban span{display:block;max-width:100%;overflow:hidden}
.r1{left:0;top:960px;height:86px;font-size:52px;max-width:860px}
.r2{right:0;top:1066px;height:86px;font-size:46px;max-width:1000px;justify-content:flex-end}`;
  return page({ style, couleur, theme, saison, petit: weekend ? 'WEEK-END DE' : `${JOURS[weekday(l.date)].toUpperCase()} :`, grand: 'MATCH',
    graff: l.competition, corps, cssEnPlus: cssA });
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
      images.push({ fed, fichiers, matchs: p.length });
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
