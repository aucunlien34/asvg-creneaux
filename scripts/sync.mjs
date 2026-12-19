// Synchronisation avec volley34.fr (lancé par la GitHub Action, ou à la main : npm run sync)
// Produit : data/saison-XXXX.json, data/gymnases.json, data/changements.json, data/meta.json, ics/*.ics
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VOLLEY34, SITE_URL, norm, cleanSpaces, courtNom, parseNetDate, parisParts, todayParis, saisonCourante,
  construireICS, saisonLabel, matchsAnnules, cleLogo, matchsAmicaux,
} from '../js/core.js';
import { decouvrirPoules, chargerFfvb } from './ffvb.mjs';
import { resultatsVolley34 } from './volley34-resultats.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const ICS = path.join(ROOT, 'ics');
const CLUB = 'ASVG';

const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJson = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1) + '\n');
const writeIfChanged = (f, s) => { if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== s) { fs.writeFileSync(f, s); return true; } return false; };

async function post(service, body) {
  for (let essai = 1; ; essai++) {
    try {
      const r = await fetch(`${VOLLEY34}/WebServices/${service}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body,
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).d;
    } catch (e) {
      if (essai >= 3) throw new Error(`${service} : ${e.message}`);
      await new Promise(res => setTimeout(res, 3000 * essai));
    }
  }
}

const saison = Number(process.argv[2]) || saisonCourante();
console.log(`Saison ${saisonLabel(saison)}`);
fs.mkdirSync(ICS, { recursive: true });

// --- Gymnases (+ corrections vérifiées à la main) ---
const verif = readJson(path.join(DATA, 'gymnases-verif.json'), {});
const gymsRaw = await post('Gymnases.asmx/GetMapsMarker', '');
const gymnases = gymsRaw.map(g => {
  const [lat, lon] = String(g.GPS || '').split('|').map(Number);
  const v = verif[g.GymnaseCode] || {};
  return {
    code: g.GymnaseCode, nom: cleanSpaces(g.Nom), nomComplet: cleanSpaces(g.NomComplet),
    adresse: cleanSpaces(v.adresse ?? g.Adresse).replace(/,+$/, ''), cp: g.CP, ville: cleanSpaces(g.Ville),
    lat: v.lat ?? (lat || null), lon: v.lon ?? (lon || null), plan: g.PlanAcces || '', terrains: g.Terrains || null,
    verification: v.verification || null,
  };
}).sort((a, b) => a.code.localeCompare(b.code));
const gymParNom = new Map(gymnases.map(g => [norm(g.nomComplet), g.code]));

// --- Équipes du club ---
const equipesApi = await post('Equipes.asmx/GetListByTypeCpn', '{ typeCompetition:"",saison:0}');
const equipesClub = new Map(equipesApi.filter(e => e.CodeClub === CLUB).map(e => [e.CodeEquipe, cleanSpaces(e.NomEquipe)]));

// --- Calendrier : septembre → juillet ---
const mois = [];
// volley34 range les matchs à leur date retenue (FinalDate) : on lit aussi l'année d'avant (dates mal saisies)
for (let i = 0; i < 24; i++) { const m = ((8 + i) % 12) + 1; mois.push({ m, y: saison - 2 + Math.floor((8 + i) / 12) }); }
const events = [];
for (const { m, y } of mois) {
  const d = await post('Calendriers.asmx/GetCalendar',
    `{ month:${m}, year:${y}, match:true, tournoi:true, federaux:true, reunion:true, autre:true, saison: ${saison}, equipeCode:""}`);
  events.push(...d);
}
const vus = new Set();
const brut = events.filter(e => e.CalendarEventType === 'M' && e.MatchCode && !vus.has(e.MatchCode) && vus.add(e.MatchCode));
const estClub = (code, nom) => (code || '').startsWith(CLUB) || /^ASVG\//i.test(nom || '');

function versMatch(e) {
  // FinalDate = date retenue après report ; CalendarEventStartDate = date d'origine
  const origine = parseNetDate(e.CalendarEventStartDate);
  const debut = parseNetDate(e.FinalDate || e.CalendarEventStartDate);
  // date hors de la saison (faute de saisie sur volley34) : reprise telle quelle, signalée dans le Calendrier
  const douteux = parisParts(debut).date < `${saison - 1}-08-01` || parisParts(debut).date > `${saison}-07-31`;
  const { date, heure } = parisParts(debut);
  const lieu = cleanSpaces(e.CalendarEventPlace);
  return {
    code: e.MatchCode, comp: e.TypeCompetition || 'CH', date, heure,
    dom: { code: e.EquipeLocauxCode, nom: cleanSpaces(e.NomLocaux) },
    ext: { code: e.EquipeVisiteursCode, nom: cleanSpaces(e.NomVisiteurs) },
    lieu, gym: gymParNom.get(norm(lieu)) || null,
    fdm: e.FDM ? VOLLEY34 + e.FDM : '',
    reporte: !!e.MatchReporte || +debut !== +origine,
    dateOrigine: parisParts(origine).date,
    ...(douteux ? { dateDouteuse: true } : {}),
  };
}
const club = brut.filter(e => estClub(e.EquipeLocauxCode, e.NomLocaux) || estClub(e.EquipeVisiteursCode, e.NomVisiteurs)).map(versMatch);
for (const m of club) for (const t of [m.dom, m.ext]) if (estClub(t.code, t.nom) && !equipesClub.has(t.code)) equipesClub.set(t.code, t.nom);
const codesAsvg = new Set(equipesClub.keys());
const adversairesCodes = new Set(club.flatMap(m => [m.dom.code, m.ext.code]).filter(c => !codesAsvg.has(c)));
// Matchs des adversaires (pour savoir s'ils sont déjà pris quand on propose un report)
const adverses = brut.filter(e => !club.some(m => m.code === e.MatchCode) && (adversairesCodes.has(e.EquipeLocauxCode) || adversairesCodes.has(e.EquipeVisiteursCode)))
  .map(e => { const m = versMatch(e); return { code: m.code, date: m.date, heure: m.heure, dom: m.dom.code, ext: m.ext.code }; })
  .sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));

// --- Logos des clubs FSGT adverses (fournis par volley34) : logos/<clé>.png, téléchargés une seule fois ---
const LOGOS = path.join(ROOT, 'logos');
fs.mkdirSync(LOGOS, { recursive: true });
{
  const aCharger = new Map();
  for (const e of brut) for (const [nom, url] of [[e.NomLocaux, e.LogoLocaux], [e.NomVisiteurs, e.LogoVisiteurs]]) {
    const k = cleLogo(nom);
    if (k && k !== 'v34-asvg' && url && !aCharger.has(k) && !['png', 'jpg', 'webp'].some(x => fs.existsSync(path.join(LOGOS, `${k}.${x}`)))) aCharger.set(k, url.replace(/^http:/, 'https:'));
  }
  let n = 0;
  for (const [k, url] of aCharger) {
    try {
      const r = await fetch(url);
      const type = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\/(png|jpeg)/.test(type)) continue;
      fs.writeFileSync(path.join(LOGOS, `${k}.${type.includes('png') ? 'png' : 'jpg'}`), Buffer.from(await r.arrayBuffer()));
      n++;
    } catch { /* logo indisponible : nom seul sur les visuels */ }
  }
  if (n) console.log(`Logos volley34 : ${n} nouveau(x)`);
}

const inconnus = [...new Set(club.filter(m => !m.gym).map(m => m.lieu))];
if (inconnus.length) console.warn('Salles inconnues :', inconnus);
for (const m of club) Object.assign(m, { fed: 'FSGT', occupation: 1 });

// --- FFVB : comité de l'Hérault (PTLR34), Ligue Occitanie (LILR), coupes de France jeunes (ACJEUNES) ---
const FFVB = { entites: ['PTLR34', 'LILR', 'ACJEUNES'], clubNo: '0340040' };
const fPoules = path.join(DATA, 'ffvb-poules.json');
const fSallesFfvb = path.join(DATA, 'salles-ffvb.json');
const avantSaison = readJson(path.join(DATA, `saison-${saison}.json`), null);
let equipesFfvb = (avantSaison?.equipes || []).filter(e => e.fed === 'FFVB');
let matchsFfvb = (avantSaison?.matchs || []).filter(m => m.fed === 'FFVB');
let sallesFfvb = new Map(readJson(fSallesFfvb, []).map(s => [s.code, s]));
const fResultats = path.join(DATA, `resultats-${saison}.json`);
const resultatsAvant = readJson(fResultats, { equipes: {} }).equipes || {};
let resultatsFfvb = new Map(Object.entries(resultatsAvant).filter(([c]) => c.startsWith('FFVB-')));
// Phases terminées (1re phase départementale…) : la FFVB retire leurs pages, on les garde dans data/ffvb-archives-<saison>.json
const fArchives = path.join(DATA, `ffvb-archives-${saison}.json`);
const archives = readJson(fArchives, { saison, poules: {} });
function archiverPoule({ codent, poule }) {
  const cle = `${codent}|${poule}`;
  const matchs = matchsFfvb.filter(m => m.poule === poule && m.codent === codent);
  const resultats = {};
  for (const [code, entrees] of resultatsFfvb) {
    const e = entrees.filter(x => x.source?.includes(`codent=${codent}&poule=${poule}`));
    if (e.length) resultats[code] = e;
  }
  const codes = new Set([...matchs.flatMap(m => [m.dom.code, m.ext.code]), ...Object.keys(resultats)]);
  const equipes = equipesFfvb.filter(e => codes.has(e.code));
  if (!matchs.length && !Object.keys(resultats).length) return;
  const avant = archives.poules[cle];
  const entree = { archive: avant?.archive || todayParis(), equipes, matchs, resultats };
  if (JSON.stringify(avant) === JSON.stringify(entree)) return;
  archives.poules[cle] = entree;
  writeJson(fArchives, archives);
  console.log(`FFVB : poule ${poule} ${avant ? 'archive mise à jour' : 'terminée, archivée'} (${matchs.length} matchs)`);
}
// les phases archivées s'ajoutent à la phase en cours : matchs, résultats (phase en cours d'abord), équipes sans suite
function ajouterArchives() {
  for (const a of Object.values(archives.poules)) {
    const codes = new Set(matchsFfvb.map(m => m.code));
    matchsFfvb.push(...a.matchs.filter(m => !codes.has(m.code)));
    for (const [code, entrees] of Object.entries(a.resultats)) {
      const actuel = resultatsFfvb.get(code) || [];
      resultatsFfvb.set(code, [...actuel, ...entrees.filter(e => !actuel.some(x => x.source === e.source))]);
    }
    for (const e of a.equipes) if (!equipesFfvb.some(x => x.code === e.code)) equipesFfvb.push(e);
  }
}
try {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.js')).default;
  let poules = readJson(fPoules, null);
  // les poules changent entre phases : redécouverte une fois par jour
  if (!poules || poules.saison !== saison || poules.verifie !== todayParis()) {
    const trouvees = await decouvrirPoules({ ...FFVB, saisonFfvb: `${saison - 1}/${saison}` });
    // poule disparue (phase terminée : la FFVB vide ses pages) : ses matchs, résultats et classement sont archivés
    if (trouvees.length && poules?.saison === saison) {
      const cle = p => p.poule ? `${p.codent}|${p.poule}` : `${p.codent}|${p.division}`;
      const nouvelles = new Set(trouvees.map(cle));
      for (const p of poules.poules.filter(p => p.poule && !nouvelles.has(cle(p)))) archiverPoule(p);
    }
    poules = { saison, verifie: todayParis(), poules: trouvees.length ? trouvees : (poules?.saison === saison ? poules.poules : []) };
    writeJson(fPoules, poules);
  }
  const r = await chargerFfvb({ saison, clubNo: FFVB.clubNo, poules: poules.poules, anciennesSalles: sallesFfvb, gymDomicile: 'GIGEAN', pdfjs, annuaire: readJson(path.join(DATA, 'salles-herault.json'), []) });
  // poule encore listée mais dont la FFVB a vidé le calendrier : on archive ce qu'on avait avant de le remplacer
  for (const p of poules.poules.filter(p => p.poule)) {
    const avaitDes = matchsFfvb.some(m => m.poule === p.poule && m.codent === p.codent);
    if (avaitDes && !r.matchs.some(m => m.poule === p.poule && m.codent === p.codent)) archiverPoule(p);
  }
  if (r.matchs.length || !matchsFfvb.length) { equipesFfvb = r.equipes; matchsFfvb = r.matchs; sallesFfvb = r.salles; resultatsFfvb = r.resultats; }
  ajouterArchives();
  console.log(`FFVB : ${poules.poules.map(p => p.poule || p.division).join(', ')} → ${equipesFfvb.length} équipes, ${matchsFfvb.length} matchs`);
} catch (e) {
  console.warn(`FFVB indisponible, données précédentes conservées : ${e.message}`);
}
// salle FFVB non localisée : GPS de la même salle dans la base volley34 si elle y figure
const motsSalle = t => cleanSpaces(String(t)).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 5 && !/^(gymnase|salle|halle|halles|sports|palais|complexe|sportif)$/.test(w));
// corrections vérifiées à la main (data/gymnases-verif.json), prioritaires
for (const s of sallesFfvb.values()) {
  const v = verif[s.code];
  if (v) Object.assign(s, Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)));
}
for (const s of sallesFfvb.values()) {
  if (s.lat) continue;
  const g = gymnases.find(g => g.lat && norm(g.ville) === norm(s.ville) && motsSalle(g.nom).some(w => motsSalle(s.nom).includes(w)));
  if (g) Object.assign(s, { lat: g.lat, lon: g.lon, verification: `Adresse de l'annuaire FFVB ; GPS de la base volley34 (${g.nomComplet})` });
}
writeIfChanged(fSallesFfvb, JSON.stringify([...sallesFfvb.values()].sort((a, b) => a.code.localeCompare(b.code)), null, 1) + '\n');
for (const e of equipesFfvb) equipesClub.set(e.code, e.nom);
for (const e of equipesFfvb) codesAsvg.add(e.code);
club.push(...matchsFfvb.map(m => { const c = { ...m }; delete c.maj; return c; }));
gymnases.push(...[...sallesFfvb.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))); // ordre fixe : sinon chaque robot republie

// --- Détection des changements (reports) ---
const fSaison = path.join(DATA, `saison-${saison}.json`);
const avant = readJson(fSaison, null);
const fChg = path.join(DATA, 'changements.json');
const changements = readJson(fChg, []);
const aujourdhui = todayParis();
const majParCode = new Map((avant?.matchs || []).map(m => [m.code, m.maj]));
if (avant) {
  const ancien = new Map(avant.matchs.map(m => [m.code, m]));
  const equipesAvant = new Set((avant.equipes || []).map(e => e.code));
  for (const m of club) {
    const a = ancien.get(m.code);
    if (!a && ![m.dom.code, m.ext.code].some(c => equipesAvant.has(c))) { majParCode.set(m.code, aujourdhui); continue; } // équipe ajoutée à l'appli : pas un changement
    if (!a) { changements.push({ detecte: aujourdhui, code: m.code, type: 'nouveau', apres: { date: m.date, heure: m.heure, lieu: m.lieu }, match: `${m.dom.nom} – ${m.ext.nom}` }); majParCode.set(m.code, aujourdhui); continue; }
    if (a.date !== m.date || a.heure !== m.heure || a.lieu !== m.lieu || a.dom.code !== m.dom.code) {
      changements.push({ detecte: aujourdhui, code: m.code, type: 'modifie', avant: { date: a.date, heure: a.heure, lieu: a.lieu }, apres: { date: m.date, heure: m.heure, lieu: m.lieu }, match: `${m.dom.nom} – ${m.ext.nom}` });
      majParCode.set(m.code, aujourdhui);
    }
  }
  // un plateau dont seul le code d'équipe change (FP1A001-FP-1 → FP1A001-PF-1) n'est pas un match supprimé
  const base = c => c.split('-')[0];
  for (const a of avant.matchs) if (!club.some(m => m.code === a.code || (a.plateau && m.plateau && base(m.code) === base(a.code)))) changements.push({ detecte: aujourdhui, code: a.code, type: 'supprime', avant: { date: a.date, heure: a.heure, lieu: a.lieu }, match: `${a.dom.nom} – ${a.ext.nom}` });
}
for (const m of club) m.maj = majParCode.get(m.code) || `${saison - 1}-09-01`;
club.sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));

