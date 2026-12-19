import * as C from './core.js';
import { lireLignesPdf, pdfEquipe, pdfClub } from './pdf.js';

const VERSION = '1.19.16';
const GH = { owner: 'aucunlien34', repo: C.DEPOT_NOM, fichier: 'data/config.json' };
const { esc } = C;

// ---------- Stockage local (protégé : navigation privée, quotas…) ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem('asvg.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('asvg.' + k, JSON.stringify(v)); } catch { toast('Stockage local indisponible'); } },
  del(k) { try { localStorage.removeItem('asvg.' + k); } catch { /* rien */ } },
};

// ---------- État ----------
// Filtre d'équipe : la favorite à l'ouverture de l'appli, puis le dernier choix pour toute la session (sessionStorage)
// Équipes favorites (plusieurs possibles) ; reprise de l'ancienne « Mon équipe » unique. FAV = filtre « Mes équipes »
const FAV = '*';
function favoris() {
  const f = LS.get('favoris', null);
  if (Array.isArray(f)) return f;
  const e = LS.get('equipe', '');
  return e ? [e] : [];
}
const estFavori = c => favoris().includes(c);
function filtreSession() {
  try { const v = JSON.parse(sessionStorage.getItem('asvg.filtre') || 'null'); if (v) return { equipe: v.equipe || '', fed: v.fed || '' }; } catch { /* rien */ }
  const f = favoris();
  return { equipe: f.length > 1 ? FAV : f[0] || '', fed: '' };
}
function memoFiltre() { try { sessionStorage.setItem('asvg.filtre', JSON.stringify({ equipe: S.filtre.equipe, fed: S.filtre.fed })); } catch { /* rien */ } }
const S = {
  meta: null, saison: null, data: null, configPub: null, config: null,
  gymnases: new Map(), changements: [], codesAsvg: new Set(), matchsByCode: new Map(), equipesByCode: new Map(),
  annuaire: LS.get('annuaire', null),
  // équipe favorite à l'ouverture de l'appli ; ensuite le dernier choix reste, même après actualisation (mémoire de session)
  filtre: { ...filtreSession(), periode: 'avenir', planning: 'avenir' },
  token: LS.get('token', ''),
  erreur: null,
};
const estAdmin = () => !!S.token;
const brouillon = () => LS.get('brouillon', null);

