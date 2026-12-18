// Costruisce il gioco in un solo file HTML, con CSS e JavaScript in linea.
//   dist/index.html     documento completo: browser, server statico, WebView Android
//   dist/artifact.html  frammento senza <html>/<head>, per pubblicarlo come pagina su claude.ai
// Il worker del terreno (client/terrain-worker.js) è dentro il JavaScript come testo: nessun file in più.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
mkdirSync(out, { recursive: true });

// Il Web Worker della cottura del terreno si impacchetta a parte e entra nel gioco come testo (__TERRAIN_WORKER__):
// il client lo avvia da un Blob, così non serve un secondo file (file unico, anteprima su claude.ai, APK).
const worker = await build({
  entryPoints: [path.join(root, 'client/terrain-worker.js')],
  bundle: true, format: 'iife', target: 'es2020', minify: true, write: false, legalComments: 'none',
});
// Versione di prova (WZ_TUTTO_SBLOCCATO=1, anche con `npm run android`): al primo avvio la campagna salvata diventa
// tutta completata (client/campaign.js). Senza la variabile __TUTTO_SBLOCCATO__ vale false e quel codice sparisce.
const trial = process.env.WZ_TUTTO_SBLOCCATO === '1';
const js = await build({
  entryPoints: [path.join(root, 'client/main.js')],
  bundle: true, format: 'iife', target: 'es2020', minify: true, write: false, legalComments: 'none',
  define: { __TERRAIN_WORKER__: JSON.stringify(worker.outputFiles[0].text), __TUTTO_SBLOCCATO__: trial ? 'true' : 'false' },
});
const code = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync(path.join(root, 'client/style.css'), 'utf8');
const tpl = readFileSync(path.join(root, 'client/index.html'), 'utf8');
const fragment = tpl.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => code);

const head = '<!doctype html>\n<html lang="it">\n<head>\n<meta charset="utf-8">\n'
  + '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
  + '<meta name="theme-color" content="#111412">\n'
  + '<style>[hidden]{display:none!important} body{margin:0} :root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}</style>\n';
const i = fragment.indexOf('<div id="app">');
const full = head + fragment.slice(0, i) + '</head>\n<body>\n' + fragment.slice(i) + '</body>\n</html>\n';

writeFileSync(path.join(out, 'artifact.html'), fragment);
writeFileSync(path.join(out, 'index.html'), full);
if (trial) console.log('Versione di prova: campagna tutta sbloccata (WZ_TUTTO_SBLOCCATO=1).');
console.log(`dist/index.html ${(full.length / 1024).toFixed(1)} KB · dist/artifact.html ${(fragment.length / 1024).toFixed(1)} KB`);
