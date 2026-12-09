// Module partagé entre l'appli (navigateur) et le robot de synchro (Node).
// Aucune dépendance, aucun accès au DOM.

// Adresse du site : déduite de la page (navigateur) ou du dépôt GitHub (robot, GITHUB_REPOSITORY).
// Renommer le dépôt ne demande donc aucune modification ici (voir README, « Changer l'adresse de l'appli »).
const DEPOT = (typeof process !== 'undefined' && process.env?.GITHUB_REPOSITORY) || '';
const PAGE = typeof location !== 'undefined' && location.hostname?.endsWith('.github.io') ? location : null;
export const SITE_URL = PAGE ? `${PAGE.origin}/${PAGE.pathname.split('/')[1]}/`
  : DEPOT ? `https://${DEPOT.split('/')[0].toLowerCase()}.github.io/${DEPOT.split('/')[1]}/`
  : 'https://aucunlien34.github.io/asvg-creneaux/';
export const DEPOT_NOM = SITE_URL.split('/')[3];
// Appli des stores (Capacitor) : interface embarquée, données (data/, logos/, visuels/, ics/) lues sur GitHub Pages
export const NATIF = typeof window !== 'undefined' && !!window.Capacitor?.isNativePlatform?.();
export const distant = p => NATIF && !/^[a-z]+:/i.test(p) ? SITE_URL + p : p;
export const VOLLEY34 = 'https://www.volley34.fr';
export const TZ = 'Europe/Paris';

// ---------- Textes ----------
export function norm(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
}
export const cleanSpaces = s => String(s || '').replace(/\s+/g, ' ').trim();

// Clé du logo d'un club adverse (fichier logos/<clé>.png ou .jpg) :
// FSGT « VLM/5A Paf Attack! » → « vlm » (code club volley34) ;
// FFVB « ENTENTE CASTRIES VOLLEY BALL 2 » et « CASTRIES » → « castries » (mots distinctifs, triés).
const MOTS_VIDES = new Set(['volley', 'ball', 'volleyball', 'vb', 'vbc', 'club', 'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'entente',
  'union', 'sportive', 'us', 'as', 'association', 'mjc', 'academy', 'agglo', 'avenir', 'junior', 'juniors', 'mixte', 'mixtes', 'v', 'b', 'u', 's', 'm', 'j', 'c']);
export function cleLogo(nom) {
  const n = String(nom || '');
  const mots = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  if (n.includes('/')) return 'v34-' + mots(n.split('/')[0]).join('-');
  return [...new Set(mots(n).filter(w => !MOTS_VIDES.has(w) && !/^\d+$/.test(w)))].sort().join('-');
}

