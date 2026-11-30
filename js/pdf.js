// Lecture des PDF de la fédé (pdf.js) et génération des PDF A4 noir & blanc (jsPDF).
import * as C from './core.js';

const scripts = new Map();
function charger(src) {
  if (!scripts.has(src)) scripts.set(src, new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ko(new Error('Chargement impossible : ' + src));
    document.head.appendChild(s);
  }));
  return scripts.get(src);
}

// ---------- Lecture ----------
// Renvoie les lignes du PDF : tableau de lignes, chaque ligne = items {s, x} triés de gauche à droite
export async function lireLignesPdf(fichier) {
  await charger('vendor/pdf.min.js');
  const pdfjs = window.pdfjsLib;
  pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await fichier.arrayBuffer()) }).promise;
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const rows = new Map();
    for (const i of tc.items) {
      if (!i.str || !i.str.trim()) continue;
      const y = Math.round(i.transform[5] / 2);
      (rows.get(y) || rows.set(y, []).get(y)).push({ s: i.str, x: i.transform[4] });
    }
    for (const [, it] of [...rows].sort((a, b) => b[0] - a[0])) out.push(it.sort((a, b) => a.x - b.x));
  }
  return out;
}

// ---------- Génération ----------
async function jsPDF() {
  await charger('vendor/jspdf.umd.min.js');
  await charger('vendor/jspdf.plugin.autotable.min.js');
  return window.jspdf.jsPDF;
}
// Police standard (WinAnsi) : on remplace les caractères qu'elle ne sait pas afficher
const t = s => String(s ?? '')
  .replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
  .replace(/[^\x20-\x7E -ÿ\n]/g, '');

let logoCache = null;
async function logo() {
  if (logoCache) return logoCache;
  try {
    const b = await (await fetch('icons/logo-asvg.png')).blob();
    logoCache = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
  } catch { logoCache = ''; }
  return logoCache;
}

const NOIR = 0, GRIS_DOM = 222;

async function entete(doc, titre, sousTitre, ligne3) {
  const l = await logo();
  if (l) doc.addImage(l, 'PNG', 12, 9, 32, 32 * 167 / 264);
  doc.setTextColor(NOIR);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text(t(titre), 48, 17);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.text(t(sousTitre), 48, 23.5);
  if (ligne3) { doc.setFontSize(9); doc.setTextColor(90); doc.text(t(ligne3), 48, 29); doc.setTextColor(NOIR); }
  doc.setFontSize(8); doc.setTextColor(90);
  doc.text(t(`Édité le ${C.fmtDateCourt(C.todayParis())}`), 198, 12, { align: 'right' });
  doc.setTextColor(NOIR);
}
function legende(doc, y, domicileTexte) {
  doc.setFontSize(9);
  doc.setFillColor(NOIR); doc.rect(12, y - 3.6, 13, 5, 'F');
  doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.text('DOM', 18.5, y, { align: 'center' });
  doc.setTextColor(NOIR); doc.setFont('helvetica', 'normal');
  doc.text(t(`Domicile (ligne grisée) - ${domicileTexte}`), 27, y);
  const x2 = 125;
  doc.setLineDashPattern([0.8, 0.8], 0); doc.setLineWidth(0.4); doc.rect(x2, y - 3.6, 13, 5);
  doc.setLineDashPattern([], 0);
  doc.setFont('helvetica', 'bold'); doc.text('EXT', x2 + 6.5, y, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.text(t('Extérieur (ligne blanche)'), x2 + 15, y);
}
function piedDePage(doc, lignes) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5); doc.setTextColor(80);
    lignes.forEach((l, k) => doc.text(t(l), 12, 287 - (lignes.length - 1 - k) * 3.6));
    doc.text(`Page ${i}/${n}`, 198, 287, { align: 'right' });
  }
  doc.setTextColor(NOIR);
}
function badgeCellule(doc, data, type) {
  // type : 'DOM' (pavé noir), 'EXT' (cadre pointillé), 'DERBY' (pavé noir)
  const { x, y, width: w, height: h } = data.cell;
  const bw = 12.5, bh = 5, bx = x + (w - bw) / 2, by = y + (h - bh) / 2;
  doc.setFontSize(8); doc.setFont('helvetica', 'bold');
  if (type === 'EXT') {
    doc.setDrawColor(NOIR); doc.setLineWidth(0.4); doc.setLineDashPattern([0.8, 0.8], 0); doc.rect(bx, by, bw, bh); doc.setLineDashPattern([], 0);
    doc.setTextColor(NOIR);
  } else {
    doc.setFillColor(NOIR); doc.rect(bx, by, bw, bh, 'F'); doc.setTextColor(255);
  }
  doc.text(type, bx + bw / 2, by + 3.6, { align: 'center' });
  doc.setTextColor(NOIR);
}
// Mention ajoutée aux matchs annulés (salle indisponible)
function mentionAnnule(m, annules) {
  const r = annules && annules.get(m.code);
  if (!r) return '';
  return r.statut === 'accepte' && r.dateRetenue ? `\nREPORTÉ au ${C.fmtDateCourt(r.dateRetenue)}` : '\nANNULÉ - à reporter';
}
function lieuTexte(m, gymnases) {
  const g = gymnases.get(m.gym);
  return g ? `${g.nom}\n${[g.adresse, g.ville].filter(Boolean).join(', ')}` : m.lieu;
}

