// Synchronisation avec volley34.fr (lancé par la GitHub Action, ou à la main : npm run sync)
// Produit : data/saison-XXXX.json, data/gymnases.json, data/changements.json, data/meta.json, ics/*.ics
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VOLLEY34, SITE_URL, norm, cleanSpaces, courtNom, parseNetDate, parisParts, todayParis, saisonCourante,
  construireICS, saisonLabel, matchsAnnules,
} from '../js/core.js';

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
    lat: lat || null, lon: lon || null, plan: g.PlanAcces || '', terrains: g.Terrains || null,
    verification: v.verification || null,
  };
}).sort((a, b) => a.code.localeCompare(b.code));
const gymParNom = new Map(gymnases.map(g => [norm(g.nomComplet), g.code]));

// --- Équipes du club ---
const equipesApi = await post('Equipes.asmx/GetListByTypeCpn', '{ typeCompetition:"",saison:0}');
const equipesClub = new Map(equipesApi.filter(e => e.CodeClub === CLUB).map(e => [e.CodeEquipe, cleanSpaces(e.NomEquipe)]));

// --- Calendrier : septembre → juillet ---
const mois = [];
for (let i = 0; i < 11; i++) { const m = ((8 + i) % 12) + 1; mois.push({ m, y: m >= 9 ? saison - 1 : saison }); }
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
  const debut = parseNetDate(e.CalendarEventStartDate);
  const { date, heure } = parisParts(debut);
  const lieu = cleanSpaces(e.CalendarEventPlace);
  return {
    code: e.MatchCode, comp: e.TypeCompetition || 'CH', date, heure,
    dom: { code: e.EquipeLocauxCode, nom: cleanSpaces(e.NomLocaux) },
    ext: { code: e.EquipeVisiteursCode, nom: cleanSpaces(e.NomVisiteurs) },
    lieu, gym: gymParNom.get(norm(lieu)) || null,
    fdm: e.FDM ? VOLLEY34 + e.FDM : '',
    reporte: !!e.MatchReporte,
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

const inconnus = [...new Set(club.filter(m => !m.gym).map(m => m.lieu))];
if (inconnus.length) console.warn('Salles inconnues :', inconnus);

// --- Détection des changements (reports) ---
const fSaison = path.join(DATA, `saison-${saison}.json`);
const avant = readJson(fSaison, null);
const fChg = path.join(DATA, 'changements.json');
const changements = readJson(fChg, []);
const aujourdhui = todayParis();
const majParCode = new Map((avant?.matchs || []).map(m => [m.code, m.maj]));
if (avant) {
  const ancien = new Map(avant.matchs.map(m => [m.code, m]));
  for (const m of club) {
    const a = ancien.get(m.code);
    if (!a) { changements.push({ detecte: aujourdhui, code: m.code, type: 'nouveau', apres: { date: m.date, heure: m.heure, lieu: m.lieu }, match: `${m.dom.nom} – ${m.ext.nom}` }); majParCode.set(m.code, aujourdhui); continue; }
    if (a.date !== m.date || a.heure !== m.heure || a.lieu !== m.lieu || a.dom.code !== m.dom.code) {
      changements.push({ detecte: aujourdhui, code: m.code, type: 'modifie', avant: { date: a.date, heure: a.heure, lieu: a.lieu }, apres: { date: m.date, heure: m.heure, lieu: m.lieu }, match: `${m.dom.nom} – ${m.ext.nom}` });
      majParCode.set(m.code, aujourdhui);
    }
  }
  for (const a of avant.matchs) if (!club.some(m => m.code === a.code)) changements.push({ detecte: aujourdhui, code: a.code, type: 'supprime', avant: { date: a.date, heure: a.heure, lieu: a.lieu }, match: `${a.dom.nom} – ${a.ext.nom}` });
}
for (const m of club) m.maj = majParCode.get(m.code) || `${saison - 1}-09-01`;
club.sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));

const equipes = [...equipesClub].map(([code, nom]) => ({ code, nom, court: courtNom(nom) })).sort((a, b) => a.court.localeCompare(b.court, 'fr'));
const sortie = { saison, equipes, matchs: club, adverses };
const changeSaison = writeIfChanged(fSaison, JSON.stringify(sortie, null, 1) + '\n');
writeIfChanged(path.join(DATA, 'gymnases.json'), JSON.stringify(gymnases, null, 1) + '\n');
writeJson(fChg, changements);

// --- Fichiers iCalendar publiés (sans aucune donnée personnelle) ---
const config = readJson(path.join(DATA, 'config.json'), {});
const libelles = new Map(Object.entries(config.equipes || {}));
const gymMap = new Map(gymnases.map(g => [g.code, g]));
const annules = matchsAnnules(config, new Map(club.map(m => [m.code, m])));
const base = { gymnases: gymMap, codesAsvg, equipes: libelles, annules };
for (const e of equipes) {
  writeIfChanged(path.join(ICS, `${e.code}.ics`), construireICS({ ...base, equipe: e.code, nom: `ASVG ${e.court}`, matchs: club.filter(m => m.dom.code === e.code || m.ext.code === e.code) }));
}
writeIfChanged(path.join(ICS, 'ASVG.ics'), construireICS({ ...base, nom: 'ASVG – tous les matchs', matchs: club }));

// --- Méta ---
const fMeta = path.join(DATA, 'meta.json');
const meta = readJson(fMeta, { saisons: [] });
meta.saisonCourante = saison;
meta.saisons = [...new Set([...(meta.saisons || []), saison])].sort();
meta.derniereVerif = aujourdhui;
if (changeSaison || !meta.derniereMaj) meta.derniereMaj = aujourdhui;
meta.site = SITE_URL;
writeJson(fMeta, meta);

console.log(`${club.length} matchs ASVG, ${adverses.length} matchs adverses, ${equipes.length} équipes, ${changements.length} changements enregistrés.`);