// Thèmes de saison des visuels (couleurs dans scripts/visuels.mjs) ; un choix d'administrateur passe avant la date
export const THEMES_NOMS = { saison: 'Saison', 'octobre-rose': 'Octobre rose', halloween: 'Halloween', noel: 'Noël', 'nouvel-an': 'Nouvel an', 'fin-saison': 'Fin de saison' };
export function themeDu(date, config = {}) {
  const force = config.visuels?.theme;
  if (force && force !== 'auto' && THEMES_NOMS[force]) return force;
  const md = date.slice(5);
  if (md >= '10-28' && md <= '11-02') return 'halloween';
  if (md >= '10-01' && md <= '10-27') return 'octobre-rose';
  if (md >= '12-01' && md <= '12-26') return 'noel';
  if (md >= '12-27' || md <= '01-15') return 'nouvel-an';
  if (md >= '06-01' && md <= '07-31') return 'fin-saison';
  return 'saison';
}
export const courtNom = nom => cleanSpaces(nom).replace(/^ASVG\//i, '');
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Dates (chaînes 'YYYY-MM-DD', calculs en UTC pour éviter les décalages) ----------
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const JOURS_C = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export { JOURS, MOIS };

export function d2u(ds) { const [y, m, d] = ds.split('-').map(Number); return Date.UTC(y, m - 1, d); }
export function u2d(t) { return new Date(t).toISOString().slice(0, 10); }
export const addDays = (ds, n) => u2d(d2u(ds) + n * 86400000);
export const weekday = ds => new Date(d2u(ds)).getUTCDay();
export const daysBetween = (a, b) => Math.round((d2u(b) - d2u(a)) / 86400000);
// Lundi de la semaine
export const mondayOf = ds => addDays(ds, -((weekday(ds) + 6) % 7));

export function parisParts(date) {
  const f = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(date).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, heure: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}
export function todayParis() { return parisParts(new Date()).date; }
export function parseNetDate(s) { const m = /\/Date\((-?\d+)\)\//.exec(s || ''); return m ? new Date(Number(m[1])) : null; }

export function fmtDateCourt(ds) { const [y, m, d] = ds.split('-'); return `${JOURS_C[weekday(ds)]} ${d}/${m}/${y}`; }
export function fmtDateLong(ds) { const [y, m, d] = ds.split('-').map(Number); return `${JOURS[weekday(ds)]} ${d} ${MOIS[m - 1]} ${y}`; }
export function fmtMois(ds) { const [y, m] = ds.split('-').map(Number); return `${MOIS[m - 1]} ${y}`; }
export const fmtHeure = h => (h || '').replace(':', 'h');
export const saisonLabel = s => `${s - 1}-${s}`;
export function saisonCourante(ds = todayParis()) { const [y, m] = ds.split('-').map(Number); return m < 8 ? y : y + 1; }
export function saisonBornes(s) { return { debut: `${s - 1}-09-01`, fin: `${s}-07-31` }; }

// ---------- Gymnases ----------
// GPS calculé automatiquement par OpenStreetMap : souvent imprécis (rue voisine, entrée du complexe). La navigation
// passe alors par une recherche « nom de la salle, adresse, ville », mieux résolue par Google Maps et Waze.
// GPS de volley34, de la FFVB ou corrigé à la main : coordonnées utilisées telles quelles.
// Salles reprises de l'annuaire de l'Hérault (Garby Volley) : recherche Google Maps aussi, sauf position vérifiée à la main.
export const gpsFiable = g => {
  if (!(g?.lat && g?.lon)) return false;
  const v = g.verification || '';
  if (/à la main|donnée par/i.test(v)) return true;
  return !/localis\S* avec OpenStreetMap|GPS OpenStreetMap|Annuaire des salles de l'Hérault/i.test(v);
};
export const gymRecherche = g => cleanSpaces([g.nom, gymAdresse(g)].filter(Boolean).join(', '));
export function gymLien(g, type) {
  if (!g) return null;
  if (gpsFiable(g)) {
    if (type === 'waze') return `https://waze.com/ul?ll=${g.lat},${g.lon}&navigate=yes`;
    return `https://www.google.com/maps/search/?api=1&query=${g.lat},${g.lon}`;
  }
  const q = encodeURIComponent(gymRecherche(g));
  return type === 'waze' ? `https://waze.com/ul?q=${q}&navigate=yes` : `https://www.google.com/maps/search/?api=1&query=${q}`;
}
export function gymAdresse(g) {
  if (!g) return '';
  return cleanSpaces([g.adresse, [g.cp, g.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ').replace(/,\s*,/g, ','));
}

// ---------- Téléphones ----------
export function telIntl(tel) {
  const t = String(tel || '').replace(/[^\d+]/g, '');
  if (!t) return '';
  if (t.startsWith('+')) return t;
  if (t.startsWith('00')) return '+' + t.slice(2);
  if (t.startsWith('0')) return '+33' + t.slice(1);
  return t;
}

// ---------- Matchs ----------
export const COMPETITIONS = { CH: 'Championnat FSGT', CO: 'Coupe Robert Potier', FFVB: 'FFVB', AM: 'Match amical' };
// Matchs amicaux à domicile saisis par un admin (config.amicaux) : l'adversaire est un simple texte.
// a = { id, date, heure, creneauId, equipe, adversaire, occupation }
export function matchsAmicaux(config, equipes = [], gymnases = new Map()) {
  const gym = config.gymnaseDomicile || 'GIGEAN';
  const g = gymnases.get?.(gym);
  return (config.amicaux || []).map(a => {
    const e = equipes.find(x => x.code === a.equipe);
    return {
      code: `AMI-${a.id}`, comp: 'AM', amical: true, fed: e?.fed || 'FSGT', date: a.date, heure: a.heure || '',
      dom: { code: a.equipe, nom: e?.nom || a.equipe }, ext: { code: `AMI-${a.id}-adv`, nom: cleanSpaces(a.adversaire) || 'Adversaire' },
      lieu: g ? g.nomComplet || g.nom : gym, gym, fdm: '', reporte: false, occupation: a.occupation || 1, creneauId: a.creneauId || '',
    };
  });
}
// Matchs officiels (sans amicaux déjà fusionnés) + amicaux de la config, triés par date
export const avecAmicaux = (matchs, config, equipes, gymnases) =>
  matchs.filter(m => !m.amical).concat(matchsAmicaux(config, equipes, gymnases)).sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')));
// Terrains occupés par un match : une rencontre régionale FFVB (ou un plateau) prend toute la salle
export const poidsMatch = (m, terrains) => (m.occupation === 'salle' ? terrains : Number(m.occupation) || 1);
// Point de vue d'une équipe ASVG (ou du club si equipeCode est vide).
// derby = deux équipes ASVG s'affrontent.
export function vue(m, codesAsvg, equipeCode = '') {
  const derby = codesAsvg.has(m.dom.code) && codesAsvg.has(m.ext.code);
  const dom = equipeCode ? m.dom.code === equipeCode : codesAsvg.has(m.dom.code);
  return { dom, derby, nous: dom ? m.dom : m.ext, eux: dom ? m.ext : m.dom };
}

// ---------- Créneaux / terrains ----------
// config : { gymnaseDomicile, creneaux:[{id,jour,heure,terrains,actif,label}], fermetures:[{id,date,dateFin?,creneauId?,motif}], reports:[...] }
export function estFerme(config, date, creneauId) {
  return (config.fermetures || []).find(f => {
    const fin = f.dateFin || f.date;
    return date >= f.date && date <= fin && (!f.creneauId || f.creneauId === creneauId);
  });
}
export function reportOfficialise(r, matchsByCode) {
  const m = matchsByCode.get(r.code);
  return !!(m && r.dateRetenue && m.date === r.dateRetenue);
}
// Reports acceptés qui réservent un terrain chez nous et ne sont pas encore officialisés sur volley34
export function reservationsReports(config, matchsByCode) {
  return (config.reports || []).filter(r => r.statut === 'accepte' && r.reserveTerrain && r.dateRetenue && !reportOfficialise(r, matchsByCode));
}

// Salle indisponible : matchs à domicile tombant sur une fermeture (plage de dates, créneau éventuel)
export function matchsTouches(config, matchs, f) {
  const dom = config.gymnaseDomicile || 'GIGEAN';
  const fin = f.dateFin || f.date;
  const cr = f.creneauId ? (config.creneaux || []).find(c => c.id === f.creneauId) : null;
  return matchs.filter(m => m.gym === dom && m.date >= f.date && m.date <= fin && (!cr || Number(cr.jour) === weekday(m.date)));
}
// Matchs annulés (salle indisponible) tant que leur report n'est pas officialisé sur volley34 : Map code → report
// volley34 a fixé une nouvelle date pour ce match (différente de la date initiale du report) : le report a abouti
export function reportDeplace(r, matchsByCode) {
  const m = matchsByCode.get(r.code);
  return !!(m && r.dateInitiale && m.date !== r.dateInitiale);
}
export function matchsAnnules(config, matchsByCode) {
  const out = new Map();
  for (const r of config.reports || []) {
    if (r.salleIndispo && ['attente', 'valide', 'propose', 'accepte'].includes(r.statut) && !reportOfficialise(r, matchsByCode) && !reportDeplace(r, matchsByCode)) out.set(r.code, r);
  }
  return out;
}

// Horaire d'un créneau à une date : exception (config.horaires) ou horaire habituel
export function horaireDu(config, date, creneauId) {
  const o = (config.horaires || []).find(x => x.date === date && x.creneauId === creneauId);
  return o ? o.heure : (config.creneaux || []).find(c => c.id === creneauId)?.heure || '';
}
export function calculerCreneaux({ config, matchs, saison }) {
  const { debut, fin } = saisonBornes(saison);
  const dom = config.gymnaseDomicile || 'GIGEAN';
  const actifs = (config.creneaux || []).filter(c => c.actif !== false);
  const matchsByCode = new Map(matchs.map(m => [m.code, m]));
  const annules = matchsAnnules(config, matchsByCode);
  const homeParDate = new Map();
  for (const m of matchs) if (m.gym === dom) { (homeParDate.get(m.date) || homeParDate.set(m.date, []).get(m.date)).push(m); }
  const resaParDate = new Map();
  for (const r of reservationsReports(config, matchsByCode)) (resaParDate.get(r.dateRetenue) || resaParDate.set(r.dateRetenue, []).get(r.dateRetenue)).push(r);

  const out = [];
  const alertes = [];
  const datesCreneaux = new Set();
  const terrainsSalle = Number(config.terrainsSalle) || Math.max(3, ...(config.creneaux || []).map(c => Number(c.terrains) || 0));
  for (let d = debut; d <= fin; d = addDays(d, 1)) {
    const wd = weekday(d);
    const duJour = actifs.filter(c => Number(c.jour) === wd)
      .map(c => { const h = horaireDu(config, d, c.id); return h && h !== c.heure ? { ...c, heure: h, heureHabituelle: c.heure } : c; })
      .sort((a, b) => a.heure.localeCompare(b.heure));
    if (!duJour.length) {
      // jour sans créneau d'entraînement mais avec des matchs à domicile (FFVB le week-end…)
      const ms = (homeParDate.get(d) || []).slice().sort((a, b) => (a.heure || '99').localeCompare(b.heure || '99'));
      if (ms.length) {
        const ferme = estFerme(config, d, null);
        out.push({ date: d, jourMatch: true, creneau: { id: 'jour-match', heure: ms.find(m => m.heure)?.heure || '', label: wd === 0 || wd === 6 ? 'Matchs du week-end' : 'Jour de match' },
          ferme: ferme || null, matchs: ms, annules: ms.filter(m => annules.has(m.code)), reservations: [], terrains: terrainsSalle, libres: 0 });
        datesCreneaux.add(d);
        for (const m of ms) if (m.fed !== 'FFVB') alertes.push({ type: 'hors', date: d, match: m, texte: 'Match à domicile hors créneau' });
      }
      continue;
    }
    datesCreneaux.add(d);
    const matchsJour = [...(homeParDate.get(d) || [])];
    const resaJour = [...(resaParDate.get(d) || [])];
    duJour.forEach((c, i) => {
      // un match est rattaché au créneau du jour dont l'heure est la plus proche
      const proche = x => duJour.reduce((best, cc) => Math.abs(hmin(cc.heure) - hmin(x)) < Math.abs(hmin(best.heure) - hmin(x)) ? cc : best, duJour[0]).id === c.id;
      const ms = matchsJour.filter(m => m.creneauId && duJour.some(cc => cc.id === m.creneauId) ? m.creneauId === c.id : proche(m.heure));
      const rs = resaJour.filter(r => r.creneauId ? r.creneauId === c.id : i === 0);
      const ferme = estFerme(config, d, c.id);
      const n = Number(c.terrains) || 0;
      const occupes = ms.reduce((t, m) => t + (annules.has(m.code) ? 0 : poidsMatch(m, n)), 0) + rs.length;
      const slot = { date: d, creneau: c, ferme: ferme || null, matchs: ms, annules: ms.filter(m => annules.has(m.code)), reservations: rs, terrains: n, libres: ferme ? 0 : Math.max(0, n - occupes) };
      if (ferme && ms.some(m => !annules.has(m.code))) alertes.push({ type: 'ferme', date: d, creneau: c, texte: `Match prévu alors que le créneau est fermé (${ferme.motif || 'fermeture'})` });
      if (!ferme && occupes > n) alertes.push({ type: 'surcharge', date: d, creneau: c, texte: `${occupes} terrains nécessaires pour ${n} disponible(s)` });
      out.push(slot);
    });
  }
  for (const [d, ms] of homeParDate) if (!datesCreneaux.has(d)) for (const m of ms) alertes.push({ type: 'hors', date: d, match: m, texte: 'Match à domicile hors créneau' });
  return { slots: out, alertes: alertes.sort((a, b) => a.date.localeCompare(b.date)) };
}
const hmin = h => { const [a, b] = String(h || '0:0').split(':').map(Number); return a * 60 + b; };

// ---------- iCalendar ----------
const VTIMEZONE = [
  'BEGIN:VTIMEZONE', 'TZID:Europe/Paris',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];
const icsEsc = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {
  // repli à 75 octets (UTF-8) sans couper un caractère
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = []; let cur = ''; let len = 0;
  for (const ch of line) {
    const l = enc.encode(ch).length;
    if (len + l > (parts.length ? 74 : 75)) { parts.push(cur); cur = ''; len = 0; }
    cur += ch; len += l;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}
const icsLocal = (date, heure) => `${date.replace(/-/g, '')}T${(heure || '00:00').replace(':', '')}00`;

// opts : { nom, matchs, gymnases(Map code→g), codesAsvg(Set), equipes(Map code→{libelle}), contacts?(fn adversaireNom → texte|null), alarme? }
export function construireICS(opts) {
  const { nom, matchs, gymnases, codesAsvg, equipes = new Map(), contacts = null, equipe = '', annules = new Map() } = opts;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ASVG//Appli//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEsc(nom)}`, 'X-WR-TIMEZONE:Europe/Paris', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', ...VTIMEZONE];
  for (const m of [...matchs].sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')))) {
    const { dom, nous, eux, derby } = vue(m, codesAsvg, equipe);
    const g = gymnases.get(m.gym);
    const fin = hmin(m.heure) + 120;
    const hFin = `${String(Math.floor(fin / 60) % 24).padStart(2, '0')}:${String(fin % 60).padStart(2, '0')}`;
    const comp = m.comp === 'CO' ? ' (Coupe)' : m.amical ? ' (Amical)' : m.fed === 'FFVB' ? ' (FFVB)' : '';
    const sansHeure = !m.heure;
    const an = annules.get(m.code);
    const etat = !an ? '' : an.statut === 'accepte' && an.dateRetenue ? `🔁 REPORTÉ au ${fmtDateCourt(an.dateRetenue)} – ` : '❌ ANNULÉ (à reporter) – ';
    const summary = etat + (sansHeure ? '⏰? ' : '') + (derby && !equipe ? `🏠 DERBY ${courtNom(m.dom.nom)} vs ${courtNom(m.ext.nom)}${comp}` : `${dom ? '🏠 DOM' : '🚗 EXT'} ${courtNom(nous.nom)} vs ${eux.nom}${comp}`);
    const desc = [
      an ? `⚠️ Salle indisponible : match annulé à cette date. ${an.statut === 'accepte' && an.dateRetenue ? `Report convenu le ${fmtDateLong(an.dateRetenue)} (en attente de validation fédé).` : 'Nouvelle date à fixer.'}` : '',
      `${dom ? 'Match à DOMICILE' : 'Match à l\'EXTÉRIEUR'} — ${COMPETITIONS[m.comp] || 'Match'}${equipes.get(nous.code)?.libelle ? ' · ' + equipes.get(nous.code).libelle : ''}`,
      sansHeure ? 'Heure à confirmer' : '',
      m.plateau ? (dom ? `Plateau à domicile — ${eux.nom}` : eux.nom) : `${m.dom.nom} reçoit ${m.ext.nom}`,
      `Lieu : ${m.lieu}`,
      g ? `Adresse : ${gymAdresse(g)}` : '',
      g ? `Google Maps : ${gymLien(g, 'maps')}` : '',
      g ? `Waze : ${gymLien(g, 'waze')}` : '',
      m.fdm ? `Feuille de match : ${m.fdm}` : '',
      contacts ? contacts(eux.nom) || '' : '',
      `Code match : ${m.code}`,
    ].filter(Boolean).join('\n');
    L.push('BEGIN:VEVENT',
      `UID:${m.code}@asvg-creneaux`,
      `DTSTAMP:${(m.maj || '20260901').replace(/-/g, '')}T000000Z`,
      sansHeure ? `DTSTART;VALUE=DATE:${m.date.replace(/-/g, '')}` : `DTSTART;TZID=Europe/Paris:${icsLocal(m.date, m.heure)}`,
      sansHeure ? `DTEND;VALUE=DATE:${addDays(m.date, 1).replace(/-/g, '')}` : `DTEND;TZID=Europe/Paris:${icsLocal(fin >= 1440 ? addDays(m.date, 1) : m.date, hFin)}`,
      `SUMMARY:${icsEsc(summary)}`,
      `LOCATION:${icsEsc(g ? `${m.lieu}, ${gymAdresse(g)}` : m.lieu)}`,
      g && g.lat ? `GEO:${g.lat};${g.lon}` : '',
      `DESCRIPTION:${icsEsc(desc)}`,
      m.fdm ? `URL:${m.fdm}` : '',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(summary)}`, 'TRIGGER:-PT24H', 'END:VALARM',
      'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.filter(Boolean).map(fold).join('\r\n') + '\r\n';
}

// ---------- Contrôle PDF fédé ↔ API ----------
// lignes PDF : { dom, ext, date, heure, lieu }
export function comparerCalendrier(lignesPdf, matchs) {
  const res = { identiques: [], differences: [], absentsApi: [], absentsPdf: [] };
  const restant = new Set(matchs);
  for (const l of lignesPdf) {
    const cands = matchs.filter(m => norm(m.dom.nom) === norm(l.dom) && norm(m.ext.nom) === norm(l.ext));
    if (!cands.length) { res.absentsApi.push(l); continue; }
    const m = cands.sort((a, b) => Math.abs(daysBetween(a.date, l.date)) - Math.abs(daysBetween(b.date, l.date)))[0];
    restant.delete(m);
    const ecarts = [];
    if (m.date !== l.date) ecarts.push(['date', fmtDateCourt(l.date), fmtDateCourt(m.date)]);
    if (m.heure !== l.heure) ecarts.push(['heure', l.heure, m.heure]);
    if (norm(m.lieu) !== norm(l.lieu)) ecarts.push(['lieu', l.lieu, m.lieu]);
    (ecarts.length ? res.differences : res.identiques).push({ pdf: l, match: m, ecarts });
  }
  res.absentsPdf = [...restant];
  return res;
}
// Extraction des lignes « X reçoit Y - Le jj/mm/aaaa à hh:mm à Lieu »
export function extraireLignesCalendrier(texteLignes) {
  const re = /^(.+?) reçoit (.+?) - Le (\d{2})\/(\d{2})\/(\d{4}) à (\d{2}:\d{2}) à (.+)$/;
  const out = [];
  for (const raw of texteLignes) {
    const m = re.exec(cleanSpaces(raw));
    if (m) out.push({ dom: m[1], ext: m[2], date: `${m[5]}-${m[4]}-${m[3]}`, heure: m[6], lieu: cleanSpaces(m[7]) });
  }
  return out;
}
// Annuaire : lignes = tableaux d'items {s, x} triés par x
export function extraireAnnuaire(lignes) {
  const isTel = s => /^\+?[\d][\d .]{7,}$/.test(s.trim());
  const isMail = s => /@/.test(s);
  const out = {};
  for (const items of lignes) {
    if (items.length < 2) continue;
    const equipe = cleanSpaces(items[0].s);
    if (!equipe || /^equipe$/i.test(equipe) || /championnat|contacts|page \d/i.test(equipe)) continue;
    const r = { nom: '', tel: '', mail: '' }, s = { nom: '', tel: '', mail: '' };
    let cible = r, vuCoord = false;
    for (const it of items.slice(1)) {
      const t = cleanSpaces(it.s);
      if (!t) continue;
      if (isTel(t)) { if (cible.tel) cible = s; cible.tel = t; vuCoord = true; }
      else if (isMail(t)) { if (cible.mail) cible = s; cible.mail = t; vuCoord = true; }
      else { if (vuCoord && cible === r) cible = s; cible.nom = cleanSpaces(cible.nom + ' ' + t); }
    }
    if (!r.tel && !r.mail) continue;
    out[norm(equipe)] = { equipe, resp: r, supp: (s.nom || s.tel || s.mail) ? s : null };
  }
  return out;
}