// PDF d'une équipe : une page A4 recto
const heurePdf = m => (m.heure ? C.fmtHeure(m.heure) : 'à conf.');
export async function pdfEquipe({ equipe, libelle, matchs, gymnases, codesAsvg, saison, webcal, domicileTexte, annules }) {
  const ffvb = equipe.fed === 'FFVB';
  const J = await jsPDF();
  const doc = new J({ unit: 'mm', format: 'a4' });
  await entete(doc, `ASVG · ${equipe.court}`, `${libelle || ''}${libelle ? ' - ' : ''}Saison ${C.saisonLabel(saison)}`, ffvb ? `Calendrier des matchs - FFVB${equipe.niveau ? ' - ' + equipe.niveau : ''}` : 'Calendrier des matchs - FSGT 34 Volley-ball');
  legende(doc, 38, domicileTexte);
  const lignes = matchs.map(m => {
    const v = C.vue(m, codesAsvg, equipe.code);
    return { m, v, row: ['', C.fmtDateCourt(m.date), heurePdf(m), t(v.eux.nom + (m.comp === 'CO' ? '  (Coupe)' : '') + mentionAnnule(m, annules)), t(lieuTexte(m, gymnases))] };
  });
  doc.autoTable({
    startY: 43, head: [['', 'Date', 'Heure', 'Adversaire', 'Lieu']], body: lignes.map(l => l.row), theme: 'grid',
    styles: { font: 'helvetica', fontSize: 9.5, textColor: NOIR, lineColor: 150, lineWidth: 0.2, cellPadding: 1.8, valign: 'middle' },
    headStyles: { fillColor: [255, 255, 255], textColor: NOIR, fontStyle: 'bold', lineWidth: 0.4 },
    columnStyles: { 0: { cellWidth: 16 }, 1: { cellWidth: 30 }, 2: { cellWidth: 15 }, 3: { cellWidth: 52 } },
    margin: { left: 12, right: 12, bottom: 22 },
    didParseCell: d => {
      if (d.section !== 'body') return;
      const l = lignes[d.row.index];
      if (l.v.dom) { d.cell.styles.fillColor = GRIS_DOM; if (d.column.index > 0 && d.column.index < 4) d.cell.styles.fontStyle = 'bold'; }
      if (d.column.index === 4) d.cell.styles.fontSize = 8.5;
    },
    didDrawCell: d => { if (d.section === 'body' && d.column.index === 0) badgeCellule(doc, d, lignes[d.row.index].v.dom ? 'DOM' : 'EXT'); },
  });
  piedDePage(doc, [
    `Agenda à jour automatiquement (reports compris) : ${webcal}`,
    ffvb ? 'Itinéraires et mises à jour : appli ASVG Créneaux. Calendrier officiel : ffvbbeach.org.' : 'Feuilles de match et itinéraires : appli ASVG Créneaux, ou volley34.fr > Calendriers.',
  ]);
  return doc.output('blob');
}

