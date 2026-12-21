// Build Android en local puis publication Google Play en test interne, en test fermé (piste alpha)
// et en production dès que Google l'autorise, sans Codemagic.
// Usage (depuis app/) : npm run play -- --notes "Texte des nouveautés" [--dry]
//   --dry : compile seulement, n'envoie rien.
// Secrets lus hors dépôt :
//   ~/gigean-volley-keys/keystore.properties (clé d'envoi, lue par android/app/build.gradle)
//   ~/volleycoach-keys/volleycoach-play-*.json (compte de service Play, partagé avec VolleyCoach)
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const iNotes = args.indexOf('--notes');
const notes = iNotes >= 0 ? args[iNotes + 1] : '';
if (!dry && !notes) { console.error('Indiquez les nouveautés : --notes "…"'); process.exit(1); }

const APP = path.resolve(import.meta.dirname, '..');
const RACINE = path.resolve(APP, '..');
const VERSION = /const VERSION = '(\d+)\.(\d+)\.(\d+)'/.exec(readFileSync(path.join(RACINE, 'js/app.js'), 'utf8'));
const nom = VERSION.slice(1).join('.'), code = String(VERSION[1] * 10000 + VERSION[2] * 100 + Number(VERSION[3]));

// on publie exactement ce qui est dans git : pas de modification en cours dans l'interface
const sale = execSync('git status --porcelain -- js css index.html sw.js data app/scripts app/android/app/build.gradle', { cwd: RACINE, encoding: 'utf8' }).trim();
if (sale && !dry) { console.error('Modifications non enregistrées dans git :\n' + sale + '\nEnregistrez-les (commit) avant de publier.'); process.exit(1); }

const run = (cmd, cwd = APP) => { console.log('› ' + cmd); execSync(cmd, { cwd, stdio: 'inherit' }); };
run('npm run build');
run('npx cap sync android');
run(process.platform === 'win32' ? '.\\gradlew.bat bundleRelease -q' : './gradlew bundleRelease -q', path.join(APP, 'android'));
const aab = path.join(APP, 'android/app/build/outputs/bundle/release/app-release.aab');
if (!existsSync(aab)) { console.error('AAB introuvable'); process.exit(1); }
console.log(`AAB ${nom} (versionCode ${code}) prêt`);
if (dry) process.exit(0);

// jeton Google Play (compte de service)
const KEYS = path.join(homedir(), 'volleycoach-keys');
const sa = JSON.parse(readFileSync(path.join(KEYS, readdirSync(KEYS).find(f => /^volleycoach-play-.*\.json$/.test(f))), 'utf8'));
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const h = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
const sig = createSign('RSA-SHA256'); sig.update(h);
const jeton = (await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: h + '.' + sig.sign(sa.private_key, 'base64url') }) })).json()).access_token;
const PKG = 'fr.asvg.gigeanvolley';
const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;
const call = async (method, url, body, ct) => {
  const r = await fetch(url, { method, headers: Object.assign({ Authorization: 'Bearer ' + jeton }, body ? { 'content-type': ct || 'application/json' } : {}), body });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} → ${r.status} ${t.slice(0, 400)}`);
  return t ? JSON.parse(t) : {};
};

const edit = await call('POST', `${BASE}/edits`, '{}');
const E = `${BASE}/edits/${edit.id}`;
const deja = ((await call('GET', `${E}/bundles`)).bundles || []).some(b => String(b.versionCode) === code);
if (deja) console.log(`versionCode ${code} déjà sur Play : pas de nouvel envoi`);
else {
  const up = await call('POST', `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PKG}/edits/${edit.id}/bundles?uploadType=media`, readFileSync(aab), 'application/octet-stream');
  console.log('bundle envoyé, versionCode', up.versionCode);
}
// test interne (disponible en quelques minutes, sans examen Google) et test fermé (alpha, après examen)
for (const track of ['internal', 'alpha']) await call('PUT', `${E}/tracks/${track}`, JSON.stringify({ track, releases: [{ name: nom, versionCodes: [code], status: 'completed', releaseNotes: [{ language: 'fr-FR', text: notes.slice(0, 500) }] }] }));
await call('POST', `${E}:commit`);
console.log(`${nom} publiée en test interne et en test fermé (alpha)`);

// Production : envoyée automatiquement dès que Google l'autorise (accès production accordé, et droit
// « Publier en production » du compte de service). Édition séparée : un refus ne bloque jamais les tests.
try {
  const p = await call('POST', `${BASE}/edits`, '{}');
  const P = `${BASE}/edits/${p.id}`;
  await call('PUT', `${P}/tracks/production`, JSON.stringify({ track: 'production', releases: [{ name: nom, versionCodes: [code], status: 'completed', releaseNotes: [{ language: 'fr-FR', text: notes.slice(0, 500) }] }] }));
  await call('POST', `${P}:commit`);
  console.log(`${nom} envoyée en production (disponible pour tous après l'examen de Google)`);
} catch (e) {
  console.log(`Production : pas encore possible (${e.message.slice(0, 160)})`);
}
