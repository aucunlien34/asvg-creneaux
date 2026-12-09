// Copie l'interface de l'appli web (racine du dépôt) dans www/ pour les applis Android et iOS.
// Les données (data/, logos/, visuels/, ics/, ressources/) ne sont pas embarquées : l'appli les lit sur GitHub Pages
// (C.NATIF / C.distant dans js/core.js). Pas de service worker ni de manifeste dans l'appli native.
import { cp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const racine = path.resolve(app, '..');
const www = path.join(app, 'www');

await rm(www, { recursive: true, force: true });
await mkdir(www, { recursive: true });
for (const d of ['css', 'js', 'fonts', 'icons', 'vendor']) await cp(path.join(racine, d), path.join(www, d), { recursive: true });
let html = await readFile(path.join(racine, 'index.html'), 'utf8');
html = html.replace(/\s*<link rel="manifest"[^>]*>/, '');
await writeFile(path.join(www, 'index.html'), html);

const version = (await readFile(path.join(racine, 'js', 'app.js'), 'utf8')).match(/const VERSION = '([\d.]+)'/)[1];
console.log(`www/ prêt (Gigean Volley ${version})`);