// PDF club : tous les matchs mois par mois + occupation des créneaux à domicile
export async function pdfClub({ matchs, gymnases, codesAsvg, saison, webcal, domicileTexte, slots, equipesCourt, annules }) {
  const J = await jsPDF();
  const doc = new J({ unit: 'mm', format: 'a4' });
  await entete(doc, 'ASVG · Planning du club', `Tous les matchs - Saison ${C.saisonLabel(saison)}`, 'Calendrier mois par mois - FSGT 34 et FFVB');
  legende(doc, 38, domicileTexte);
  const body = []; const meta = [];
  let moisCourant = '';
  for (const m of matchs) {
    const mo = m.date.slice(0, 7);
    if (mo !== moisCourant) {
      moisCourant = mo;
      body.push([{ content: t(C.fmtMois(m.date)).toUpperCase(), colSpan: 6, styles: { fontStyle: 'bold', fillColor: [255, 255, 255], fontSize: 10, cellPadding: { top: 3, bottom: 1.5, left: 1.8 } } }]);
      meta.push(null);
    }
    const v = C.vue(m, codesAsvg);
    const equipe = v.derby ? `${C.courtNom(m.dom.nom)} / ${C.courtNom(m.ext.nom)}` : C.courtNom(v.nous.nom);
    const adv = v.derby ? 'Derby ASVG' : v.eux.nom;
    const g = gymnases.get(m.gym);
    body.push(['', C.fmtDateCourt(m.date), heurePdf(m), t(equipe + (m.fed === 'FFVB' ? ' (FFVB)' : '')), t(adv + (m.comp === 'CO' ? ' (Coupe)' : '') + mentionAnnule(m, annules)), t(g ? `${g.nom} (${g.ville})` : m.lieu)]);
    meta.push(v);
  }
  doc.autoTable({
    startY: 43, head: [['', 'Date', 'Heure', 'Équipe ASVG', 'Adversaire', 'Lieu']].map(r => r.map(t)), body, theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.5, textColor: NOIR, lineColor: 150, lineWidth: 0.2, cellPadding: 1.2, valign: 'middle' },
    headStyles: { fillColor: [255, 255, 255], textColor: NOIR, fontStyle: 'bold', lineWidth: 0.4 },
    columnStyles: { 0: { cellWidth: 16 }, 1: { cellWidth: 27 }, 2: { cellWidth: 13 }, 3: { cellWidth: 33 }, 4: { cellWidth: 42 } },
    margin: { left: 12, right: 12, bottom: 22 },
    didParseCell: d => {
      if (d.section !== 'body') return;
      const v = meta[d.row.index];
      if (!v) return;
      if (v.dom) { d.cell.styles.fillColor = GRIS_DOM; if (d.column.index > 0 && d.column.index < 5) d.cell.styles.fontStyle = 'bold'; }
      if (d.column.index === 5) d.cell.styles.fontSize = 7.8;
    },
    didDrawCell: d => {
      if (d.section !== 'body' || d.column.index !== 0) return;
      const v = meta[d.row.index];
      if (v) badgeCellule(doc, d, v.derby ? 'DERBY' : v.dom ? 'DOM' : 'EXT');
    },
  });

  // Occupation des créneaux à domicile (à partir d'aujourd'hui)
  const dernier = matchs.reduce((d, m) => (m.date > d ? m.date : d), '');
  const futurs = slots.filter(s => !s.jourMatch && s.date >= C.todayParis() && s.date <= dernier);
  if (futurs.length) {
    doc.addPage();
    await entete(doc, 'ASVG · Créneaux à domicile', `${domicileTexte} - Saison ${C.saisonLabel(saison)}`, 'Terrains occupés par les matchs et terrains libres pour l\'entraînement');
    const nT = Math.max(...futurs.map(s => s.terrains), 1);
    const corps = futurs.map(s => {
      const cells = [];
      for (const m of s.matchs) {
        cells.push(annules && annules.has(m.code)
          ? { txt: `ANNULÉ (à reporter)\n${C.courtNom(m.dom.nom)} - ${C.courtNom(m.ext.nom)}`, type: 'ferme' }
          : { txt: `MATCH\n${C.courtNom(m.dom.nom)} - ${C.courtNom(m.ext.nom)}`, type: 'match' });
        // rencontre régionale : toute la salle
        if (m.occupation === 'salle' && !(annules && annules.has(m.code))) while (cells.length < s.terrains) cells.push({ txt: '(salle entière)', type: 'match' });
      }
      for (const r of s.reservations) cells.push({ txt: `REPORT (à confirmer)\n${r.libelle || r.code}`, type: 'match' });
      while (cells.length < s.terrains) cells.push(s.ferme ? { txt: `FERMÉ${s.ferme.motif ? '\n' + s.ferme.motif : ''}`, type: 'ferme' } : { txt: 'LIBRE\nentraînement', type: 'libre' });
      while (cells.length < nT) cells.push({ txt: '-', type: 'na' });
      return { s, cells };
    });
    doc.autoTable({
      startY: 38, head: [['Date', 'Heure', ...Array.from({ length: nT }, (_, i) => `Terrain ${i + 1}`)]],
      body: corps.map(r => [C.fmtDateCourt(r.s.date), C.fmtHeure(r.s.creneau.heure), ...r.cells.map(c => t(c.txt))]), theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8.5, textColor: NOIR, lineColor: 150, lineWidth: 0.2, cellPadding: 1.6, valign: 'middle' },
      headStyles: { fillColor: [255, 255, 255], textColor: NOIR, fontStyle: 'bold', lineWidth: 0.4 },
      columnStyles: { 0: { cellWidth: 28 }, 1: { cellWidth: 14 } },
      margin: { left: 12, right: 12, bottom: 22 },
      didParseCell: d => {
        if (d.section !== 'body' || d.column.index < 2) return;
        const c = corps[d.row.index].cells[d.column.index - 2];
        if (c?.type === 'match') { d.cell.styles.fillColor = GRIS_DOM; d.cell.styles.fontStyle = 'bold'; }
        if (c?.type === 'ferme') { d.cell.styles.textColor = 110; d.cell.styles.fontStyle = 'italic'; }
        if (c?.type === 'libre') d.cell.styles.fontStyle = 'bold';
      },
    });
  }
  piedDePage(doc, [
    `Agenda du club à jour automatiquement : ${webcal}`,
    `${equipesCourt.length} équipes (FSGT et FFVB). Feuilles de match FSGT et itinéraires : appli ASVG Créneaux.`,
  ]);
  return doc.output('blob');
}