// ---------- Utilitaires UI ----------
const $ = s => document.querySelector(s);
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2800); }
// Chaque fenêtre ouverte ajoute une entrée d'historique : le bouton Retour (Android, geste iPhone) la ferme
let modalHist = false, hashApres = '';
function ouvrirModal(html) {
  if ($('#modal').hidden && !modalHist) { try { history.pushState({ modal: 1 }, ''); modalHist = true; } catch { /* rien */ } }
  $('#modalCorps').innerHTML = html; $('#modal').hidden = false; document.body.style.overflow = 'hidden';
}
function cacherModal() { $('#modal').hidden = true; $('#modalCorps').innerHTML = ''; document.body.style.overflow = ''; }
function fermerModal() {
  cacherModal();
  if (modalHist) { modalHist = false; history.back(); } else if (hashApres) { location.hash = hashApres; hashApres = ''; }
}
window.addEventListener('popstate', () => {
  if (modalHist) { modalHist = false; cacherModal(); }
  if (hashApres) { const h = hashApres; hashApres = ''; setTimeout(() => { location.hash = h; }, 0); }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') fermerModal(); });
function demander(question, oui = 'Confirmer', non = 'Annuler') {
  return new Promise(res => {
    ouvrirModal(`<p>${question}</p><div class="btns"><button class="btn principal" id="dOui">${esc(oui)}</button><button class="btn" id="dNon">${esc(non)}</button></div>`);
    $('#dOui').onclick = () => { fermerModal(); res(true); };
    $('#dNon').onclick = () => { fermerModal(); res(false); };
  });
}
// Appli des stores : partage par les modules natifs (Filesystem + Share) ; la WebView Android n'a ni navigator.share
// ni téléchargement : « Enregistrer » passe aussi par la feuille de partage du système.
const CAP = () => window.Capacitor?.Plugins || {};
const enBase64 = blob => new Promise((ok, ko) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.onerror = ko; f.readAsDataURL(blob); });
async function partageNatif({ files = [], text, title, url } = {}) {
  const { Filesystem, Share } = CAP();
  const uris = [];
  for (const f of files) uris.push((await Filesystem.writeFile({ path: f.name.replace(/[\\/:*?"<>|]/g, '-'), data: await enBase64(f), directory: 'CACHE' })).uri);
  try { await Share.share({ title, text, url, dialogTitle: title, ...(uris.length ? { files: uris } : {}) }); }
  catch (e) { throw /cancel|annul/i.test(e?.message || '') ? Object.assign(new Error('Partage annulé'), { name: 'AbortError' }) : e; }
}
if (C.NATIF) {
  Object.defineProperty(navigator, 'share', { value: partageNatif, configurable: true });
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
}
async function partagerFichier(blob, nom) {
  const f = new File([blob], nom, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [f] }) && (C.NATIF || matchMedia('(pointer: coarse)').matches)) {
    try { await navigator.share({ files: [f], title: nom }); return; } catch (e) {
      if (e.name === 'AbortError') return;
      // iPhone/iPad : Safari refuse le partage si la création du fichier a pris trop de temps après le tap → un nouveau tap le relance
      if (e.name === 'NotAllowedError') {
        S.aPartager = f;
        ouvrirModal(`<h2>📄 Fichier prêt</h2><p>${esc(nom)}</p><div class="btns"><button class="btn principal" data-act="partagerPret">📤 Partager / Enregistrer</button><button class="btn" data-act="fermerModal">Fermer</button></div>`);
        return;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function copier(txt, msg = 'Copié') {
  try { await navigator.clipboard.writeText(txt); toast(msg); }
  catch { ouvrirModal(`<p>Copiez le texte :</p><textarea readonly>${esc(txt)}</textarea><div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`); }
}
const uid = () => Math.random().toString(36).slice(2, 9);

// ---------- Chargement des données ----------
async function lireJson(url) {
  const r = await fetch(C.distant(url), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url} : HTTP ${r.status}`);
  return r.json();
}
async function charger() {
  S.charge = Date.now();
  try {
    S.meta = await lireJson('data/meta.json');
    S.saison = LS.get('saison', null) || S.meta.saisonCourante;
    if (!S.meta.saisons.includes(S.saison)) S.saison = S.meta.saisonCourante;
    const [data, config, gyms, chg, res, vac, vis] = await Promise.all([
      lireJson(`data/saison-${S.saison}.json`), lireJson('data/config.json'), lireJson('data/gymnases.json'), lireJson('data/changements.json').catch(() => []),
      lireJson(`data/resultats-${S.saison}.json`).catch(() => null), lireJson('data/vacances.json').catch(() => []),
      lireJson('data/visuels.json').catch(() => null),
    ]);
    S.visuels = vis;
    S.vacances = vac;
    S.data = data; S.configPub = config; S.changements = chg; S.resultats = res?.equipes || {};
    S.gymnases = new Map(gyms.map(g => [g.code, g]));
    S.codesAsvg = new Set(data.equipes.map(e => e.code));
    S.matchsBase = data.matchs; S._amiDe = null;
    S.matchsByCode = new Map(data.matchs.map(m => [m.code, m]));
    S.equipesByCode = new Map(data.equipes.map(e => [e.code, e]));
    let b = brouillon();
    if (b && configsEgales(b, config)) { LS.del('brouillon'); b = null; }
    S.config = b || config;
    fusionnerAmicaux();
    S.erreur = null;
  } catch (e) {
    S.erreur = e.message;
    if (/HTTP 404/.test(e.message)) verifierDemenagement();
  }
  majTitre();
  rendre();
  if (S.data && !traiterLienDemande() && !splashMessages() && !splashVisuels()) verifierChangements();
}

// ---------- Changements depuis la dernière ouverture (popup) ----------
// Instantané local : matchs de « Mon équipe » (ou du club) + fermetures publiées
function instantane() {
  const favs = favoris().filter(c => S.equipesByCode.has(c));
  const ann = C.matchsAnnules(S.configPub, S.matchsByCode);
  const matchs = {};
  for (const m of S.data.matchs) {
    const equipe = favs.find(c => m.dom.code === c || m.ext.code === c) || '';
    if (favs.length && !equipe) continue;
    matchs[m.code] = [m.date, m.heure || '', m.lieu || '', ann.has(m.code) ? 1 : 0, m.reporte ? 1 : 0, libelleMatch(m, equipe)];
  }
  const fermetures = {};
  for (const x of S.configPub.fermetures || []) fermetures[x.id] = [x.date, x.dateFin || '', x.creneauId || '', x.motif || ''];
  const reports = {};
  for (const r of S.configPub.reports || []) {
    if (favs.length && !favs.includes(r.equipe)) continue;
    const m = S.matchsByCode.get(r.code);
    reports[r.id] = [r.statut, m ? libelleMatch(m, r.equipe) : r.code, r.dateRetenue || '', r.motifRefus || ''];
  }
  return { cle: `${S.saison}|${[...favs].sort().join(',')}`, vu: C.todayParis(), matchs, fermetures, reports };
}
function differences(av, ap) {
  const auj = C.todayParis();
  const quand = (d, h) => `${C.fmtDateCourt(d)}${h ? ' ' + C.fmtHeure(h) : ''}`;
  const l = [];
  for (const [code, n] of Object.entries(ap.matchs)) {
    const a = av.matchs[code];
    if (!a) { if (n[0] >= auj) l.push(`🆕 Nouveau match : ${n[5]}, ${quand(n[0], n[1])}`); continue; }
    if (a[0] < auj && n[0] < auj) continue;
    if (a[0] !== n[0] || a[1] !== n[1]) l.push(`📅 ${n[5]} : ${quand(a[0], a[1])} → ${quand(n[0], n[1])}`);
    if (a[2] !== n[2]) l.push(`📍 ${n[5]} : nouveau lieu, ${n[2]}`);
    if (!a[3] && n[3]) l.push(`❌ ${n[5]} (${quand(n[0], n[1])}) : annulé, salle indisponible`);
    if (a[3] && !n[3]) l.push(`✅ ${n[5]} (${quand(n[0], n[1])}) : rétabli`);
    if (!a[4] && n[4]) l.push(`🔁 ${n[5]} : signalé reporté sur volley34`);
  }
  for (const [code, a] of Object.entries(av.matchs)) if (!ap.matchs[code] && a[0] >= auj) l.push(`🗑️ Match retiré : ${a[5]}, ${quand(a[0], a[1])}`);
  const nomCr = id => (S.configPub.creneaux || []).find(c => c.id === id)?.label || '';
  const periode = x => `${C.fmtDateCourt(x[0])}${x[1] && x[1] !== x[0] ? ' → ' + C.fmtDateCourt(x[1]) : ''}${x[2] ? ` (${nomCr(x[2])})` : ''}`;
  for (const [id, n] of Object.entries(ap.fermetures)) if (!av.fermetures[id] && (n[1] || n[0]) >= auj) l.push(`🚫 Salle fermée le ${periode(n)}${n[3] ? ' : ' + n[3] : ''}`);
  for (const [id, a] of Object.entries(av.fermetures)) if (!ap.fermetures[id] && (a[1] || a[0]) >= auj) l.push(`🔓 Salle rouverte le ${periode(a)}`);
  if (av.reports) {
    for (const [id, n] of Object.entries(ap.reports)) {
      if (av.reports[id]?.[0] === n[0]) continue;
      if (n[0] === 'valide') l.push(`✔ Report validé par un administrateur : ${n[1]}, à envoyer à l'adversaire (onglet Reports)`);
      else if (n[0] === 'accepte') l.push(`🤝 Report accepté : ${n[1]}${n[2] ? `, le ${C.fmtDateCourt(n[2])}` : ''}`);
      else if (n[0] === 'refuse') l.push(`✖ Report refusé : ${n[1]}`);
      else if (n[0] === 'rejete') l.push(`🚫 Demande de report non validée : ${n[1]}${n[3] ? ` (${n[3]})` : ''}`);
    }
  }
  return l;
}
function verifierChangements() {
  const ap = instantane();
  const av = LS.get('instantane', null);
  LS.set('instantane', ap);
  if (!av || av.cle !== ap.cle) return; // première ouverture ou autre équipe suivie : on mémorise seulement
  const l = differences(av, ap);
  if (!l.length || !$('#modal').hidden) return;
  const favs = favoris().filter(c => S.equipesByCode.has(c));
  const nom = favs.length ? favs.map(c => S.equipesByCode.get(c).court).join(', ') : 'tout le club';
  const max = 30;
  ouvrirModal(`<h2>🔔 Changements dans le planning</h2>
    <p class="muted">Depuis votre dernière visite (${C.fmtDateCourt(av.vu)}), pour ${esc(nom)}.</p>
    <ul class="liste-chg">${l.slice(0, max).map(x => `<li>${esc(x)}</li>`).join('')}${l.length > max ? `<li>… et ${l.length - max} autre(s)</li>` : ''}</ul>
    <div class="btns"><button class="btn principal" data-act="voirCalendrier">Voir le calendrier</button><button class="btn" data-act="fermerModal">OK</button></div>
    <p class="muted">Choisissez l'équipe suivie dans Réglages › Mon profil.</p>`);
}
function majTitre() {
  $('#sousTitre').textContent = S.data
    ? `Saison ${C.saisonLabel(S.saison)}`
    : (S.erreur ? 'Hors ligne / erreur de chargement' : 'Chargement…');
  // heure du dernier changement des données (meta.donnees, écrit par la synchro) : « Données 13/12/26 à 18:17 »
  const d = S.data && /^(\d{2})(\d{2})-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(S.meta?.donnees || '');
  $('#majDonnees').textContent = d ? `Données ${d[4]}/${d[3]}/${d[2]} à ${d[5]}` : '';
}

// ---------- Config (admin) ----------
function modifierConfig(fn, msg) {
  if (!estAdmin()) { toast('Réservé aux administrateurs (Réglages › Administration)'); return false; }
  const c = structuredClone(S.config);
  fn(c);
  c.maj = C.todayParis();
  c._base = S.config._base || S.configPub.maj;
  if (configsEgales(c, S.configPub)) {
    // la modification annule les précédentes (ex. fermer puis rouvrir) : plus rien à publier
    S.config = S.configPub;
    LS.del('brouillon');
  } else {
    S.config = c;
    LS.set('brouillon', c);
  }
  if (msg) toast(msg);
  rendre();
  return true;
}

// ---------- Comparaison brouillon / version publiée ----------
function canon(o) {
  if (Array.isArray(o)) return o.map(canon);
  if (o && typeof o === 'object') {
    const r = {};
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined && o[k] !== '' && k !== 'maj' && k !== '_base') r[k] = canon(o[k]);
    return r;
  }
  return o;
}
const configsEgales = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

function libelleReport(r) { const m = S.matchsByCode.get(r.code); return m ? libelleMatch(m, r.equipe) : r.code; }
function libelleFermeture(f, cfg) {
  const cr = f.creneauId ? (cfg.creneaux || []).find(c => c.id === f.creneauId)?.label || f.creneauId : 'tous créneaux';
  return `${C.fmtDateCourt(f.date)}${f.dateFin && f.dateFin !== f.date ? ` → ${C.fmtDateCourt(f.dateFin)}` : ''} (${cr})${f.motif ? ' — ' + f.motif : ''}`;
}
// Liste lisible des différences entre la config publiée et le brouillon
function listeChangements(pub, br) {
  const out = [];
  const parId = l => new Map((l || []).map(x => [x.id, x]));
  const CHAMPS_CR = { label: 'nom', jour: 'jour', heure: 'heure', terrains: 'terrains', actif: 'actif' };
  const val = (k, v) => k === 'jour' ? C.JOURS[v] : k === 'actif' ? (v !== false ? 'oui' : 'non') : k === 'heure' ? C.fmtHeure(v) : v;
  // créneaux
  const cp = parId(pub.creneaux), cb = parId(br.creneaux);
  for (const [id, c] of cb) {
    const a = cp.get(id);
    if (!a) { out.push(`➕ Créneau ajouté : ${c.label || ''} ${C.JOURS[c.jour]} ${C.fmtHeure(c.heure)}, ${c.terrains} terrain(s)`); continue; }
    for (const k of Object.keys(CHAMPS_CR)) if (String(a[k] ?? '') !== String(c[k] ?? '')) out.push(`✏️ Créneau « ${a.label || id} » : ${CHAMPS_CR[k]} ${val(k, a[k])} → ${val(k, c[k])}`);
  }
  for (const [id, a] of cp) if (!cb.has(id)) out.push(`➖ Créneau supprimé : ${a.label || id}`);
  // fermetures
  const fp = parId(pub.fermetures), fb = parId(br.fermetures);
  for (const [id, f] of fb) if (!fp.has(id)) out.push(`🚫 Fermeture : ${libelleFermeture(f, br)}`);
  for (const [id, f] of fp) if (!fb.has(id)) out.push(`✅ Réouverture : ${libelleFermeture(f, pub)}`);
  // horaires exceptionnels
  const libH = x => `${C.fmtDateCourt(x.date)} (${(br.creneaux || pub.creneaux || []).find(c => c.id === x.creneauId)?.label || x.creneauId})`;
  const hp = parId(pub.horaires), hb = parId(br.horaires);
  for (const [id, x] of hb) if (!hp.has(id)) out.push(`🕗 Créneau du ${libH(x)} à ${C.fmtHeure(x.heure)}`);
  for (const [id, x] of hp) if (!hb.has(id)) out.push(`🕗 Créneau du ${libH(x)} : horaire habituel rétabli`);
  // matchs amicaux
  const libAmi = a => `${S.equipesByCode.get(a.equipe)?.court || a.equipe} vs ${a.adversaire}, ${C.fmtDateCourt(a.date)}${a.heure ? ' ' + C.fmtHeure(a.heure) : ''}`;
  const ap = parId(pub.amicaux), ab = parId(br.amicaux);
  for (const [id, a] of ab) { const x = ap.get(id); if (!x) out.push(`🤝 Match amical ajouté : ${libAmi(a)}`); else if (JSON.stringify(canon(x)) !== JSON.stringify(canon(a))) out.push(`✏️ Match amical modifié : ${libAmi(a)}`); }
  for (const [id, a] of ap) if (!ab.has(id)) out.push(`🗑️ Match amical supprimé : ${libAmi(a)}`);
  // libellés d'équipes
  const codes = new Set([...Object.keys(pub.equipes || {}), ...Object.keys(br.equipes || {})]);
  for (const code of codes) {
    const a = pub.equipes?.[code]?.libelle || '', b = br.equipes?.[code]?.libelle || '';
    if (a !== b) out.push(`🏐 ${S.equipesByCode.get(code)?.court || code} : « ${a} » → « ${b} »`);
  }
  // reports
  const nomStatut = s => (STATUTS[s] || [s])[0];
  const rp = parId(pub.reports), rb = parId(br.reports);
  for (const [id, r] of rb) {
    const a = rp.get(id);
    if (!a) {
      out.push(r.statut === 'attente' ? `❌ Match annulé, à reporter : ${libelleReport(r)}` : `🔁 Nouveau report (${nomStatut(r.statut).toLowerCase()}) : ${libelleReport(r)}`);
      continue;
    }
    const det = [];
    if (a.statut !== r.statut) det.push(`${nomStatut(a.statut)} → ${nomStatut(r.statut)}`);
    if (JSON.stringify(a.datesProposees || []) !== JSON.stringify(r.datesProposees || [])) det.push(`dates proposées : ${(r.datesProposees || []).map(d => C.fmtDateCourt(d.date)).join(', ') || 'aucune'}`);
    if ((a.dateRetenue || '') !== (r.dateRetenue || '')) det.push(`date retenue : ${r.dateRetenue ? C.fmtDateCourt(r.dateRetenue) : 'aucune'}`);
    if ((a.notes || '') !== (r.notes || '')) det.push('note modifiée');
    if (det.length) out.push(`🔁 ${libelleReport(r)} : ${det.join(' · ')}`);
  }
  for (const [id, a] of rp) if (!rb.has(id)) out.push(`🗑️ Report retiré du suivi : ${libelleReport(a)}`);
  if (!out.length && !configsEgales(pub, br)) out.push('Autres réglages modifiés');
  return out;
}
const b64 = s => { const bytes = new TextEncoder().encode(s); let bin = ''; bytes.forEach(x => { bin += String.fromCharCode(x); }); return btoa(bin); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));
async function gh(path, opts = {}) {
  // pas de « / » final : GitHub répond 404 à la vérification CORS et le navigateur affiche « Failed to fetch »
  const url = `https://api.github.com/repos/${GH.owner}/${GH.repo}${path ? '/' + path : ''}`;
  let r;
  try {
    r = await fetch(url, { ...opts, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${S.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) } });
  } catch {
    throw new Error('GitHub injoignable (connexion internet ?)');
  }
  if (!r.ok) {
    if (r.status === 401) throw new Error('clé invalide ou expirée');
    if ((r.status === 403 || r.status === 404) && path.startsWith('actions/')) throw new Error('la clé ne peut pas lancer la mise à jour (ajoutez la permission « Actions : Read and write »)');
    if (r.status === 403 || r.status === 404) throw new Error('la clé n\'a pas accès au dépôt ${GH.repo} (vérifiez « Only select repositories » et « Contents : Read and write »)');
    if (r.status === 409) throw new Error('conflit : rechargez l\'appli (⟳) puis republiez');
    const t = await r.text();
    throw new Error(`GitHub ${r.status} : ${t.slice(0, 160)}`);
  }
  return r.status === 204 ? null : r.json();
}
// Admin : ⟳ lance le robot de synchro FFVB + volley34 (FSGT), suit son avancement puis recharge les données
let majEnCours = false;
async function lancerMaj(auto = false) {
  if (majEnCours) return toast('Mise à jour FFVB / FSGT déjà en cours…');
  majEnCours = true;
  const btn = $('#btnRefresh'); btn.classList.add('tourne');
  const depuis = Date.now() - 60000;
  try {
    await gh('actions/workflows/sync.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
    toast(auto ? 'Mise à jour automatique FFVB / FSGT lancée (2 à 4 min)…' : 'Mise à jour FFVB / FSGT lancée (2 à 4 min)…');
    const fin = Date.now() + 10 * 60000;
    let run = null;
    while (Date.now() < fin) {
      await new Promise(ok => setTimeout(ok, 15000));
      const l = await gh('actions/workflows/sync.yml/runs?event=workflow_dispatch&per_page=5');
      run = (l?.workflow_runs || []).find(x => Date.parse(x.created_at) >= depuis) || null;
      if (run?.status === 'completed') break;
    }
    if (!run || run.status !== 'completed') { toast('Mise à jour toujours en cours : réessayez ⟳ dans quelques minutes'); return; }
    if (run.conclusion !== 'success') { toast(`Mise à jour en échec (${run.conclusion}) : voir GitHub › Actions`); return; }
    toast('Mise à jour terminée, publication du site…');
    await new Promise(ok => setTimeout(ok, 45000)); // délai de mise en ligne GitHub Pages
    await charger();
    toast('✔ Données FFVB / FSGT à jour');
  } catch (e) {
    toast('Mise à jour : ' + e.message);
    charger();
  } finally {
    majEnCours = false; btn.classList.remove('tourne');
  }
}
// Admin : à l'ouverture de l'appli (ou à son retour au premier plan), la synchro est lancée automatiquement,
// en plus des passages programmés, si le robot n'a pas tourné depuis 30 min (au plus un lancement auto par 30 min)
const MAJ_AUTO = 30 * 60000;
async function majAuto() {
  if (!estAdmin() || majEnCours || !navigator.onLine) return;
  if (Date.now() - LS.get('majAuto', 0) < MAJ_AUTO) return;
  LS.set('majAuto', Date.now());
  try {
    const r = (await gh('actions/workflows/sync.yml/runs?per_page=1'))?.workflow_runs?.[0];
    if (r && (r.status !== 'completed' || Date.now() - Date.parse(r.created_at) < MAJ_AUTO)) return; // en cours ou récent
  } catch { return; }
  lancerMaj(true);
}
async function publier() {
  const b = brouillon();
  if (!b) return toast('Rien à publier');
  try {
    const distant = await gh(`contents/${GH.fichier}?ref=main`);
    const actuel = JSON.parse(unb64(distant.content));
    if (b._base && actuel.maj !== b._base && JSON.stringify(actuel) !== JSON.stringify(S.configPub)) {
      const ok = await demander('Un autre administrateur a publié des modifications depuis que vous avez commencé. Publier quand même (vos réglages remplaceront les siens) ?', 'Publier quand même');
      if (!ok) return;
    }
    const propre = { ...b }; delete propre._base;
    await gh(`contents/${GH.fichier}`, {
      method: 'PUT',
      body: JSON.stringify({ message: `Configuration mise à jour (${C.todayParis()})`, content: b64(JSON.stringify(propre, null, 1) + '\n'), sha: distant.sha, branch: 'main' }),
    });
    S.configPub = propre; S.config = propre; LS.del('brouillon');
    toast('Publié ✔ (visible par tous d\'ici 1 à 2 minutes)');
    rendre();
  } catch (e) { toast('Échec de la publication : ' + e.message); }
}
// Réglages hors planning (thème des visuels, noms affichés, libellés) : écrits directement dans la configuration
// publiée, sans passer par le brouillon ni « Publier ». Un brouillon de planning en cours reçoit la même modification.
async function enregistrerDirect(fn, msg, visuels = false) {
  if (!estAdmin()) { toast('Réservé aux administrateurs (Réglages › Administration)'); return false; }
  try {
    const distant = await gh(`contents/${GH.fichier}?ref=main`);
    const actuel = JSON.parse(unb64(distant.content));
    fn(actuel);
    actuel.maj = C.todayParis();
    await gh(`contents/${GH.fichier}`, {
      method: 'PUT',
      body: JSON.stringify({ message: `Réglages mis à jour (${C.todayParis()})`, content: b64(JSON.stringify(actuel, null, 1) + '\n'), sha: distant.sha, branch: 'main' }),
    });
    const b = brouillon();
    S.configPub = actuel;
    if (b) { fn(b); b._base = actuel.maj; S.config = b; LS.set('brouillon', b); } else S.config = actuel;
    toast(msg);
    if (visuels) suivreVisuels();
    rendre();
    return true;
  } catch (e) { toast('Enregistrement impossible : ' + e.message); return false; }
}
// Après un changement qui refait les visuels : relit data/visuels.json jusqu'à la nouvelle version (8 minutes au plus)
let suiviVisuels = null;
function suivreVisuels() {
  clearInterval(suiviVisuels);
  const avant = S.visuels?.empreinte, fin = Date.now() + 8 * 60000;
  S.visuelsAttente = true;
  suiviVisuels = setInterval(async () => {
    try {
      const v = await lireJson(`data/visuels.json?t=${Date.now()}`);
      if (v?.empreinte && v.empreinte !== avant) { S.visuels = v; S.visuelsAttente = false; clearInterval(suiviVisuels); toast('Visuels mis à jour ✔'); if (ongletCourant() === 'com') rendre(); return; }
    } catch { /* réseau : on réessaie */ }
    if (Date.now() > fin) { S.visuelsAttente = false; clearInterval(suiviVisuels); if (ongletCourant() === 'com') rendre(); }
  }, 20000);
}
// Logo d'un club adverse : image réduite (400 px max) en PNG, envoyée dans logos/<clé>.png
async function envoyerLogo(cle, fichier) {
  if (!estAdmin()) return toast('Réservé aux administrateurs');
  try {
    const img = await createImageBitmap(fichier);
    const k = Math.min(1, 400 / Math.max(img.width, img.height));
    const cv = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
    const octets = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
    const contenu = btoa(bin);
    let sha;
    try { sha = (await gh(`contents/logos/${cle}.png?ref=main`)).sha; } catch { /* nouveau logo */ }
    await gh(`contents/logos/${cle}.png`, { method: 'PUT', body: JSON.stringify({ message: `Logo ${cle}`, content: contenu, branch: 'main', ...(sha ? { sha } : {}) }) });
    S.logosAjoutes = { ...(S.logosAjoutes || {}), [cle]: URL.createObjectURL(blob) };
    toast('Logo enregistré ✔ (visuels refaits dans 3 minutes environ)');
    suivreVisuels();
    rendre();
  } catch (e) { toast('Logo non enregistré : ' + e.message); }
}
// Réglages › Logos des adversaires : FSGT chargés depuis volley34 par la synchro ; les autres ajoutés ici
function clubsAdverses() {
  const clubs = new Map();
  const ajout = (nom, fed) => {
    const k = C.cleLogo(nom);
    if (k && k !== 'v34-asvg' && !clubs.has(k)) clubs.set(k, { k, nom: nom.includes('/') ? nom.split('/')[0] : nom.replace(/\s+\d+$/, ''), fed });
  };
  for (const m of S.data.matchs) for (const t of [m.dom, m.ext]) {
    if (S.codesAsvg.has(t.code) || m.amical) continue;
    if (m.plateau || t.code === 'FFVB-PLATEAU') { for (const x of (t.nom.split(':').slice(1).join(':') || '').split(',')) if (x.trim() && !/poussin/i.test(x)) ajout(x.trim(), m.fed); continue; }
    ajout(t.nom, m.fed);
  }
  return [...clubs.values()].sort((a, b) => a.fed.localeCompare(b.fed) || a.nom.localeCompare(b.nom, 'fr'));
}
function carteLogos() {
  const clubs = clubsAdverses();
  // vignette : logos/<clé>.png, puis .jpg ; sinon « aucun logo »
  const vignette = k => S.logosAjoutes?.[k] ? `<img src="${S.logosAjoutes[k]}" alt="" class="logo-club">`
    : `<img src="${C.distant(`logos/${k}.png`)}" alt="" class="logo-club" onerror="if(!this.dataset.j){this.dataset.j=1;this.src='${C.distant(`logos/${k}.jpg`)}'}else{this.replaceWith(Object.assign(document.createElement('span'),{className:'muted logo-club vide-logo',textContent:'aucun logo'}))}">`;
  return `<details class="carte"><summary>🛡️ Logos des adversaires (visuels)</summary>
    <p class="muted">Les logos des clubs FSGT viennent de volley34.fr automatiquement. Pour les autres, choisissez une image (capture du site ou de la page Facebook du club) : elle est enregistrée tout de suite et les visuels sont refaits.</p>
    ${clubs.map(c => `<div class="ligne logo-ligne">${vignette(c.k)}<span class="espace"><strong>${esc(c.nom)}</strong><br><span class="muted">${c.fed}</span></span>
      <label class="btn petit">📷 Choisir<input type="file" accept="image/*" data-logo="${c.k}" hidden></label></div>`).join('')}
  </details>`;
}
async function annulerBrouillon() {
  if (!(await demander('Abandonner toutes les modifications non publiées ?', 'Abandonner'))) return;
  LS.del('brouillon'); S.config = S.configPub; rendre();
}

// ---------- Accès aux données ----------
const libelleEquipe = code => S.config?.equipes?.[code]?.libelle || '';
// Nom affiché d'une équipe du club (renommage par un admin, affichage seulement : les codes ne changent pas)
function appliquerNoms() {
  for (const e of S.data?.equipes || []) { e.courtOrig ??= e.court; e.court = S.config?.equipes?.[e.code]?.nom || e.courtOrig; }
}
const nomEq = cote => S.equipesByCode?.get(cote?.code)?.court || C.courtNom(cote?.nom || '');
const domicileGym = () => S.gymnases.get(S.config.gymnaseDomicile || 'GIGEAN');
const domicileTexte = () => { const g = domicileGym(); return g ? `${g.nom}, ${g.ville}` : 'Gigean'; };
function matchsFiltres(equipe = S.filtre.equipe) {
  if (equipe === FAV) { const f = new Set(favoris()); return S.data.matchs.filter(m => f.has(m.dom.code) || f.has(m.ext.code)); }
  return S.data.matchs.filter(m => !equipe || m.dom.code === equipe || m.ext.code === equipe);
}
function contactDe(nom) { return S.annuaire?.equipes?.[C.norm(nom)] || null; }
function annules() { return C.matchsAnnules(S.config, S.matchsByCode); }
// Ajoute une fermeture ; si salle indisponible, crée un report « À reporter » par match à domicile touché
function ajouterFermeture(c, f, salleIndispo) {
  c.fermetures = c.fermetures || [];
  c.fermetures.push(f);
  if (!salleIndispo) return 0;
  c.reports = c.reports || [];
  const auj = C.todayParis();
  let n = 0;
  for (const m of C.matchsTouches(c, S.data.matchs, f)) {
    if (m.amical || m.date < auj || c.reports.some(r => r.code === m.code && ['attente', 'valide', 'propose', 'accepte'].includes(r.statut))) continue;
    const v = C.vue(m, S.codesAsvg);
    c.reports.push({ id: uid(), code: m.code, equipe: v.nous.code, statut: 'attente', mode: 'dom', salleIndispo: true, fermetureId: f.id, motif: f.motif || 'Salle indisponible', cree: auj, dateInitiale: m.date });
    n++;
  }
  return n;
}
function creneaux() { return C.calculerCreneaux({ config: S.config, matchs: S.data.matchs, saison: S.saison }); }
const webcalUrl = code => `${C.SITE_URL}ics/${code}.ics`.replace(/^https:/, 'webcal:');
const httpsIcs = code => `${C.SITE_URL}ics/${code}.ics`;
// Abonnement officiel volley34 d'une équipe FSGT (section Calendrier du site, après choix de l'équipe)
const volley34Ics = code => `${C.VOLLEY34}/icalendar.aspx?equipe=${encodeURIComponent(code)}`;
function libelleMatch(m, equipe = '') {
  const v = C.vue(m, S.codesAsvg, equipe);
  if (v.derby && !equipe) return `${nomEq(m.dom)} vs ${nomEq(m.ext)}`;
  return `${nomEq(v.nous)} vs ${v.eux.nom}`;
}

// ---------- Visuels réseaux sociaux (générés par l'Action : résultats de la semaine écoulée, annonces de la semaine) ----------
// Les images sont sur la branche « visuels » du dépôt (écrasée à chaque génération), l'index dans data/visuels.json.
const RAW_VISUELS = `https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/visuels/`;
const baseVisuels = () => !C.NATIF && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '' : RAW_VISUELS;
const VAR_DEFAUT = { FSGT: 'clair-rouge', FFVB: 'clair-bleu', ANNONCE: 'clair-rouge' };
const THEMES_VISUELS = { auto: 'Automatique', saison: 'Saison', 'octobre-rose': 'Octobre rose', halloween: 'Halloween', noel: 'Noël', 'nouvel-an': 'Nouvel an', 'fin-saison': 'Fin de saison' };
const visuelsV2 = () => S.visuels?.v === 2 ? S.visuels : null;
const urlVisuel = (img, v) => `${baseVisuels()}${img.fichiers[v] || Object.values(img.fichiers)[0]}?v=${S.visuels?.empreinte || ''}`;
function varianteAdmin() { const p = LS.get('visuelChoix', {}); return `${p.fond || 'clair'}-${p.couleur || 'rouge'}`; }
// Images d'un onglet : [{ img, nom, titre }]
function listeVisuels(onglet) {
  const V = visuelsV2();
  if (!V) return [];
  if (onglet === 'annonces') {
    const A = V.annonces || { recap: [], affiches: [] };
    return [
      ...A.recap.map((img, i) => ({ img, titre: `Récapitulatif${A.recap.length > 1 ? ` ${i + 1}/${A.recap.length}` : ''} · ${img.matchs} match(s)`, nom: `ASVG-annonces-${A.semaine}${A.recap.length > 1 ? `-${i + 1}` : ''}.png` })),
      ...A.affiches.map(img => ({ img, titre: `${C.fmtDateCourt(img.date)}${img.heure ? ' ' + C.fmtHeure(img.heure) : ''} · ${img.titre}`, nom: `ASVG-match-${img.date}-${C.norm(img.titre).replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.png` })),
    ];
  }
  const k = {};
  return (V.images || []).map(img => {
    const n = V.images.filter(x => x.fed === img.fed).length;
    k[img.fed] = (k[img.fed] || 0) + 1;
    return { img, titre: `${img.fed} · ${img.matchs} match(s)`, nom: `ASVG-resultats-${img.fed}-${V.semaine}${n > 1 ? `-${k[img.fed]}` : ''}.png` };
  });
}
// Message WhatsApp du club : matchs de la semaine (FFVB et FSGT), triés par date, jour écrit une seule fois
//   Mercredi 09/12 :
//   Club Dorothée - VLM/5A Paf Attack!
//   Gymnase François Rabelais (Montpellier)
//   20:00
// Matchs amicaux exclus des communications du club, sauf option cochée ; option « À Gigean » : seulement les matchs joués à Gigean
const aGigean = m => /gigean/i.test(S.gymnases.get(m.gym)?.ville || m.lieu || '');
function messageWhatsapp(lundi, fed = '', amicaux = false, gigean = false, fin = C.addDays(lundi, 6)) {
  const an = annules();
  const vus = new Set();
  const periode = S.data.matchs.filter(m => m.date >= lundi && m.date <= fin && !an.has(m.code) && (!fed || (m.fed || 'FSGT') === fed) && (!gigean || aGigean(m)));
  const nAmicaux = periode.filter(m => m.amical).length;
  const liste = periode.filter(m => amicaux || !m.amical)
    .filter(m => !m.plateau || !vus.has(`${m.date}|${m.lieu}`) && vus.add(`${m.date}|${m.lieu}`))
    .sort((a, b) => (a.date + (a.heure || '99')).localeCompare(b.date + (b.heure || '99')));
  const cote = t => S.codesAsvg.has(t.code) ? nomEq(t) : t.code === 'FFVB-PLATEAU' ? 'Plateau' : t.nom;
  const salle = m => { const g = S.gymnases.get(m.gym); return g ? `${g.nom} (${g.ville})` : m.lieu; };
  const blocs = [];
  let jour = '';
  for (const m of liste) {
    const l = [];
    if (m.date !== jour) {
      jour = m.date;
      const j = C.JOURS[C.weekday(m.date)];
      l.push(`📅 *${j[0].toUpperCase() + j.slice(1)} ${m.date.slice(8, 10)}/${m.date.slice(5, 7)}*`);
    }
    const vu = C.vue(m, S.codesAsvg);
    const ic = m.plateau ? '🏐' : vu.dom || vu.derby ? '🏠' : '🚘';
    l.push(`${ic} ${cote(m.dom)} 🆚 ${cote(m.ext)}`, ...(m.comp === 'CO' ? ['🏆 Coupe Robert Potier'] : []), `📍 ${salle(m)}`, `⏰ ${m.heure ? m.heure.replace(':', 'h') : 'heure à confirmer'}`);
    blocs.push(l.join('\n'));
  }
  return { texte: blocs.join('\n\n'), n: liste.length, fin, nAmicaux };
}
function carteWhatsapp() {
  const lundi = C.mondayOf(C.todayParis());
  const sem = LS.get('waSemaine', 'cette');
  // « Dates » : période libre (du… au…) ; sinon les champs affichent les bornes de la semaine choisie
  const libre = sem === 'dates' && LS.get('waDu', '');
  const debut = libre ? LS.get('waDu') : sem === 'prochaine' ? C.addDays(lundi, 7) : lundi;
  const finChoisie = libre ? (LS.get('waAu', '') >= debut ? LS.get('waAu') : debut) : C.addDays(debut, 6);
  const fed = LS.get('waFed', '');
  const avecAmis = LS.get('waAmicaux', false);
  const gigean = LS.get('waGigean', false);
  const { texte, n, fin, nAmicaux } = messageWhatsapp(debut, fed, avecAmis, gigean, finChoisie);
  return `<details class="carte"><summary>💬 Message WhatsApp du club</summary>
    <div class="chips" style="margin-top:8px">${[['', 'FFVB + FSGT'], ['FFVB', 'FFVB'], ['FSGT', 'FSGT']].map(([k, l]) => `<button class="chip ${fed === k ? 'actif' : ''}" data-act="waFed" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="chips">${[['cette', 'Cette semaine'], ['prochaine', 'Semaine prochaine'], ['dates', '📅 Dates']].map(([k, l]) => `<button class="chip ${sem === k ? 'actif' : ''}" data-act="waSemaine" data-v="${k}" data-du="${debut}" data-au="${fin}">${l}</button>`).join('')}</div>
    <div class="grille2"><label class="champ">Du<input type="date" data-wa-date="du" value="${debut}"></label><label class="champ">Au<input type="date" data-wa-date="au" value="${fin}" min="${debut}"></label></div>
    <div class="chips"><button class="chip ${gigean ? 'actif' : ''}" data-act="waGigean">🏠 À Gigean</button></div>
    ${nAmicaux ? `<div class="chips"><button class="chip ${avecAmis ? 'actif' : ''}" data-act="waAmicaux">🤝 Inclure ${nAmicaux > 1 ? `les ${nAmicaux} matchs amicaux` : 'le match amical'}</button></div>` : ''}
    <p class="muted">Matchs ${fed || 'FFVB et FSGT'}${gigean ? ' à Gigean' : ''} du ${C.fmtDateCourt(debut)} au ${C.fmtDateCourt(fin)} (${n}), matchs annulés${nAmicaux && !avecAmis ? ' et amicaux' : ''} exclus.</p>
    ${n ? `<textarea readonly rows="12" id="msgWhatsapp">${esc(texte)}</textarea>
    <div class="btns"><button class="btn principal" data-act="copier" data-txt="${esc(texte)}">📋 Copier</button>
    <a class="btn bleu" href="https://wa.me/?text=${encodeURIComponent(texte)}" target="_blank" rel="noopener">WhatsApp</a></div>` : `<div class="vide">Aucun match ${sem === 'dates' ? 'sur cette période' : 'cette semaine-là'}.</div>`}
  </details>`;
}
// Choix d'équipes en deux colonnes FSGT / FFVB, cases à cocher (aucune cochée = tout le club)
function choixEquipes(sel, act) {
  const col = f => {
    const eqs = S.data.equipes.filter(e => (e.fed || 'FSGT') === f);
    return eqs.length ? `<fieldset class="col-eq"><legend>${f}</legend>${eqs.map(e => `<label class="case"><input type="checkbox" data-act="${act}" data-code="${e.code}"${sel.includes(e.code) ? ' checked' : ''}><span>${esc(e.court)}</span></label>`).join('')}</fieldset>` : '';
  };
  return `<div class="choix-eq">${col('FSGT')}${col('FFVB')}</div>`;
}
const resumeEquipes = sel => sel.length ? sel.map(c => S.equipesByCode.get(c)?.court || c).join(', ') : 'tout le club';

// Apparence commune aux visuels : fond et couleur (préférence de ce téléphone), thème (réglage du club)
function carteApparence() {
  const p = LS.get('visuelChoix', {}), fond = p.fond || 'clair', couleur = p.couleur || 'rouge';
  const puce = (k, v, lib, actif) => `<button class="chip ${actif ? 'actif' : ''}" data-act="choixVisuel" data-k="${k}" data-v="${v}">${lib}</button>`;
  const themeCfg = S.config.visuels?.theme || 'auto';
  return `<details class="carte"><summary>🎨 Apparence des visuels</summary>
    <div class="ligne"><strong>Fond</strong><span class="chips">${puce('fond', 'clair', '☀️ Clair', fond === 'clair')}${puce('fond', 'sombre', '🌙 Sombre', fond === 'sombre')}</span></div>
    <div class="ligne"><strong>Couleur</strong><span class="chips">${puce('couleur', 'rouge', '🔴 Rouge', couleur === 'rouge')}${puce('couleur', 'bleu', '🔵 Bleu', couleur === 'bleu')}</span></div>
    <div class="ligne"><strong>Thème</strong><span class="chips">${Object.entries(THEMES_VISUELS).map(([k, n]) => `<button class="chip ${themeCfg === k ? 'actif' : ''}" data-act="themeVisuel" data-v="${k}">${k === 'auto' && themeCfg === 'auto' ? `Automatique (${esc(C.THEMES_NOMS[C.themeDu(C.addDays(C.mondayOf(C.todayParis()), 3), {})])})` : n}</button>`).join('')}</span></div>
    <p class="muted">Le thème suit le calendrier (octobre rose, Halloween, Noël, nouvel an, fin de saison). Un choix de thème est enregistré pour le club et passe avant la date ; les visuels automatiques sont refaits en 3 minutes environ.</p></details>`;
}

// Visuels créés sur le téléphone, en quelques secondes (Chrome ; pas sur iPhone) : type, semaine et équipes au choix,
// avec l'apparence choisie ; rien n'est publié, les images sont partagées depuis le téléphone
const VL_TYPES = [['annonces', 'Annonces · cette semaine'], ['prochaine', 'Annonces · semaine prochaine'], ['resultats', 'Résultats · semaine dernière']];
function carteVisuelsLocaux() {
  const type = LS.get('vlType', 'annonces');
  const sel = LS.get('vlEquipes', []);
  const l = S.visuelsLocaux;
  let h = `<details class="carte" id="carteVl"><summary>📱 Créer des visuels sur le téléphone</summary>
    <p class="muted">En quelques secondes, avec l'apparence choisie ci-dessus. Aucune équipe cochée = tout le club.</p>
    <div class="chips">${VL_TYPES.map(([k, n]) => `<button class="chip ${type === k ? 'actif' : ''}" data-act="vlType" data-v="${k}">${n}</button>`).join('')}</div>
    ${choixEquipes(sel, 'vlEquipe')}
    <div class="btns"><button class="btn principal" data-act="creerVisuelsLocaux" id="btnVl"${S.vlEnCours ? ' disabled' : ''}>${S.vlEnCours ? '⏳ Création…' : '🎨 Créer les visuels'}</button>${sel.length ? '<button class="btn" data-act="vlEquipe" data-code="">Tout le club</button>' : ''}</div>`;
  if (l && !l.length) h += '<div class="vide">Aucun match pour ce choix.</div>';
  if (l?.length) {
    h += l.map((x, i) => `<div class="carte visuel"><strong>${esc(x.titre)}</strong><img src="${x.url}" alt="${esc(x.titre)}">
      <div class="btns"><button class="btn principal" data-act="partagerLocal" data-i="${i}">📤 Partager</button><button class="btn" data-act="telechargerLocal" data-i="${i}">⬇️ Télécharger</button></div></div>`).join('');
    if (l.length > 1) h += `<div class="btns"><button class="btn noir" data-act="partagerLocal" data-i="tous">📤 Tout partager (${l.length} images)</button></div>`;
  }
  return h + '</details>';
}
function viderVisuelsLocaux() { (S.visuelsLocaux || []).forEach(x => URL.revokeObjectURL(x.url)); S.visuelsLocaux = null; }
async function creerVisuelsLocaux() {
  if (S.vlEnCours) return;
  S.vlEnCours = true; viderVisuelsLocaux(); rendre();
  const type = LS.get('vlType', 'annonces');
  const p = LS.get('visuelChoix', {});
  const lundiCourant = C.mondayOf(C.todayParis());
  const lundi = type === 'prochaine' ? C.addDays(lundiCourant, 7) : type === 'resultats' ? C.addDays(lundiCourant, -7) : lundiCourant;
  try {
    const { creerVisuels } = await import('./visuels-local.js');
    const liste = await creerVisuels({
      type: type === 'resultats' ? 'resultats' : 'annonces', lundi, equipes: LS.get('vlEquipes', []),
      saisonData: { ...S.data, matchs: S.matchsBase }, resultats: { equipes: S.resultats }, config: S.configPub,
      style: p.fond || 'clair', couleur: p.couleur || 'rouge',
      progression: (i, n) => { const b = $('#btnVl'); if (b) b.textContent = `⏳ Image ${i + 1} / ${n}…`; },
    });
    S.visuelsLocaux = liste.map(x => ({ ...x, url: URL.createObjectURL(x.blob) }));
    if (liste.length) toast(`✔ ${liste.length} image${liste.length > 1 ? 's' : ''} prête${liste.length > 1 ? 's' : ''}`);
  } catch (e) { toast('Création impossible : ' + e.message); }
  S.vlEnCours = false;
  rendre();
  $('#carteVl')?.scrollIntoView({ block: 'start' });
}
function partagerLocaux(quoi, telecharger = false) {
  const l = S.visuelsLocaux || [];
  const choix = quoi === 'tous' ? l : [l[Number(quoi)]].filter(Boolean);
  const fichiers = choix.map(x => new File([x.blob], x.nom, { type: 'image/png' }));
  if ((!telecharger || C.NATIF) && navigator.canShare?.({ files: fichiers })) { navigator.share({ files: fichiers, title: 'Gigean Volley' }).catch(() => {}); return; }
  for (const x of choix) { const a = Object.assign(document.createElement('a'), { href: x.url, download: x.nom }); document.body.appendChild(a); a.click(); a.remove(); }
}

// Visuels automatiques (robot GitHub, chaque semaine) : équipes choisies pour le club (config.visuels.equipes, absent = tout le club)
function equipesVisuelsPub() { return S.configPub.visuels?.equipes || []; }
function carteVisuelsAuto() {
  const V = visuelsV2();
  const onglet = LS.get('visuelOnglet', 'annonces');
  const p = LS.get('visuelChoix', {}), v = `${p.fond || 'clair'}-${p.couleur || 'rouge'}`;
  const pub = equipesVisuelsPub();
  const sel = S.selVisuels || pub;
  const change = [...sel].sort().join() !== [...pub].sort().join();
  let h = `<details class="carte"><summary>🤖 Visuels automatiques de la semaine</summary>
    <p class="muted">Faits chaque semaine par le robot GitHub, pour tous les administrateurs. Équipes : <strong>${esc(resumeEquipes(pub))}</strong>.</p>
    <details class="sous"><summary>🎯 Changer les équipes</summary>
      <p class="muted">Cochez les équipes, puis « Générer » : images refaites en 3 minutes environ, et gardées les semaines suivantes. Aucune cochée = tout le club.</p>
      ${choixEquipes(sel, 'selEquipeVisuel')}
      <div class="btns"><button class="btn principal" data-act="genererVisuels"${change ? '' : ' disabled'}>🎨 Générer les visuels</button>${sel.length ? '<button class="btn" data-act="selEquipeVisuel" data-code="">Tout le club</button>' : ''}</div>
    </details>
    <div class="bascule" style="margin-top:10px"><button class="${onglet === 'annonces' ? 'actif' : ''}" data-act="ongletVisuel" data-v="annonces">Annonces de la semaine</button><button class="${onglet === 'resultats' ? 'actif ext' : ''}" data-act="ongletVisuel" data-v="resultats">Résultats</button></div>`;
  const attendu = C.themeDu(C.addDays(C.mondayOf(C.todayParis()), 3), S.config);
  if (S.visuelsAttente || (V && V.theme !== attendu)) h += `<div class="alerte info">⏳ Images en cours de fabrication avec le thème <strong>${esc(C.THEMES_NOMS[attendu] || attendu)}</strong> (3 minutes environ) : elles s'afficheront ici toutes seules.</div>`;
  if (!V) return h + '<div class="vide">Les visuels sont en cours de génération : revenez dans quelques minutes.</div></details>';
  const liste = listeVisuels(onglet);
  const A = V.annonces;
  // visuels faits à partir de la config publiée : option seulement si un amical publié tombe dans la semaine annoncée
  const amisSem = onglet === 'annonces' ? (S.configPub.amicaux || []).filter(a => a.date >= A.semaine && a.date <= A.fin).length : 0;
  if (amisSem) h += `<div class="chips"><button class="chip ${S.config.visuels?.amicaux ? 'actif' : ''}" data-act="amicauxVisuels">🤝 Inclure ${amisSem > 1 ? `les ${amisSem} matchs amicaux` : 'le match amical'} dans les annonces</button></div>`;
  h += `<p class="muted">${onglet === 'annonces' ? `Matchs du ${C.fmtDateCourt(A.semaine)} au ${C.fmtDateCourt(A.fin)} : un récapitulatif et une affiche par match.` : `Résultats du ${C.fmtDateCourt(V.semaine)} au ${C.fmtDateCourt(V.fin)}.`}</p>`;
  if (!liste.length) return h + `<div class="vide">${onglet === 'annonces' ? 'Aucun match cette semaine.' : 'Aucun match joué la semaine dernière.'}</div></details>`;
  liste.forEach(({ img, titre }, i) => {
    h += `<div class="carte visuel"><strong>${esc(titre)}</strong>
      <img src="${esc(urlVisuel(img, v))}" alt="${esc(titre)}" loading="lazy">
      <div class="btns"><button class="btn principal" data-act="partagerVisuel" data-i="${i}">📤 Partager</button>
      <button class="btn" data-act="telechargerVisuel" data-i="${i}">⬇️ Télécharger</button></div></div>`;
  });
  if (liste.length > 1) h += `<div class="btns"><button class="btn noir" data-act="partagerVisuel" data-i="tous">📤 Tout partager (${liste.length} images)</button></div>`;
  return h + '</details>';
}
function vVisuels() {
  return `<h2>Com</h2><p class="graff" style="margin:-8px 0 10px;font-size:20px;color:var(--rouge-t)">pour les réseaux du club</p>
    ${carteMessages()}
    ${carteWhatsapp()}
    ${carteApparence()}
    ${IOS ? '' : carteVisuelsLocaux()}
    ${carteVisuelsAuto()}`;
}
async function fichierVisuel({ img, nom }, v) {
  const r = await fetch(urlVisuel(img, v));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new File([await r.blob()], nom, { type: 'image/png' });
}
async function partagerVisuels(quoi, telecharger = false) {
  const liste = listeVisuels(LS.get('visuelOnglet', 'annonces'));
  const choix = quoi === 'tous' ? liste : [liste[Number(quoi)]].filter(Boolean);
  let fichiers;
  try { fichiers = await Promise.all(choix.map(x => fichierVisuel(x, varianteAdmin()))); } catch (e) { return toast(`Image indisponible (${e.message})`); }
  if ((!telecharger || C.NATIF) && navigator.canShare?.({ files: fichiers })) {
    try { await navigator.share({ files: fichiers, title: 'Gigean Volley' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of fichiers) {
    const url = URL.createObjectURL(f);
    const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

// Écran d'accueil : annonces de la semaine et résultats de la semaine écoulée, une fois par semaine, aux non-administrateurs
// ---------- Messages du club (admin → tous) ----------
// config.messages : [{ id, titre, texte, important, fin (dernier jour d'affichage), cree }]
// Affichés en plein écran au lancement, une fois par personne ; « important » reste aussi en bandeau jusqu'à la fin.
const messagesActifs = () => (S.configPub?.messages || []).filter(m => m.fin >= C.todayParis() && (m.cree || '') <= C.todayParis());
const texteMessage = t => esc(t || '').replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`).replace(/\n/g, '<br>');
const carteMessage = m => `<div class="msg ${m.important ? 'msg-imp' : ''}">
    <div class="msg-icone" aria-hidden="true">${m.important ? '⚠️' : '📣'}</div>
    <div class="msg-genre">${m.important ? 'Important' : 'Info club'}</div>
    <h2>${esc(m.titre)}</h2>${m.texte ? `<div class="msg-texte">${texteMessage(m.texte)}</div>` : ''}
    <div class="muted msg-fin">Jusqu'au ${C.fmtDateCourt(m.fin)}</div></div>`;
// Splash à plusieurs pages : un tap passe à la suivante ; la croix et les boutons n'apparaissent
// qu'une fois la dernière page atteinte (impossible de tout passer sans avoir vu chaque page)
const SUITE = '<span class="splash-suite">Touchez pour continuer ›</span>';
function splashPagine(d) {
  const defile = d.querySelector('.splash-defile');
  const n = defile.children.length;
  let loin = 0;
  const page = () => Math.round(defile.scrollLeft / defile.clientWidth);
  const maj = () => {
    const i = page();
    loin = Math.max(loin, i);
    d.querySelectorAll('.splash-points i').forEach((p, k) => p.classList.toggle('actif', k === i));
    d.classList.toggle('fin', loin >= n - 1);
  };
  defile.addEventListener('scroll', maj);
  defile.addEventListener('click', e => {
    if (e.target.closest('a, button')) return;
    const i = page();
    if (i < n - 1) defile.scrollTo({ left: (i + 1) * defile.clientWidth, behavior: 'smooth' });
  });
  maj();
}
function splashMessages() {
  if (!S.data) return false;
  const vus = new Set(LS.get('messagesVus', []));
  const nouveaux = messagesActifs().filter(m => !vus.has(m.id)).sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0));
  if (!nouveaux.length) return false;
  const d = document.createElement('div');
  d.id = 'splash';
  d.className = 'splash-msg';
  d.innerHTML = `<button class="splash-x" data-splash="lu" aria-label="Fermer">✕</button><div class="splash-defile">${nouveaux.map(m => `<div class="msg-page">${carteMessage(m)}</div>`).join('')}</div>
    ${nouveaux.length > 1 ? `<div class="splash-points">${nouveaux.map((_, i) => `<i class="${i ? '' : 'actif'}"></i>`).join('')}</div>` : ''}
    <div class="splash-btns">${SUITE}<button class="btn principal" data-splash="lu">${nouveaux.length > 1 ? `J'ai lu les ${nouveaux.length} messages` : "J'ai lu"}</button></div>`;
  document.body.appendChild(d);
  splashPagine(d);
  d.addEventListener('click', e => {
    if (!e.target.closest('[data-splash]')) return;
    // on ne garde en mémoire que les messages encore affichés
    const actifs = new Set(messagesActifs().map(m => m.id));
    LS.set('messagesVus', [...new Set([...vus, ...nouveaux.map(m => m.id)])].filter(id => actifs.has(id)));
    d.remove();
    if (!splashVisuels()) verifierChangements();
  });
  return true;
}
// Onglet Com (admin) : messages en cours et passés, création / modification / suppression
function carteMessages() {
  const auj = C.todayParis();
  const l = [...(S.configPub?.messages || [])].sort((a, b) => b.fin.localeCompare(a.fin));
  const ligne = m => `<div class="ligne msg-ligne ${m.fin < auj ? 'passe' : ''}"><span>${m.important ? '⚠️' : '📣'}</span>
    <span class="espace"><strong>${esc(m.titre)}</strong><br><span class="muted">${m.fin < auj ? 'Terminé le' : "Jusqu'au"} ${C.fmtDateCourt(m.fin)}${m.important ? ' · important' : ''}</span></span>
    <button class="btn petit" data-act="editerMessage" data-id="${m.id}">✏️</button><button class="btn petit" data-act="supprimerMessage" data-id="${m.id}">🗑️</button></div>`;
  return `<details class="carte"><summary>📢 Messages aux membres</summary>
    <p class="muted">Affiché en plein écran à l'ouverture de l'appli, une fois par personne, jusqu'à la date de fin. Un message important reste aussi en bandeau en haut de l'appli.</p>
    ${l.map(ligne).join('') || '<div class="vide">Aucun message.</div>'}
    <div class="btns"><button class="btn principal" data-act="editerMessage">＋ Nouveau message</button></div></details>`;
}
function splashVisuels() {
  const V = visuelsV2();
  if (estAdmin() || !V || S.saison !== S.meta.saisonCourante) return false;
  const lundi = C.mondayOf(C.todayParis());
  // non-admin, premier lancement de la semaine : une page de résultats FSGT et une FFVB (la première de chaque),
  // seulement si les résultats de la semaine écoulée sont nouveaux (jamais montrés)
  if (V.semaine !== C.addDays(lundi, -7)) return false;
  const res = ['FSGT', 'FFVB'].map(fed => (V.images || []).find(img => img.fed === fed)).filter(Boolean).map(img => [img, VAR_DEFAUT[img.fed], `Résultats ${img.fed}`]);
  const imgs = res;
  if (!imgs.length || LS.get('splashVu', '') === lundi) return false;
  LS.set('splashVu', lundi);
  const d = document.createElement('div');
  d.id = 'splash';
  d.innerHTML = `<button class="splash-x" data-splash="fermer" aria-label="Fermer">✕</button><div class="splash-defile">${imgs.map(([img, v, alt]) => `<img src="${esc(urlVisuel(img, v))}" alt="${esc(alt)}">`).join('')}</div>
    ${imgs.length > 1 ? `<div class="splash-points">${imgs.map((_, i) => `<i class="${i ? '' : 'actif'}"></i>`).join('')}</div>` : ''}
    <div class="splash-btns">${SUITE}<button class="btn principal" data-splash="calendrier">🏐 Voir le calendrier</button>${res.length ? '<button class="btn" data-splash="resultats">🏆 Résultats</button>' : ''}<button class="btn" data-splash="fermer">Fermer</button></div>`;
  document.body.appendChild(d);
  splashPagine(d);
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-splash]');
    if (!b) return;
    d.remove();
    if (b.dataset.splash !== 'fermer') location.hash = '#' + b.dataset.splash;
    verifierChangements();
  });
  return true;
}

// ---------- Rendu ----------
const vues = { salle: vPlanning, calendrier: vMatchs, resultats: vResultats, reports: vReports, exports: vExports, com: vVisuels, reglages: vReglages };
const ANCIENS = { planning: 'salle', matchs: 'calendrier', visuels: 'com' };
// « Salle » et « Visuels » : réservés aux administrateurs (clé GitHub enregistrée)
const RESERVES = ['salle', 'com'];
function ongletCourant() {
  let h = location.hash.slice(1);
  h = ANCIENS[h] || h;
  if (RESERVES.includes(h) && !estAdmin()) h = 'calendrier';
  return vues[h] ? h : (estAdmin() ? 'salle' : 'calendrier');
}
// Matchs amicaux (config.amicaux, brouillon compris) ajoutés aux matchs officiels
function fusionnerAmicaux() {
  if (!S.data || S._amiDe === S.config) return;
  S.data.matchs = C.avecAmicaux(S.matchsBase, S.config, S.data.equipes, S.gymnases);
  S.matchsByCode = new Map(S.data.matchs.map(m => [m.code, m]));
  S._amiDe = S.config;
}
function rendre() {
  fusionnerAmicaux();
  const tab = ongletCourant();
  appliquerNoms();
  document.querySelectorAll('#onglets a').forEach(a => { a.classList.toggle('actif', a.dataset.tab === tab); if (RESERVES.includes(a.dataset.tab)) a.hidden = !estAdmin(); });
  rendreBandeau();
  const v = $('#vue');
  if (!S.data) {
    v.innerHTML = S.erreur ? `<div class="alerte err">Impossible de charger les données : ${esc(S.erreur)}</div><button class="btn" onclick="location.reload()">Réessayer</button>` : '<div class="vide">Chargement…</div>';
    if (tab === 'reglages' && S.erreur) v.innerHTML += '<p class="muted">Vérifiez votre connexion.</p>';
    return;
  }
  v.innerHTML = vues[tab]();
  // sous-menus repliés par défaut ; ceux ouverts restent ouverts pendant la session (changement d'onglet, actualisation)
  S.ouverts ??= new Set();
  v.querySelectorAll('details').forEach(d => {
    const k = `${tab}|${(d.querySelector('summary')?.textContent || '').trim().slice(0, 24)}`;
    if (S.ouverts.has(k)) d.open = true;
    d.addEventListener('toggle', () => { if (d.open) S.ouverts.add(k); else S.ouverts.delete(k); });
  });
  brancher(tab);
}
// Installation sur iPhone / iPad : seul Safari sait ajouter l'appli à l'écran d'accueil.
// Ouverte ailleurs (WhatsApp, Chrome, Firefox…), un bouton relance la page dans Safari (lien x-safari-https://).
const IOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const INSTALLEE = C.NATIF || navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const AUTRE_NAV = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|WhatsApp|Line\//.test(navigator.userAgent) || !/Safari\//.test(navigator.userAgent);
function bandeauInstallIos() {
  if (!IOS || INSTALLEE) return '';
  const plusTard = LS.get('installIosPlusTard', '');
  if (plusTard && plusTard >= C.todayParis()) return '';
  const safari = 'x-safari-' + C.SITE_URL;
  const etapes = `<ol class="etapes-ios"><li>Touchez <strong>Partager</strong> <span class="ico-partage">⬆️</span> (en bas ; sinon d'abord <strong>•••</strong>)</li><li>Choisissez <strong>Sur l'écran d'accueil</strong> ➕</li><li>Touchez <strong>Ajouter</strong>, puis ouvrez l'appli depuis l'icône Gigean Volley</li></ol>`;
  return `<div class="alerte info install-ios"><strong>📲 Installer l'appli sur votre iPhone</strong>
    ${AUTRE_NAV
      ? `<p>L'installation se fait depuis <strong>Safari</strong>.</p>
        <div class="btns"><a class="btn principal" href="${safari}">🧭 Ouvrir dans Safari</a><button class="btn" data-act="copier" data-txt="${C.SITE_URL}">📋 Copier le lien</button></div>
        <p class="muted">Si rien ne s'ouvre : copiez le lien, ouvrez Safari et collez-le dans la barre d'adresse. Ensuite :</p>${etapes}`
      : `${etapes}<p class="muted">Pas de bouton Partager ? Vous êtes peut-être dans WhatsApp : <a href="${safari}">ouvrir dans Safari</a>.</p>`}
    <div class="btns"><button class="btn petit" data-act="installIosPlusTard">Plus tard</button></div></div>`;
}
function rendreBandeau() {
  const z = $('#bandeau');
  const parts = [];
  const dem = bandeauDemenagement();
  if (dem) parts.push(dem);
  const inst = bandeauInstallIos();
  if (inst) parts.push(inst);
  const b = brouillon();
  if (b && S.configPub && S.data) {
    const liste = listeChangements(S.configPub, b);
    parts.push(`<div class="alerte warn"><details${S.detailBrouillon ? ' open' : ''} id="detBrouillon"><summary class="ligne" style="list-style:none;cursor:pointer">
        <span>✏️ <strong>${liste.length} modification${liste.length > 1 ? 's' : ''} non publiée${liste.length > 1 ? 's' : ''}</strong> <span class="lien-detail">${S.detailBrouillon ? 'masquer' : 'voir'}</span></span></summary>
        <ul class="liste-chg">${liste.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>
      <div class="btns"><button class="btn petit principal" data-act="publier">Publier</button><button class="btn petit" data-act="annulerBrouillon">Abandonner</button></div></div>`);
  }
  for (const m of messagesActifs().filter(x => x.important)) parts.push(`<button class="alerte err msg-bandeau" data-act="voirMessage" data-id="${m.id}">⚠️ <strong>${esc(m.titre)}</strong> <span class="lien-detail">lire</span></button>`);
  if (S.meta?.derniereVerif && C.daysBetween(S.meta.derniereVerif, C.todayParis()) > 2) parts.push(`<div class="alerte warn">⚠️ La synchronisation avec volley34.fr n'a pas tourné depuis le ${C.fmtDateCourt(S.meta.derniereVerif)}.</div>`);
  z.innerHTML = parts.join('');
  const det = $('#detBrouillon');
  if (det) det.addEventListener('toggle', () => { S.detailBrouillon = det.open; det.querySelector('.lien-detail').textContent = det.open ? 'masquer' : 'voir'; });
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  const fn = ACTIONS[act];
  if (fn) { if (b.tagName !== 'INPUT' && !b.getAttribute('href')) e.preventDefault(); fn(b.dataset, b); }
});
// Message WhatsApp : modifier une date passe en période libre (« Dates ») ; « au » jamais avant « du »
document.addEventListener('change', e => {
  const k = e.target.dataset?.waDate;
  if (!k || !e.target.value) return;
  const du = k === 'du' ? e.target.value : document.querySelector('[data-wa-date="du"]').value;
  const au = k === 'au' ? e.target.value : document.querySelector('[data-wa-date="au"]').value;
  LS.set('waSemaine', 'dates'); LS.set('waDu', du); LS.set('waAu', au >= du ? au : du);
  rendre();
});
window.addEventListener('hashchange', () => { if (S.data && traiterLienDemande()) return; S.menuEq = false; rendre(); window.scrollTo(0, 0); });
$('#btnRefresh').onclick = () => {
  if (estAdmin()) return lancerMaj();
  toast('Actualisation…'); charger();
};

// Filtres : fédération (Toutes / FSGT / FFVB) puis équipes de cette fédération
const fedDe = code => S.equipesByCode.get(code)?.fed || 'FSGT';
function chipsEquipes(sel, seulementFsgt = false) {
  if (!seulementFsgt) return menuEquipes(sel);
  const feds = [...new Set(S.data.equipes.map(e => e.fed || 'FSGT'))];
  const fed = seulementFsgt ? 'FSGT' : (sel ? fedDe(sel) : S.filtre.fed || '');
  const ligneFed = !seulementFsgt && feds.length > 1
    ? `<div class="chips">${[['', 'Tout le club'], ...feds.map(f => [f, f])].map(([f, n]) => `<button class="chip ${fed === f && !sel ? 'actif' : fed === f && f ? 'demi' : ''}" data-act="filtreFed" data-v="${f}">${n}</button>`).join('')}</div>` : '';
  const equipes = S.data.equipes.filter(e => !fed || (e.fed || 'FSGT') === fed);
  const ligneEq = fed || feds.length === 1
    ? `<div class="chips">${(seulementFsgt ? [['', 'Toutes']] : []).concat(equipes.map(e => [e.code, e.court])).map(([c, n]) =>
      `<button class="chip ${sel === c ? 'actif' : ''}" data-act="filtreEquipe" data-code="${c}">${c && estFavori(c) ? '★ ' : ''}${esc(n)}</button>`
      ).join('')}</div>` : '';
  return ligneFed + ligneEq;
}
// Sélecteur d'équipe (repris de VolleyCoach) : bouton avec bande de couleur de la fédération, qui déplie la liste
// Tout le club, puis par fédération (toute la fédération, puis chaque équipe) ; étoile = équipe favorite
const COUL_FED = { FSGT: 'var(--rouge)', FFVB: 'var(--bleu-vif)' };
function menuEquipes(sel) {
  const favs = favoris().filter(c => S.equipesByCode.has(c));
  const fav = c => favs.includes(c);
  const nomsFav = favs.map(c => S.equipesByCode.get(c).court).join(', ');
  const feds = [...new Set(S.data.equipes.map(e => e.fed || 'FSGT'))];
  const nb = n => `${n} équipe${n > 1 ? 's' : ''}`;
  const ligne = (v, titre, sous, coul, actif, cls = 'eqopt') => `<button class="${cls} ${actif ? 'on' : ''}" ${cls === 'eqopt' ? `data-act="choixEq" data-v="${v}" role="option" aria-selected="${actif}"` : 'data-act="menuEq" aria-haspopup="listbox" aria-expanded="' + !!S.menuEq + '"'} style="--gc:${coul}"><i class="gband"></i><b>${titre}</b><small>${esc(sous)}</small>${cls === 'eqsel' ? `<span class="chev">${S.menuEq ? '▴' : '▾'}</span>` : ''}</button>`;
  const eq = sel && sel !== FAV && S.equipesByCode.get(sel);
  const fedSel = !sel && S.filtre.fed;
  const bouton = sel === FAV ? ligne('', '★ Mes équipes', nomsFav, 'var(--or)', false, 'eqsel')
    : eq ? ligne('', (fav(eq.code) ? '★ ' : '') + esc(eq.court), [eq.fed || 'FSGT', eq.niveau].filter(Boolean).join(' · '), COUL_FED[eq.fed || 'FSGT'], false, 'eqsel')
    : fedSel ? ligne('', 'Tout ' + esc(fedSel), nb(S.data.equipes.filter(e => (e.fed || 'FSGT') === fedSel).length), COUL_FED[fedSel], false, 'eqsel')
    : ligne('', 'Tout le club', nb(S.data.equipes.length), 'var(--texte)', false, 'eqsel');
  // hors équipe précise : l'étoile bascule « seulement mes équipes favorites » ↔ tout le club
  const etoile = !eq ? (favs.length ? `<button class="etoile ${sel === FAV ? 'on' : ''}" data-act="choixEq" data-v="${sel === FAV ? '' : FAV}" aria-pressed="${sel === FAV}" title="${sel === FAV ? 'Afficher tout le club' : 'Afficher seulement mes équipes favorites'}">${sel === FAV ? '★' : '☆'}</button>` : '')
    : `<button class="etoile" data-act="favori" data-code="${sel}" aria-label="${fav(sel) ? 'Retirer des favoris' : 'Ajouter aux favoris'}" title="${fav(sel) ? 'Retirer des favoris' : 'Ajouter aux équipes favorites (affichées à l\'ouverture)'}">${fav(sel) ? '★' : '☆'}</button>`;
  let liste = '';
  if (S.menuEq) {
    liste = ligne('', 'Tout le club', nb(S.data.equipes.length), 'var(--texte)', !sel && !S.filtre.fed);
    if (favs.length) liste += ligne(FAV, '★ Mes équipes', nomsFav, 'var(--or)', sel === FAV);
    for (const f of feds) {
      const eqs = S.data.equipes.filter(e => (e.fed || 'FSGT') === f);
      if (feds.length > 1) liste += `<div class="eqgrp" role="presentation">${f}</div>` + ligne('fed:' + f, 'Tout ' + f, nb(eqs.length), COUL_FED[f], fedSel === f);
      liste += eqs.map(e => ligne(e.code, (fav(e.code) ? '★ ' : '') + esc(e.court), [e.niveau, fav(e.code) ? 'favorite' : ''].filter(Boolean).join(' · '), COUL_FED[f], sel === e.code)).join('');
    }
    liste = `<div class="eqliste" role="listbox" aria-label="Équipes">${liste}</div>`;
  }
  return `<div class="filtre-eq">${bouton}${etoile}</div>${liste}`;
}
// Matchs selon le filtre courant (équipe, sinon fédération)
function matchsVisibles() {
  if (S.filtre.equipe) return matchsFiltres(S.filtre.equipe);
  return S.data.matchs.filter(m => !S.filtre.fed || (m.fed || 'FSGT') === S.filtre.fed);
}
const nomOccupation = (m, n) => m.occupation === 'salle' ? 'salle entière' : `${C.poidsMatch(m, n)} terrain`;

// ===== Planning =====
function vPlanning() {
  const { slots, alertes } = creneaux();
  const auj = C.todayParis();
  const avenir = S.filtre.planning === 'avenir';
  const liste = slots.filter(s => !avenir || s.date >= auj);
  const actifs = (S.config.creneaux || []).filter(c => c.actif !== false);
  let h = `<h2>Salle de ${esc(domicileGym()?.ville || 'domicile')}</h2>
  <p class="muted">${actifs.map(c => `${esc(c.label || C.JOURS[c.jour])} ${C.fmtHeure(c.heure)} · ${c.terrains} terrain${c.terrains > 1 ? 's' : ''}`).join(' — ') || 'Aucun créneau actif'}</p>
  <div class="chips"><button class="chip ${avenir ? 'actif' : ''}" data-act="filtrePlanning" data-v="avenir">À venir</button><button class="chip ${!avenir ? 'actif' : ''}" data-act="filtrePlanning" data-v="tout">Toute la saison</button></div>`;
  const al = alertes.filter(a => !avenir || a.date >= auj);
  if (al.length) h += al.map(a => `<div class="alerte warn">⚠️ ${C.fmtDateCourt(a.date)} : ${esc(a.texte)}${a.match ? ` — ${esc(libelleMatch(a.match))}` : ''}</div>`).join('');
  if (!liste.length) return h + '<div class="vide">Aucun créneau sur cette période.</div>';
  let mois = '';
  for (const s of liste) {
    const mo = s.date.slice(0, 7);
    if (mo !== mois) { mois = mo; h += `<div class="mois">${C.fmtMois(s.date)}</div>`; }
    if (s.jourMatch) { h += carteJourMatch(s, auj); continue; }
    const etat = s.ferme ? `<span class="badge b-gris">${s.annules.length ? 'Salle indisponible' : 'Fermé'}</span>` : s.libres ? `<span class="badge b-ok">${s.libres} libre${s.libres > 1 ? 's' : ''}</span>` : '<span class="badge b-warn">Complet</span>';
    const t = [];
    for (const m of s.matchs) {
      const v = C.vue(m, S.codesAsvg);
      const nomM = v.derby ? `${nomEq(m.dom)} – ${nomEq(m.ext)}` : `${nomEq(v.nous)} vs ${v.eux.nom}`;
      const gerer = estAdmin() && s.date >= auj && !m.amical ? ` data-act="gererMatch" data-code="${m.code}"` : '';
      const tagG = gerer ? 'button' : 'div';
      if (s.annules.includes(m)) { t.push(`<${tagG} class="terrain t-annule"${gerer}><div class="t">Annulé · à reporter</div><span class="barre">${esc(nomM)}</span></${tagG}>`); continue; }
      const span = m.occupation === 'salle' ? ' style="grid-column:1/-1"' : '';
      const tag = m.amical || gerer ? 'button' : 'div';
      const erM = etatReport(m);
      t.push(`<${tag} class="terrain t-match ${m.amical ? 't-amical' : ''} ${erM?.conflit ? 't-conflit' : ''}"${span}${m.amical ? ` data-act="ficheMatch" data-code="${m.code}"` : gerer}><div class="t">${v.derby ? 'Derby' : esc(nomEq(v.nous))}${m.amical ? ' · amical' : ''}${m.occupation === 'salle' ? ' · salle entière' : ''}</div>${esc(v.derby ? `${nomEq(m.dom)} – ${nomEq(m.ext)}` : 'vs ' + v.eux.nom)}${erM?.conflit ? `<div class="t-alerte">⚠️ Conflit FSGT : report convenu le ${C.fmtDateCourt(erM.r.dateRetenue)}</div>` : ''}</${tag}>`);
    }
    // une rencontre « salle entière » remplit tous les terrains
    const pleins = s.matchs.filter(m => !s.annules.includes(m)).reduce((n, m) => n + C.poidsMatch(m, s.terrains), 0) + s.reservations.length;
    const restants = Math.max(0, s.terrains - pleins);
    for (const r of s.reservations) { const m = S.matchsByCode.get(r.code); const g = estAdmin() && s.date >= auj && m; const erR = m && etatReport(m); t.push(`<${g ? 'button' : 'div'} class="terrain t-resa ${erR?.conflit ? 't-conflit' : ''}"${g ? ` data-act="gererMatch" data-code="${m.code}"` : ''}><div class="t">Report accepté</div>${esc(m ? libelleMatch(m) : r.code)}${erR?.conflit ? `<div class="t-alerte">⚠️ Conflit FSGT : volley34 le place le ${C.fmtDateCourt(m.date)}</div>` : '<div class="muted">en attente volley34</div>'}</${g ? 'button' : 'div'}>`); }
    for (let i = 0; i < (s.ferme ? Math.max(0, s.terrains - t.length) : restants); i++) t.push(s.ferme ? `<div class="terrain t-ferme"><div class="t">Fermé</div>${esc(s.ferme.motif || '')}</div>` : estAdmin() && s.date >= auj ? `<button class="terrain t-libre t-ajout" data-act="ajouterAmical" data-date="${s.date}" data-creneau="${s.creneau.id}"><div class="t">Libre</div>entraînement<span class="plus">＋ amical · report</span></button>` : '<div class="terrain t-libre"><div class="t">Libre</div>entraînement</div>');
    const nConflits = s.matchs.filter(m => etatReport(m)?.conflit).length + s.reservations.filter(r => { const m = S.matchsByCode.get(r.code); return m && etatReport(m)?.conflit; }).length;
    h += `<div class="carte soir ${s.date < auj ? 'passe' : ''}"><div class="ligne"><strong>${C.fmtDateCourt(s.date)}</strong>${nConflits ? ' <span class="tag-conflit">! Conflit FSGT</span>' : ''}<span class="muted">${C.fmtHeure(s.creneau.heure)}${s.creneau.heureHabituelle ? ` <span class="badge b-warn">au lieu de ${C.fmtHeure(s.creneau.heureHabituelle)}</span>` : ''} · ${esc(s.creneau.label || '')}</span><span class="espace"></span>${etat}
      ${estAdmin() && s.date >= auj ? (s.ferme ? `<button class="btn petit" data-act="rouvrir" data-id="${s.ferme.id}">Rouvrir</button>` : `<button class="btn petit" data-act="ajouterAmical" data-mode="horaire" data-date="${s.date}" data-creneau="${s.creneau.id}" title="Horaire du créneau ce jour-là" aria-label="Horaire du créneau">🕗</button> <button class="btn petit" data-act="fermer" data-date="${s.date}" data-creneau="${s.creneau.id}">🚫 ${s.matchs.length ? 'Salle indispo.' : 'Fermer'}</button>`) : ''}</div>
      <div class="terrains" style="--n:${s.terrains}">${t.join('')}</div></div>`;
  }
  return h;
}
// Jour sans créneau d'entraînement mais avec des matchs à domicile (FFVB le week-end) : liste chronologique
function carteJourMatch(s, auj) {
  const lignes = s.matchs.map(m => {
    const v = C.vue(m, S.codesAsvg);
    const annule = s.annules.includes(m);
    const g = estAdmin() && s.date >= auj && !m.amical;
    return `<div class="ligne-match ${annule ? 'barre' : ''} ${g ? 'cliquable' : ''}"${g ? ` data-act="gererMatch" data-code="${m.code}" role="button" tabindex="0"` : ''}><span class="hm">${m.heure ? C.fmtHeure(m.heure) : '?'}</span>
      <span class="espace"><strong>${esc(nomEq(v.nous))}</strong> ${esc(m.plateau ? '— plateau à domicile' : 'vs ' + v.eux.nom)}${etatReport(m)?.conflit ? ` <span class="tag-conflit">! Conflit FSGT : report convenu le ${C.fmtDateCourt(etatReport(m).r.dateRetenue)}</span>` : ''}</span>
      <span class="badge ${m.occupation === 'salle' ? 'b-dom' : 'b-gris'}">${nomOccupation(m, s.terrains)}</span></div>`;
  }).join('');
  return `<div class="carte soir jour-match ${s.date < auj ? 'passe' : ''}"><div class="ligne"><strong>${C.fmtDateCourt(s.date)}</strong><span class="muted">${esc(s.creneau.label)}</span><span class="espace"></span>
    ${s.ferme ? `<span class="badge b-gris">Salle indisponible</span>${estAdmin() && s.date >= auj ? ` <button class="btn petit" data-act="rouvrir" data-id="${s.ferme.id}">Rouvrir</button>` : ''}` : `<span class="badge b-warn">Matchs à domicile</span>${estAdmin() && s.date >= auj ? ` <button class="btn petit" data-act="fermer" data-date="${s.date}" data-creneau="">🚫 Salle indispo.</button>` : ''}`}</div>
    <div class="liste-matchs">${lignes}</div></div>`;
}

// ===== Matchs =====
// Report saisi dans l'appli face aux données volley34 (FSGT) :
// - attente : report accepté, volley34 affiche encore la date initiale (pas encore enregistré) ;
// - conflit : volley34 a déplacé le match à une autre date que celle retenue dans l'appli.
function etatReport(m) {
  const r = (S.config.reports || []).find(x => x.code === m.code && x.statut === 'accepte' && x.dateRetenue);
  if (!r || C.reportOfficialise(r, S.matchsByCode)) return null;
  return { r, conflit: !!r.dateInitiale && m.date !== r.dateInitiale };
}
function badgesMatch(m, equipe) {
  const v = C.vue(m, S.codesAsvg, equipe);
  const rep = (S.config.reports || []).filter(r => r.code === m.code && ['attente', 'valide', 'propose', 'accepte'].includes(r.statut) && !C.reportOfficialise(r, S.matchsByCode));
  const an = annules().get(m.code);
  const etatRep = rep.length ? { attente: 'À reporter', valide: 'Report validé', propose: 'Report proposé', accepte: `Reporté au ${rep[0].dateRetenue ? C.fmtDateCourt(rep[0].dateRetenue) : '?'}` }[rep[0].statut] : '';
  return [
    v.derby && !equipe ? '<span class="badge b-derby">DERBY</span>' : v.dom ? '<span class="badge b-dom">DOMICILE</span>' : '<span class="badge b-ext">EXTÉRIEUR</span>',
    m.comp === 'CO' ? '<span class="badge b-coupe">Coupe</span>' : '',
    m.amical ? '<span class="badge b-gris">Amical</span>' : '',
    m.fed === 'FFVB' ? `<span class="badge b-coupe">FFVB · ${esc(m.niveau || '')}</span>` : '',
    m.plateau ? '<span class="badge b-gris">Plateau</span>' : '',
    !m.heure ? '<span class="badge b-warn">Heure à confirmer</span>' : '',
    m.reporte ? `<span class="badge b-warn">Reporté${m.dateOrigine && m.dateOrigine !== m.date ? ` (prévu le ${C.fmtDateCourt(m.dateOrigine)})` : ''}</span>` : '',
    m.dateDouteuse ? '<span class="badge b-warn">Date incohérente sur volley34</span>' : '',
    an ? `<span class="badge b-dom">❌ Annulé · ${esc(an.motif || 'salle indisponible')}</span>` : '',
    etatRep ? `<span class="badge b-warn">${etatRep}</span>` : '',
  ].filter(Boolean).join(' ');
}
// Ligne compacte : date, équipe, domicile/extérieur, adversaire, heure, salle. Le reste au tap.
const MOIS_C = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
// fantome = report convenu dans l'appli que volley34 contredit : ligne affichée à la date convenue
// Score d'un match du calendrier, d'après les résultats (par n° de match ; plateaux / triangulaires : bilan V-D)
let SCORES = null;
function scoreMatch(m, nous) {
  if (!SCORES || SCORES.src !== S.resultats) {
    const map = new Map();
    for (const [eq, ens] of Object.entries(S.resultats || {})) for (const en of ens) for (const r of en.matchs) if (r.code && r.sd != null) (map.get(r.code) || map.set(r.code, []).get(r.code)).push({ r, en, eq });
    SCORES = { src: S.resultats, map };
  }
  const res = (m.numeros?.length ? m.numeros : [m.code]).map(n => { const l = SCORES.map.get(n) || []; return l.find(x => x.eq === nous) || l[0]; }).filter(Boolean);
  if (!res.length) return '';
  const is = res.map(x => issue(x.r, x.en, S.equipesByCode.get(x.eq)));
  if (is.length === 1) return `<span class="mc-res"><span class="badge ${is[0].cls}">${esc(is[0].txt)}</span></span>`;
  const v = is.filter(i => i.v === 'V').length, d = is.filter(i => i.v === 'D').length;
  return `<span class="mc-res"><span class="badge ${v > d ? 'b-ok' : d > v ? 'b-dom' : 'b-gris'}">${v} V · ${d} D</span></span>`;
}
function carteMatch(m, equipe, fantome = null) {
  const auj = C.todayParis();
  const v = C.vue(m, S.codesAsvg, equipe);
  const dAff = fantome ? fantome.dateRetenue : m.date;
  const [, mo, jj] = dAff.split('-');
  const jour = C.fmtDateCourt(dAff).split(' ')[0];
  const an = annules().get(m.code);
  const er = etatReport(m);
  const derby = v.derby && !equipe;
  const adv = derby ? `${nomEq(m.dom)} – ${nomEq(m.ext)}` : v.eux.nom;
  const g = S.gymnases.get(fantome && chezNous(fantome.mode) ? S.config.gymnaseDomicile || 'GIGEAN' : m.gym);
  const salle = g ? `${g.nom}, ${g.ville}` : m.lieu;
  const hAff = fantome ? (fantome.creneauId ? C.horaireDu(S.config, fantome.dateRetenue, fantome.creneauId) : '') || m.heure : m.heure;
  const tags = [
    `<span class="mc-cat">${esc(derby ? 'Derby' : nomEq(v.nous))}</span>`,
    m.amical ? '<span class="mc-cat">Amical</span>' : '',
    derby ? '' : v.dom ? '<span class="mc-lieu-dom">Domicile</span>' : '<span class="mc-lieu-ext">Extérieur</span>',
    fantome ? '<span class="tag-conflit">! Conflit FSGT · report convenu ce jour</span>' : er?.conflit ? '<span class="tag-conflit">! Conflit FSGT</span>' : er ? '<span class="tag-attente">Report en attente volley34</span>' : '',
    an ? '<span class="tag-conflit">Annulé</span>' : m.reporte ? '<span class="tag-attente">Reporté</span>' : '',
    m.dateDouteuse ? '<span class="tag-conflit">Date incohérente sur volley34</span>' : '',
  ].join('');
  const ligneConflit = fantome ? `<span class="mc-conflit">⚠️ volley34 le place le ${C.fmtDateCourt(m.date)}</span>` : er?.conflit ? `<span class="mc-conflit">⚠️ Report convenu le ${C.fmtDateCourt(er.r.dateRetenue)} dans l'appli</span>` : '';
  return `<button class="mc ${derby ? 'derby' : v.dom ? 'dom' : 'ext'} ${dAff >= auj ? '' : 'passe'} ${an && !fantome ? 'annule' : ''} ${fantome || er?.conflit ? 'conflit-mc' : ''}" data-act="ficheMatch" data-code="${m.code}" data-equipe="${equipe || ''}">
    <span class="mc-date"><span class="mc-j">${jour}</span><span class="mc-n">${+jj}</span><span class="mc-m">${MOIS_C[+mo - 1]}</span></span>
    <span class="mc-corps"><span class="mc-tags">${tags}</span>
      <span class="mc-adv">${esc(adv)}</span>
      <span class="mc-info">${hAff ? C.fmtHeure(hAff) : 'heure ?'} · ${esc(salle)}</span>${ligneConflit}</span>
    ${!fantome && m.date < auj && !an ? scoreMatch(m, v.nous.code) : ''}<span class="mc-fl" aria-hidden="true">›</span></button>`;
}
// Saisie sur volley34 (résultat ou report) : la page ne se pré-remplit pas (étude du 2026-12-05),
// on ouvre la bonne compétition et on indique quoi choisir dans ses listes
const saisieV34 = m => `${C.VOLLEY34}/Pages/SaisieResultat.aspx?C=${m.comp === 'CO' ? 'CO' : 'CH'}`;
function aideSaisieV34(m, nous, r = null) {
  let l = `<div>Équipe : <strong>${esc(nous.nom)}</strong></div><div>Match : <strong>${esc(`${m.dom.nom} reçoit ${m.ext.nom}`)}</strong></div>`;
  if (r) {
    const g = S.gymnases.get(chezNous(r.mode) ? S.config.gymnaseDomicile || 'GIGEAN' : r.salle || m.gym);
    const h = (r.creneauId && C.horaireDu(S.config, r.dateRetenue, r.creneauId)) || m.heure;
    l += `<div>Puis « Un report » : demandé par <strong>${esc(nous.nom)}</strong>, le <strong>${C.fmtDateCourt(r.dateRetenue)}</strong>${h ? ` à <strong>${C.fmtHeure(h)}</strong>` : ''}${g ? `, gymnase <strong>${esc(g.nom)}</strong> (${esc(g.ville)})` : ''}</div>`;
  } else l += '<div class="muted">Puis « Un résultat » et le score de chaque set.</div>';
  return `<div class="aide-v34">${l}<a class="btn ${r ? 'noir' : 'principal'}" href="${saisieV34(m)}" target="_blank" rel="noopener">${r ? '📤 Déclarer le report sur volley34' : '📝 Saisir le résultat sur volley34'}</a></div>`;
}
// Waze / Maps : ouverture directe de l'application (lien web en secours si elle n'est pas installée)
const ANDROID = /Android/i.test(navigator.userAgent);
function boutonNav(g, type) {
  const web = C.gymLien(g, type);
  const ll = C.gpsFiable(g) ? `${g.lat},${g.lon}` : '';
  const q = encodeURIComponent(C.gymRecherche(g));
  const lib = type === 'waze' ? '🚗 Waze' : '🗺️ Maps', cls = type === 'waze' ? 'btn bleu' : 'btn';
  // appli Android (Capacitor) : les liens intent:// n'y sont pas gérés ; un lien https est confié à Android,
  // qui l'ouvre dans Waze / Google Maps s'ils sont installés (sinon dans le navigateur)
  if (ANDROID && C.NATIF) return `<a class="${cls}" href="${type === 'waze' ? web : `https://www.google.com/maps/dir/?api=1&destination=${ll || q}`}">${lib}</a>`;
  if (ANDROID) {
    const chemin = type === 'waze' ? web.replace(/^https:\/\//, '') : `maps.google.com/maps?daddr=${ll || q}`;
    const pkg = type === 'waze' ? 'com.waze' : 'com.google.android.apps.maps';
    return `<a class="${cls}" href="intent://${chemin}#Intent;scheme=https;package=${pkg};S.browser_fallback_url=${encodeURIComponent(web)};end">${lib}</a>`;
  }
  if (IOS) {
    const appli = type === 'waze' ? `waze://?${ll ? 'll=' + ll : 'q=' + q}&navigate=yes` : `comgooglemaps://?daddr=${ll || q}&directionsmode=driving`;
    const secours = type === 'waze' ? web : `maps://?daddr=${ll || q}`; // sans Google Maps : Plans d'Apple
    return `<button class="${cls}" data-act="ouvrirNav" data-appli="${esc(appli)}" data-secours="${esc(secours)}">${lib}</button>`;
  }
  return `<a class="${cls}" href="${web}" target="_blank" rel="noopener">${lib}</a>`;
}
// Saisie du résultat FFVB (ffvbbeach.org) : le comité se présélectionne par l'adresse, le n° de match et le mot de passe
// (code équipe, Espace Clubs › « Saisie des Résultats - Les Mots de passe du Club ») restent à taper
function aideSaisieFfvb(m) {
  const nums = m.numeros?.length ? m.numeros : [m.code.replace(/-.*$/, '')];
  const url = `https://www.ffvbbeach.org/ffvbapp/resu/saisie_resu.php${m.codent ? `?sel_entites=${encodeURIComponent(m.codent)}` : ''}`;
  return `<div class="aide-v34"><div>N° de match : ${nums.map(n => `<strong>${esc(n)}</strong> <button class="btn petit" data-act="copier" data-txt="${esc(n)}">Copier</button>`).join(' ')}</div>
    <div class="muted">Mot de passe : code équipe (Espace Clubs › « Saisie des Résultats - Les Mots de passe du Club »).</div>
    <a class="btn principal" href="${url}" target="_blank" rel="noopener">📝 Saisir le résultat sur la FFVB</a></div>`;
}
// Adversaires d'un match, pour consulter leurs derniers résultats : tour de coupe de France = les deux autres
// équipes du triangulaire (d'après les résultats du robot), sinon l'équipe d'en face ; rien pour un derby ou un amical
function adversairesMatch(m, v) {
  if (m.amical || v.derby) return [];
  if (m.code.endsWith('-CDF')) return (S.resultats?.[v.nous.code] || []).find(en => en.date === m.date && en.adversaires?.length)?.adversaires || [];
  return [v.eux.nom];
}
// Fiche complète d'un match (au tap sur la ligne)
function ficheMatch(code, equipe = '') {
  const m = S.matchsByCode.get(code);
  if (!m) return toast('Match introuvable');
  const auj = C.todayParis();
  const v = C.vue(m, S.codesAsvg, equipe);
  const g = S.gymnases.get(m.gym);
  const futur = m.date >= auj;
  const c = contactDe(v.eux.nom);
  const er = etatReport(m);
  const derby = v.derby && !equipe;
  // FSGT : « VLM/5A Paf Attack! » → titre « 5A Paf Attack! », sous-titre « VLM »
  const [clubEux, eqEux] = v.eux.nom.includes('/') && !m.amical ? v.eux.nom.split('/') : ['', v.eux.nom];
  const titre = derby ? `${nomEq(m.dom)} vs ${nomEq(m.ext)}` : v.dom ? `ASVG vs ${eqEux}` : `${eqEux} vs ASVG`;
  const sous = derby ? 'derby' : m.amical ? 'match amical' : clubEux.trim();
  let conflit = '';
  if (er) {
    const r = er.r;
    conflit = `<div class="conflit"><strong>${er.conflit ? 'Conflit avec volley34 (FSGT)' : 'Report pas encore enregistré sur volley34'}</strong>
      <div class="grille2"><div><span class="petit-titre">Report saisi dans l'appli</span><strong>${C.fmtDateCourt(r.dateRetenue)}</strong></div>
      <div><span class="petit-titre">Site volley34</span><strong>${C.fmtDateCourt(m.date)}${m.heure ? ' · ' + C.fmtHeure(m.heure) : ''}</strong></div></div>
      <div style="font-size:13px">${er.conflit ? 'volley34 a déplacé le match à une autre date que celle convenue. Vérifiez avec l\'adversaire et la commission FSGT.' : 'volley34 affiche encore la date initiale : déclarez le report sur volley34.'}</div>
      ${!er.conflit && r.dateRetenue ? aideSaisieV34(m, v.nous, r) : ''}
      ${estAdmin() ? `<div class="btns"><button class="btn petit noir" data-act="fermerModal">Garder mon report</button><button class="btn petit" data-act="revenirVolley34" data-id="${r.id}">Revenir à volley34</button></div>` : ''}</div>`;
  }
  ouvrirModal(`<div class="fiche-tete ${v.dom || derby ? '' : 'ext'}">
      <div class="ligne"><span class="badge">${esc(derby ? 'Derby' : nomEq(v.nous))}</span><span class="badge">${derby ? 'ASVG' : v.dom ? 'Domicile' : 'Extérieur'}</span></div>
      <div class="fiche-vs">${esc(titre)}</div>${sous ? `<div class="graff">${esc(sous)}</div>` : ''}</div>
    ${conflit}
    <div class="ligne">${badgesMatch(m, equipe)}</div>
    <div class="fiche-ligne">📅 <span>${C.fmtDateLong(m.date)} · <strong>${m.heure ? C.fmtHeure(m.heure) : 'heure à confirmer'}</strong></span></div>
    <div class="fiche-ligne">📍 <span>${esc(g ? g.nomComplet || g.nom : m.lieu)}${g ? `<br><span class="muted">${esc(C.gymAdresse(g))}</span>` : ''}</span></div>
    ${m.poule || m.niveau ? `<div class="fiche-ligne">🏆 <span>${esc([m.niveau, m.poule && 'poule ' + m.poule].filter(Boolean).join(' · '))}</span></div>` : ''}
    ${(() => { const adv = adversairesMatch(m, v); return adv.length ? `<div class="fiche-ligne">📊 <span>Derniers résultats${adv.length > 1 ? ' des adversaires' : ''} :<span class="btns">${adv.map(n => `<button class="btn petit" data-act="adverse" data-nom="${esc(n)}" data-code="${v.nous.code}">${esc(n)} ›</button>`).join('')}</span></span></div>` : ''; })()}
    ${c?.resp?.tel ? `<div class="tel-ligne"><button class="btn-tel" data-act="copierTel" data-tel="${esc(c.resp.tel)}" title="Copier le numéro" aria-label="Copier le numéro">📞</button><span class="muted">${esc(c.resp.nom)} · <strong>${esc(c.resp.tel)}</strong></span></div>` : ''}
    <div class="fiche-btns">
      ${g ? boutonNav(g, 'waze') + boutonNav(g, 'maps') : ''}
      ${m.amical && estAdmin() ? `<button class="btn principal" data-act="ajouterAmical" data-id="${m.code.slice(4)}">✏️ Modifier</button><button class="btn" data-act="supprimerAmical" data-id="${m.code.slice(4)}">🗑️ Supprimer</button>` : ''}
      ${futur && m.fed !== 'FFVB' && !m.amical ? `<button class="btn principal" data-act="reporter" data-code="${m.code}" data-equipe="${v.nous.code}">🔁 Reporter</button>` : ''}
      ${c ? `<button class="btn noir" data-act="contact" data-nom="${esc(v.eux.nom)}">👤 Contacter l'adversaire</button>` : ''}
      ${m.fdm ? `<a class="btn" href="${esc(m.fdm)}" target="_blank" rel="noopener">📄 Feuille de match</a>` : ''}
    </div>
    ${m.date <= auj && !m.amical && !annules().has(m.code) ? (m.fed === 'FFVB' ? aideSaisieFfvb(m) : aideSaisieV34(m, derby ? m.dom : v.nous)) : ''}
    <div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`);
}
// Créneaux d'entraînement des 6 prochaines semaines et terrains restants (matchs à domicile, reports, fermetures)
// Affiché seulement si une équipe favorite joue en FSGT
function carteEntrainements() {
  if (!favoris().some(c => fedDe(c) === 'FSGT') || fedDe(S.filtre.equipe) === 'FFVB' || S.filtre.fed === 'FFVB') return '';
  const auj = C.todayParis(), fin = C.addDays(auj, 41);
  const slots = creneaux().slots.filter(s => !s.jourMatch && s.date >= auj && s.date <= fin);
  if (!slots.length) return '';
  const lundi = d => C.addDays(d, -((C.weekday(d) + 6) % 7));
  const semaines = new Map();
  for (const s of slots) (semaines.get(lundi(s.date)) || semaines.set(lundi(s.date), []).get(lundi(s.date))).push(s);
  const puce = s => {
    const j = C.fmtDateCourt(s.date).split(' ')[0];
    const quand = `${j} ${+s.date.slice(8)} · ${C.fmtHeure(s.creneau.heure)}`;
    const [cls, txt] = s.ferme ? ['b-gris', 'fermé'] : s.libres ? ['b-ok', `${s.libres}/${s.terrains} libre${s.libres > 1 ? 's' : ''}`] : ['b-dom', 'complet'];
    return `<span class="ent-cr" ${s.ferme?.motif ? `title="${esc(s.ferme.motif)}"` : ''}><span>${quand}</span><span class="badge ${cls}">${txt}</span></span>`;
  };
  return `<details class="carte entrainements" ${LS.get('entrainementsFerme', false) ? '' : 'open'}><summary data-act="basculeEntrainements">🏐 Entraînements : terrains libres</summary>
    <p class="muted">Terrains restants après les matchs à domicile et les reports, sur les 6 prochaines semaines.</p>
    ${[...semaines].map(([l, ss]) => `<div class="ent-sem"><div class="ent-titre">Semaine du ${+l.slice(8)} ${MOIS_C[+l.slice(5, 7) - 1]}</div><div class="ent-crs">${ss.map(puce).join('')}</div></div>`).join('')}</details>`;
}
// Fermetures de la salle publiées, affichées dans le calendrier
function ligneFermeture(x) {
  const cr = (S.configPub.creneaux || []).find(c => c.id === x.creneauId);
  const per = x.dateFin && x.dateFin !== x.date ? `du ${C.fmtDateCourt(x.date)} au ${C.fmtDateCourt(x.dateFin)}` : `le ${C.fmtDateCourt(x.date)}`;
  return `<div class="ferm-cal">🚫 <span><strong>Salle fermée</strong> ${per}${cr ? ` (${esc(cr.label || C.fmtHeure(cr.heure))})` : ''}${x.motif ? ` · ${esc(x.motif)}` : ''}</span></div>`;
}
function vMatchs() {
  const auj = C.todayParis();
  const p = S.filtre.periode;
  const dansP = d => p === 'tous' || (p === 'avenir' ? d >= auj : d < auj);
  // chaque match à sa date volley34 + ligne « fantôme » à la date convenue en cas de conflit
  const liste = [];
  for (const m of matchsVisibles()) {
    if (dansP(m.date)) liste.push({ d: m.date, m });
    const er = etatReport(m);
    if (er?.conflit && dansP(er.r.dateRetenue)) liste.push({ d: er.r.dateRetenue, m, f: er.r });
  }
  // fermetures : à leur date de début (une fermeture en cours apparaît aujourd'hui dans « À venir »)
  for (const x of S.configPub.fermetures || []) {
    const finF = x.dateFin || x.date;
    const d = p === 'avenir' && x.date < auj && finF >= auj ? auj : x.date;
    if (p === 'tous' || (p === 'avenir' ? finF >= auj : x.date < auj)) liste.push({ d, ferm: x });
  }
  liste.sort((a, b) => a.d.localeCompare(b.d));
  if (p === 'passes') liste.reverse();
  let h = `<h2>Calendrier</h2>${chipsEquipes(S.filtre.equipe)}
    <div class="chips">${[['avenir', 'À venir'], ['passes', 'Historique'], ['tous', 'Toute la saison']].map(([k, n]) => `<button class="chip ${p === k ? 'actif' : ''}" data-act="filtrePeriode" data-v="${k}">${n}</button>`).join('')}</div>`;
  if (!S.annuaire && !LS.get('annuaireMasque', false) && S.filtre.fed !== 'FFVB' && fedDe(S.filtre.equipe) !== 'FFVB') h += `<div class="alerte info ferm-x">📇 Importez l'annuaire PDF (Réglages) pour appeler ou écrire aux responsables adverses.<button class="croix" data-act="masquerAnnuaire" aria-label="Masquer" title="Masquer">✕</button></div>`;
  if (p === 'avenir') h += carteEntrainements();
  const horsSaison = matchsVisibles().filter(m => m.dateDouteuse);
  if (horsSaison.length) h += `<div class="alerte warn">⚠️ Date incohérente sur volley34 (hors saison) : ${horsSaison.map(m => `<strong>${esc(libelleMatch(m))}</strong> le ${C.fmtDateCourt(m.date)}`).join(', ')}. À signaler à la FSGT pour correction.</div>`;
  if (!liste.length) return h + '<div class="vide">Aucun match.</div>';
  let mois = '';
  // « Mes équipes » : chaque match vu du côté de l'équipe favorite qui le joue
  const favs = S.filtre.equipe === FAV ? new Set(favoris()) : null;
  const vueEq = m => favs ? [m.dom.code, m.ext.code].find(c => favs.has(c)) || '' : S.filtre.equipe;
  for (const { d, m, f, ferm } of liste) {
    const mo = d.slice(0, 7);
    if (mo !== mois) { mois = mo; h += `<div class="mois">${C.fmtMois(d)}</div>`; }
    h += ferm ? ligneFermeture(ferm) : carteMatch(m, vueEq(m), f);
  }
  return h;
}
// ===== Résultats =====
const estNous = (nom, en, e) => C.norm(nom) === C.norm(en.nomClassement || e?.nom || '');
// inclureVides : garde une phase publiée sans classement ni match (nouvelle phase pas encore commencée, tour de coupe
// annoncé avec ses adversaires) ; sans date = la plus récente
function entreesResultats(code, inclureVides = false) {
  const cle = en => en.date || en.matchs[0]?.date || '9999';
  return (S.resultats?.[code] || []).filter(en => en.classement.length || en.matchs.length || (inclureVides && (!/coupe|challenge|potier/i.test(en.titre) || en.adversaires?.length)))
    .sort((a, b) => cle(a).localeCompare(cle(b)));
}
function issue(m, en, e) {
  if (m.sd == null) return { txt: m.brut || '?', cls: 'b-gris', v: '' };
  const dom = estNous(m.dom, en, e), ext = estNous(m.ext, en, e);
  if (dom === ext) return { txt: `${m.sd}-${m.se}`, cls: 'b-gris', v: '' };
  const g = dom ? m.sd > m.se : m.se > m.sd;
  return { txt: `${m.sd}-${m.se}`, cls: g ? 'b-ok' : 'b-dom', v: g ? 'V' : 'D' };
}
function vResultats() {
  const sel = S.filtre.equipe;
  let h = `<h2>Résultats</h2>${chipsEquipes(sel)}`;
  if (!Object.keys(S.resultats || {}).length) return h + '<div class="vide">Aucun résultat publié pour cette saison.</div>';
  const equipes = sel === FAV ? favoris().map(c => S.equipesByCode.get(c)).filter(Boolean)
    : sel ? [S.equipesByCode.get(sel)].filter(Boolean) : S.data.equipes.filter(e => !S.filtre.fed || (e.fed || 'FSGT') === S.filtre.fed);
  if (!sel || sel === FAV) {
    // vue d'ensemble : position et dernier résultat de chaque équipe
    for (const e of equipes) {
      const ens = entreesResultats(e.code);
      const tous = ens.flatMap(en => en.matchs.map(m => ({ m, en }))).filter(x => x.m.sd != null).sort((a, b) => (a.m.date || '').localeCompare(b.m.date || ''));
      const der = tous[tous.length - 1];
      const estCoupe = en => /coupe|potier/i.test(en.titre);
      const enCl = [...ens].reverse().find(en => !estCoupe(en) && en.classement.some(r => r.nous)) || [...ens].reverse().find(en => en.classement.some(r => r.nous));
      const r = enCl?.classement.find(x => x.nous);
      const enCp = estCoupe(enCl || {}) ? null : [...ens].reverse().find(en => estCoupe(en) && en.classement.some(x => x.nous));
      const rCp = enCp?.classement.find(x => x.nous);
      const bilan = tous.reduce((b, x) => { const i = issue(x.m, x.en, e); if (i.v) b[i.v]++; return b; }, { V: 0, D: 0 });
      h += `<button class="carte res-equipe" data-act="filtreEquipe" data-code="${e.code}">
        <div class="ligne"><strong>${esc(e.court)}</strong>${e.fed === 'FFVB' ? '<span class="badge b-coupe">FFVB</span>' : ''}<span class="espace"></span>${r ? `<span class="rang">${r.rang}<sup>${r.rang === 1 ? 'er' : 'e'}</sup><small>/${enCl.classement.length}</small></span>` : ''}</div>
        <div class="muted">${r ? `${r.pts} pts · ` : ''}${bilan.V} victoire${bilan.V > 1 ? 's' : ''}, ${bilan.D} défaite${bilan.D > 1 ? 's' : ''}${enCl ? ' · ' + esc(enCl.titre) : ''}</div>
        ${rCp ? `<div class="muted">🏆 Coupe : ${rCp.rang}<sup>${rCp.rang === 1 ? 'er' : 'e'}</sup>/${enCp.classement.length} · ${esc(enCp.titre.replace(/^Coupe Robert Potier \d{4}\s*-\s*/i, ''))}</div>` : ''}
        ${der ? `<div class="muted">Dernier : ${der.m.date ? C.fmtDateCourt(der.m.date) + ' · ' : ''}${esc(der.m.dom)} – ${esc(der.m.ext)} <span class="badge ${issue(der.m, der.en, e).cls}">${issue(der.m, der.en, e).txt}</span></div>` : '<div class="muted">Pas encore de match joué.</div>'}
      </button>`;
    }
    return h + '<p class="muted">Sources : volley34.fr (FSGT) et ffvbbeach.org (FFVB), mises à jour 4 fois par jour.</p>';
  }
  const e = equipes[0];
  const ens = entreesResultats(sel, true);
  if (!ens.length) return h + '<div class="vide">Aucun résultat pour cette équipe.</div>';
  // championnat en plusieurs phases : seule la phase la plus récente est dépliée, les précédentes restent accessibles
  // d'un clic ; les tours de coupe restent tous affichés
  const coupe = en => /coupe|challenge|potier/i.test(en.titre);
  const recentes = new Set([ens.filter(en => !coupe(en)).at(-1), ...ens.filter(coupe)]);
  for (const en of [...ens].reverse()) {
    const prec = !recentes.has(en);
    h += prec ? `<details class="phase-prec"><summary>Phase précédente · ${esc(en.titre)}</summary>` : `<h3>${esc(en.titre)}</h3>`;
    if (en.classement.length) {
      h += `<div class="carte"><table class="simple classement"><tr><th></th><th>Équipe</th><th>Pts</th><th>J</th><th>G</th><th>P</th><th title="Différence de sets">±S</th></tr>
        ${en.classement.map(r => `<tr class="${r.nous ? 'nous' : 'adverse'}"${r.nous ? '' : ` data-act="adverse" data-nom="${esc(r.nom)}" data-code="${sel}"`}><td>${r.rang}</td><td>${esc(r.nom)}${r.nous ? '' : ' <span class="voir">›</span>'}</td><td><strong>${r.pts}</strong></td><td>${r.j}</td><td>${r.g}</td><td>${r.p}</td><td>${r.ds > 0 ? '+' : ''}${r.ds}</td></tr>`).join('')}</table></div>`;
    }
    if (!en.classement.length && !en.matchs.length && coupe(en)) {
      // tour de coupe annoncé, pas encore joué : nos adversaires, avec leurs derniers tours d'un clic
      const nous = en.nomClassement || e.court;
      h += `<div class="carte"><table class="simple classement"><tr><th></th><th>Équipe</th><th>Pts</th><th>J</th><th>G</th><th>P</th><th title="Différence de sets">±S</th></tr>
        ${[nous, ...en.adversaires].map((n, k) => `<tr class="${k ? 'adverse' : 'nous'}"${k ? ` data-act="adverse" data-nom="${esc(n)}" data-code="${sel}"` : ''}><td>–</td><td>${esc(n)}${k ? ' <span class="voir">›</span>' : ''}</td><td><strong>0</strong></td><td>0</td><td>0</td><td>0</td><td>0</td></tr>`).join('')}</table></div>
        <p class="muted">Tour pas encore joué${en.date ? ` (${C.fmtDateCourt(en.date)})` : ''}. Touchez un adversaire pour voir ses derniers tours.</p>`;
    } else if (!en.classement.length && !en.matchs.length) {
      // phase pas encore commencée : classement vierge reconstitué avec les adversaires de la poule au calendrier
      const q = new URL(en.source, location.href).searchParams;
      const adv = [...new Set(S.data.matchs.filter(m => m.poule && m.poule === q.get('poule') && (!m.codent || m.codent === q.get('codent')))
        .flatMap(m => [m.dom, m.ext]).filter(x => !S.codesAsvg.has(x.code)).map(x => x.nom))].sort((x, y) => x.localeCompare(y, 'fr'));
      const nous = ens.flatMap(x => x.classement).find(r => r.nous)?.nom || e.court;
      if (adv.length) h += `<div class="carte"><table class="simple classement"><tr><th></th><th>Équipe</th><th>Pts</th><th>J</th><th>G</th><th>P</th><th title="Différence de sets">±S</th></tr>
        ${[nous, ...adv].map((n, k) => `<tr class="${k ? 'adverse' : 'nous'}"><td>–</td><td>${esc(n)}</td><td><strong>0</strong></td><td>0</td><td>0</td><td>0</td><td>0</td></tr>`).join('')}</table></div>`;
      h += '<p class="muted">Phase pas encore commencée : aucun match joué pour l\'instant. Les prochains matchs sont dans le Calendrier.</p>';
    }
    if (en.matchs.length) {
      h += `<div class="carte">${[...en.matchs].reverse().map(m => {
        const i = issue(m, en, e);
        const d = estNous(m.dom, en, e);
        return `<div class="res-match"><div class="ligne"><span class="muted">${m.date ? C.fmtDateCourt(m.date) : ''}${m.journee ? ' · ' + esc(m.journee) : ''}</span><span class="espace"></span>${i.v ? `<span class="badge ${i.cls}">${i.v === 'V' ? 'Victoire' : 'Défaite'}</span>` : ''}</div>
          <div class="face">${[[m.dom, d], null, [m.ext, estNous(m.ext, en, e)]].map(x => !x ? `<span class="score">${esc(i.txt)}</span>`
            : x[1] ? `<span class="gras">${esc(x[0])}</span>` : `<span class="lien-adv" data-act="adverse" data-nom="${esc(x[0])}" data-code="${sel}">${esc(x[0])}</span>`).join('')}</div>
          ${m.detail ? `<div class="muted">${esc(m.detail)}</div>` : ''}</div>`;
      }).join('')}</div>`;
    }
    h += `<p class="muted"><a href="${esc(en.source)}" target="_blank" rel="noopener">Voir sur ${en.source.includes('volley34') ? 'volley34.fr' : 'ffvbbeach.org'}</a></p>`;
    if (prec) h += '</details>';
  }
  return h;
}

// Derniers matchs d'une équipe adverse : ses matchs dans les poules de l'équipe choisie (nos rencontres et les autres)
function modalAdverse(nom, code) {
  const n = C.norm(nom);
  const vus = new Set(), liste = [];
  let rang = null;
  for (const en of entreesResultats(code, true)) {
    const r = en.classement.find(x => C.norm(x.nom) === n);
    if (r && !/coupe|challenge|potier/i.test(en.titre)) rang = { r, en };
    for (const m of [...en.matchs, ...(en.autres || [])]) {
      if (m.sd == null || (C.norm(m.dom) !== n && C.norm(m.ext) !== n)) continue;
      const cle = m.code || `${en.titre}|${m.journee}|${m.dom}|${m.ext}`;
      if (!vus.has(cle) && vus.add(cle)) liste.push({ m, en });
    }
  }
  liste.sort((a, b) => (b.m.date || '').localeCompare(a.m.date || '') || (b.m.journee || '').localeCompare(a.m.journee || '', 'fr', { numeric: true }));
  const bilan = { V: 0, D: 0 };
  const lignes = liste.map(({ m, en }) => {
    const dom = C.norm(m.dom) === n;
    const g = dom ? m.sd > m.se : m.se > m.sd;
    bilan[g ? 'V' : 'D']++;
    const adv = dom ? m.ext : m.dom;
    const asvg = estNous(adv, en, S.equipesByCode.get(code)) || /^(ASVG\/|GIGEAN\b|AS VOLLEY GIGEANAIS)/i.test(adv);
    return `<div class="res-match"><div class="ligne"><span class="muted">${m.date ? C.fmtDateCourt(m.date) : ''}${m.journee ? `${m.date ? ' · ' : ''}${esc(m.journee)}` : ''}</span><span class="espace"></span><span class="badge ${g ? 'b-ok' : 'b-dom'}">${g ? 'Victoire' : 'Défaite'}</span></div>
      <div class="face"><span class="${dom ? 'gras' : asvg ? 'asvg' : ''}">${esc(m.dom)}</span><span class="score">${m.sd}-${m.se}</span><span class="${!dom ? 'gras' : asvg ? 'asvg' : ''}">${esc(m.ext)}</span></div>
      ${m.detail ? `<div class="muted">${esc(m.detail)}</div>` : ''}</div>`;
  });
  ouvrirModal(`<h2>${esc(nom)}</h2>
    ${rang ? `<p class="muted">${rang.r.rang}<sup>${rang.r.rang === 1 ? 'er' : 'e'}</sup>/${rang.en.classement.length} · ${rang.r.pts} pts · ${esc(rang.en.titre)}</p>` : ''}
    ${liste.length ? `<p class="muted">${bilan.V} victoire${bilan.V > 1 ? 's' : ''}, ${bilan.D} défaite${bilan.D > 1 ? 's' : ''} · du plus récent au plus ancien</p><div class="carte">${lignes.join('')}</div>`
      : '<div class="vide">Aucun match joué connu pour cette équipe dans nos compétitions (nouvelle poule, ou résultats pas encore publiés).</div>'}
    <div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`);
}

function modalContact(nom) {
  const c = contactDe(nom);
  if (!c) return;
  const bloc = (p, role) => p ? `<div class="carte"><div class="muted">${role}</div><strong>${esc(p.nom)}</strong>
    <div class="btns">${p.tel ? `<a class="btn petit" href="tel:${C.telIntl(p.tel)}">📞 ${esc(p.tel)}</a><a class="btn petit" href="sms:${C.telIntl(p.tel)}">SMS</a><a class="btn petit" href="https://wa.me/${C.telIntl(p.tel).replace('+', '')}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
    ${p.mail ? `<a class="btn petit" href="mailto:${esc(p.mail)}">✉️ ${esc(p.mail)}</a>` : ''}</div></div>` : '';
  ouvrirModal(`<h2>${esc(c.equipe)}</h2>${bloc(c.resp, 'Responsable')}${bloc(c.supp, 'Suppléant')}<div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`);
}

// ===== Reports =====
const STATUTS = { attente: ['À reporter', 'b-dom'], valide: ['Validé · à envoyer', 'b-coupe'], propose: ['Proposé', 'b-warn'], accepte: ['Accepté', 'b-ok'], refuse: ['Refusé', 'b-gris'], annule: ['Abandonné', 'b-gris'], rejete: ['Demande refusée', 'b-gris'] };
function vReports() {
  const ordre = { attente: 0, valide: 1, propose: 2, accepte: 3, rejete: 5 };
  const reps = [...(S.config.reports || [])].sort((a, b) => (ordre[a.statut] ?? 3) - (ordre[b.statut] ?? 3) || (b.cree || '').localeCompare(a.cree || ''));
  const enAttente = reps.filter(r => r.statut === 'attente').length;
  let h = `<h2>Reports</h2>
    <p class="muted">Choisissez un match : l'appli liste les créneaux libres à domicile, vérifie les disponibilités et prépare le message pour le capitaine adverse. ${estAdmin() ? '' : 'Votre proposition est d\'abord validée par un administrateur.'}</p>
    <button class="btn principal" data-act="reporter">🔁 Proposer un report</button>`;
  if (estAdmin()) h += `<details class="carte" style="margin-top:12px"><summary>📩 Demande reçue par message</summary>
    <p class="muted">Si le lien ne s'ouvre pas dans l'appli (iPhone notamment) : copiez le message du capitaine et collez-le ici.</p>
    <textarea id="txtDemande" rows="3" placeholder="Collez le message ou le lien"></textarea>
    <div class="btns"><button class="btn petit principal" data-act="collerDemande">Ouvrir la demande</button></div></details>`;
  if (enAttente) h += `<div class="alerte err" style="margin-top:12px">❌ ${enAttente} match${enAttente > 1 ? 's' : ''} annulé${enAttente > 1 ? 's' : ''} (salle indisponible) en attente de nouvelles dates.</div>`;
  h += '<h3>Suivi</h3>';
  if (!estAdmin()) h += '<p class="muted">Le suivi est tenu par les administrateurs du club.</p>';
  if (!reps.length) return h + '<div class="vide">Aucun report en cours.</div>';
  for (const r of reps) {
    const m = S.matchsByCode.get(r.code);
    const offic = C.reportOfficialise(r, S.matchsByCode);
    // volley34 a déplacé le match : le report a abouti, quel que soit le statut saisi dans l'appli
    // (sauf conflit : date retenue dans l'appli différente de celle de volley34)
    const dep = !offic && C.reportDeplace(r, S.matchsByCode) && !(r.dateRetenue && r.dateRetenue !== m.date);
    const [lib, cls] = offic || dep ? ['Reporté', 'b-ok'] : STATUTS[r.statut] || [r.statut, 'b-gris'];
    const ligneDep = dep || offic ? `<div><strong>✅ Reporté au ${C.fmtDateCourt(m.date)}${m.heure ? ' · ' + C.fmtHeure(m.heure) : ''} (volley34)</strong></div>` : '';
    const clos = offic || dep;
    h += `<div class="carte"><div class="ligne"><span class="badge ${cls}">${lib}</span><span class="espace"></span><span class="muted">${r.cree ? 'créé le ' + C.fmtDateCourt(r.cree) : ''}</span></div>
      <div class="qui" style="font-weight:600;margin-top:6px">${m ? esc(libelleMatch(m, r.equipe)) : esc(r.code)}</div>
      <div class="muted">Date initiale : ${r.dateInitiale ? C.fmtDateCourt(r.dateInitiale) : '?'}${m && m.date !== r.dateInitiale ? ` · date volley34 actuelle : ${C.fmtDateCourt(m.date)}` : ''}</div>
      ${r.demandePar ? `<div class="muted">Demandé par ${esc(r.demandePar)}${r.valideLe ? `, validé le ${C.fmtDateCourt(r.valideLe)}` : ''}${r.rejeteLe ? `, refusé le ${C.fmtDateCourt(r.rejeteLe)}` : ''}</div>` : ''}
      ${r.statut === 'rejete' && r.motifRefus ? `<div class="muted">🚫 Motif : ${esc(r.motifRefus)}</div>` : ''}
      ${r.datesProposees?.length ? `<div class="muted">${{ valide: 'Dates validées', rejete: 'Dates demandées' }[r.statut] || 'Proposé'} : ${r.datesProposees.map(libDateProp).join(', ')}</div>` : ''}
      ${r.salle && S.gymnases.get(r.salle) ? `<div class="muted">📍 ${chezNous(r.mode) ? 'Chez nous' : 'Chez l\'adversaire'} : ${esc(nomSalle(S.gymnases.get(r.salle)))}</div>` : ''}
      ${r.dateRetenue && !clos ? `<div><strong>Retenu : ${C.fmtDateCourt(r.dateRetenue)}</strong>${r.reserveTerrain ? ' (terrain réservé chez nous)' : ''}</div>` : ''}
      ${ligneDep}
      ${r.salleIndispo && !clos && r.statut !== 'annule' ? `<div class="muted">❌ Match annulé : ${esc(r.motif || 'salle indisponible')}</div>` : ''}
      ${r.notes ? `<div class="muted">📝 ${esc(r.notes)}</div>` : ''}
      ${!clos && r.statut === 'accepte' && r.dateRetenue && m && m.fed !== 'FFVB' ? aideSaisieV34(m, m.dom.code === r.equipe ? m.dom : m.ext, r) : ''}
      ${!clos && ['attente', 'valide', 'propose'].includes(r.statut) && m && m.fed !== 'FFVB' && m.date >= C.todayParis() ? `<div class="btns"><button class="btn petit principal" data-act="reporter" data-code="${r.code}" data-equipe="${r.equipe}">📨 ${{ attente: 'Proposer des dates', valide: 'Envoyer à l\'adversaire' }[r.statut] || 'Relancer / autres dates'}</button></div>` : ''}
      ${estAdmin() && clos ? `<div class="btns"><button class="btn petit danger" data-act="supprimerReport" data-id="${r.id}">Supprimer</button></div>` : ''}
      ${estAdmin() && !clos ? `<div class="btns">
        ${r.statut === 'valide' ? `<button class="btn petit" data-act="statutReport" data-id="${r.id}" data-v="propose" title="Le capitaine a envoyé le message à l'adversaire">📨 Envoyé</button>` : ''}
        ${!['accepte', 'rejete'].includes(r.statut) ? `<button class="btn petit" data-act="accepterReport" data-id="${r.id}">✔ Accepté</button>` : ''}
        ${r.statut === 'propose' ? `<button class="btn petit" data-act="statutReport" data-id="${r.id}" data-v="refuse">✖ Refusé</button>` : ''}
        ${['attente', 'valide', 'propose', 'accepte'].includes(r.statut) ? `<button class="btn petit" data-act="statutReport" data-id="${r.id}" data-v="annule" title="Abandonner ce report (le match reprend sa date initiale)">Abandonner</button>` : ''}
        <button class="btn petit danger" data-act="supprimerReport" data-id="${r.id}">Supprimer</button></div>` : ''}
    </div>`;
  }
  return h;
}

// Assistant de report
// Règles : un administrateur propose directement (et peut forcer une date hors créneau) ;
// un capitaine choisit ses créneaux puis demande la validation par lien ; une fois validé, il envoie le message à l'adversaire.
// Clé d'une date proposée : « 2026-12-09|<id créneau> », ou « 2026-12-12|@14:00 » hors créneau
// Modes : chez nous = 'dom' (match à domicile maintenu chez nous) ou 'inversion' (match à l'extérieur qu'on propose de recevoir) ;
// chez eux = 'exterieur' (match à domicile qu'on propose de jouer chez l'adversaire) ou 'demande' (match à l'extérieur, on demande des dates).
const W = { reportId: '', code: '', equipe: '', mode: 'dom', salle: '', choix: new Set(), texte: '', modifie: false, tous: false, verrou: false, demande: null };
const chezNous = (mode = W.mode) => mode === 'dom' || mode === 'inversion';
// Salles proposées selon l'équipe qui reçoit : la nôtre, ou celles où l'adversaire a déjà reçu (la plus fréquente d'abord)
function sallesProposees(m) {
  if (chezNous()) { const g = domicileGym(); return g ? [g] : []; }
  const eux = C.vue(m, S.codesAsvg, W.equipe).eux.code;
  const freq = new Map();
  for (const x of S.data.matchs) if (x.dom.code === eux && x.gym) freq.set(x.gym, (freq.get(x.gym) || 0) + 1);
  return [...freq].sort((a, b) => b[1] - a[1]).map(([c]) => S.gymnases.get(c)).filter(Boolean);
}
const salleReport = m => S.gymnases.get(W.salle) || sallesProposees(m)[0] || null;
const nomSalle = g => g ? `${g.nom} (${g.ville})` : '';
const cleDe = d => `${d.date}|${d.hors ? '@' + d.heure : d.creneauId}`;
function dateDeCle(k) {
  const [date, x = ''] = k.split('|');
  return x.startsWith('@') ? { date, creneauId: '', heure: x.slice(1), hors: true } : { date, creneauId: x };
}
const heureDeCle = k => { const d = dateDeCle(k); return d.hors ? d.heure : C.horaireDu(S.config, d.date, d.creneauId); };
const datesChoisies = () => [...W.choix].sort().map(dateDeCle);
const libDateProp = d => `${C.fmtDateCourt(d.date)}${d.hors ? ` ${C.fmtHeure(d.heure)} (hors créneau)` : ''}`;
const lignesChoix = () => [...W.choix].sort().map(k => `- ${C.fmtDateLong(dateDeCle(k).date)} à ${C.fmtHeure(heureDeCle(k))}`);

function ouvrirReport(code, equipe, demande = null) {
  Object.assign(W, { reportId: '', code: code || '', equipe: equipe || '', salle: '', choix: new Set(), modifie: false, tous: false, verrou: false, demande });
  if (W.code) {
    const m = S.matchsByCode.get(W.code);
    if (!m) { toast('Match introuvable (déjà joué ou retiré ?)'); return; }
    const v = C.vue(m, S.codesAsvg, W.equipe); W.equipe = v.nous.code; W.mode = v.dom ? 'dom' : 'inversion';
    // un report déjà suivi est complété plutôt que dupliqué
    const r = (S.config.reports || []).find(x => x.code === W.code && ['attente', 'valide', 'propose'].includes(x.statut));
    if (r) {
      W.reportId = r.id;
      if (r.mode) W.mode = r.mode;
      if (r.salle) W.salle = r.salle;
      for (const d of r.datesProposees || []) W.choix.add(cleDe(d));
      // dates déjà validées : le capitaine les envoie telles quelles (en changer = nouvelle validation)
      W.verrou = !estAdmin() && ['valide', 'propose'].includes(r.statut);
    }
    if (demande) { if (demande.m) W.mode = demande.m; if (demande.g) W.salle = demande.g; W.choix = new Set(demande.d || []); }
  }
  rendreReport();
}
function candidats(m) {
  const auj = C.todayParis();
  const { slots } = creneaux();
  const nous = W.equipe;
  const v = C.vue(m, S.codesAsvg, nous);
  const eux = v.eux.code;
  const tousMatchs = [...S.data.matchs.map(x => ({ date: x.date, dom: x.dom.code, ext: x.ext.code, code: x.code })), ...S.data.adverses];
  const joue = (equipe, d) => tousMatchs.filter(x => x.code !== m.code && (x.dom === equipe || x.ext === equipe) && x.date === d).length > 0;
  // autres matchs de la même semaine : « le jeudi 10/12 »
  const joursSemaine = (equipe, d) => [...new Set(tousMatchs.filter(x => x.code !== m.code && (x.dom === equipe || x.ext === equipe) && C.mondayOf(x.date) === C.mondayOf(d)).map(x => x.date))].sort()
    .map(x => `le ${C.JOURS[C.weekday(x)]} ${x.slice(8, 10)}/${x.slice(5, 7)}`).join(' et ');
  const lignes = date => {
    const etat = (eq, soir, qui, libre) => { const sem = joursSemaine(eq, date); return joue(eq, date) ? ['ko', soir] : sem ? ['warn', `${qui} ${sem}`] : ['ok', libre]; };
    const lNous = etat(nous, 'Nous jouons déjà ce soir-là', 'Nous jouons', 'Nous sommes libres');
    const lEux = etat(eux, 'L\'adversaire joue ce soir-là', 'L\'adversaire joue', 'Pas de match connu pour l\'adversaire');
    const vac = (S.vacances || []).find(x => date >= x.debut && date <= x.fin);
    return { lignes: [lNous, lEux, ...(vac ? [['vac', `${vac.nom} (zone C)`]] : [])], bloque: lNous[0] === 'ko' || lEux[0] === 'ko' };
  };
  const cands = slots.filter(s => s.date > auj && !s.ferme && s.libres > 0 && s.date !== m.date).map(s => ({ s, ...lignes(s.date) }));
  return { cands, lignes };
}
function texteReport(m) {
  const v = C.vue(m, S.codesAsvg, W.equipe);
  const c = contactDe(v.eux.nom);
  const prenom = c?.resp?.nom ? c.resp.nom.split(' ')[0] : '';
  const sig = LS.get('signature', '') || 'l\'ASVG';
  const nous = C.courtNom(v.nous.nom);
  const quand = `${C.fmtDateLong(m.date)} à ${C.fmtHeure(m.heure)}`;
  const choisis = lignesChoix();
  const lieu = domicileGym() ? `${domicileGym().nom} (${domicileGym().ville})` : 'Gigean';
  const rAn = annules().get(m.code);
  let corps;
  if (rAn && !chezNous()) {
    const sa = salleReport(m);
    corps = `Notre salle (${lieu}) est indisponible le ${quand} : notre match ${nous} – ${v.eux.nom} (code ${m.code}) ne pourra pas avoir lieu chez nous.\nSerait-il possible de le jouer chez vous${sa ? `, ${nomSalle(sa)}` : ''} ?${choisis.length ? `\nNous pourrions par exemple :\n${choisis.join('\n')}\n` : ''}\nQuelles dates vous conviendraient ?`;
  } else if (rAn) corps = `Notre salle (${lieu}) est indisponible le ${quand} : notre match ${nous} – ${v.eux.nom} (code ${m.code}) ne pourra pas avoir lieu à cette date.\nVoici nos créneaux disponibles pour le reporter :\n${choisis.length ? choisis.join('\n') : '- (choisir des créneaux)'}\n\nDites-nous ce qui vous arrange.`;
  else if (!chezNous()) {
    const sa = salleReport(m);
    const dates = choisis.length ? `\nNous pourrions par exemple :\n${choisis.join('\n')}\n` : '';
    corps = W.mode === 'exterieur'
      ? `Nous ne pourrons pas vous recevoir pour notre match ${nous} – ${v.eux.nom} prévu chez nous le ${quand} (code ${m.code}).\nSerait-il possible de le jouer chez vous${sa ? `, ${nomSalle(sa)}` : ''} ?${dates}\nQuelles dates vous conviendraient ?`
      : `Nous ne pourrons pas assurer notre match ${nous} – ${v.eux.nom} prévu le ${quand} (${sa ? nomSalle(sa) : m.lieu}, code ${m.code}).${dates}\nAuriez-vous d'autres dates à nous proposer ?`;
  } else {
    const intro = W.mode === 'inversion'
      ? `Nous ne pourrons pas assurer notre match ${nous} – ${v.eux.nom} prévu chez vous le ${quand} (code ${m.code}).\nSi cela vous convient, nous pourrions vous recevoir chez nous, ${lieu}, sur l'un de ces créneaux :`
      : `Nous souhaiterions reporter notre match ${nous} – ${v.eux.nom} prévu le ${quand} (code ${m.code}).\nVoici nos créneaux disponibles, ${lieu} :`;
    corps = `${intro}\n${choisis.length ? choisis.join('\n') : '- (choisir des créneaux)'}\n\nDites-nous ce qui vous arrange.`;
  }
  return `Bonjour${prenom ? ' ' + prenom : ''},\n\n${corps}\n\nMerci et à bientôt sur le terrain !\n${sig}`;
}
// Demande de validation : lien qui rouvre l'assistant pré-rempli chez un administrateur
const encoder = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decoder = s => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))));
function texteDemande(m) {
  const sig = LS.get('signature', '') || 'un capitaine';
  const lien = `${C.SITE_URL}?demande=${encoder({ c: W.code, e: W.equipe, m: W.mode, g: W.salle || undefined, d: [...W.choix].sort(), s: sig, t: C.todayParis() })}`;
  const sa = salleReport(m);
  const dates = !chezNous() ? `Proposition : jouer chez l'adversaire${sa ? ` (${nomSalle(sa)})` : ''} et lui demander des dates.` : `Créneaux proposés :\n${lignesChoix().join('\n')}`;
  return `Demande de report à valider (appli Gigean Volley)\n${libelleMatch(m, W.equipe)}, prévu le ${C.fmtDateLong(m.date)}${m.heure ? ' à ' + C.fmtHeure(m.heure) : ''}\n${dates}\n\nPour valider (administrateur) :\n${lien}\n\n${sig}`;
}
// Lien reçu : …/?demande=XXXX (ou ancien format …/#demande=XXXX)
const codeDemande = txt => (/demande=([A-Za-z0-9_-]{10,})/.exec(txt || '') || [])[1] || '';
function ouvrirDemande(code) {
  let d = null;
  try { d = decoder(code); } catch { /* lien abîmé */ }
  if (!d?.c) return ouvrirModal('<h2>Lien illisible</h2><p>Le lien de demande est incomplet. Demandez au capitaine de le renvoyer, ou copiez le message entier.</p><div class="btns"><button class="btn" data-act="fermerModal">OK</button></div>');
  if (!estAdmin()) {
    return ouvrirModal(`<h2>Demande de report</h2><p>Ce lien sert à un <strong>administrateur</strong> pour valider la demande${d.s ? ` de ${esc(d.s)}` : ''}.</p>
      <p class="muted">Si vous êtes administrateur : ouvrez l'appli <strong>installée</strong> (celle où votre clé est enregistrée), onglet Reports, et collez le message dans « Demande reçue par message ». Sur iPhone, un lien s'ouvre dans Safari, qui ne partage pas la clé de l'appli installée.</p>
      <div class="btns"><button class="btn" data-act="fermerModal">OK</button></div>`);
  }
  if (!S.matchsByCode.get(d.c)) return ouvrirModal(`<h2>Match introuvable</h2><p>Le match ${esc(d.c)} n'est plus au calendrier (joué, retiré ou autre saison).</p><div class="btns"><button class="btn" data-act="fermerModal">OK</button></div>`);
  ouvrirReport(d.c, d.e, d);
}
function traiterLienDemande() {
  const code = codeDemande(location.search) || codeDemande(location.hash);
  if (!code) return false;
  history.replaceState(null, '', location.pathname + '#reports');
  rendre();
  ouvrirDemande(code);
  return true;
}
function rendreReport() {
  if (!W.code) {
    const auj = C.todayParis();
    const eq = fedDe(S.filtre.equipe) === 'FSGT' ? S.filtre.equipe : '';
    const liste = matchsFiltres(eq).filter(m => m.date >= auj && m.fed !== 'FFVB' && !m.amical);
    ouvrirModal(`<h2>Quel match reporter ?</h2><p class="muted">Matchs FSGT (les reports FFVB se gèrent hors de l'appli).</p>${chipsEquipes(eq, true)}
      <div class="carte">${liste.map(m => `<label class="check" data-act="choisirMatch" data-code="${m.code}" data-equipe="${C.vue(m, S.codesAsvg, eq).nous.code}"><span><strong>${C.fmtDateCourt(m.date)} ${C.fmtHeure(m.heure)}</strong> — ${esc(libelleMatch(m, eq))}<br><span class="muted">${esc(m.lieu)}</span></span></label>`).join('') || '<div class="vide">Aucun match à venir.</div>'}</div>
      <div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`);
    return;
  }
  const admin = estAdmin();
  const peutEnvoyer = admin || W.verrou;
  const m = S.matchsByCode.get(W.code);
  const v = C.vue(m, S.codesAsvg, W.equipe);
  const c = contactDe(v.eux.nom);
  if (!W.modifie) W.texte = texteReport(m);
  const { cands, lignes } = candidats(m);
  const affiches = W.tous ? cands : cands.slice(0, 10);
  const tel = c?.resp?.tel ? C.telIntl(c.resp.tel) : '';
  const mails = [c?.resp?.mail, c?.supp?.mail].filter(Boolean);
  const sujet = `Report du match ${C.courtNom(v.nous.nom)} – ${v.eux.nom} (${C.fmtDateCourt(m.date)})`;
  const dis = W.verrou ? 'disabled' : '';
  const ligneCand = (k, titre, droite, l, bloque) => `<label class="check cand ${bloque ? 'bloque' : ''}"><input type="checkbox" data-act="choixCreneau" data-k="${k}" ${W.choix.has(k) ? 'checked' : ''} ${dis}><span class="cand-corps">
        <span class="cand-titre"><strong>${titre}</strong>${droite}</span>
        ${l.map(([cls, t]) => `<span class="etat e-${cls}">${esc(t)}</span>`).join('')}</span></label>`;
  // dates hors créneau (forcées par un administrateur)
  const hors = [...W.choix].filter(k => dateDeCle(k).hors).sort().map(k => {
    const d = dateDeCle(k); const x = lignes(d.date);
    return ligneCand(k, `${C.fmtDateCourt(d.date)} · ${C.fmtHeure(d.heure)}`, '<span class="badge b-warn">Hors créneau</span>', x.lignes, x.bloque);
  }).join('');
  const choixVide = chezNous() && !W.choix.size;
  // lieu : chez nous / chez eux, puis la salle (proposée selon l'équipe qui reçoit)
  const proposees = sallesProposees(m);
  const salle = salleReport(m);
  const autres = [...S.gymnases.values()].filter(g => !proposees.includes(g)).sort((a, b) => a.ville.localeCompare(b.ville, 'fr', { sensitivity: 'base' }));
  const blocLieu = `<h3>Où se joue le match ?</h3>
    <div class="bascule"><button class="${chezNous() ? 'actif' : ''}" data-act="lieuReport" data-v="nous" ${dis}>Chez nous (domicile)</button><button class="${chezNous() ? '' : 'actif ext'}" data-act="lieuReport" data-v="eux" ${dis}>Chez eux (extérieur)</button></div>
    <p class="muted">${chezNous() ? (v.dom ? 'Match à domicile, maintenu chez nous.' : `Match prévu chez ${esc(C.courtNom(v.eux.nom))} : on propose de le recevoir chez nous.`) : (v.dom ? `Match prévu chez nous : on propose de le jouer chez ${esc(C.courtNom(v.eux.nom))}.` : 'Match à l\'extérieur : on demande des dates à l\'adversaire.')}</p>
    <h3>Salle</h3><div class="carte">${proposees.map(g => `<label class="check"><input type="radio" name="salleReport" data-act="choixSalle" data-v="${g.code}" ${salle === g ? 'checked' : ''} ${dis}><span><strong>${esc(g.nom)}</strong><br><span class="muted">${esc(g.ville)}${chezNous() ? ' · notre salle' : ' · salle habituelle de l\'adversaire'}</span></span></label>`).join('') || '<div class="muted">Pas de salle connue pour l\'adversaire : choisissez-la ci-dessous.</div>'}
      <label class="champ" style="margin-top:8px">Autre salle<select id="autreSalle" ${dis}><option value="">—</option>${autres.map(g => `<option value="${g.code}" ${salle === g ? 'selected' : ''}>${esc(g.ville)} · ${esc(g.nom)}</option>`).join('')}</select></label></div>`;
  let envoi;
  if (peutEnvoyer) {
    envoi = `<h3>Message ${c ? `pour ${esc(c.resp.nom)}` : ''}</h3>
    ${c ? '' : '<div class="alerte info">Contact adverse inconnu : importez l\'annuaire PDF (Réglages) pour envoyer directement.</div>'}
    <textarea id="msgReport">${esc(W.texte)}</textarea>
    <div class="btns">
      ${tel ? `<a class="btn" id="lienSms" href="sms:${tel}?&body=${encodeURIComponent(W.texte)}">SMS</a><a class="btn" id="lienWa" href="https://wa.me/${tel.replace('+', '')}?text=${encodeURIComponent(W.texte)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
      ${mails.length ? `<a class="btn" id="lienMail" href="mailto:${esc(mails[0])}?${mails[1] ? `cc=${encodeURIComponent(mails[1])}&` : ''}subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(W.texte)}">E-mail</a>` : ''}
      <button class="btn" data-act="copierMsg">Copier</button>
      ${navigator.share ? '<button class="btn" data-act="partagerMsg">Partager</button>' : ''}
    </div>`;
  } else {
    const td = texteDemande(m);
    envoi = `<h3>Validation par un administrateur</h3>
    <p class="muted">Envoyez la demande à un administrateur du club : il ouvre le lien, vérifie et valide. Vous pourrez ensuite envoyer le message à l'adversaire depuis l'onglet Reports.</p>
    ${LS.get('signature', '') ? '' : '<div class="alerte warn">Indiquez votre nom dans Réglages › Mon profil (signature) pour que l\'administrateur sache qui demande.</div>'}
    ${choixVide ? '<div class="alerte warn">Cochez au moins un créneau.</div>' : `<div class="btns">
      <a class="btn principal" href="https://wa.me/?text=${encodeURIComponent(td)}" target="_blank" rel="noopener">WhatsApp</a>
      <a class="btn" href="sms:?&body=${encodeURIComponent(td)}">SMS</a>
      <a class="btn" href="mailto:?subject=${encodeURIComponent('Demande de report : ' + sujet)}&body=${encodeURIComponent(td)}">E-mail</a>
      <button class="btn" data-act="copierDemande">Copier</button>
      ${navigator.share ? '<button class="btn" data-act="partagerDemande">Partager</button>' : ''}</div>`}`;
  }
  ouvrirModal(`<h2>Reporter un match</h2>
    <div class="carte"><strong>${esc(libelleMatch(m, W.equipe))}</strong><div class="muted">${C.fmtDateLong(m.date)} à ${C.fmtHeure(m.heure)} — ${esc(m.lieu)} · ${v.dom ? 'domicile' : 'extérieur'}</div></div>
    ${W.demande && admin ? `<div class="alerte info">📩 Demande de <strong>${esc(W.demande.s || '?')}</strong>${W.demande.t ? ` du ${C.fmtDateCourt(W.demande.t)}` : ''} : vérifiez (ou modifiez) les créneaux puis validez. Le capitaine enverra ensuite le message à l'adversaire.</div>` : ''}
    ${W.verrou ? `<div class="alerte ok">✔ Dates validées par un administrateur : envoyez le message à l'adversaire.</div><div class="btns"><button class="btn petit" data-act="autresDates">Proposer d'autres dates (nouvelle validation)</button></div>` : ''}
    ${!admin && !W.verrou ? '<div class="alerte info">Un report proposé par un capitaine doit être validé par un administrateur avant d\'être envoyé à l\'adversaire.</div>' : ''}
    ${blocLieu}
    ${chezNous() ? `<h3>Créneaux libres à domicile</h3><div class="carte cands">${hors}${affiches.map(({ s, lignes: l, bloque }) =>
      ligneCand(`${s.date}|${s.creneau.id}`, `${C.fmtDateCourt(s.date)} · ${C.fmtHeure(s.creneau.heure)}`, `<span class="muted">${s.libres} terrain${s.libres > 1 ? 's' : ''} libre${s.libres > 1 ? 's' : ''}</span>`, l, bloque)).join('') || (hors ? '' : '<div class="vide">Aucun créneau libre.</div>')}
      ${!W.tous && cands.length > 10 ? `<button class="btn petit" data-act="tousCreneaux">Voir les ${cands.length} créneaux</button>` : ''}</div>
      ${admin ? `<details class="carte"><summary>➕ Forcer une date hors créneau (administrateur)</summary>
        <div class="grille2"><label class="champ">Date<input type="date" id="horsDate" min="${C.todayParis()}"></label><label class="champ">Heure<input type="time" id="horsHeure" value="20:30"></label></div>
        <button class="btn petit" data-act="ajoutHors">Ajouter cette date</button></details>` : ''}` : `${hors ? `<h3>Dates suggérées</h3><div class="carte cands">${hors}</div>` : ''}
      ${admin ? `<details class="carte"><summary>➕ Suggérer une date à l'adversaire (facultatif)</summary>
        <div class="grille2"><label class="champ">Date<input type="date" id="horsDate" min="${C.todayParis()}"></label><label class="champ">Heure<input type="time" id="horsHeure" value="20:30"></label></div>
        <button class="btn petit" data-act="ajoutHors">Ajouter cette date</button></details>` : ''}`}
    ${envoi}
    <div class="btns">
      ${admin && W.demande ? '<button class="btn principal" data-act="validerDemande">✔ Valider la demande</button><button class="btn danger" data-act="refuserDemande">✖ Refuser la demande</button>' : ''}
      ${admin && !W.demande ? `<button class="btn principal" data-act="enregistrerReport">${W.reportId ? 'Mettre à jour le suivi (dates proposées)' : 'Enregistrer dans le suivi'}</button>` : ''}
      <button class="btn" data-act="fermerModal">Fermer</button>
    </div>`);
  $('#msgReport')?.addEventListener('input', e => { W.texte = e.target.value; W.modifie = true; majLiensMsg(tel, mails, sujet); });
  $('#autreSalle')?.addEventListener('change', e => { if (e.target.value) { W.salle = e.target.value; W.modifie = false; rendreReport(); } });
}
function majLiensMsg(tel, mails, sujet) {
  const t = encodeURIComponent(W.texte);
  if ($('#lienSms')) $('#lienSms').href = `sms:${tel}?&body=${t}`;
  if ($('#lienWa')) $('#lienWa').href = `https://wa.me/${tel.replace('+', '')}?text=${t}`;
  if ($('#lienMail')) $('#lienMail').href = `mailto:${mails[0]}?${mails[1] ? `cc=${encodeURIComponent(mails[1])}&` : ''}subject=${encodeURIComponent(sujet)}&body=${t}`;
}
function enregistrerDansSuivi(statut, extra = {}) {
  const m = S.matchsByCode.get(W.code);
  const dates = datesChoisies();
  return modifierConfig(c => {
    c.reports = c.reports || [];
    const r = W.reportId && c.reports.find(x => x.id === W.reportId);
    const salle = salleReport(m)?.code || '';
    if (r) Object.assign(r, { statut, mode: W.mode, salle, datesProposees: dates, ...extra });
    else c.reports.push({ id: uid(), code: W.code, equipe: W.equipe, statut, mode: W.mode, salle, cree: C.todayParis(), dateInitiale: m.date, datesProposees: dates, ...extra });
  }, statut === 'valide' ? 'Demande validée (à publier)' : 'Report enregistré dans le suivi (à publier)');
}
function modalAccepter(id) {
  const r = S.config.reports.find(x => x.id === id);
  const m = S.matchsByCode.get(r.code);
  ouvrirModal(`<h2>Report accepté</h2><p class="muted">${m ? esc(libelleMatch(m, r.equipe)) : esc(r.code)}</p>
    <div class="carte">${(r.datesProposees || []).map((d, i) => `<label class="check"><input type="radio" name="retenu" value="${cleDe(d)}" ${i === 0 ? 'checked' : ''}><span>${C.fmtDateLong(d.date)} ${d.hors ? `à ${C.fmtHeure(d.heure)} (hors créneau)` : '(créneau à domicile)'}</span></label>`).join('')}
      <label class="check"><input type="radio" name="retenu" value="autre" ${r.datesProposees?.length ? '' : 'checked'}><span>Autre date <input type="date" id="autreDate"></span></label>
      <label class="check"><input type="checkbox" id="reserve" ${chezNous(r.mode) ? 'checked' : ''}><span>Le match se joue chez nous : réserver un terrain (sur un créneau d'entraînement)</span></label></div>
    <label class="champ">Note (facultatif)<input type="text" id="noteReport" value="${esc(r.notes || '')}"></label>
    <div class="btns"><button class="btn principal" data-act="validerAccept" data-id="${id}">Valider</button><button class="btn" data-act="fermerModal">Annuler</button></div>`);
}

// ===== Ressources (ex-Exports ; la route reste #exports) =====
function vExports() {
  const avecContacts = !!S.annuaire;
  let h = `<h2>Ressources</h2>${carteRessources()}
  <div class="alerte info">📅 <strong>Abonnement (recommandé)</strong> : l'agenda se met à jour tout seul en cas de report. iPhone : touchez « S'abonner ». Android / Google Agenda : « Google Agenda », puis activez la synchronisation et l'affichage de l'agenda (étapes indiquées), ou copiez le lien dans « Ajouter un agenda › À partir de l'URL ».</div>`;
  // FSGT : abonnement officiel volley34 (pas de calendrier en double). Notre .ics reste généré en secours (ics/<code>.ics).
  const carte = (code, titre, sous, estClub) => {
    const v34 = !estClub && fedDe(code) === 'FSGT';
    const https = v34 ? volley34Ics(code) : httpsIcs(code);
    const webcal = https.replace(/^https:/, 'webcal:');
    return `<div class="carte"><strong>${esc(titre)}</strong><div class="muted">${esc(sous)}</div>
    ${v34 ? '<div class="muted">📅 Abonnement : calendrier officiel volley34.fr</div>' : ''}
    <div class="btns"><button class="btn petit" data-act="${estClub ? 'pdfClub' : 'pdfEquipe'}" data-code="${code}">📄 PDF A4</button>
    <button class="btn petit" data-act="icsLocal" data-code="${estClub ? '' : code}">📥 Fichier .ics</button>
    <a class="btn petit" href="${webcal}">📅 S'abonner</a>
    <button class="btn petit" data-act="googleAgenda" data-url="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" data-titre="${esc(titre)}">Google Agenda</button>
    <button class="btn petit" data-act="copier" data-txt="${https}">🔗 Copier le lien</button></div></div>`;
  };
  const favs = favoris().filter(c => S.equipesByCode.has(c));
  if (favs.length) h += '<h3>★ Mes équipes</h3>' + favs.map(c => S.equipesByCode.get(c)).map(e => carte(e.code, `ASVG · ${e.court}`, `${libelleEquipe(e.code)} — ${matchsFiltres(e.code).length} matchs`, false)).join('');
  for (const fed of [...new Set(S.data.equipes.map(e => e.fed || 'FSGT'))]) {
    const autres = S.data.equipes.filter(e => (e.fed || 'FSGT') === fed && !favs.includes(e.code));
    if (autres.length) h += `<h3>${favs.length ? 'Autres équipes' : 'Équipes'} ${fed}</h3>` + autres.map(e => carte(e.code, `ASVG · ${e.court}`, `${libelleEquipe(e.code)} — ${matchsFiltres(e.code).length} matchs`, false)).join('');
  }
  h += '<h3>Club</h3>' + carte('ASVG', 'ASVG · tout le club', `${S.data.matchs.length} matchs, mois par mois + occupation des créneaux à domicile (plusieurs pages)`, true);
  if (avecContacts) h += `<label class="check carte"><input type="checkbox" id="icsContacts" ${LS.get('icsContacts', false) ? 'checked' : ''}><span>Inclure les contacts des responsables adverses dans les fichiers .ics téléchargés<br><span class="muted">Jamais dans les liens d'abonnement publics.</span></span></label>`;
  return h;
}
// Google Agenda : l'abonnement se fait sur le site Google ; dans l'appli Google Agenda, l'agenda ajouté est souvent
// non synchronisé et masqué par défaut (réglages propres à Google, impossibles à changer d'ici) : on explique avant d'ouvrir
function modalGoogleAgenda(url, titre) {
  ouvrirModal(`<h3>📅 Google Agenda</h3>
    <p>Abonnement à « ${esc(titre)} » : il se fait sur le site Google, une seule fois. Ensuite l'agenda se met à jour tout seul.</p>
    <ol>
      <li>Touchez « Ouvrir Google Agenda » puis confirmez <strong>Ajouter</strong>.</li>
      <li>Dans l'appli Google Agenda : menu ☰ › <strong>Paramètres</strong> › touchez le nouvel agenda › activez <strong>Synchroniser</strong> (Android).</li>
      <li>Toujours dans le menu ☰ : <strong>cochez</strong> l'agenda pour l'afficher.</li>
    </ol>
    <p class="muted">Les étapes 2 et 3 sont des réglages de Google : souvent désactivés par défaut pour un agenda ajouté, l'appli ne peut pas les activer à votre place.</p>
    <div class="btns"><a class="btn principal" href="${esc(url)}" target="_blank" rel="noopener">Ouvrir Google Agenda</a><button class="btn" data-act="fermerModal">Fermer</button></div>`);
}
// Ressources : uniquement des documents officiels, liés à l'identique sur le site d'origine (volley34 / FSGT Hérault, FFVB, FIVB)
const V34_DOC = n => `${C.VOLLEY34}/Data/Downloads/${encodeURIComponent(n)}`;
const FFVB_DOC = n => `https://extranet.ffvb.org/data/Files/documents/sportive/Saison%202021%202022/${encodeURIComponent(n)}`;
const RESSOURCES = {
  FSGT: [
    ['📝', 'Feuille de match FSGT (vierge)', V34_DOC('Feuille de Match.pdf')],
    ['📘', 'Règlement des compétitions FSGT Hérault', V34_DOC('Reglement Competition.pdf')],
    ['📙', 'Adaptations des règles du jeu (FSGT Hérault)', V34_DOC('Adaptations des règles du jeu pour les compétitions locales FSGT Hérault.pdf')],
    ['🔄', 'Fautes de position', V34_DOC('Fautes de position.pdf')],
    ['🙋', 'Gestuelle des arbitres', V34_DOC('Gestuelle arbitres.pdf')],
    ['🩹', "Déclaration d'accident", V34_DOC('DeclarationAccident.pdf')],
  ],
  FFVB: [
    ['📘', 'Règles officielles du volley-ball 2025-2028', 'https://www.fivb.com/wp-content/uploads/2025/06/FIVB-Volleyball_Rules2025_2028-FR-v04.pdf'],
    ['📗', 'Règlement général des épreuves sportives 2026-27', 'https://extranet.ffvb.org/data/Files/manuel_juridique/2026-2027/FFvolley_RGES_2026-27.pdf'],
    ['📗', 'Règlement général des activités 2026-27 (licences, catégories)', 'https://extranet.ffvb.org/data/Files/manuel_juridique/2026-2027/FFvolley_RGA_2026-27.pdf'],
    ['👥', "Fiche de composition d'équipe", 'https://extranet.ffvb.org/data/Files/documents/arbitrage/feuille_composition_equipe.pdf'],
    ['🔢', 'Fiche de position 6×6 (5 sets, arbitre + entraîneur)', FFVB_DOC('Feuille de position 6x6.pdf')],
    ['🔢', 'Fiche de position 4×4 (5 sets, arbitre + entraîneur)', FFVB_DOC('Feuille de position 4x4.pdf')],
    ['📝', 'Feuille de match 6×6 (vierge)', FFVB_DOC('Feuille de Match 6x6.pdf')],
    ['📝', 'Feuille de match 4×4 (vierge)', FFVB_DOC('Feuille de match 4x4.pdf')],
    // non publiée en ligne par le comité : fichier officiel hébergé tel quel dans l'appli
    ['📝', "Feuille de match simplifiée (Comité de l'Hérault)", 'ressources/feuille-de-match-simplifiee-cd34.pdf', "Comité de l'Hérault de volley-ball (FFVB)"],
  ],
};
function carteRessources() {
  const lien = ([ic, lib, url, source]) => `<a class="ressource" href="${esc(C.distant(url))}" target="_blank" rel="noopener"><span>${ic}</span><span>${esc(lib)}<br><span class="muted">${esc(source || new URL(url).hostname.replace(/^www\./, ''))}</span></span></a>`;
  return `<details class="carte"><summary>📄 Documents</summary>
    ${Object.entries(RESSOURCES).map(([fed, l]) => `<details class="sous"><summary>${fed}</summary><div class="ressources">${l.map(lien).join('')}</div></details>`).join('')}
  </details>`;
}
function icsLocal(code) {
  const avec = S.annuaire && LS.get('icsContacts', false);
  const contacts = avec ? nom => { const c = contactDe(nom); return c ? `Contact ${c.equipe} : ${c.resp.nom} ${c.resp.tel}${c.supp ? ` / ${c.supp.nom} ${c.supp.tel}` : ''}` : null; } : null;
  const e = S.equipesByCode.get(code);
  const txt = C.construireICS({
    nom: e ? `ASVG ${e.court}` : 'ASVG – tous les matchs', equipe: code, matchs: matchsFiltres(code), gymnases: S.gymnases, codesAsvg: S.codesAsvg,
    equipes: new Map(Object.entries(S.config.equipes || {})), contacts, annules: annules(),
  });
  partagerFichier(new Blob([txt], { type: 'text/calendar' }), `ASVG-${e ? C.norm(e.court) : 'club'}-${C.saisonLabel(S.saison)}.ics`);
}

// ===== Réglages =====
function vReglages() {
  const ann = S.annuaire;
  const ctrl = LS.get('controle', null);
  const cfg = S.config;
  const admin = estAdmin();
  const dis = admin ? '' : 'disabled';
  // non-administrateurs : seulement les fermetures à venir, pour information
  const fermVues = (cfg.fermetures || []).filter(f => admin || (f.dateFin || f.date) >= C.todayParis());
  let h = `<h2>Réglages</h2>
  <details class="carte"><summary>👤 Mon profil</summary>
    <div class="champ">Affichage<div class="chips" style="margin-top:4px">${[['clair', '☀️ Clair'], ['sombre', '🌙 Sombre']].map(([k, n]) => `<button class="chip ${LS.get('theme', 'sombre') === k ? 'actif' : ''}" data-act="choixTheme" data-v="${k}">${n}</button>`).join('')}</div></div>
    <label class="champ">Signature des messages (prénom, équipe…)<input type="text" id="signature" value="${esc(LS.get('signature', ''))}" placeholder="Matthieu, capitaine Club Dorothée"></label>
    <div class="champ">Mes équipes ★ (affichées à l'ouverture du calendrier et des résultats, alertes de changements)<div class="chips" style="margin-top:4px;flex-wrap:wrap">${S.data.equipes.map(e => `<button class="chip ${estFavori(e.code) ? 'actif' : ''}" data-act="favori" data-code="${e.code}">${estFavori(e.code) ? '★' : '☆'} ${esc(e.court)}</button>`).join('')}</div></div>
  </details>
  <details class="carte"><summary>📇 Annuaire des responsables ${ann ? '<span class="badge b-ok">importé</span>' : '<span class="badge b-warn">à importer</span>'}</summary>
    <p class="muted">Le PDF « Contacts championnat » de la fédé. Les numéros restent uniquement sur ce téléphone.</p>
    ${ann ? `<p>${Object.keys(ann.equipes).length} équipes — importé le ${C.fmtDateCourt(ann.importe)} (${esc(ann.fichier)})</p>` : ''}
    <div class="btns"><label class="btn principal">Importer le PDF<input type="file" accept="application/pdf,.pdf" id="fAnnuaire" hidden></label>${ann ? '<button class="btn petit danger" data-act="supprAnnuaire">Effacer</button>' : ''}</div>
  </details>
  ${admin ? `<details class="carte"><summary>✅ Contrôle du calendrier fédé ${ctrl ? (ctrl.differences ? `<span class="badge b-warn">${ctrl.differences} écart(s)</span>` : '<span class="badge b-ok">conforme</span>') : ''}</summary>
    <p class="muted">Importez le PDF « Calendriers Championnat » : chaque match ASVG est comparé à volley34.fr (date, heure, lieu) pour repérer les reports.</p>
    <div class="btns"><label class="btn">Importer le PDF calendrier<input type="file" accept="application/pdf,.pdf" id="fCalendrier" hidden></label></div>
    ${ctrl ? rendreControle(ctrl) : ''}
  </details>
  <details class="carte"><summary>🕘 Changements détectés sur volley34.fr (${S.changements.length})</summary>
    ${S.changements.length ? `<table class="simple">${[...S.changements].reverse().map(c => `<tr><td>${C.fmtDateCourt(c.detecte)}</td><td>${esc(c.match)}<br><span class="muted">${c.type === 'modifie' ? `${C.fmtDateCourt(c.avant.date)} ${C.fmtHeure(c.avant.heure)} ${esc(c.avant.lieu)} → ${C.fmtDateCourt(c.apres.date)} ${C.fmtHeure(c.apres.heure)} ${esc(c.apres.lieu)}` : c.type}</span></td></tr>`).join('')}</table>` : '<p class="muted">Aucun changement depuis la mise en service.</p>'}
  </details>` : ''}
  ${admin ? `<h3>Club</h3>
  <details class="carte"><summary>🕗 Créneaux d'entraînement</summary>
    ${(cfg.creneaux || []).map(c => `<div class="carte" data-creneau="${c.id}"><div class="grille2">
      <label class="champ">Nom<input type="text" data-cf="label" value="${esc(c.label || '')}" ${dis}></label>
      <label class="champ">Jour<select data-cf="jour" ${dis}>${[1, 2, 3, 4, 5, 6, 0].map(j => `<option value="${j}" ${Number(c.jour) === j ? 'selected' : ''}>${C.JOURS[j]}</option>`).join('')}</select></label>
      <label class="champ">Heure<input type="time" data-cf="heure" value="${esc(c.heure)}" ${dis}></label>
      <label class="champ">Terrains<input type="number" min="1" max="6" data-cf="terrains" value="${c.terrains}" ${dis}></label></div>
      <div class="ligne"><label class="ligne"><input type="checkbox" data-cf="actif" ${c.actif !== false ? 'checked' : ''} ${dis}> Actif</label><span class="espace"></span>${admin ? `<button class="btn petit danger" data-act="supprCreneau" data-id="${c.id}">Supprimer</button>` : ''}</div></div>`).join('')}
    <button class="btn" data-act="ajoutCreneau">+ Ajouter un créneau</button>
  </details>` : ''}
  <details class="carte"><summary>🚫 ${admin ? 'Fermetures' : 'Fermetures de la salle à venir'} (${fermVues.length})</summary>
    ${fermVues.length ? `<table class="simple">${[...fermVues].sort((a, b) => a.date.localeCompare(b.date)).map(f => `<tr><td>${C.fmtDateCourt(f.date)}${f.dateFin && f.dateFin !== f.date ? ` → ${C.fmtDateCourt(f.dateFin)}` : ''}</td><td>${esc(f.creneauId ? (cfg.creneaux.find(c => c.id === f.creneauId)?.label || f.creneauId) : 'Tous créneaux')}</td><td>${esc(f.motif || '')}</td><td>${admin ? `<button class="btn petit" data-act="rouvrir" data-id="${f.id}">✖</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted">Aucune fermeture.</p>'}
    ${admin ? `<div class="grille2"><label class="champ">Du<input type="date" id="fDu"></label><label class="champ">Au (facultatif)<input type="date" id="fAu"></label>
      <label class="champ">Créneau<select id="fCr"><option value="">Tous</option>${cfg.creneaux.map(c => `<option value="${c.id}">${esc(c.label || c.id)}</option>`).join('')}</select></label>
      <label class="champ">Motif<input type="text" id="fMotif" value="Salle indisponible"></label></div>
      <label class="check"><input type="checkbox" id="fSalle" checked><span><strong>Salle indisponible</strong> : annuler les matchs à domicile prévus sur cette période et les placer « À reporter »</span></label><button class="btn" data-act="ajoutFermeture">+ Ajouter la fermeture</button>` : ''}
  </details>
  ${admin ? `<details class="carte"><summary>🏐 Équipes</summary>
    <p class="muted">Le nom affiché remplace le nom fédéral dans l'appli et sur les visuels des réseaux sociaux (la synchronisation n'est pas touchée). Laisser vide pour le nom d'origine.</p>
    ${S.data.equipes.map(e => `<div class="carte"><div class="muted">${esc(e.nom)}${e.fed === 'FFVB' ? ' · FFVB' : ''}</div>
      <label class="champ">Nom affiché<input type="text" data-nom="${e.code}" value="${esc(S.config?.equipes?.[e.code]?.nom || '')}" ${dis} placeholder="${esc(e.courtOrig || e.court)}"></label>
      <label class="champ">Libellé<input type="text" data-lib="${e.code}" value="${esc(libelleEquipe(e.code))}" ${dis} placeholder="ex. 4x4 Mixte · Niveau 4 · Poule 1"></label></div>`).join('')}
  </details>` : ''}
  ${admin ? carteLogos() : ''}
  <details class="carte"><summary>📅 Saison</summary>
    <label class="champ">Saison affichée<select id="saison">${S.meta.saisons.map(s => `<option value="${s}" ${s === S.saison ? 'selected' : ''}>${C.saisonLabel(s)}${s === S.meta.saisonCourante ? ' (en cours)' : ''}</option>`).join('')}</select></label>
    <p class="muted">La nouvelle saison est récupérée automatiquement sur volley34.fr à partir d'août. Les saisons précédentes restent consultables.</p>
  </details>
  <h3>Administration</h3>
  <details class="carte"><summary>🔑 Accès administrateur ${admin ? '<span class="badge b-ok">actif</span>' : ''}</summary>
    <p class="muted">Les administrateurs modifient créneaux, fermetures et suivi des reports, puis « Publient » pour tout le monde. Il faut une clé GitHub (« fine-grained token ») limitée au dépôt <span class="code">${GH.owner}/${GH.repo}</span> avec les permissions <em>Contents : Read and write</em> et <em>Actions : Read and write</em> (cette dernière lance la mise à jour FFVB / FSGT : automatiquement à l'ouverture de l'appli si elle n'a pas tourné depuis 30 min, ou par le bouton ⟳ du bandeau).</p>
    <label class="champ">Clé GitHub<input type="password" id="token" value="${esc(S.token)}" autocomplete="off" placeholder="github_pat_…"></label>
    <div class="btns"><button class="btn" data-act="enregToken">Enregistrer et tester</button>${admin ? '<button class="btn petit danger" data-act="supprToken">Retirer</button>' : ''}</div>
  </details>
  <details class="carte"><summary>💾 Sauvegarde</summary>
    <p class="muted">Sauvegarde de ce téléphone : annuaire, profil, modifications non publiées, contrôle.</p>
    <div class="btns"><button class="btn" data-act="exportSauvegarde">Exporter</button><label class="btn">Importer<input type="file" accept="application/json,.json" id="fSauvegarde" hidden></label></div>
  </details>
  <details class="carte"><summary>ℹ️ À propos</summary>
    <div class="btns"><button class="btn petit" data-act="verifierVersion">🔄 Rechercher une mise à jour de l'appli</button></div>
    <p class="muted">Appli Gigean Volley v${VERSION}. Données : volley34.fr (vérifié le ${S.meta.derniereVerif ? C.fmtDateCourt(S.meta.derniereVerif) : '?'}, dernier changement le ${S.meta.derniereMaj ? C.fmtDateCourt(S.meta.derniereMaj) : '?'}). Adresses des salles : base gymnases volley34, contrôlée avec OpenStreetMap.</p>
    <p><a href="https://gigean-volley-legal.pages.dev/" target="_blank" rel="noopener">Confidentialité et assistance</a></p>
    <details><summary class="muted">Vérification des adresses</summary><table class="simple">${[...new Set(S.data.matchs.map(m => m.gym))].map(c => S.gymnases.get(c)).filter(Boolean).map(g => `<tr><td><strong>${esc(g.nomComplet)}</strong><br>${esc(C.gymAdresse(g))}<br><span class="muted">${esc(g.verification || 'non vérifiée')}</span></td></tr>`).join('')}</table></details>
  </details>`;
  return h;
}
function rendreControle(ctrl) {
  return `<p>${ctrl.identiques} match(s) identique(s) · ${ctrl.differences} écart(s) · ${ctrl.absentsApi.length} absent(s) de volley34 · ${ctrl.absentsPdf} absent(s) du PDF <span class="muted">(${esc(ctrl.fichier)}, ${C.fmtDateCourt(ctrl.date)})</span></p>
    ${ctrl.details.length ? `<table class="simple">${ctrl.details.map(d => `<tr><td>${esc(d.match)}<br>${d.ecarts.map(e => `<span class="muted">${e[0]} : ${esc(e[1])} → <strong>${esc(e[2])}</strong></span>`).join('<br>')}</td></tr>`).join('')}</table>` : ''}
    ${ctrl.absentsApi.length ? `<p class="muted">Absents de volley34 : ${ctrl.absentsApi.map(esc).join(' ; ')}</p>` : ''}`;
}

// ---------- Branchements après rendu ----------
function brancher(tab) {
  if (tab === 'exports') { const c = $('#icsContacts'); if (c) c.onchange = () => LS.set('icsContacts', c.checked); }
  if (tab !== 'reglages') return;
  $('#signature').onchange = e => { LS.set('signature', e.target.value.trim()); toast('Signature enregistrée'); };
  $('#saison').onchange = e => { LS.set('saison', Number(e.target.value)); charger(); };
  $('#fAnnuaire').onchange = e => importerAnnuaire(e.target.files[0]);
  // contrôle du calendrier : carte réservée aux administrateurs
  if ($('#fCalendrier')) $('#fCalendrier').onchange = e => importerCalendrier(e.target.files[0]);
  $('#fSauvegarde').onchange = e => importerSauvegarde(e.target.files[0]);
  document.querySelectorAll('[data-creneau] [data-cf]').forEach(inp => {
    inp.onchange = () => {
      const id = inp.closest('[data-creneau]').dataset.creneau;
      const k = inp.dataset.cf;
      const val = k === 'actif' ? inp.checked : k === 'terrains' ? Math.max(1, Number(inp.value) || 1) : k === 'jour' ? Number(inp.value) : inp.value;
      modifierConfig(c => { Object.assign(c.creneaux.find(x => x.id === id), { [k]: val }); }, 'Créneau modifié (à publier)');
    };
  });
  // libellés et noms affichés : enregistrés tout de suite (pas de « Publier », réservé au planning)
  document.querySelectorAll('[data-lib]').forEach(inp => {
    inp.onchange = () => enregistrerDirect(c => { c.equipes = c.equipes || {}; c.equipes[inp.dataset.lib] = { ...(c.equipes[inp.dataset.lib] || {}), libelle: inp.value.trim() }; }, 'Libellé enregistré ✔');
  });
  document.querySelectorAll('[data-nom]').forEach(inp => {
    inp.onchange = () => enregistrerDirect(c => {
      c.equipes = c.equipes || {};
      const e = { ...(c.equipes[inp.dataset.nom] || {}) };
      if (inp.value.trim()) e.nom = inp.value.trim(); else delete e.nom;
      c.equipes[inp.dataset.nom] = e;
    }, 'Nom affiché enregistré ✔ (visuels refaits dans 3 minutes environ)', true);
  });
  document.querySelectorAll('[data-logo]').forEach(inp => { inp.onchange = () => inp.files[0] && envoyerLogo(inp.dataset.logo, inp.files[0]); });
}

// ---------- Imports ----------
async function importerAnnuaire(f) {
  if (!f) return;
  toast('Lecture du PDF…');
  try {
    const equipes = C.extraireAnnuaire(await lireLignesPdf(f));
    const n = Object.keys(equipes).length;
    if (!n) throw new Error('aucune équipe reconnue — est-ce bien l\'annuaire des contacts ?');
    S.annuaire = { importe: C.todayParis(), fichier: f.name, equipes };
    LS.set('annuaire', S.annuaire);
    const adv = new Set(S.data.matchs.flatMap(m => [m.dom.nom, m.ext.nom]));
    const manquants = [...adv].filter(nm => !contactDe(nm));
    toast(`${n} équipes importées${manquants.length ? ` · ${manquants.length} équipe(s) sans contact` : ''}`);
    rendre();
  } catch (e) { toast('Import impossible : ' + e.message); }
}
async function importerCalendrier(f) {
  if (!f) return;
  toast('Lecture du PDF…');
  try {
    const lignes = C.extraireLignesCalendrier((await lireLignesPdf(f)).map(r => r.map(i => i.s).join(' ')));
    if (!lignes.length) throw new Error('aucun match reconnu');
    const asvg = lignes.filter(l => /^ASVG\//i.test(l.dom) || /^ASVG\//i.test(l.ext));
    const r = C.comparerCalendrier(asvg, S.data.matchs.filter(m => m.comp === 'CH'));
    const ctrl = {
      date: C.todayParis(), fichier: f.name, identiques: r.identiques.length, differences: r.differences.length,
      absentsApi: r.absentsApi.map(l => `${l.dom} – ${l.ext} (${C.fmtDateCourt(l.date)})`), absentsPdf: r.absentsPdf.length,
      details: r.differences.map(d => ({ match: `${d.pdf.dom} – ${d.pdf.ext}`, ecarts: d.ecarts })),
    };
    LS.set('controle', ctrl);
    toast(r.differences.length ? `${r.differences.length} écart(s) : reports probables` : `${r.identiques.length} matchs ASVG conformes ✔`);
    rendre();
  } catch (e) { toast('Import impossible : ' + e.message); }
}
async function importerSauvegarde(f) {
  if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    if (!['asvg-creneaux', 'asvg'].includes(o.app)) throw new Error('fichier non reconnu');
    for (const k of ['annuaire', 'signature', 'equipe', 'favoris', 'controle', 'brouillon', 'icsContacts']) if (k in o.donnees) LS.set(k, o.donnees[k]);
    toast('Sauvegarde restaurée'); setTimeout(() => location.reload(), 600);
  } catch (e) { toast('Import impossible : ' + e.message); }
}

// ---------- Actions ----------
const ACTIONS = {
  masquerAnnuaire: () => { LS.set('annuaireMasque', true); rendre(); },
  basculeEntrainements: () => { setTimeout(() => LS.set('entrainementsFerme', !document.querySelector('details.entrainements')?.open), 0); },
  partagerPret: () => { const f = S.aPartager; fermerModal(); if (f) navigator.share({ files: [f], title: f.name }).catch(() => {}); },
  ouvrirNav: d => {
    const t = setTimeout(() => { if (!document.hidden) location.href = d.secours; }, 1500);
    document.addEventListener('visibilitychange', () => clearTimeout(t), { once: true });
    location.href = d.appli;
  },
  verifierVersion: () => verifierVersion(true),
  choixTheme: d => {
    LS.set('theme', d.v);
    if (d.v === 'sombre') document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', d.v === 'sombre' ? '#1e1e1e' : '#ffffff');
    rendre();
  },
  choixVisuel: d => { LS.set('visuelChoix', { ...LS.get('visuelChoix', {}), [d.k]: d.v }); viderVisuelsLocaux(); rendre(); },
  partagerVisuel: d => partagerVisuels(d.i),
  vlType: d => { LS.set('vlType', d.v); viderVisuelsLocaux(); rendre(); },
  vlEquipe: d => { const s = LS.get('vlEquipes', []); LS.set('vlEquipes', !d.code ? [] : s.includes(d.code) ? s.filter(c => c !== d.code) : [...s, d.code]); viderVisuelsLocaux(); rendre(); },
  creerVisuelsLocaux,
  partagerLocal: d => partagerLocaux(d.i),
  telechargerLocal: d => partagerLocaux(d.i, true),
  telechargerVisuel: d => partagerVisuels(d.i, true),
  ongletVisuel: d => { LS.set('visuelOnglet', d.v); rendre(); },
  // « Dates » part de la période affichée, que l'on modifie ensuite dans les champs Du / Au
  waSemaine: d => { if (d.v === 'dates' && LS.get('waSemaine', 'cette') !== 'dates') { LS.set('waDu', d.du); LS.set('waAu', d.au); } LS.set('waSemaine', d.v); rendre(); },
  waFed: d => { LS.set('waFed', d.v); rendre(); },
  editerMessage: d => {
    const m = d.id ? (S.configPub.messages || []).find(x => x.id === d.id) : null;
    const fin = m?.fin || C.addDays(C.todayParis(), 7);
    ouvrirModal(`<h2>${m ? 'Modifier le message' : 'Nouveau message'}</h2>
      <div class="chips"><label class="chip"><input type="radio" name="msgMode" value="normal" ${m?.important ? '' : 'checked'}> 📣 Normal</label><label class="chip"><input type="radio" name="msgMode" value="important" ${m?.important ? 'checked' : ''}> ⚠️ Important</label></div>
      <label class="champ">Titre<input type="text" id="msgTitre" maxlength="80" value="${esc(m?.titre || '')}" placeholder="Ex. : Assemblée générale vendredi"></label>
      <label class="champ">Texte<textarea id="msgTexte" rows="6" placeholder="Détails (facultatif). Les liens sont cliquables.">${esc(m?.texte || '')}</textarea></label>
      <label class="champ">Affiché jusqu'au (inclus)<input type="date" id="msgFin" value="${fin}" min="${C.todayParis()}"></label>
      <p class="muted">${m ? 'Les personnes qui ont déjà lu ce message ne le reverront pas.' : "Enregistré tout de suite, visible par tous à leur prochaine ouverture de l'appli (une minute environ)."}</p>
      <div class="btns"><button class="btn principal" id="okMsg">${m ? 'Enregistrer' : 'Envoyer'}</button><button class="btn" id="apercuMsg">Aperçu</button><button class="btn" data-act="fermerModal">Annuler</button></div>`);
    const lire = () => ({ titre: C.cleanSpaces($('#msgTitre').value), texte: $('#msgTexte').value.trim(), important: document.querySelector('input[name=msgMode]:checked')?.value === 'important', fin: $('#msgFin').value });
    $('#apercuMsg').onclick = () => { const v = lire(); const a = document.createElement('div'); a.id = 'splash'; a.className = 'splash-msg'; a.innerHTML = `<div class="splash-defile"><div class="msg-page">${carteMessage({ ...v, titre: v.titre || 'Titre', fin: v.fin || C.todayParis() })}</div></div><div class="splash-btns"><button class="btn principal">Fermer l'aperçu</button></div>`; a.onclick = e => { if (e.target.closest('button')) a.remove(); }; document.body.appendChild(a); };
    $('#okMsg').onclick = async () => {
      const v = lire();
      if (!v.titre) { toast('Indiquez un titre'); return; }
      if (!v.fin || v.fin < C.todayParis()) { toast('Date de fin à venir requise'); return; }
      const id = m?.id || uid();
      const ok = await enregistrerDirect(c => {
        const auj = C.todayParis();
        // ménage : messages terminés depuis plus de 30 jours
        c.messages = (c.messages || []).filter(x => x.fin >= C.addDays(auj, -30));
        const x = c.messages.find(y => y.id === id);
        if (x) Object.assign(x, v); else c.messages.push({ id, ...v, cree: auj });
      }, m ? 'Message modifié ✔' : 'Message envoyé ✔ (visible par tous dans une minute environ)');
      if (ok) { LS.set('messagesVus', [...new Set([...LS.get('messagesVus', []), id])]); fermerModal(); }
    };
  },
  supprimerMessage: async d => {
    const m = (S.configPub.messages || []).find(x => x.id === d.id);
    if (!m || !(await demander(`Supprimer le message « ${m.titre} » ? Il ne sera plus affiché.`, 'Supprimer'))) return;
    enregistrerDirect(c => { c.messages = (c.messages || []).filter(x => x.id !== d.id); if (!c.messages.length) delete c.messages; }, 'Message supprimé');
  },
  voirMessage: d => { const m = messagesActifs().find(x => x.id === d.id); if (m) ouvrirModal(`${carteMessage(m)}<div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`); },
  demenageVu: () => { LS.set('demenage', 2); history.replaceState(null, '', location.pathname + location.hash); rendre(); },
  installIosPlusTard: () => { LS.set('installIosPlusTard', C.addDays(C.todayParis(), 7)); rendre(); },
  waAmicaux: () => { LS.set('waAmicaux', !LS.get('waAmicaux', false)); rendre(); },
  waGigean: () => { LS.set('waGigean', !LS.get('waGigean', false)); rendre(); },
  amicauxVisuels: () => {
    const oui = !S.config.visuels?.amicaux;
    enregistrerDirect(c => { c.visuels = { ...(c.visuels || {}) }; if (oui) c.visuels.amicaux = true; else delete c.visuels.amicaux; },
      `Amicaux ${oui ? 'ajoutés aux' : 'retirés des'} annonces ✔ (images refaites dans 3 minutes environ)`, true);
  },
  selEquipeVisuel: d => {
    const sel = [...(S.selVisuels || equipesVisuelsPub())];
    S.selVisuels = !d.code ? [] : sel.includes(d.code) ? sel.filter(c => c !== d.code) : [...sel, d.code];
    rendre();
  },
  genererVisuels: async () => {
    const sel = S.selVisuels || [];
    const ok = await enregistrerDirect(c => { c.visuels = { ...(c.visuels || {}) }; if (sel.length) c.visuels.equipes = sel; else delete c.visuels.equipes; },
      `Visuels ${sel.length ? `de ${sel.length} équipe${sel.length > 1 ? 's' : ''}` : 'du club'} en cours de fabrication ✔ (3 minutes environ)`, true);
    if (ok) { S.selVisuels = null; rendre(); }
  },
  themeVisuel: d => enregistrerDirect(c => { c.visuels = { ...(c.visuels || {}), theme: d.v }; if (d.v === 'auto') delete c.visuels.theme; }, `Thème des visuels : ${THEMES_VISUELS[d.v]} ✔ (images refaites dans 3 minutes environ)`, true),
  publier, annulerBrouillon, fermerModal,
  voirCalendrier: () => { hashApres = 'calendrier'; fermerModal(); },
  filtreFed: d => { S.filtre.fed = d.v; S.filtre.equipe = ''; memoFiltre(); rendre(); },
  filtreEquipe: d => { S.filtre.equipe = d.code; if (d.code && d.code !== FAV) S.filtre.fed = fedDe(d.code); else if (d.code === FAV) S.filtre.fed = ''; memoFiltre(); if ($('#modal').hidden) rendre(); else { rendre(); rendreReport(); } },
  favori: d => {
    const f = favoris(), ok = !f.includes(d.code);
    LS.set('favoris', ok ? [...f, d.code] : f.filter(c => c !== d.code));
    toast(ok ? `★ ${S.equipesByCode.get(d.code)?.court || ''} ajoutée aux favorites` : 'Retirée des favorites');
    rendre();
  },
  menuEq: () => { S.menuEq = !S.menuEq; rendre(); },
  choixEq: d => { S.menuEq = false; if (!d.v || d.v.startsWith('fed:')) ACTIONS.filtreFed({ v: d.v.slice(4) }); else ACTIONS.filtreEquipe({ code: d.v }); },
  filtrePeriode: d => { S.filtre.periode = d.v; rendre(); },
  filtrePlanning: d => { S.filtre.planning = d.v; rendre(); },
  contact: d => modalContact(d.nom),
  adverse: d => modalAdverse(d.nom, d.code),
  copierTel: d => copier(d.tel, `Numéro copié : ${d.tel}`),
  copier: d => copier(d.txt),
  googleAgenda: d => modalGoogleAgenda(d.url, d.titre),
  // Planning (admin) : match touché → reporter, confirmer à sa date, ou annuler (à reporter)
  gererMatch: d => {
    const m = S.matchsByCode.get(d.code);
    if (!m) return toast('Match introuvable');
    const v = C.vue(m, S.codesAsvg);
    const r = (S.config.reports || []).find(x => x.code === m.code && ['attente', 'valide', 'propose', 'accepte'].includes(x.statut) && !C.reportOfficialise(x, S.matchsByCode));
    const an = annules().get(m.code);
    const fsgt = m.fed !== 'FFVB';
    const etat = an ? `❌ Annulé (${esc(an.motif || 'salle indisponible')}) · ${esc((STATUTS[an.statut] || [an.statut])[0].toLowerCase())}`
      : r ? `🔁 Report en cours : ${esc((STATUTS[r.statut] || [r.statut])[0].toLowerCase())}${r.dateRetenue ? ' au ' + C.fmtDateCourt(r.dateRetenue) : ''}` : '✅ Prévu à cette date';
    ouvrirModal(`<h2>${esc(libelleMatch(m))}</h2>
      <p>${C.fmtDateLong(m.date)}${m.heure ? ' · ' + C.fmtHeure(m.heure) : ''}${m.fed === 'FFVB' ? ' · FFVB' : ''}</p>
      <div class="alerte ${an ? 'err' : r ? 'warn' : 'info'}">${etat}</div>
      <div class="fiche-btns">
        ${fsgt ? `<button class="btn principal" data-act="reporter" data-code="${m.code}" data-equipe="${v.nous.code}">🔁 ${r ? 'Reporter / changer la date' : 'Reporter'}</button>` : ''}
        ${r ? `<button class="btn" data-act="confirmerMatch" data-id="${r.id}">✅ Confirmer le ${C.fmtDateCourt(m.date)}</button>` : `<button class="btn" data-act="annulerMatch" data-code="${m.code}">❌ Annuler (à reporter)</button>`}
        <button class="btn noir" data-act="ficheMatch" data-code="${m.code}">Fiche du match</button>
      </div>
      <p class="muted">${r ? `« Confirmer » abandonne le report : le match est maintenu le ${C.fmtDateCourt(m.date)}${an?.fermetureId && (S.config.fermetures || []).some(x => x.id === an.fermetureId) ? ' malgré la fermeture de la salle' : ''}.` : '« Annuler » place le match dans l\'onglet Reports, en attente de nouvelles dates.'}${fsgt ? '' : ' Reports FFVB : à voir avec le comité ou la ligue.'}</p>
      <div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`);
  },
  confirmerMatch: async d => {
    const r = (S.config.reports || []).find(x => x.id === d.id);
    const m = r && S.matchsByCode.get(r.code);
    if (!m) return;
    if (!(await demander(`Maintenir ${libelleMatch(m)} le ${C.fmtDateCourt(m.date)} et abandonner le report ?`, 'Confirmer'))) return;
    // report pas encore publié : simplement retiré ; sinon marqué abandonné (historique)
    const publie = (S.configPub.reports || []).some(y => y.id === d.id);
    if (modifierConfig(c => { if (!publie) { c.reports = (c.reports || []).filter(y => y.id !== d.id); return; } const x = (c.reports || []).find(y => y.id === d.id); if (x) x.statut = 'annule'; }, `Match confirmé le ${C.fmtDateCourt(m.date)} (à publier)`)) fermerModal();
  },
  annulerMatch: d => {
    const m = S.matchsByCode.get(d.code);
    if (!m) return;
    ouvrirModal(`<h2>Annuler le match</h2><p>${esc(libelleMatch(m))}<br>${C.fmtDateLong(m.date)}</p>
      <label class="champ">Motif<input type="text" id="motifAn" value="Salle indisponible"></label>
      <p class="muted">Le match passe « À reporter » dans l'onglet Reports, en attente de nouvelles dates.</p>
      <div class="btns"><button class="btn principal" id="okAn">Annuler le match</button><button class="btn" data-act="fermerModal">Retour</button></div>`);
    $('#okAn').onclick = () => {
      const motif = $('#motifAn').value.trim() || 'Salle indisponible';
      const v = C.vue(m, S.codesAsvg);
      fermerModal();
      modifierConfig(c => {
        c.reports = c.reports || [];
        c.reports.push({ id: uid(), code: m.code, equipe: v.nous.code, statut: 'attente', mode: 'dom', salleIndispo: true, motif, cree: C.todayParis(), dateInitiale: m.date });
      }, 'Match annulé, à reporter (à publier)');
    };
  },
  reporter: d => ouvrirReport(d.code, d.equipe),
  ficheMatch: d => ficheMatch(d.code, d.equipe),
  revenirVolley34: d => { if (modifierConfig(c => { const r = (c.reports || []).find(x => x.id === d.id); if (r) r.statut = 'annule'; }, 'Report abandonné : la date volley34 fait foi (à publier)')) fermerModal(); },
  choisirMatch: d => { ouvrirReport(d.code, d.equipe); },
  modeReport: d => { W.mode = d.v; W.modifie = false; rendreReport(); },
  lieuReport: d => {
    const vDom = C.vue(S.matchsByCode.get(W.code), S.codesAsvg, W.equipe).dom;
    W.mode = d.v === 'nous' ? (vDom ? 'dom' : 'inversion') : (vDom ? 'exterieur' : 'demande');
    // les créneaux d'entraînement cochés n'ont plus de sens chez l'adversaire (les dates suggérées restent)
    if (d.v === 'eux') W.choix = new Set([...W.choix].filter(k => dateDeCle(k).hors));
    W.salle = ''; W.modifie = false; rendreReport();
  },
  choixSalle: d => { W.salle = d.v; W.modifie = false; rendreReport(); },
  choixCreneau: (d, el) => { if (el.checked) W.choix.add(d.k); else W.choix.delete(d.k); W.modifie = false; const y = $('.modal-boite').scrollTop; rendreReport(); $('.modal-boite').scrollTop = y; },
  tousCreneaux: () => { W.tous = true; rendreReport(); },
  copierMsg: () => copier(W.texte),
  partagerMsg: () => navigator.share({ text: W.texte }).catch(() => {}),
  enregistrerReport: () => { if (enregistrerDansSuivi('propose')) fermerModal(); },
  refuserDemande: () => {
    const m = S.matchsByCode.get(W.code);
    const dem = W.demande, dates = datesChoisies(), mode = W.mode, code = W.code, equipe = W.equipe;
    ouvrirModal(`<h2>Refuser la demande</h2><p class="muted">${esc(libelleMatch(m, equipe))} — demande de ${esc(dem?.s || '?')}</p>
      <label class="champ">Motif (transmis au capitaine)<textarea id="motifRefus" rows="3" placeholder="ex. créneaux réservés aux entraînements jeunes ce mois-ci"></textarea></label>
      <div class="btns"><button class="btn danger" id="okRefus">Refuser</button><button class="btn" data-act="fermerModal">Annuler</button></div>`);
    $('#okRefus').onclick = () => {
      const motif = $('#motifRefus').value.trim();
      const ok = modifierConfig(c => {
        c.reports = c.reports || [];
        c.reports.push({ id: uid(), code, equipe, statut: 'rejete', mode, cree: dem?.t || C.todayParis(), dateInitiale: m.date, datesProposees: dates, demandePar: dem?.s || '', rejeteLe: C.todayParis(), motifRefus: motif });
      }, 'Demande refusée (à publier)');
      if (!ok) return;
      // message de réponse au capitaine (numéro choisi dans l'appli de messagerie)
      const sig = LS.get('signature', '') || 'un administrateur ASVG';
      const txt = `Bonjour${dem?.s ? ' ' + dem.s.split(/[ (]/)[0] : ''},\n\nTa demande de report pour ${libelleMatch(m, equipe)} (prévu le ${C.fmtDateLong(m.date)}) n'est pas validée${motif ? ` : ${motif}` : '.'}\n\n${sig}`;
      ouvrirModal(`<h2>Demande refusée</h2><p class="muted">Enregistré dans le suivi : pensez à <strong>publier</strong>. Prévenez le capitaine :</p>
        <textarea readonly rows="6">${esc(txt)}</textarea>
        <div class="btns"><a class="btn principal" href="https://wa.me/?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">WhatsApp</a>
        <a class="btn" href="sms:?&body=${encodeURIComponent(txt)}">SMS</a>
        <a class="btn" href="mailto:?subject=${encodeURIComponent('Demande de report non validée')}&body=${encodeURIComponent(txt)}">E-mail</a>
        <button class="btn" data-act="copier" data-txt="${esc(txt)}">Copier</button></div>
        <div class="btns"><button class="btn" data-act="fermerModal">Fermer</button></div>`);
    };
  },
  validerDemande: () => {
    if (W.mode !== 'demande' && !W.choix.size) return toast('Cochez au moins un créneau');
    if (enregistrerDansSuivi('valide', { demandePar: W.demande?.s || '', valideLe: C.todayParis() })) fermerModal();
  },
  ajoutHors: () => {
    const d = $('#horsDate').value, h = $('#horsHeure').value;
    if (!d || !h) return toast('Indiquez la date et l\'heure');
    if (d <= C.todayParis()) return toast('Choisissez une date à venir');
    W.choix.add(`${d}|@${h}`); W.modifie = false; rendreReport();
  },
  collerDemande: () => {
    const code = codeDemande($('#txtDemande').value);
    if (!code) return toast('Aucun lien de demande dans ce texte');
    ouvrirDemande(code);
  },
  autresDates: () => { W.verrou = false; W.modifie = false; rendreReport(); },
  copierDemande: () => copier(texteDemande(S.matchsByCode.get(W.code))),
  partagerDemande: () => navigator.share({ text: texteDemande(S.matchsByCode.get(W.code)) }).catch(() => {}),
  accepterReport: d => modalAccepter(d.id),
  validerAccept: d => {
    const v = document.querySelector('input[name=retenu]:checked')?.value;
    let date = '', creneauId = '';
    if (v === 'autre') date = $('#autreDate').value; else if (v) [date, creneauId] = v.split('|');
    if (!date) return toast('Choisissez une date');
    const hors = (creneauId || '').startsWith('@');
    if (hors) creneauId = '';
    const reserve = $('#reserve').checked && !hors;
    if (reserve && !creneauId) {
      const cr = (S.config.creneaux || []).find(c => c.actif !== false && Number(c.jour) === C.weekday(date));
      if (!cr) return toast('Aucun créneau à domicile ce jour-là : décochez « réserver un terrain »');
      creneauId = cr.id;
    }
    const note = $('#noteReport').value.trim();
    if (modifierConfig(c => { Object.assign(c.reports.find(r => r.id === d.id), { statut: 'accepte', dateRetenue: date, creneauId, reserveTerrain: reserve, notes: note }); }, 'Report accepté (à publier)')) fermerModal();
  },
  statutReport: d => modifierConfig(c => { c.reports.find(r => r.id === d.id).statut = d.v; }, 'Statut modifié (à publier)'),
  supprimerReport: async d => { if (await demander('Supprimer ce report du suivi ?', 'Supprimer')) modifierConfig(c => { c.reports = c.reports.filter(r => r.id !== d.id); }); },
  // Créneau libre (admin) : match amical, report d'un match officiel sur ce créneau, ou horaire du créneau ce jour-là.
  // Avec data-id : modification d'un amical existant.
  ajouterAmical: d => {
    const a = d.id ? (S.config.amicaux || []).find(x => x.id === d.id) : null;
    if (d.id && !a) return toast('Match amical introuvable');
    const date = a?.date || d.date;
    const crId = a ? a.creneauId : d.creneau;
    const cr = (S.config.creneaux || []).find(c => c.id === crId);
    const hCreneau = C.horaireDu(S.config, date, crId) || cr?.heure || '20:30';
    const auj = C.todayParis();
    const suivie = favoris().find(c => S.equipesByCode.has(c)) || '';
    const eqSel = a?.equipe || (S.equipesByCode.has(suivie) ? suivie : S.data.equipes[0]?.code);
    // adversaires FSGT déjà rencontrés + adversaires d'amicaux précédents (simple suggestion)
    const noms = new Set();
    for (const m of S.matchsBase) if ((m.fed || 'FSGT') === 'FSGT') for (const t of [m.dom, m.ext]) if (!S.codesAsvg.has(t.code)) noms.add(t.nom);
    for (const x of S.config.amicaux || []) noms.add(x.adversaire);
    // report : matchs officiels FSGT (championnat, coupe) à venir ou en attente de report
    const ouverts = new Map((S.config.reports || []).filter(r => ['attente', 'valide', 'propose', 'accepte'].includes(r.statut) && !C.reportOfficialise(r, S.matchsByCode)).map(r => [r.code, r]));
    const cands = a ? [] : S.data.matchs.filter(m => !m.amical && m.fed !== 'FFVB' && ['CH', 'CO'].includes(m.comp) && m.date !== date && (m.date >= auj || ouverts.has(m.code)));
    const parEq = new Map();
    // matchs rangés par équipe FSGT (un derby figure chez les deux équipes)
    for (const e of S.data.equipes) if ((e.fed || 'FSGT') === 'FSGT') {
      const ms = cands.filter(m => m.dom.code === e.code || m.ext.code === e.code);
      if (ms.length) parEq.set(e.code, ms);
    }
    const optMatch = (m, eq) => {
      const v = C.vue(m, S.codesAsvg, eq); const r = ouverts.get(m.code);
      return `<option value="${m.code}">${r?.statut === 'attente' ? '❗ ' : ''}${C.fmtDateCourt(m.date)} · ${v.derby ? 'derby ' : v.dom ? 'dom. ' : 'ext. '}vs ${esc(v.derby ? nomEq(v.eux) : v.eux.nom)}${m.comp === 'CO' ? ' (coupe)' : ''}${r ? ' — ' + esc((STATUTS[r.statut] || [r.statut])[0].toLowerCase()) : ''}</option>`;
    };
    const eqRep = parEq.has(suivie) ? suivie : [...parEq.keys()][0];
    const optionsMatchs = eq => (parEq.get(eq) || []).map(m => optMatch(m, eq)).join('');
    const selMatchs = `<label class="champ">Équipe<select id="repEq">${[...parEq].map(([code, ms]) => `<option value="${code}" ${code === eqRep ? 'selected' : ''}>${esc(S.equipesByCode.get(code)?.court || code)} (${ms.length})</option>`).join('')}</select></label>
        <label class="champ">Match à reporter ici<select id="repMatch">${optionsMatchs(eqRep)}</select></label>`;
    const onglet = (k, lib) => `<button class="${k === 'amical' ? 'actif' : ''}" data-mode="${k}">${lib}</button>`;
    ouvrirModal(`<h2>${a ? 'Modifier le match amical' : 'Créneau libre'}</h2>
      <p>${a ? '' : `${C.fmtDateLong(date)}${cr ? ` · ${esc(cr.label || '')} · ${C.fmtHeure(hCreneau)}` : ''} · à domicile`}</p>
      ${a ? '' : `<div class="bascule" id="modesCr">${onglet('amical', '🤝 Amical')}${onglet('report', '🔁 Report')}${onglet('horaire', '🕗 Horaire')}</div>`}
      <div data-panneau="amical">
        ${a ? `<label class="champ">Date<input type="date" id="amiDate" value="${date}"></label>` : ''}
        <label class="champ">Équipe ASVG<select id="amiEq">${S.data.equipes.map(e => `<option value="${e.code}" ${e.code === eqSel ? 'selected' : ''}>${esc(e.court)}${e.fed === 'FFVB' ? ' (FFVB)' : ''}</option>`).join('')}</select></label>
        <label class="champ">Adversaire<input type="text" id="amiAdv" list="amiNoms" autocomplete="off" placeholder="Nom de l'équipe adverse" value="${esc(a?.adversaire || '')}"></label>
        <datalist id="amiNoms">${[...noms].sort((x, y) => x.localeCompare(y, 'fr')).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <label class="champ">Heure<input type="time" id="amiHeure" value="${a?.heure || hCreneau}"></label>
        <div class="chips"><label class="chip"><input type="radio" name="amiOcc" value="1" ${(a?.occupation || 1) !== 'salle' ? 'checked' : ''}> 1 terrain</label><label class="chip"><input type="radio" name="amiOcc" value="salle" ${a?.occupation === 'salle' ? 'checked' : ''}> Salle entière</label></div>
      </div>
      <div data-panneau="report" hidden>
        ${parEq.size ? `${selMatchs}
        <p class="muted">Le match se jouera <strong>à domicile</strong>, le ${C.fmtDateCourt(date)} à <strong>${C.fmtHeure(hCreneau)}</strong> (heure du créneau ; changez-la dans « Horaire »). Le report est enregistré comme accepté et réserve un terrain ; pensez à prévenir l'adversaire et la commission FSGT. ❗ = match annulé en attente de date.</p>` : '<div class="vide">Aucun match FSGT à reporter.</div>'}
      </div>
      <div data-panneau="horaire" hidden>
        <label class="champ">Horaire du créneau le ${C.fmtDateCourt(date)}<input type="time" id="crHeure" value="${hCreneau}"></label>
        <p class="muted">Ce jour-là seulement (horaire habituel : ${C.fmtHeure(cr?.heure || '')}). Pour changer l'horaire de toutes les semaines : Réglages › Club › Créneaux d'entraînement.</p>
      </div>
      <div class="btns"><button class="btn principal" id="okAmi">${a ? 'Enregistrer' : 'Ajouter'}</button><button class="btn" data-act="fermerModal">Annuler</button></div>`);
    let mode = 'amical';
    const libOk = { amical: a ? 'Enregistrer' : 'Ajouter le match amical', report: 'Reporter ce match ici', horaire: "Changer l'horaire" };
    $('#okAmi').textContent = libOk.amical;
    $('#repEq')?.addEventListener('change', e => { $('#repMatch').innerHTML = optionsMatchs(e.target.value); });
    $('#modesCr')?.addEventListener('click', e => {
      const b = e.target.closest('[data-mode]'); if (!b) return;
      mode = b.dataset.mode;
      document.querySelectorAll('#modesCr button').forEach(x => x.classList.toggle('actif', x === b));
      document.querySelectorAll('[data-panneau]').forEach(p => { p.hidden = p.dataset.panneau !== mode; });
      $('#okAmi').textContent = libOk[mode];
      $('#okAmi').disabled = mode === 'report' && !cands.length;
    });
    if (d.mode === 'horaire') { $('#modesCr [data-mode=horaire]').click(); $('#modesCr').style.display = 'none'; $('#modalCorps h2').textContent = 'Horaire du créneau'; }
    $('#okAmi').onclick = () => {
      if (mode === 'horaire') {
        const h = $('#crHeure').value;
        if (!h) return toast('Indiquez un horaire');
        fermerModal();
        return modifierConfig(c => {
          c.horaires = (c.horaires || []).filter(x => !(x.date === date && x.creneauId === crId) && x.date >= auj);
          if (h !== cr?.heure) c.horaires.push({ id: uid(), date, creneauId: crId, heure: h });
          if (!c.horaires.length) delete c.horaires;
        }, `Créneau du ${C.fmtDateCourt(date)} à ${C.fmtHeure(h)} (à publier)`);
      }
      if (mode === 'report') {
        const m = S.matchsByCode.get($('#repMatch').value);
        if (!m) return toast('Choisissez un match');
        const v = C.vue(m, S.codesAsvg, $('#repEq').value);
        const r0 = ouverts.get(m.code);
        const val = { statut: 'accepte', dateRetenue: date, creneauId: crId, reserveTerrain: true, mode: v.dom || v.derby ? 'dom' : 'inversion', salle: S.config.gymnaseDomicile || 'GIGEAN' };
        fermerModal();
        return modifierConfig(c => {
          c.reports = c.reports || [];
          const r = r0 && c.reports.find(x => x.id === r0.id);
          if (r) Object.assign(r, val);
          else c.reports.push({ id: uid(), code: m.code, equipe: v.nous.code, cree: auj, dateInitiale: m.date, notes: 'Saisi depuis le planning de la salle', ...val });
        }, `Report : ${libelleMatch(m)} le ${C.fmtDateCourt(date)} (à publier)`);
      }
      const adversaire = C.cleanSpaces($('#amiAdv').value);
      if (!adversaire) { toast('Indiquez l\'adversaire'); $('#amiAdv').focus(); return; }
      const occ = document.querySelector('input[name=amiOcc]:checked')?.value === 'salle' ? 'salle' : 1;
      const val = { date: a ? $('#amiDate').value || date : date, heure: $('#amiHeure').value, creneauId: crId || '', equipe: $('#amiEq').value, adversaire, occupation: occ };
      if (a && val.date !== a.date) {
        // nouvelle date : créneau du jour le plus proche de l'heure, sinon aucun
        const duJour = (S.config.creneaux || []).filter(c => c.actif !== false && Number(c.jour) === C.weekday(val.date));
        val.creneauId = duJour.find(c => c.heure === val.heure)?.id || duJour[0]?.id || '';
      }
      fermerModal();
      modifierConfig(c => {
        c.amicaux = c.amicaux || [];
        if (a) Object.assign(c.amicaux.find(x => x.id === a.id), val);
        else c.amicaux.push({ id: uid(), ...val, cree: C.todayParis() });
      }, a ? 'Match amical modifié (à publier)' : 'Match amical ajouté (à publier)');
    };
  },
  supprimerAmical: async d => {
    const a = (S.config.amicaux || []).find(x => x.id === d.id);
    if (!a) return;
    if (!(await demander(`Supprimer le match amical contre ${a.adversaire} (${C.fmtDateCourt(a.date)}) ?`, 'Supprimer'))) return;
    fermerModal();
    modifierConfig(c => { c.amicaux = (c.amicaux || []).filter(x => x.id !== d.id); if (!c.amicaux.length) delete c.amicaux; }, 'Match amical supprimé (à publier)');
  },
  fermer: d => {
    const touches = C.matchsTouches(S.config, S.data.matchs, { date: d.date, creneauId: d.creneau });
    const n0 = touches.length;
    ouvrirModal(`<h2>Fermer le créneau</h2><p>${C.fmtDateLong(d.date)}</p>
      <label class="check carte"><input type="checkbox" id="salleF" ${n0 ? 'checked' : ''}><span><strong>Salle indisponible</strong><br><span class="muted">${n0
        ? `Annule ${n0 > 1 ? `les ${n0} matchs prévus` : 'le match prévu'} et ${n0 > 1 ? 'les place' : 'le place'} « À reporter » dans l'onglet Reports :<br>${touches.map(m => '• ' + esc(libelleMatch(m))).join('<br>')}`
        : 'Aucun match à domicile ce soir-là.'}</span></span></label>
      <label class="champ">Motif<input type="text" id="motifF" value="Salle indisponible"></label>
      <div class="btns"><button class="btn principal" id="okF">Fermer ce créneau</button><button class="btn" data-act="fermerModal">Annuler</button></div>`);
    $('#okF').onclick = () => {
      const motif = $('#motifF').value.trim(); const salle = $('#salleF').checked;
      fermerModal();
      let n = 0;
      modifierConfig(c => { n = ajouterFermeture(c, { id: uid(), date: d.date, creneauId: d.creneau, motif }, salle); });
      toast(n ? `Créneau fermé · ${n} match${n > 1 ? 's' : ''} à reporter (à publier)` : 'Créneau fermé (à publier)');
    };
  },
  rouvrir: async d => {
    const lies = (S.config.reports || []).filter(r => r.fermetureId === d.id && r.statut === 'attente');
    if (lies.length && !(await demander(`Rouvrir le créneau ? ${lies.length > 1 ? `Les ${lies.length} matchs « À reporter » seront rétablis` : 'Le match « À reporter » sera rétabli'} à leur date initiale.`, 'Rouvrir'))) return;
    modifierConfig(c => {
      c.fermetures = (c.fermetures || []).filter(f => f.id !== d.id);
      c.reports = (c.reports || []).filter(r => !(r.fermetureId === d.id && r.statut === 'attente'));
    }, 'Fermeture retirée (à publier)');
  },
  ajoutFermeture: () => {
    const du = $('#fDu').value, au = $('#fAu').value;
    if (!du) return toast('Indiquez une date');
    if (au && au < du) return toast('La date de fin précède le début');
    const salle = $('#fSalle').checked;
    let n = 0;
    modifierConfig(c => { n = ajouterFermeture(c, { id: uid(), date: du, dateFin: au || undefined, creneauId: $('#fCr').value || undefined, motif: $('#fMotif').value.trim() }, salle); });
    toast(n ? `Fermeture ajoutée · ${n} match${n > 1 ? 's' : ''} à reporter (à publier)` : 'Fermeture ajoutée (à publier)');
  },
  ajoutCreneau: () => modifierConfig(c => { c.creneaux.push({ id: uid(), jour: 3, heure: '20:30', terrains: 1, actif: true, label: 'Nouveau créneau' }); }),
  supprCreneau: async d => { if (await demander('Supprimer ce créneau ?', 'Supprimer')) modifierConfig(c => { c.creneaux = c.creneaux.filter(x => x.id !== d.id); }); },
  supprAnnuaire: async () => { if (await demander('Effacer l\'annuaire de ce téléphone ?', 'Effacer')) { LS.del('annuaire'); S.annuaire = null; rendre(); } },
  enregToken: async () => {
    const t = $('#token').value.replace(/\s+/g, '');
    if (!t) return toast('Saisissez la clé');
    S.token = t;
    try {
      const r = await gh('');
      if (!r.permissions?.push) throw new Error('cette clé ne permet pas d\'écrire dans le dépôt');
      LS.set('token', t); toast('Accès administrateur activé ✔'); rendre();
    } catch (e) { S.token = LS.get('token', ''); toast('Clé refusée : ' + e.message); }
  },
  supprToken: () => { LS.del('token'); S.token = ''; toast('Accès administrateur retiré'); rendre(); },
  exportSauvegarde: () => {
    const donnees = {};
    for (const k of ['annuaire', 'signature', 'equipe', 'favoris', 'controle', 'brouillon', 'icsContacts']) { const v = LS.get(k, undefined); if (v !== undefined) donnees[k] = v; }
    partagerFichier(new Blob([JSON.stringify({ app: 'asvg-creneaux', version: VERSION, date: C.todayParis(), donnees }, null, 1)], { type: 'application/json' }), `asvg-sauvegarde-${C.todayParis()}.json`);
  },
  icsLocal: d => icsLocal(d.code),
  pdfEquipe: async d => {
    toast('Création du PDF…');
    try {
      const e = S.equipesByCode.get(d.code);
      const blob = await pdfEquipe({ equipe: e, libelle: libelleEquipe(e.code), matchs: matchsFiltres(e.code), gymnases: S.gymnases, codesAsvg: S.codesAsvg, saison: S.saison, webcal: fedDe(e.code) === 'FSGT' ? volley34Ics(e.code) : httpsIcs(e.code), domicileTexte: domicileTexte(), annules: annules() });
      partagerFichier(blob, `ASVG-${C.norm(e.court)}-${C.saisonLabel(S.saison)}.pdf`);
    } catch (err) { toast('Erreur PDF : ' + err.message); }
  },
  pdfClub: async () => {
    toast('Création du PDF…');
    try {
      const { slots } = creneaux();
      for (const s of slots) for (const r of s.reservations) { const m = S.matchsByCode.get(r.code); r.libelle = m ? libelleMatch(m) : r.code; }
      const blob = await pdfClub({ matchs: S.data.matchs, gymnases: S.gymnases, codesAsvg: S.codesAsvg, saison: S.saison, webcal: httpsIcs('ASVG'), domicileTexte: domicileTexte(), slots, equipesCourt: S.data.equipes.map(e => e.court), annules: annules() });
      partagerFichier(blob, `ASVG-club-${C.saisonLabel(S.saison)}.pdf`);
    } catch (err) { toast('Erreur PDF : ' + err.message); }
  },
};

// ---------- Mise à jour de l'appli (sans désinstaller) ----------
// La version en ligne se lit dans sw.js ; si elle diffère, un bandeau propose de mettre à jour.
// ---------- Changement d'adresse (dépôt GitHub renommé) ----------
// L'ancienne adresse ne répond plus (404) : l'API GitHub suit le renommage et donne le nouveau nom du dépôt.
async function verifierDemenagement() {
  if (C.NATIF) return;
  try {
    const r = await fetch(`https://api.github.com/repos/${GH.owner}/${GH.repo}`, { cache: 'no-store' });
    if (!r.ok) return;
    const nom = (await r.json()).name;
    if (!nom || nom === GH.repo) return;
    const url = `${new URL(C.SITE_URL).origin}/${nom}/?demenage=1${location.hash}`;
    ouvrirModal(`<h2>📦 L'appli a changé d'adresse</h2>
      <p>Elle se trouve maintenant ici : <span class="code">${esc(url.split('?')[0])}</span></p>
      <p>Vos réglages (équipe, annuaire, clé administrateur) sont conservés.</p>
      <p class="muted">Si l'appli est installée sur l'écran d'accueil : ouvrez la nouvelle adresse, réinstallez-la, puis supprimez l'ancienne icône.</p>
      <div class="btns"><a class="btn principal" href="${esc(url)}">Ouvrir la nouvelle adresse</a></div>`);
  } catch { /* hors ligne : rien à faire */ }
}
// Arrivée depuis l'ancienne adresse : rappel pour réinstaller l'appli et refaire les abonnements agenda
function bandeauDemenagement() {
  if (new URLSearchParams(location.search).get('demenage') === '1') LS.set('demenage', 1);
  if (LS.get('demenage', 0) !== 1) return '';
  return `<div class="alerte info"><strong>📦 Nouvelle adresse de l'appli</strong>
    <p>Si elle était installée : ajoutez-la de nouveau à l'écran d'accueil depuis cette page, puis supprimez l'ancienne icône. Les abonnements agenda (webcal) sont à refaire depuis Ressources.</p>
    <div class="btns"><button class="btn petit" data-act="demenageVu">J'ai compris</button></div></div>`;
}
async function versionEnLigne() {
  const r = await fetch('sw.js?t=' + Date.now(), { cache: 'no-store' });
  return (await r.text()).match(/asvg-v([0-9.]+)/)?.[1] || null;
}
async function mettreAJourAppli() {
  toast(`Mise à jour de l'appli…`);
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    for (const k of await caches.keys()) await caches.delete(k);
  } catch { /* rien */ }
  location.reload();
}
async function verifierVersion(manuel = false) {
  if (C.NATIF) { if (manuel) toast(`Gigean Volley v${VERSION} : les mises à jour arrivent par l'App Store / Google Play`); return; }
  try {
    const v = await versionEnLigne();
    if (!v || v === VERSION) { if (manuel) toast(`Appli à jour (v${VERSION})`); return; }
    if (manuel) return mettreAJourAppli();
    if ($('#bandeauMaj')) return;
    const b = document.createElement('div');
    b.id = 'bandeauMaj';
    b.innerHTML = `<span>✨ Nouvelle version ${esc(v)} disponible</span><button class="btn petit principal">Mettre à jour</button>`;
    b.querySelector('button').onclick = mettreAJourAppli;
    document.body.appendChild(b);
  } catch { if (manuel) toast('Vérification impossible (connexion internet ?)'); }
}
// Retour au premier plan : une appli restée ouverte en arrière-plan (souvent des heures sur téléphone) recharge ses données
// si elles datent de plus de 5 min — sauf fenêtre ou saisie en cours, pour ne rien effacer
function rechargerSiAncien() {
  if (Date.now() - (S.charge || 0) < 5 * 60000 || !$('#modal').hidden || document.activeElement?.matches('input, textarea, select')) return;
  charger();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { verifierVersion(); rechargerSiAncien(); majAuto(); } });
window.addEventListener('pageshow', e => { if (e.persisted) rechargerSiAncien(); });

// ---------- Démarrage ----------
if (!C.NATIF && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
setTimeout(verifierVersion, 3000);
setTimeout(majAuto, 2000);
rendre();
charger();