const infosFfvb = new Map(equipesFfvb.map(e => [e.code, e]));
const equipes = [...equipesClub].map(([code, nom]) => ({ code, nom, court: courtNom(nom), fed: 'FSGT', ...(infosFfvb.get(code) || {}) }))
  .sort((a, b) => (a.fed === 'FSGT' ? 0 : 1) - (b.fed === 'FSGT' ? 0 : 1) || a.court.localeCompare(b.court, 'fr'));
const sortie = { saison, equipes, matchs: club, adverses };
const changeSaison = writeIfChanged(fSaison, JSON.stringify(sortie, null, 1) + '\n');
writeIfChanged(path.join(DATA, 'gymnases.json'), JSON.stringify(gymnases, null, 1) + '\n');
writeJson(fChg, changements);

// --- Résultats et classements (toutes les équipes du club) ---
const resultats = {};
try {
  const fsgt = equipes.filter(e => e.fed === 'FSGT');
  const v34 = await resultatsVolley34(fsgt.map(e => e.nom));
  const fsgtMatchs = club.filter(m => m.fed === 'FSGT');
  for (const e of fsgt) {
    const entrees = v34.get(norm(e.nom)) || [];
    for (const en of entrees) {
      en.nomClassement = e.nom;
      // date et code du match : rencontre du calendrier avec les mêmes équipes
      const pris = new Set();
      for (const m of en.matchs) {
        const c = fsgtMatchs.find(x => !pris.has(x.code) && norm(x.dom.nom) === norm(m.dom) && norm(x.ext.nom) === norm(m.ext));
        if (c) { pris.add(c.code); Object.assign(m, { code: c.code, date: c.date, heure: c.heure }); }
      }
      en.matchs.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || a.journee.localeCompare(b.journee, 'fr', { numeric: true }));
      // autres matchs de la poule : limités aux équipes du classement, datés avec le calendrier complet volley34
      const noms = new Set(en.classement.map(r => norm(r.nom)));
      en.autres = (en.autres || []).filter(m => !noms.size || (noms.has(norm(m.dom)) && noms.has(norm(m.ext))));
      for (const m of en.autres) {
        const c = brut.find(x => !pris.has(x.MatchCode) && norm(x.NomLocaux) === norm(m.dom) && norm(x.NomVisiteurs) === norm(m.ext));
        if (c) { pris.add(c.MatchCode); const { date, heure } = parisParts(parseNetDate(c.FinalDate || c.CalendarEventStartDate)); Object.assign(m, { date, heure }); }
      }
      en.autres.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || a.journee.localeCompare(b.journee, 'fr', { numeric: true }));
    }
    if (entrees.length) resultats[e.code] = entrees;
  }
} catch (e) {
  console.warn(`Résultats volley34 indisponibles, précédents conservés : ${e.message}`);
  for (const [c, v] of Object.entries(resultatsAvant)) if (!c.startsWith('FFVB-')) resultats[c] = v;
}
for (const [c, v] of resultatsFfvb) resultats[c] = v;
const nbRes = Object.values(resultats).flat().reduce((n, x) => n + x.matchs.length, 0);
const changeResultats = writeIfChanged(fResultats, JSON.stringify({ saison, equipes: resultats }, null, 1) + '\n');
console.log(`Résultats : ${Object.keys(resultats).length} équipes, ${nbRes} matchs joués`);

