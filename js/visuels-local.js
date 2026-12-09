// Visuels fabriqués sur le téléphone (sans attendre le robot GitHub) : mêmes gabarits que le robot (visuels-gabarits.js).
// La page HTML de chaque image est mise en page dans un cadre invisible de 1080×1350 (polices chargées, noms trop longs
// réduits), puis dessinée dans un canevas via une image SVG <foreignObject> et exportée en PNG.
// Fonctionne avec Chrome (Android, ordinateur) ; Safari (iPhone) rend mal ce procédé : l'appli y garde le robot GitHub.
import * as C from './core.js';
import { configurerRessources, LARGEUR, HAUTEUR, nbMatchs, lignesResultats, lignesAnnonces, htmlResultats, htmlRecap, htmlAffiche, paquets, themeDu } from './visuels-gabarits.js';

const enDataUri = async url => {
  try {
    const r = await fetch(url);
    if (!r.ok) return '';
    const b = await r.blob();
    return await new Promise((ok, ko) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = ko; f.readAsDataURL(b); });
  } catch { return ''; }
};

// Polices et logo du club, une seule fois
let base = null;
function ressourcesDeBase() {
  return base ||= (async () => {
    const [anton, o4, o6, graff, logo] = await Promise.all(['fonts/anton.woff2', 'fonts/oswald-400.woff2', 'fonts/oswald-600.woff2', 'fonts/sedgwick.woff2', 'icons/logo-asvg.png'].map(enDataUri));
    if (!anton || !logo) { base = null; throw new Error('polices ou logo introuvables (connexion ?)'); }
    return {
      css: `@font-face{font-family:Anton;src:url(${anton})}
@font-face{font-family:Oswald;font-weight:400;src:url(${o4})}
@font-face{font-family:Oswald;font-weight:600;src:url(${o6})}
@font-face{font-family:Graffiti;src:url(${graff})}`,
      logoAsvg: logo,
    };
  })();
}
// Logos des clubs adverses (logos/<clé>.png|jpg|webp), chargés à la demande
const logos = new Map();
async function chargerLogos(noms) {
  const cles = [...new Set([...noms].map(C.cleLogo).filter(k => k && !logos.has(k)))];
  await Promise.all(cles.map(async k => {
    let d = '';
    for (const x of ['png', 'jpg', 'webp']) { d = await enDataUri(C.distant(`logos/${k}.${x}`)); if (d.startsWith('data:image/')) break; d = ''; }
    logos.set(k, d);
  }));
}
// Lignes calculées deux fois : d'abord pour connaître les logos à charger, puis avec les logos
async function avecLogos(calcul) {
  const noms = new Set();
  configurerRessources({ logoClub: n => { noms.add(n); return ''; } });
  calcul();
  await chargerLogos(noms);
  configurerRessources({ logoClub: n => logos.get(C.cleLogo(n)) || '' });
  return calcul();
}

// HTML → PNG (Blob)
async function enPng(html) {
  const cadre = document.createElement('iframe');
  cadre.setAttribute('aria-hidden', 'true');
  cadre.style.cssText = `position:fixed;left:-${LARGEUR * 3}px;top:0;width:${LARGEUR}px;height:${HAUTEUR}px;border:0;pointer-events:none`;
  const charge = new Promise(ok => { cadre.onload = ok; });
  cadre.srcdoc = html;
  document.body.appendChild(cadre);
  try {
    await charge;
    const d = cadre.contentDocument;
    await d.fonts.ready;
    await new Promise(ok => setTimeout(ok, 80)); // ajustement des noms trop longs (script de la page, après les polices)
    d.querySelectorAll('script').forEach(s => s.remove());
    const xhtml = new XMLSerializer().serializeToString(d.documentElement);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGEUR}" height="${HAUTEUR}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const img = new Image();
    img.decoding = 'sync';
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    await new Promise(ok => setTimeout(ok, 60)); // polices intégrées à l'image SVG
    const toile = document.createElement('canvas');
    toile.width = LARGEUR; toile.height = HAUTEUR;
    const ctx = toile.getContext('2d');
    ctx.drawImage(img, 0, 0, LARGEUR, HAUTEUR);
    return await new Promise((ok, ko) => toile.toBlob(b => b ? ok(b) : ko(new Error('export PNG impossible')), 'image/png'));
  } finally { cadre.remove(); }
}

/**
 * type : 'annonces' (semaine du lundi donné : récapitulatif(s) puis une affiche par match) ou 'resultats' (semaine du lundi donné, FSGT puis FFVB).
 * equipes : codes des équipes du club (vide = tout le club). Renvoie [{ titre, nom, blob }].
 */
export async function creerVisuels({ type, lundi, equipes = [], saisonData, resultats, config, style = 'clair', couleur = 'rouge', progression = () => {} }) {
  const r = await ressourcesDeBase();
  configurerRessources({ css: r.css, logoAsvg: r.logoAsvg });
  const cfg = { ...config, visuels: { ...(config.visuels || {}), equipes } };
  const fin = C.addDays(lundi, 6);
  const saison = saisonData.saison;
  const suffixe = equipes.length === 1 ? '-' + C.norm(saisonData.equipes.find(e => e.code === equipes[0])?.court || '').replace(/[^a-z0-9]+/g, '-') : '';
  const aFaire = [];
  if (type === 'annonces') {
    const theme = themeDu(C.addDays(lundi, 3), cfg);
    const lignes = await avecLogos(() => lignesAnnonces({ saisonData, config: cfg, debut: lundi, fin }));
    const pq = paquets(lignes);
    pq.forEach((p, i) => aFaire.push({
      titre: `Récapitulatif${pq.length > 1 ? ` ${i + 1}/${pq.length}` : ''} · ${p.length} match(s)`,
      nom: `ASVG-annonces-${lundi}${suffixe}${pq.length > 1 ? `-${i + 1}` : ''}.png`,
      html: () => htmlRecap({ lignes: p, saison, style, couleur, theme, page: pq.length > 1 ? `${i + 1}/${pq.length}` : '' }),
    }));
    for (const l of lignes) aFaire.push({
      titre: `${C.fmtDateCourt(l.date)}${l.heure ? ' ' + C.fmtHeure(l.heure) : ''} · ${l.categorie} · ${l.dom.nom} – ${l.ext.nom}`,
      nom: `ASVG-match-${l.date}-${C.norm(`${l.dom.nom}-${l.ext.nom}`).replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.png`,
      html: () => htmlAffiche({ ligne: l, saison, style, couleur, theme }),
    });
  } else {
    // résultats : thème de la semaine qui suit, comme le robot
    const theme = themeDu(C.addDays(lundi, 10), cfg);
    for (const fed of ['FSGT', 'FFVB']) {
      const lignes = await avecLogos(() => lignesResultats({ saisonData, resultats, config: cfg, fed, debut: lundi, fin }));
      const pq = paquets(lignes);
      pq.forEach((p, i) => aFaire.push({
        titre: `${fed} · ${nbMatchs(p)} match(s)${pq.length > 1 ? ` · ${i + 1}/${pq.length}` : ''}`,
        nom: `ASVG-resultats-${fed}-${lundi}${suffixe}${pq.length > 1 ? `-${i + 1}` : ''}.png`,
        html: () => htmlResultats({ fed, lignes: p, saison, style, couleur, theme, page: pq.length > 1 ? `${i + 1}/${pq.length}` : '' }),
      }));
    }
  }
  const out = [];
  for (const [i, x] of aFaire.entries()) {
    progression(i, aFaire.length);
    out.push({ titre: x.titre, nom: x.nom, blob: await enPng(x.html()) });
  }
  return out;
}
