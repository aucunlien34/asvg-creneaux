// Récupération des équipes FFVB du club (comité de l'Hérault + Ligue Occitanie) sur ffvbbeach.org
import { norm, cleanSpaces } from '../js/core.js';

const BASE = 'https://www.ffvbbeach.org/ffvbapp';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const latin1 = new TextDecoder('latin1');
const pause = ms => new Promise(r => setTimeout(r, ms));

async function http(url, body) {
  for (let essai = 1; ; essai++) {
    try {
      const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA }, body } : { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r;
    } catch (e) {
      if (essai >= 3) throw new Error(`${url} : ${e.message}`);
      await pause(2000 * essai);
    }
  }
}
const texte = async (url, body) => latin1.decode(await (await http(url, body)).arrayBuffer());

// ---------- Découverte des poules du club ----------
export async function decouvrirPoules({ entites, saisonFfvb, clubNo }) {
  const trouvees = [];
  for (const codent of entites) {
    const home = await texte(`${BASE}/resu/vbspo_home.php?codent=${codent}`);
    const re = new RegExp(`vbspo_calendrier\\.php\\?saison=${saisonFfvb.replace('/', '\\/')}&codent=${codent}&poule=([A-Z0-9]+)`, 'g');
    const poules = [...new Set([...home.matchAll(re)].map(m => m[1]))];
    for (const poule of poules) {
      const csv = await exporterCsv(codent, poule, saisonFfvb);
      if (csv.some(l => l.EQA_no === clubNo || l.EQB_no === clubNo)) trouvees.push({ codent, poule });
      await pause(300);
    }
    // coupes / challenges de France : organisés en divisions et en tours (entité ACJEUNES)
    const reD = new RegExp(`vbspo_calendrier\\.php\\?saison=${saisonFfvb.replace('/', '\\/')}&codent=${codent}&division=([A-Z0-9]+)&tour=01`, 'g');
    for (const m of [...new Set([...home.matchAll(reD)].map(x => x[1]))]) {
      const csv = await exporterCsv(codent, '', saisonFfvb, m);
      if (csv.some(l => l.EQA_no === clubNo || l.EQB_no === clubNo)) {
        // intitulé : dernier texte avant le lien du tour 1 (« CHALLENGE DE FRANCE M18 FEMININ »)
        const i = home.indexOf(`codent=${codent}&division=${m}&tour=01`);
        const avant = home.slice(Math.max(0, i - 400), i).replace(/<[^>]*>/g, '|').split('|').map(s => cleanSpaces(s)).filter(Boolean);
        trouvees.push({ codent, division: m, titre: avant.filter(s => /coupe|challenge/i.test(s)).pop() || m });
      }
      await pause(300);
    }
  }
  return trouvees;
}

async function exporterCsv(codent, poule, saisonFfvb, division = '') {
  const body = new URLSearchParams({ cal_saison: saisonFfvb, cal_codent: codent, cal_codpoule: poule, cal_coddiv: division, cal_codtour: '', typ_edition: 'E', type: 'RES', rech_equipe: '' });
  const brut = await texte(`${BASE}/resu/vbspo_calendrier_export.php`, body.toString());
  const lignes = brut.split(/\r?\n/).filter(l => l.trim());
  const entete = (lignes.shift() || '').split(';').map(h => h.trim());
  return lignes.map(l => { const c = l.split(';'); return Object.fromEntries(entete.map((h, i) => [h.replace(/^Entit.*/, 'Entite'), cleanSpaces(c[i])])); });
}