// --- Fichiers iCalendar publiés (sans aucune donnée personnelle) ---
const config = readJson(path.join(DATA, 'config.json'), {});
const libelles = new Map(Object.entries(config.equipes || {}));
const gymMap = new Map(gymnases.map(g => [g.code, g]));
// matchs amicaux saisis dans l'appli (config.amicaux) : seulement dans les agendas, pas dans saison-XXXX.json
const avecAmis = [...club, ...matchsAmicaux(config, equipes, gymMap)];
const annules = matchsAnnules(config, new Map(avecAmis.map(m => [m.code, m])));
const base = { gymnases: gymMap, codesAsvg, equipes: libelles, annules };
for (const e of equipes) {
  writeIfChanged(path.join(ICS, `${e.code}.ics`), construireICS({ ...base, equipe: e.code, nom: `ASVG ${e.court}`, matchs: avecAmis.filter(m => m.dom.code === e.code || m.ext.code === e.code) }));
}
writeIfChanged(path.join(ICS, 'ASVG.ics'), construireICS({ ...base, nom: 'ASVG – tous les matchs', matchs: avecAmis }));

// --- Vacances scolaires (académie de Montpellier, zone C) : alertes dans les reports ---
try {
  const url = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records?where='
    + encodeURIComponent(`location="Montpellier" and end_date>"${saison - 2}-09-01"`) + '&order_by=start_date&limit=50&select=description,start_date,end_date,population';
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const vus = new Set();
  const vacances = [];
  for (const x of (await r.json()).results) {
    if (x.population === 'Enseignants') continue;
    // début = 1er jour sans classe ; end_date = reprise des cours (sauf pont d'un jour : début = fin)
    const debut = parisParts(new Date(x.start_date)).date;
    const reprise = new Date(new Date(x.end_date).getTime() - 864e5);
    const fin = parisParts(reprise).date < debut ? debut : parisParts(reprise).date;
    const cle = `${x.description}|${debut}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    vacances.push({ nom: cleanSpaces(x.description), debut, fin });
  }
  if (vacances.length) writeIfChanged(path.join(DATA, 'vacances.json'), JSON.stringify(vacances, null, 1) + '\n');
  console.log(`Vacances scolaires : ${vacances.length} périodes`);
} catch (e) {
  console.warn(`Vacances scolaires indisponibles, fichier précédent conservé : ${e.message}`);
}

// --- Méta ---
const fMeta = path.join(DATA, 'meta.json');
const meta = readJson(fMeta, { saisons: [] });
meta.saisonCourante = saison;
meta.saisons = [...new Set([...(meta.saisons || []), saison])].sort();
meta.derniereVerif = aujourdhui;
if (changeSaison || !meta.derniereMaj) meta.derniereMaj = aujourdhui;
// date et heure (Paris) du dernier changement des matchs ou des résultats, affichées sous la saison
if (changeSaison || changeResultats || !meta.donnees) { const p = parisParts(new Date()); meta.donnees = `${p.date}T${p.heure}`; }
meta.site = SITE_URL;
writeJson(fMeta, meta);

console.log(`${club.length} matchs (FSGT + FFVB), ${adverses.length} matchs adverses, ${equipes.length} équipes, ${changements.length} changements enregistrés.`);