// ---------- Annuaire des clubs (PDF) : salles et adresses ----------
async function sallesClubs(codent, poule, pdfjs) {
  const r = await http(`${BASE}/adressier/adressier_pdf.php`, `codent=${codent}&adr_poule%5B%5D=${poule}`);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await r.arrayBuffer()), verbosity: 0 }).promise;
  const clubs = new Map();
  for (let p = 1; p <= doc.numPages; p++) {
    const items = (await (await doc.getPage(p)).getTextContent()).items
      .filter(i => i.str.trim()).map(i => ({ s: cleanSpaces(i.str), x: i.transform[4], y: i.transform[5] }));
    const entetes = items.filter(i => /^\d+ - \d{7}$/.test(i.s)).sort((a, b) => b.y - a.y);
    entetes.forEach((h, k) => {
      const no = h.s.split(' - ')[1];
      const bas = k + 1 < entetes.length ? entetes[k + 1].y + 2 : -1;
      const zone = items.filter(i => i.y <= h.y + 2 && i.y > bas);
      const salles = [];
      for (const lab of zone.filter(i => /^Salle (principale|de repli) :$/.test(i.s))) {
        const col = zone.filter(i => Math.abs(i.x - lab.x) < 4 && i.y < lab.y - 1).sort((a, b) => b.y - a.y);
        const lignes = [];
        for (const i of col) { if (/:\s*$/.test(i.s) || /^(Tél|Tel|Sol|Capacit|Accès)/i.test(i.s)) break; lignes.push(i.s); }
        const s = salleDepuisLignes(lignes);
        if (s) salles.push(s);
      }
      const sup = zone.find(i => /^Salle\(s\) suppl/i.test(i.s));
      if (sup) {
        for (const nom of zone.filter(i => i.y < sup.y - 1 && i.x > 45 && i.x < 120)) {
          const adr = zone.find(i => Math.abs(i.y - nom.y) < 2 && i.x > 200 && i.x < 380);
          const m = adr && /^(.*?)\s*(\d{5})\s+(.+)$/.exec(adr.s);
          if (m) salles.push({ nom: nom.s, adresse: m[1], cp: m[2], ville: m[3] });
        }
      }
      clubs.set(no, salles);
    });
  }
  return clubs;
}
function salleDepuisLignes(lignes) {
  if (!lignes.length) return null;
  const iCp = lignes.findIndex(l => /^\d{5}\s/.test(l));
  if (iCp < 1) return null;
  const [, cp, ville] = /^(\d{5})\s+(.+)$/.exec(lignes[iCp]);
  return { nom: lignes[0], adresse: lignes.slice(1, iCp).join(', '), cp, ville };
}
// « HALLES DES SPORTS » = « HALLE DES SPORTS », « GYMNASE N°2 » = « GYMNASE N 2 »…
const cleSalle = s => norm(s).replace(/s(?=des|du|de)/g, '').replace(/gymnase|salle|halle|palais/g, m => m[0]);

// ---------- Annuaire des salles de l'Hérault (data/salles-herault.json, repris de Garby Volley) ----------
// Sans menu : sert quand la FFVB annonce une salle absente de l'annuaire du club (salle prêtée, match déplacé…).
// Rapprochement par les mots distinctifs du nom (« COMPLEXE SPORTIF LOUIS BOUDOU » ↔ « Gymnase Boudou ») ;
// en cas d'hésitation entre plusieurs salles, aucune n'est retenue.
const GENERIQUES = new Set(['gymnase', 'gymnases', 'salle', 'salles', 'halle', 'halles', 'sport', 'sports', 'sportif', 'sportive', 'complexe', 'palais',
  'municipal', 'municipale', 'omnisport', 'omnisports', 'espace', 'centre', 'polyvalent', 'polyvalente', 'stade', 'ecole', 'college', 'lycee',
  'route', 'avenue', 'chemin', 'boulevard', 'rue', 'place', 'saint', 'sainte', 'volley', 'ball']);
const motsSalle = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !GENERIQUES.has(w));
export function salleAnnuaire(nomSalle, annuaire = [], ville = '') {
  const m = motsSalle(nomSalle);
  if (!m.length || !annuaire.length) return null;
  // un mot rare (« boudou ») compte plus qu'un mot courant (« louis », « jean »)
  const motsDe = annuaire.map(a => new Set([a.nom, ...(a.autresNoms || [])].flatMap(motsSalle)));
  const poids = x => 1 / motsDe.filter(w => w.has(x)).length;
  const notes = annuaire.map((a, i) => {
    const w = motsDe[i];
    // mots du candidat absents du nom annoncé (« marty » pour « Louis Boudou ») : léger malus
    const n = m.filter(x => w.has(x)).reduce((t, x) => t + poids(x), 0) - 0.25 * [...w].filter(x => !m.includes(x)).length;
    return { a, n: n > 0 ? n + (ville && norm(a.ville) === norm(ville) ? 1 : 0) : 0 };
  }).filter(x => x.n).sort((x, y) => y.n - x.n);
  if (!notes.length || (notes[1] && notes[1].n === notes[0].n)) return null;
  return notes[0].a;
}

// ---------- Géocodage (OpenStreetMap), une seule fois par salle ----------
async function geocoder(s) {
  try {
    // sans adresse, une recherche « CP ville » donnerait le centre-ville : on passe directement au nom de la salle
    const j = s.adresse ? await (await http(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=fr&q=${encodeURIComponent(`${s.adresse}, ${s.cp} ${s.ville}, France`)}`)).json() : [];
    if (s.adresse) await pause(1100);
    if (j[0]) return { lat: +(+j[0].lat).toFixed(6), lon: +(+j[0].lon).toFixed(6), verification: 'Adresse de l\'annuaire FFVB, localisée avec OpenStreetMap' };
    const r2 = await http(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=fr&q=${encodeURIComponent(`${s.nom}, ${s.cp} ${s.ville}`)}`);
    const j2 = await r2.json();
    await pause(1100);
    if (j2[0]) return { lat: +(+j2[0].lat).toFixed(6), lon: +(+j2[0].lon).toFixed(6), verification: 'Localisée avec OpenStreetMap à partir du nom de la salle' };
  } catch { /* lien Maps sur l'adresse texte en secours */ }
  return { lat: null, lon: null, verification: 'Adresse de l\'annuaire FFVB (non localisée : lien Maps sur l\'adresse)' };
}

// ---------- Construction des équipes et des matchs ----------
const titreCourt = t => cleanSpaces(String(t || '')
  .replace(/\b(1|2)(ère|ème|e)\s+phase\b/i, '').replace(/\bPOULE\s+[A-Z0-9]+\b/i, '').replace(/\bPLATEAU\s+\d+\b/i, '')
  .replace(/\bOccitanie( Est| Ouest)?\b/i, ''))
  .toLowerCase().replace(/(^|[\s/(-])\p{L}/gu, c => c.toUpperCase())
  .replace(/Femini/g, 'Fémini').replace(/Regional/g, 'Régional');

/**
 * opts : { saison, clubNo, poules:[{codent,poule}], anciennesSalles: Map, gymDomicile, pdfjs }
 * Renvoie { equipes, matchs, salles }
 */
// ---------- Résultats : classements (page HTML) et scores (CSV) ----------
const cellules = tr => [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(c => cleanSpaces(c[1].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#039;|&#39;/g, "'").replace(/&amp;/g, '&')));
// Tous les tableaux de classement d'une page (une poule, ou toutes les triangulaires d'un tour de coupe)
function classementsPage(html) {
  const lignes = [...html.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m => cellules(m[1]));
  const tables = [];
  let col = null;
  for (const r of lignes) {
    if (r.includes('Points') && r.includes('Jou.')) { col = Object.fromEntries(r.map((h, i) => [h, i])); tables.push([]); continue; }
    if (col && /^\d+\.$/.test(r[0] || '')) {
      const n = k => Number(r[col[k]]) || 0;
      tables[tables.length - 1].push({ rang: parseInt(r[0], 10), nom: r[1], pts: n('Points'), j: n('Jou.'), g: n('Gag.'), p: n('Per.'), f: n('F.'), ds: n('Set.P') - n('Set.C') });
    } else col = null;
  }
  return tables;
}
// Score d'une ligne du CSV (« 3/1 », « 25-13,25-22,… ») ; null si pas encore joué
function resultatCsv(l, journee) {
  const sets = /(\d+)\s*\/\s*(\d+)/.exec(l.Set || '');
  if (!sets) return null;
  return { code: l.Match, journee, date: l.Date, heure: l.Heure && l.Heure !== '00:00' ? l.Heure : '', dom: cleanSpaces(l.EQA_nom), ext: cleanSpaces(l.EQB_nom), sd: +sets[1], se: +sets[2], detail: (l.Score || '').split(',').map(x => x.trim()).filter(Boolean).join(' ') };
}
// Catégorie stable d'une poule départementale jeunes, d'après son intitulé (« POUSSINES/MIXTES 1ère phase PLATEAU 1 »,
// « POUSSINES 1ère DIVISION POULE A » → PF) ; sinon lettres de la poule (RFB → RF)
function categorieFfvb(titre, defaut) {
  const t = String(titre).toUpperCase();
  const g = /MASCULIN|GARCON/.test(t) ? 'M' : 'F';
  const age = Number((/\bM\s?(\d{2})\b/.exec(t) || [])[1]);
  if (/POUSSIN/.test(t) || age === 11) return 'PF';
  if (/BENJAMIN/.test(t) || age === 13) return 'B' + g;
  if (/MINIME/.test(t) || age === 15) return 'M' + g;
  if (/CADET|JUNIOR/.test(t) || age === 18 || age === 17) return 'C' + g;
  return defaut;
}
const ajouterResultat = (resultats, code, entree) => (resultats.get(code) || resultats.set(code, []).get(code)).push(entree);

export async function chargerFfvb({ saison, clubNo, poules, anciennesSalles, gymDomicile, pdfjs, annuaire = [] }) {
  const saisonFfvb = `${saison - 1}/${saison}`;
  const equipes = new Map();
  const matchs = [];
  const salles = new Map(anciennesSalles);
  const resultats = new Map();
  // salle d'un match reçu par le club : la Halle des sports de Gigean (gymnase du club), ou une autre salle annoncée
  // par la FFVB (ex. complexe sportif Louis Boudou à Marseillan, prêté quand la Halle n'est pas disponible).
  // Adresse : annuaire du club, sinon annuaire des salles de l'Hérault, sinon localisation par le nom
  // (une correction de data/gymnases-verif.json reste prioritaire).
  const salleRecue = (nomSalle, adrClub) => {
    if (!nomSalle || /\bhalles?\b/i.test(nomSalle)) return gymDomicile;
    const a = (adrClub || []).find(x => cleSalle(x.nom) === cleSalle(nomSalle));
    if (a) return salleConnue(clubNo, a.nom, a);
    return salleHerault(clubNo, nomSalle) || salleConnue(clubNo, nomSalle, {});
  };
  // fiche d'une salle (code tiré du nom) ; GPS repris s'il est connu, sinon localisation à la fin du chargement
  function salleConnue(club, nomSalle, a) {
    const nom = cleanSpaces(nomSalle).toLowerCase().replace(/(^|[\s'-])\p{L}/gu, c => c.toUpperCase()).replace(/\b(De|Du|Des|La|Le|Les)\b/g, w => w.toLowerCase());
    const code = `FFVB-${club}-${norm(nomSalle)}`.slice(0, 60);
    if (!salles.has(code)) salles.set(code, { code, nom, nomComplet: a.ville ? `${nom} (${a.ville})` : nom, adresse: a.adresse || '', cp: a.cp || '', ville: a.ville || '',
      lat: a.lat ?? null, lon: a.lon ?? null, ...(a.lat ? { verification: a.verification || '' } : { aLocaliser: true }) });
    return code;
  }
  // salle absente de l'annuaire du club : annuaire des salles de l'Hérault (repris de Garby Volley)
  function salleHerault(club, nomSalle, ville = '') {
    const h = salleAnnuaire(nomSalle, annuaire, ville);
    return h ? salleConnue(club, nomSalle, { ...h, verification: `Annuaire des salles de l'Hérault (${h.nom}, ${h.ville})${h.verification ? ' ; ' + h.verification : ''}` }) : null;
  }
  // coupes : CSV de chaque division chargé une fois ; Coupe et Challenge d'une même catégorie se partagent
  // les matchs (parcours des adversaires, qui peuvent venir de l'une ou de l'autre)
  const coupes = poules.filter(p => p.division);
  for (const c of coupes) {
    c.categorie = categorieCoupe(c.titre, c.division);
    c.competition = /challenge/i.test(c.titre) ? 'Challenge de France' : 'Coupe de France';
    c.csv = (await exporterCsv(c.codent, '', saisonFfvb, c.division)).filter(l => !/^x+$/i.test(l.EQA_nom) && !/^x+$/i.test(l.EQB_nom));
    await pause(300);
  }
  for (const entree of poules) {
    if (entree.division) { await chargerCoupe({ ...entree, fratrie: coupes.filter(c => c.categorie === entree.categorie), saisonFfvb, clubNo, gymDomicile, salleRecue, salleHerault, pdfjs, equipes, matchs, salles, resultats }); continue; }
    const { codent, poule } = entree;
    const urlPage = `${BASE}/resu/vbspo_calendrier.php?saison=${saisonFfvb}&codent=${codent}&poule=${poule}`;
    const page = await texte(urlPage);
    const titre = cleanSpaces((new RegExp(`${poule} - ([^<]+)`).exec(page) || [])[1] || poule);
    const regional = codent.startsWith('LI');
    // plateaux : « Plateau retour à GIGEAN » précède les codes de match concernés
    const hotePlateau = new Map();
    const txt = page.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    for (const m of txt.matchAll(/Plateau [^à]*à ([^0-9]+?) ((?:[A-Z0-9]{3}[AR]\d{3}\b.*?)+?)(?=Plateau|$)/g)) {
      for (const code of m[2].match(/\b[A-Z0-9]{3}[AR]\d{3}\b/g) || []) hotePlateau.set(code, cleanSpaces(m[1]));
    }
    const csv = (await exporterCsv(codent, poule, saisonFfvb)).filter(l => l.Match && l.EQA_no && l.EQB_no && !/^x+$/i.test(l.EQA_nom) && !/^x+$/i.test(l.EQB_nom));
    let adr = null;
    try { adr = await sallesClubs(codent, poule, pdfjs); } catch (e) { console.warn(`Annuaire ${poule} indisponible : ${e.message}`); }

    // nos équipes dans cette poule (« GIGEAN 1 », « GIGEAN 2 »…)
    // code d'équipe tiré de la catégorie (pas des lettres de la poule, qui changent entre phases : PF1 puis FP1/FP4)
    const division = categorieFfvb(titre, poule.replace(/[A-Z0-9]$/, '') || poule);
    const nosNoms = [...new Set(csv.flatMap(l => [[l.EQA_no, l.EQA_nom], [l.EQB_no, l.EQB_nom]]).filter(([no]) => no === clubNo).map(([, n]) => n))];
    // numéro de l'équipe (« GIGEAN 3 ») toujours dans le code : GIGEAN 1 et 2 peuvent finir dans des poules différentes
    const numero = nom => (/(\d+)\s*$/.exec(nom) || [])[1] || '';
    const codeEquipe = nom => `FFVB-${division}${numero(nom) ? '-' + numero(nom) : ''}`;
    for (const nom of nosNoms) {
      const court = titreCourt(titre) + (nosNoms.length > 1 && numero(nom) ? ` ${numero(nom)}` : '');
      equipes.set(codeEquipe(nom), { code: codeEquipe(nom), nom: `ASVG/${court}`, court, fed: 'FFVB', niveau: regional ? 'Régional' : 'Départemental', poule: `${poule} - ${titre}` });
    }
    // résultats et classement de chacune de nos équipes dans la poule
    const tables = classementsPage(page);
    for (const nom of nosNoms) {
      const table = tables.find(t => t.some(r => norm(r.nom) === norm(nom))) || [];
      ajouterResultat(resultats, codeEquipe(nom), {
        titre: titre, source: urlPage, nomClassement: nom,
        classement: table.map(r => ({ ...r, nous: norm(r.nom) === norm(nom) })),
        matchs: csv.filter(l => l.EQA_nom === nom || l.EQB_nom === nom).map(l => resultatCsv(l, `J${Number(l.Jo) || l.Jo}`)).filter(Boolean),
        // autres matchs joués de la poule (pour consulter les derniers matchs d'un adversaire)
        autres: csv.filter(l => l.EQA_nom !== nom && l.EQB_nom !== nom).map(l => resultatCsv(l, `J${Number(l.Jo) || l.Jo}`)).filter(Boolean),
      });
    }
    const equipeDe = (no, nom) => no === clubNo ? { code: codeEquipe(nom), nom: equipes.get(codeEquipe(nom)).nom } : { code: `FFVB-${no}-${norm(nom)}`, nom: cleanSpaces(nom) };

    // salle d'un match : salle du club recevant dans l'annuaire, sinon nom brut
    const salleDe = (clubRecevant, nomSalle) => {
      if (clubRecevant === clubNo) return salleRecue(nomSalle, adr?.get(clubNo));
      const liste = adr?.get(clubRecevant) || [];
      const s = liste.find(x => cleSalle(x.nom) === cleSalle(nomSalle)) || liste.find(x => cleSalle(x.nom).includes(cleSalle(nomSalle)) || cleSalle(nomSalle).includes(cleSalle(x.nom)));
      if (!s) return salleHerault(clubRecevant, nomSalle, liste[0]?.ville);
      const code = `FFVB-${clubRecevant}-${norm(s.nom)}`.slice(0, 60);
      if (!salles.has(code)) salles.set(code, { code, nom: s.nom, nomComplet: `${s.nom} (${s.ville})`, adresse: s.adresse, cp: s.cp, ville: s.ville, lat: null, lon: null, aLocaliser: true });
      return code;
    };

    const nous = csv.filter(l => l.EQA_no === clubNo || l.EQB_no === clubNo);
    const plateaux = new Map();
    for (const l of nous) {
      const hote = hotePlateau.get(l.Match);
      const dom = { ...equipeDe(l.EQA_no, l.EQA_nom) }, ext = { ...equipeDe(l.EQB_no, l.EQB_nom) };
      if (hote) {
        // plateau : un seul événement par équipe et par date
        for (const t of [dom, ext].filter(t => t.code.startsWith('FFVB-') && equipes.has(t.code))) {
          const autre = t === dom ? ext : dom;
          const cle = `${t.code}|${l.Date}`;
          if (!plateaux.has(cle)) {
            const recevant = norm(hote).includes('gigean') ? clubNo : (csv.find(x => norm(x.EQA_nom).startsWith(norm(hote)))?.EQA_no || '');
            const heures = csv.filter(x => x.Date === l.Date && hotePlateau.has(x.Match) && x.Heure && x.Heure !== '00:00').map(x => x.Heure).sort();
            plateaux.set(cle, {
              code: `${l.Match}-${t.code.replace('FFVB-', '')}`, comp: 'FFVB', fed: 'FFVB', niveau: regional ? 'Régional' : 'Départemental', occupation: 'salle',
              date: l.Date, heure: heures[0] || '', plateau: true, adversairesPlateau: [], codent, numeros: [],
              dom: recevant === clubNo ? { code: t.code, nom: t.nom } : { code: `FFVB-HOTE-${norm(hote)}`, nom: `Plateau à ${hote}` },
              ext: recevant === clubNo ? { code: `FFVB-PLATEAU`, nom: 'Plateau' } : { code: t.code, nom: t.nom },
              lieu: l.Salle ? `${l.Salle}${recevant === clubNo ? ' (Gigean)' : ` (${hote})`}` : `Plateau à ${hote}`,
              gym: l.Salle ? salleDe(recevant, l.Salle) : null, fdm: '', reporte: false, poule,
            });
          }
          const pl = plateaux.get(cle);
          const nomAutre = autre.nom.replace(/^ASVG\//, '');
          if (!pl.adversairesPlateau.includes(nomAutre)) pl.adversairesPlateau.push(nomAutre);
          if (!pl.numeros.includes(l.Match)) pl.numeros.push(l.Match);
        }
        continue;
      }
      const gym = l.Salle ? salleDe(l.EQA_no, l.Salle) : null;
      const s = gym && (gym === gymDomicile ? null : salles.get(gym));
      matchs.push({
        code: l.Match, comp: 'FFVB', fed: 'FFVB', niveau: regional ? 'Régional' : 'Départemental', occupation: regional ? 'salle' : 1,
        date: l.Date, heure: l.Heure && l.Heure !== '00:00' ? l.Heure : '',
        dom, ext, lieu: l.Salle ? `${l.Salle}${gym === gymDomicile ? ' (Gigean)' : s?.ville ? ` (${s.ville})` : ''}` : 'Salle à confirmer',
        gym, fdm: '', reporte: false, poule, codent,
      });
    }
    for (const pl of plateaux.values()) {
      pl.ext = pl.dom.code.startsWith('FFVB-HOTE') ? pl.ext : { code: 'FFVB-PLATEAU', nom: `Plateau : ${pl.adversairesPlateau.join(', ')}` };
      if (pl.dom.code.startsWith('FFVB-HOTE')) pl.dom = { code: pl.dom.code, nom: `${pl.dom.nom} : ${pl.adversairesPlateau.join(', ')}` };
      delete pl.adversairesPlateau;
      matchs.push(pl);
    }
    await pause(300);
  }
  // localisation des nouvelles salles
  for (const s of salles.values()) if (s.aLocaliser) { Object.assign(s, await geocoder(s)); delete s.aLocaliser; }
  return { equipes: [...equipes.values()], matchs, salles, resultats };
}

// ---------- Coupe / Challenge de France jeunes : tours en triangulaires ----------
// Une seule équipe par catégorie (ex. « M18 FEMININ ») : l'élimination en Coupe mène au Challenge, même groupe.
const categorieCoupe = (titre, division) => (/M\d{2}\s+(FEMININ|MASCULIN)/i.exec(titre) || [])[0]?.toUpperCase() || division;
async function chargerCoupe({ codent, division, titre, categorie, csv: tousCsv, fratrie, saisonFfvb, clubNo, gymDomicile, salleRecue, salleHerault, pdfjs, equipes, matchs, salles, resultats }) {
  const court = `Coupe/Challenge ${categorie.replace(/FEMININ/i, 'F').replace(/MASCULIN/i, 'M')}`;
  const code = `FFVB-CDF-${norm(categorie).toUpperCase()}`;
  const competition = /challenge/i.test(titre) ? 'Challenge de France' : 'Coupe de France';
  if (!equipes.has(code)) equipes.set(code, { code, nom: `ASVG/${court}`, court, fed: 'FFVB', niveau: 'Coupe de France', poule: titre });

  const csv = tousCsv.filter(l => l.EQA_no === clubNo || l.EQB_no === clubNo);
  const parJour = new Map();
  for (const l of csv) (parJour.get(l.Date) || parJour.set(l.Date, []).get(l.Date)).push(l);
  for (const [date, ls] of parJour) {
    ls.sort((a, b) => a.Match.localeCompare(b.Match));
    const poule = ls[0].Match.slice(0, 3);
    let adr = null;
    try { adr = await sallesClubs(codent, poule, pdfjs); } catch (e) { console.warn(`Annuaire ${poule} indisponible : ${e.message}`); }
    const nomSalle = ls.find(l => l.Salle)?.Salle || '';
    // club qui reçoit : celui dont l'annuaire contient la salle (Gigean en priorité), sinon le recevant du 1er match
    const clubs = [...new Set(ls.flatMap(l => [l.EQA_no, l.EQB_no]))];
    const aLaSalle = no => (adr?.get(no) || []).some(x => cleSalle(x.nom) === cleSalle(nomSalle) || cleSalle(x.nom).includes(cleSalle(nomSalle)) || cleSalle(nomSalle).includes(cleSalle(x.nom)));
    const recevant = (nomSalle && aLaSalle(clubNo) && clubNo) || clubs.find(no => no !== clubNo && nomSalle && aLaSalle(no)) || ls[0].EQA_no;
    const nomClub = no => { const l = ls.find(x => x.EQA_no === no || x.EQB_no === no); return l ? cleanSpaces(l.EQA_no === no ? l.EQA_nom : l.EQB_nom) : no; };
    let gym = null;
    if (recevant === clubNo) gym = salleRecue(nomSalle, adr?.get(clubNo));
    else if (nomSalle) {
      const s = (adr?.get(recevant) || []).find(x => cleSalle(x.nom) === cleSalle(nomSalle)) || (adr?.get(recevant) || []).find(x => cleSalle(x.nom).includes(cleSalle(nomSalle)) || cleSalle(nomSalle).includes(cleSalle(x.nom)));
      if (s) {
        gym = `FFVB-${recevant}-${norm(s.nom)}`.slice(0, 60);
        if (!salles.has(gym)) salles.set(gym, { code: gym, nom: s.nom, nomComplet: `${s.nom} (${s.ville})`, adresse: s.adresse, cp: s.cp, ville: s.ville, lat: null, lon: null, aLocaliser: true });
      } else gym = salleHerault(recevant, nomSalle, (adr?.get(recevant) || [])[0]?.ville);
    }
    const adversaires = [...new Set(ls.map(l => (l.EQA_no === clubNo ? l.EQB_nom : l.EQA_nom)).map(cleanSpaces))];
    const adv = new Set(clubs.filter(no => no !== clubNo));
    const tour = Number(ls[0].Jo) || '';
    const nous = { code, nom: `ASVG/${court}` };
    const libelle = `${competition}${tour ? ` · tour ${tour}` : ''}${ls.length > 1 ? ' (triangulaire)' : ''}`;
    const domicile = recevant === clubNo;
    const ville = gym === gymDomicile ? 'Gigean' : (salles.get(gym)?.ville || (domicile ? '' : nomClub(recevant)));
    matchs.push({
      code: `${ls[0].Match}-CDF`, comp: 'FFVB', fed: 'FFVB', niveau: competition, occupation: 'salle', plateau: ls.length > 1, tour, codent, numeros: ls.map(l => l.Match),
      date, heure: ls.map(l => l.Heure).filter(h => h && h !== '00:00').sort()[0] || '',
      dom: domicile ? nous : { code: `FFVB-HOTE-${recevant}`, nom: `${libelle} à ${nomClub(recevant)} : ${adversaires.join(', ')}` },
      ext: domicile ? { code: 'FFVB-PLATEAU', nom: `${libelle} : ${adversaires.join(', ')}` } : nous,
      lieu: nomSalle ? `${nomSalle}${ville ? ` (${ville})` : ''}` : 'Salle à confirmer', gym, fdm: '', reporte: false, poule,
    });
    // résultats du tour : classement de notre triangulaire
    const nomNous = nomClub(clubNo);
    const scores = ls.map(l => resultatCsv(l, tour ? `Tour ${tour}` : '')).filter(Boolean);
    let table = [];
    if (scores.length) {
      const urlTour = `${BASE}/resu/vbspo_calendrier.php?saison=${saisonFfvb}&codent=${codent}&division=${division}&tour=${String(ls[0].Jo).padStart(2, '0')}`;
      try { table = classementsPage(await texte(urlTour)).find(t => t.some(r => norm(r.nom) === norm(nomNous))) || []; } catch (e) { console.warn(`Classement ${division} indisponible : ${e.message}`); }
    }
    ajouterResultat(resultats, code, {
      titre: `${competition}${tour ? ` · tour ${tour}` : ''} (${categorie.replace(/FEMININ/i, 'féminin').replace(/MASCULIN/i, 'masculin')})`, date,
      source: `${BASE}/resu/vbspo_calendrier.php?saison=${saisonFfvb}&codent=${codent}&division=${division}&tour=${String(ls[0].Jo).padStart(2, '0')}`,
      nomClassement: nomNous, classement: table.map(r => ({ ...r, nous: norm(r.nom) === norm(nomNous) })), matchs: scores,
      // adversaires du tour (classement vierge tant qu'il n'est pas joué) et tous leurs matchs joués en Coupe
      // et en Challenge de la catégorie : leurs derniers tours, consultables d'un clic
      adversaires,
      autres: fratrie.flatMap(c => c.csv.filter(l => l.EQA_no !== clubNo && l.EQB_no !== clubNo && (adv.has(l.EQA_no) || adv.has(l.EQB_no)))
        .map(l => resultatCsv(l, `${c.competition.replace(' de France', '')} · tour ${Number(l.Jo) || '?'}`))).filter(Boolean),
    });
    await pause(300);
  }
}
