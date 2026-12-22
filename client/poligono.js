// Poligono di prova: la partita speciale dove tutto è sbloccato e i tempi sono zero (le regole sono del motore:
// newGame con { sandbox: true }, S.sandbox, sandboxSpawn, sandboxSet, sandboxClear, sandboxResetStats). Qui solo
// l'interfaccia:
//   - pannello «Nemici» (scheda del pannello sul computer, del cassetto sul telefono): progetto nemico con telaio,
//     propulsione e arma, alcuni progetti pronti, quantità 1/5/10, grado; oppure un edificio difensivo; poi il punto
//     sulla mappa (computer: clic ripetuti finché non premi Esc; telefono: mirino, ✓ fa comparire, ✕ chiude);
//     comportamento «Fermi / Difendono / Attaccano», «Togli i nemici», «Togli i miei»;
//   - interruttori «Poligono» (base invincibile, Macchina di Villo con il livello, meteo, giorno e notte, nebbia di
//     guerra): pannellino sopra la mappa sul computer, cassetto sul telefono;
//   - misure: danni fatti e subiti, uccisioni, perdite e danno al secondo degli ultimi 10 s per progetto, per lato.
// Un campo che il motore non ha (motore di prima del poligono) vuol dire: niente poligono, tutto come prima.
import * as engine from '../engine/index.js';
import { P, E, TILE, CHASSIS, PROPS, WEAPONS, STRUCTS, RANKS, S, ent, canSee, dStats, designName, newGame } from '../engine/index.js';
import { ui, cam, view, PAL, FACTION } from './state.js';
import { layout } from './layout.js';
import { esc, dec, toast, resetClient, renderPanel, rangeTxt } from './ui.js';
import { closeDrawer, toggleDrawer, syncDrawer } from './drawer.js';
import { screenToWorld, mark } from './render.js';
import { drawVehIcon } from './tiles.js';
import { structArt } from './icons.js';
import { rankSvg } from './livery.js';
import { uiSfx } from './audio.js';
import { buzz } from './input.js';
import { drawHeroIcon } from './hero.js';
import { drawVecchiaIcon } from './vecchia.js';
import { bossList, drawBossIcon } from './boss.js';

const $ = id => document.getElementById(id);
// Il motore ha il poligono e la partita in corso è il poligono.
export const sbx = () => !!(S && S.sandbox);
const fn = name => (typeof engine[name] === 'function' ? engine[name] : null);
export const hasSandbox = () => !!fn('sandboxSpawn');
// Seme della valle del poligono: quello del motore, se lo indica; altrimenti fisso.
const SEED = 1989;
const sandboxSeed = () => (engine.SANDBOX && Number.isFinite(engine.SANDBOX.seed) ? engine.SANDBOX.seed : SEED);

/* ---------- avvio ---------- */
// Prepara il poligono sotto le schermate; false se il motore non lo conosce (la partita resta quella di prima).
export function startSandbox() {
  if (!hasSandbox()) { toast('Poligono di prova non disponibile in questa versione.', 'warn'); return false; }
  newGame('normale', sandboxSeed(), { sandbox: true });
  if (!S.sandbox) return false;
  resetClient();
  return true;
}

/* ---------- dati delle scelte ---------- */
// Progetti pronti: combinazioni tipiche, nomi nostri.
const PRESETS = [
  { n: 'Pattuglia', d: { c: 'L', p: 'W', w: 'MG' } },
  { n: 'Carro medio', d: { c: 'M', p: 'HT', w: 'CN' } },
  { n: 'Carro pesante', d: { c: 'H', p: 'T', w: 'CN75' } },
  { n: 'Cacciacarri', d: { c: 'H', p: 'T', w: 'AT' } },
  { n: 'Lanciafiamme', d: { c: 'M', p: 'HT', w: 'FL' } },
  { n: 'Mortai', d: { c: 'M', p: 'T', w: 'MO' } },
  { n: 'Obici', d: { c: 'H', p: 'TR', w: 'HW' } },
  { n: 'Elicotteri', d: { c: 'L', p: 'AIR', w: 'RK' } },
  { n: 'Contraerea', d: { c: 'M', p: 'HT', w: 'AA' } },
  { n: 'Mammut', d: { c: 'X', p: 'TR', w: 'CN105' } },
].filter(x => CHASSIS[x.d.c] && PROPS[x.d.p] && WEAPONS[x.d.w]);
// Edifici nemici da far comparire: difese prima, poi bersagli.
const FOE_STRUCTS = ['tower', 'bunker', 'aatower', 'depot', 'factory', 'hq'].filter(t => STRUCTS[t]);
const QTY = [1, 5, 10];
const MODES = [['hold', 'Fermi', 'restano dove sono e non sparano: bersagli'], ['defend', 'Difendono', 'sparano solo a chi entra in gittata'], ['attack', 'Attaccano', 'vengono verso la tua base']];
const WX = [['clear', 'Sereno'], ['rain', 'Pioggia'], ['fog', 'Nebbia']];
const byTier = t => Object.entries(t).sort((a, b) => a[1].tier - b[1].tier);
const same = (a, b) => a && b && a.c === b.c && a.p === b.p && a.w === b.w;
const vc = (d, side, w = 128, h = 80) => `<canvas class="vc" width="${w}" height="${h}" data-veh="${d.c},${d.p},${d.w}" data-side="${side}"></canvas>`;
const chip = (act, v, label, on, extra = '') => `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-v="${v}" aria-pressed="${on}" ${extra}>${label}</button>`;

/* ---------- stato del motore letto con prudenza ---------- */
const sb = () => (S && S.sandbox) || {};
const enemyMode = () => sb().enemyMode || 'hold';
const baseGod = () => !!sb().baseGod;
// Nebbia di guerra accesa: il motore la tiene nel poligono (fog), altrimenti vale accesa.
const fogOn = () => (sb().fog == null ? true : !!sb().fog);
const heroLvl = () => { const v = sb().hero; return v >= 1 && v <= 8 ? v : 0; };
const vecchiaOn = () => sb().vecchia === true;
let lastLvl = 8, fogHint = -1e9;

/* ---------- pannello «Nemici» ---------- */
export function htmlFoe() {
  const f = ui.foe, bosses = hasBosses(), boss = bosses && f.mode === 'boss', unit = f.mode !== 'struct' && !boss;
  let h = `<div class="${bosses ? 'seg3' : 'seg2'}" role="group" aria-label="Che cosa far comparire">${chip('foemode', 'unit', 'Mezzi', unit)}${chip('foemode', 'struct', 'Edifici', f.mode === 'struct')}${bosses ? chip('foemode', 'boss', 'Boss', boss) : ''}</div>`;
  if (boss) {
    // superboss delle operazioni: uno alla volta; il Treno solo dove il motore ha i binari
    const list = bossList(), cur = list.find(b => b.id === f.boss) || list[0];
    h += `<div class="sec">Boss</div><div class="tiles t2 bosst">${list.map(b => `<button class="tile ${cur && cur.id === b.id ? 'on' : ''}" data-act="foeboss" data-v="${esc(b.id)}" aria-pressed="${!!(cur && cur.id === b.id)}"><span class="art"><canvas class="bsil" width="120" height="56" data-boss="${b.key}" aria-hidden="true"></canvas></span><span class="nm">${esc(b.name)}</span></button>`).join('')}</div>`;
    if (cur) h += `<p class="hint small">«${esc(cur.nick)}». ${cur.key === 'treno' ? (engine.railLength && engine.railLength() ? 'Corre sulla ferrovia: compare sul tratto più vicino.' : 'Corre solo sulla ferrovia, che in questa mappa non c’è.') : cur.key === 'leviatano' ? 'Va messo in acqua profonda.' : 'Compare dove tocchi, se c’è posto.'}</p>`;
  } else if (unit) {
    const d = f.d, st = dStats(d, E), W = WEAPONS[d.w];
    const fire = st.hps ? `ripara ${dec(st.hps)}/s` : `${st.dps.toFixed(0)} danni/s · gittata ${rangeTxt(W)}`;
    h += `<div class="fprev"><span class="art">${vc(d, E)}</span><div class="pinfo"><div class="pn">${esc(designName(d))}</div><div class="pc">${st.hp} PS · corazza ${st.armor} · ${fire}${PROPS[d.p].air ? ' · vola' : ''}</div></div></div>`;
    h += `<div class="sec">Pronti</div><div class="chips fchips">${PRESETS.map((x, i) => chip('foepre', i, esc(x.n), same(x.d, d))).join('')}</div>`;
    const part = (k, table, title) => `<div class="sec">${title}</div><div class="chips fchips" role="group" aria-label="${title}">${byTier(table).map(([key, v]) => chip('foepart', `${k}:${key}`, esc(k === 'c' ? v.label : v.short || v.name), d[k] === key, `title="${esc(v.name)}"`)).join('')}</div>`;
    h += part('c', CHASSIS, 'Telaio') + part('p', PROPS, 'Propulsione') + part('w', WEAPONS, 'Arma');
    h += `<div class="frow"><div><div class="sec">Quantità</div><div class="chips fchips">${QTY.map(n => chip('foen', n, String(n), f.n === n)).join('')}</div></div>`;
    h += `<div><div class="sec">Grado</div><div class="chips fchips">${RANKS.map((r, i) => chip('foerk', i, `${rankSvg(i, E)}${esc(r.name)}`, f.rank === i)).join('')}</div></div></div>`;
  } else {
    h += `<div class="tiles t3">${FOE_STRUCTS.map(t => `<button class="tile ${f.struct === t ? 'on' : ''}" data-act="foest" data-v="${t}" aria-pressed="${f.struct === t}"><span class="art">${structArt(t)}</span><span class="nm">${esc(STRUCTS[t].name)}</span></button>`).join('')}</div>`;
    h += `<p class="hint small">${esc(STRUCTS[f.struct].desc)}</p>`;
  }
  const bcur = boss ? bossList().find(b => b.id === f.boss) || bossList()[0] : null;
  const what = boss ? esc(bcur ? bcur.name : 'Boss') : unit ? `${f.n} × ${esc(designName(f.d))}` : esc(STRUCTS[f.struct].name);
  h += `<div class="fgo"><button class="primary wide ${ui.spawn ? 'on' : ''}" data-act="foego" aria-pressed="${ui.spawn}">${ui.spawn ? 'Finisci di piazzare' : 'Scegli il punto'}</button><span class="fwhat">${what}</span></div>`;
  h += `<div class="sec">Comportamento dei nemici</div><div class="chips seg3" role="group" aria-label="Comportamento dei nemici">${MODES.map(([k, l]) => chip('foebeh', k, l, enemyMode() === k)).join('')}</div>`;
  h += `<p class="hint small">${esc(MODES.find(m => m[0] === enemyMode())[2])}.</p>`;
  h += `<div class="fclr"><button class="btn" data-act="foeclr" data-v="${E}">Togli i nemici</button><button class="btn" data-act="foeclr" data-v="${P}">Togli i miei</button></div>`;
  return h;
}
// Chiave del pannello: si ricostruisce solo quando cambia.
export const foeKey = () => [JSON.stringify(ui.foe), ui.spawn, enemyMode()].join('|');
// Il motore sa far comparire i boss nel poligono (BOSSES con almeno un boss).
export const hasBosses = () => bossList().length > 0;
// Sagome dei boss nelle tessere (dopo che il pannello è stato scritto).
export function paintBossTiles(root) { if (root) root.querySelectorAll('canvas[data-boss]').forEach(c => { const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); try { drawBossIcon(g, c.dataset.boss, c.width, c.height, getComputedStyle(document.documentElement).getPropertyValue('--boss-hi').trim() || '#ffb4a8'); } catch (e) { /* sagoma non disegnabile */ } }); }

/* ---------- interruttori del poligono ---------- */
export function htmlPoly() {
  const lvl = heroLvl(), yes = (act, on) => `<div class="chips seg2">${chip(act, 1, 'Sì', on)}${chip(act, 0, 'No', !on)}</div>`;
  return `<div class="poly">
    <div class="prow"><span class="lbl">Base invincibile</span>${yes('polygod', baseGod())}</div>
    <div class="prow"><span class="lbl">Macchina di Villo</span>${yes('polyhero', !!lvl)}</div>
    <div class="prow lv ${lvl ? '' : 'off'}"><span class="lbl">La Vecchia</span><div class="chips seg2">${chip('polyvecchia', 1, 'Sì', vecchiaOn())}${chip('polyvecchia', 0, 'No', !vecchiaOn())}</div></div>
    <div class="prow lv ${lvl ? '' : 'off'}"><span class="lbl">Livello</span><div class="chips seg8" role="group" aria-label="Livello della Macchina di Villo">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => chip('polylvl', n, String(n), lvl === n)).join('')}</div></div>
    <div class="prow"><span class="lbl">Meteo</span><div class="chips seg3">${WX.map(([k, l]) => chip('polywx', k, l, (S.weather || 'clear') === k)).join('')}</div></div>
    <div class="prow"><span class="lbl">Ora</span><div class="chips seg2">${chip('polynight', 0, 'Giorno', !S.night)}${chip('polynight', 1, 'Notte', !!S.night)}</div></div>
    <div class="prow"><span class="lbl">Nebbia di guerra</span>${yes('polyfog', fogOn())}</div>
  </div>`;
}
export const polyKey = () => [baseGod(), heroLvl(), vecchiaOn(), S.weather, !!S.night, fogOn()].join('|');

// Azioni dei pannelli del poligono (data-act). true se l'azione era del poligono.
export function sandboxAct(a, b) {
  if (!/^(foe|poly|meas)/.test(a)) return false;
  if (!sbx()) return true;
  const v = b.dataset.v, f = ui.foe;
  const set = o => { const g = fn('sandboxSet'); if (g) g(o); };
  if (a === 'foemode') { f.mode = v === 'struct' ? 'struct' : v === 'boss' ? 'boss' : 'unit'; if (f.mode === 'boss' && !f.boss) { const b = bossList()[0]; f.boss = b ? b.id : null; } }
  else if (a === 'foeboss') { f.boss = v; f.mode = 'boss'; }
  else if (a === 'foepre') { const x = PRESETS[+v]; if (x) f.d = { ...x.d }; f.mode = 'unit'; }
  else if (a === 'foepart') { const [k, key] = v.split(':'); f.d = { ...f.d, [k]: key }; }
  else if (a === 'foen') f.n = +v;
  else if (a === 'foerk') f.rank = +v;
  else if (a === 'foest') f.struct = v;
  else if (a === 'foego') toggleSpawn();
  else if (a === 'foebeh') set({ enemyMode: v });
  else if (a === 'foeclr') {
    const c = fn('sandboxClear'), n = c ? c(+v) || 0 : 0, mine = +v === P;
    toast(!n ? (mine ? 'Nessun tuo mezzo armato da togliere.' : 'Nessun nemico da togliere.') : mine ? `Tolti ${n} tuoi mezzi (restano base, genieri e Macchina di Villo).` : `Tolti ${n} tra mezzi ed edifici nemici.`);
  }
  else if (a === 'polygod') set({ baseGod: v === '1' });
  else if (a === 'polyhero') set({ hero: v === '1' ? lastLvl : false });
  else if (a === 'polylvl') { lastLvl = +v; set({ hero: lastLvl }); }
  // «La Vecchia»: serve Villo in campo (se è spento si accende al livello scelto)
  else if (a === 'polyvecchia') { if (v === '1' && !heroLvl()) set({ hero: lastLvl }); set({ vecchia: v === '1' }); }
  else if (a === 'polywx') set({ weather: v });
  else if (a === 'polynight') set({ night: v === '1' });
  else if (a === 'polyfog') set({ fog: v === '1' });
  else if (a === 'measreset') { const r = fn('sandboxResetStats'); if (r) r(); measKey = null; measTick(true); }
  else if (a === 'measopen') setMeas(!measOpen());
  else if (a === 'polyopen') togglePoly();
  ui.key = ''; renderPanel(true); syncSandbox(true);
  return true;
}

/* ---------- piazzamento dei nemici ---------- */
export function toggleSpawn() { if (ui.spawn) cancelSpawn(); else startSpawn(); }
export function startSpawn() {
  if (!sbx()) return;
  ui.placing = null; ui.ghost = null; ui.amove = false; ui.nuke = 0; ui.aim = null;
  ui.spawn = true; ui.key = '';
  if (layout.b) { closeDrawer(); ui.spot = screenToWorld(view.cw / 2, view.ch / 2); toast('Sposta il mirino, poi ✓: compaiono lì. ✕ per finire.'); }
  else { ui.spot = null; toast('Clic sulla mappa: compaiono lì. Esc per finire.'); }
}
export function cancelSpawn() { if (!ui.spawn) return; ui.spawn = false; ui.spot = null; ui.key = ''; }
// Fa comparire i nemici scelti nel punto (x, y) in pixel del mondo; false se il motore rifiuta il posto.
export function spawnAt(x, y) {
  const spawn = fn('sandboxSpawn'); if (!spawn || !sbx()) return false;
  const f = ui.foe, bossId = f.mode === 'boss' ? (f.boss || (bossList()[0] || {}).id) : null;
  const spec = bossId ? { boss: bossId } : f.mode === 'struct' ? { struct: f.struct, rank: 0 } : { design: { ...f.d }, n: f.n, rank: f.rank };
  let ids = null;
  try { ids = spawn(E, spec, x, y); } catch (err) { console.warn('Comparsa dei nemici non riuscita:', err && err.stack || err); }
  if (!ids || (Array.isArray(ids) && !ids.length)) {
    const bk = bossId ? (bossList().find(b => b.id === bossId) || {}).key : null;
    toast(bk === 'treno' ? 'Il Treno corazzato corre solo sulla ferrovia, che qui non c’è: affrontalo in «Binario morto».' : bk === 'leviatano' ? 'Il Leviatano va messo in acqua profonda, al largo.' : bossId ? 'Il boss non entra qui: serve più spazio libero.' : f.mode === 'struct' ? 'Qui non si può: serve terreno libero ed esplorato.' : 'Qui non possono comparire: cerca terreno libero.', 'warn');
    buzz(40);
    return false;
  }
  mark(x, y, '#e0564a'); uiSfx('ordAttack');
  // comparsi nella nebbia di guerra: non si vedono finché un tuo mezzo non arriva; lo si dice (al più ogni 20 s)
  const hid = (Array.isArray(ids) ? ids : []).filter(id => { const e = ent(id); return e && !canSee(P, e); }).length;
  if (hid && fogOn() && performance.now() - fogHint > 20000) { fogHint = performance.now(); toast(`${hid === 1 ? '1 nemico è' : `${hid} nemici sono`} nella nebbia di guerra: spegnila in «Poligono» per vederli.`); }
  return true;
}
// Telefono: mirino spostato con un tocco o trascinato.
export function moveSpot(wx, wy) { if (ui.spot) { ui.spot.x = wx; ui.spot.y = wy; } }
export function nearSpot(px, py) {
  if (!ui.spawn || !ui.spot) return false;
  return Math.hypot(px - (ui.spot.x - cam.x) * cam.z, py - (ui.spot.y - cam.y) * cam.z) < 56;
}
// Barra di conferma (telefono).
export function spotText() {
  const f = ui.foe;
  if (f.mode === 'boss') { const b = bossList().find(x => x.id === f.boss) || bossList()[0]; return { title: b ? b.name : 'Boss', meta: 'superboss · nemico' }; }
  return f.mode === 'struct' ? { title: STRUCTS[f.struct].name, meta: `${STRUCTS[f.struct].w}×${STRUCTS[f.struct].h} · nemico` }
    : { title: `${f.n} × ${designName(f.d)}`, meta: `${RANKS[f.rank].name} · nemici` };
}
// Segno sulla mappa dove compariranno (coordinate del mondo già impostate): cerchio rosso tratteggiato con la quantità,
// o l'ingombro dell'edificio.
export function drawSpawn(g, x, y, t, rm) {
  const f = ui.foe;
  g.save();
  g.lineWidth = 2; g.strokeStyle = '#ff7a66'; g.fillStyle = 'rgba(224,86,74,0.14)';
  if (f.mode === 'boss') {
    // superboss: cerchio grande con la scritta
    const r = TILE * 2.2;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.setLineDash([9, 6]); g.lineDashOffset = rm ? 0 : -t * 14; g.stroke(); g.setLineDash([]);
    g.font = '600 12px "IBM Plex Sans Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 3; g.strokeStyle = 'rgba(17,20,18,0.85)'; g.strokeText('BOSS', x, y); g.fillStyle = '#ffd2c8'; g.fillText('BOSS', x, y);
  } else if (f.mode === 'struct') {
    // come il motore: l'edificio è centrato sulla casella del punto
    const D = STRUCTS[f.struct], tx = Math.floor(x / TILE) - Math.floor((D.w - 1) / 2), ty = Math.floor(y / TILE) - Math.floor((D.h - 1) / 2);
    g.fillRect(tx * TILE, ty * TILE, D.w * TILE, D.h * TILE);
    g.setLineDash([6, 4]); g.strokeRect(tx * TILE + 0.5, ty * TILE + 0.5, D.w * TILE - 1, D.h * TILE - 1);
  } else {
    const r = TILE * (0.6 + 0.42 * Math.sqrt(f.n));
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.setLineDash([7, 5]); g.lineDashOffset = rm ? 0 : -t * 14; g.stroke();
    g.setLineDash([]); g.beginPath();
    for (const a of [0, 1, 2, 3]) { const c = Math.cos(a * Math.PI / 2), s = Math.sin(a * Math.PI / 2); g.moveTo(x + c * (r - 6), y + s * (r - 6)); g.lineTo(x + c * (r + 7), y + s * (r + 7)); }
    g.stroke();
    g.font = '600 13px "IBM Plex Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 3; g.strokeStyle = 'rgba(17,20,18,0.85)'; g.strokeText(`×${f.n}`, x, y); g.fillStyle = '#ffd2c8'; g.fillText(`×${f.n}`, x, y);
  }
  g.restore();
}

/* ---------- misure ---------- */
// Righe delle misure dallo stato del motore: S.sandbox.stats per lato ([P, E], oppure {0, 1}), o un'unica tabella con
// il lato dentro ogni voce (owner) o nella chiave («0:...»). Il danno al secondo degli ultimi 10 s può stare nella voce
// (dps10) o in una tabella a parte (S.sandbox.dps10 con la stessa forma).
const num = v => (Number.isFinite(+v) ? +v : 0);
function sideMaps(t) {
  if (!t || typeof t !== 'object') return null;
  if (Array.isArray(t)) return [t[0] || {}, t[1] || {}];
  if (t[0] || t[1] || t.p || t.e) return [t[0] || t.p || {}, t[1] || t.e || {}];
  return null;
}
export function statRows() {
  const s = sb(), st = s.stats; if (!st || typeof st !== 'object') return [];
  const rows = [], sides = sideMaps(st), dsides = sideMaps(s.dps10);
  const add = (owner, key, v) => {
    if (!v || typeof v !== 'object' || (owner !== P && owner !== E)) return;
    const dv = v.dps10 != null ? v.dps10 : dsides ? dsides[owner][key] : s.dps10 && typeof s.dps10 === 'object' ? s.dps10[key] : 0;
    rows.push({ owner, key, dealt: num(v.dealt), taken: num(v.taken), kills: num(v.kills), lost: num(v.lost), dps: num(dv) });
  };
  if (sides) sides.forEach((m, o) => { for (const k in m) add(o, k, m[k]); });
  else for (const k in st) {
    const v = st[k], m = /^([01])[:|]/.exec(k);
    add(v && v.owner != null ? +v.owner : m ? +m[1] : E, m ? k.slice(2) : k, v);
  }
  return rows.sort((a, b) => a.owner - b.owner || b.dealt - a.dealt || a.key.localeCompare(b.key));
}
// Che cosa è una chiave di progetto: un progetto (telaio, propulsione, arma: «M,HT,CN», «M-HT-CN», «MHTCN»…), un
// edificio, i genieri.
const C_KEYS = [...new Set([...Object.keys(CHASSIS), 'VILLO', 'VECCHIA', 'BMB'])], P_KEYS = Object.keys(PROPS), W_KEYS = [...new Set([...Object.keys(WEAPONS), 'VILLO', 'VECCHIA', 'NUKE'])];
const keyCache = new Map();
export function parseKey(key) {
  if (keyCache.has(key)) return keyCache.get(key);
  let r = null;
  const k = String(key);
  if (/^boss:/.test(k)) r = { boss: k.slice(5) }; // superboss: «boss:<chiave di BOSSES>»
  else if (STRUCTS[k]) r = { struct: k };
  else if (/^(builder|geniere|b)$/i.test(k)) r = { builder: true };
  else if (/^(villo|hero)$/i.test(k)) r = { d: { c: 'VILLO', p: 'W', w: 'VILLO' } };
  else if (/^vecchia$/i.test(k)) r = { d: { c: 'VECCHIA', p: 'W', w: 'VECCHIA' } };
  else {
    const parts = k.split(/[^A-Za-z0-9]+/).filter(Boolean);
    if (parts.length >= 3) { const [c, p, w] = parts.slice(-3); if (C_KEYS.includes(c) && P_KEYS.includes(p) && W_KEYS.includes(w)) r = { d: { c, p, w } }; }
    if (!r) for (const c of C_KEYS) { if (!k.startsWith(c)) continue; for (const p of P_KEYS) if (k.startsWith(c + p) && W_KEYS.includes(k.slice(c.length + p.length))) { r = { d: { c, p, w: k.slice(c.length + p.length) } }; break; } if (r) break; }
  }
  keyCache.set(key, r);
  return r;
}
const keyName = key => { const r = parseKey(key); if (!r) return String(key); if (r.boss) return (engine.BOSSES && engine.BOSSES[r.boss] && engine.BOSSES[r.boss].name) || 'Superboss'; if (r.struct) return STRUCTS[r.struct].name; if (r.builder) return 'Geniere'; try { return designName(r.d); } catch (e) { return String(key); } };
// Numeri compatti: 12.345, 123 k, 1,2 M (la Macchina di Villo fa danni enormi).
export function fmtStat(v) {
  const a = Math.abs(v);
  if (a >= 1e6) return dec((v / 1e6).toFixed(a >= 1e7 ? 0 : 1)) + ' M';
  if (a >= 1e5) return Math.round(v / 1e3) + ' k';
  return Math.round(v).toLocaleString('it-IT');
}
const measOpen = () => (ui.meas == null ? !layout.b : ui.meas);
function setMeas(on) { ui.meas = !!on; measKey = null; syncSandbox(true); }
let measKey = null, measT = 0;
const COLS = [['dealt', 'Fatti', 'Danni fatti'], ['taken', 'Subiti', 'Danni subiti'], ['kills', 'Uccisi', 'Uccisioni'], ['lost', 'Persi', 'Perdite'], ['dps', 'DPS', 'Danno al secondo negli ultimi 10 secondi']];
function iconHtml(row) {
  const r = parseKey(row.key);
  if (r && r.boss) return `<span class="mi txt" title="Superboss">B</span>`;
  if (r && r.struct) return `<span class="mi">${structArt(r.struct, 'sart')}</span>`;
  if (r && r.d) return `<span class="mi">${vc(r.d, row.owner, 72, 44)}</span>`;
  return `<span class="mi txt" title="Genieri">G</span>`;
}
// Aggiorna il pannello delle misure (3 volte al secondo; la tabella si rifà solo quando cambiano le righe).
function measTick(force) {
  const box = $('measBox'); if (!box || box.hidden) return;
  const rows = statRows(), key = rows.map(r => `${r.owner}:${r.key}`).join(',');
  const body = box.querySelector('.mbody');
  if (force || key !== measKey) {
    measKey = key;
    if (!rows.length) { body.innerHTML = '<p class="hint small">Nessuna misura ancora: fai comparire dei nemici e manda i tuoi mezzi a combattere.</p>'; return; }
    let h = `<div class="mrow mh"><span>Progetto</span>${COLS.map(c => `<span title="${c[2]}">${c[1]}</span>`).join('')}</div>`;
    let side = -1;
    rows.forEach((r, i) => {
      if (r.owner !== side) { side = r.owner; h += `<div class="mside ${side === P ? 'p' : 'e'}">${side === P ? 'Tuoi' : 'Nemici'} · ${FACTION[side]}</div>`; }
      h += `<div class="mrow ${r.owner === P ? 'p' : 'e'}">${iconHtml(r)}<span class="mn" title="${esc(keyName(r.key))}">${esc(keyName(r.key))}</span>${COLS.map(c => `<span data-m="${i}:${c[0]}"></span>`).join('')}</div>`;
    });
    body.innerHTML = h;
    for (const c of body.querySelectorAll('canvas[data-veh]')) paintVeh(c);
  }
  body.querySelectorAll('[data-m]').forEach(el => {
    const [i, k] = el.dataset.m.split(':'), r = rows[+i]; if (!r) return;
    const t = k === 'dps' ? (r.dps >= 10 ? fmtStat(r.dps) : dec(r.dps.toFixed(1))) : fmtStat(r[k]);
    if (el.textContent !== t) el.textContent = t;
  });
}
// Icona di un mezzo nel colore del suo lato (data-side), come nelle tessere.
export function paintVeh(c) {
  const [cc, p, w] = c.dataset.veh.split(','), d = { c: cc, p, w };
  if (!CHASSIS[cc] || !PROPS[p] || !WEAPONS[w]) return;
  if (CHASSIS[cc].hero) { heroIcon(c, !!CHASSIS[cc].vecchia); return; }
  try { drawVehIcon(c, d, -0.35, null, PAL[+c.dataset.side === E ? E : P]); } catch (err) { /* icona non disegnabile: resta vuota */ }
}

// La Macchina di Villo nelle misure: la sua berlina (hero.js), inquadrata nella casella.
// (la Vecchia di Villo: la Vecchia con Villo alla guida, vecchia.js)
function heroIcon(c, vec) {
  const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
  const sc = Math.min(c.width / (vec ? 27 : 30), c.height / (vec ? 16 : 18));
  g.translate(c.width / 2, c.height / 2); g.scale(sc, sc);
  try { if (vec) drawVecchiaIcon(g, P, -0.35); else drawHeroIcon(g, P, -0.35); } catch (err) { /* icona non disegnabile: resta vuota */ }
}

/* ---------- pannellini sopra la mappa ---------- */
// Computer: «Poligono» apre il pannellino degli interruttori; telefono: il cassetto «Poligono».
function togglePoly() {
  if (layout.b) { ui.poly = false; toggleDrawer('poly'); return; }
  ui.poly = !ui.poly;
}
let shown = null, polyShown = '';
// Mostra, nasconde e aggiorna i pannellini del poligono; dal ciclo del client (ogni fotogramma, costa poco).
export function syncSandbox(force) {
  const on = sbx();
  if (on !== shown || force) {
    if (on !== shown) {
      shown = on;
      document.documentElement.classList.toggle('sbx', on);
      if (!on) { ui.spawn = false; ui.spot = null; if (ui.drawer === 'foe' || ui.drawer === 'poly') closeDrawer(); if (ui.tab === 'foe') ui.tab = 'build'; }
      syncDrawer();
    }
    polyShown = ''; measKey = null;
  }
  const root = $('sbx'); if (!root) return;
  if (root.hidden === on) root.hidden = !on;
  if (!on) return;
  const pb = $('polyBox'), mb = $('measBox'), polyOn = !layout.b && !!ui.poly, measOn = measOpen();
  if (pb.hidden === polyOn) pb.hidden = !polyOn;
  if (mb.hidden === measOn) { mb.hidden = !measOn; measKey = null; }
  setPressed($('btnPoly'), layout.b ? ui.drawer === 'poly' : polyOn);
  setPressed($('btnMeas'), measOn);
  if (polyOn) { const k = polyKey(); if (k !== polyShown) { polyShown = k; pb.innerHTML = `<div class="sbxh"><b>Poligono</b><button class="dx sm" data-act="polyopen" aria-label="Chiudi gli interruttori" title="Chiudi">×</button></div>${htmlPoly()}`; } }
  if (measOn && force) { measT = 0.33; measTick(true); }
  if (force) placeToasts();
}
// Dal ciclo del client (dt in secondi di tempo vero): pannellini e, 3 volte al secondo, le misure.
export function sandboxTick(dt) {
  syncSandbox(false);
  if ((toastT -= dt) <= 0) { toastT = 0.2; placeToasts(); }
  if (!sbx() || !measOpen()) return;
  if ((measT -= dt) <= 0) { measT = 0.33; measTick(false); }
}
// Gli avvisi non finiscono mai sotto i pannellini del poligono: se un pannellino aperto sta sopra la loro colonna, la
// colonna scende sotto il pannellino (5 volte al secondo e a ogni apertura o chiusura); altrimenti resta dove la mette
// lo stile.
// Avvisi sempre leggibili con i riquadri del poligono aperti: se a sinistra dei riquadri c'è posto vanno lì, in alto;
// altrimenti (telefono in verticale) scendono sotto il riquadro più basso.
let toastT = 0, toastPos = '';
function placeToasts() {
  const t = $('toasts'), st = $('stage'); if (!t || !st) return;
  let top = '', left = '', width = '';
  const boxes = sbx() ? [$('polyBox'), $('measBox')].filter(b => b && !b.hidden).map(b => b.getBoundingClientRect()).filter(r => r.height) : [];
  if (boxes.length) {
    const sr = st.getBoundingClientRect(), w = Math.min(420, sr.width - 16), l0 = (sr.width - w) / 2, r0 = l0 + w;
    const lft = Math.min(...boxes.map(r => r.left - sr.left)), bottom = Math.max(...boxes.map(r => r.bottom - sr.top));
    if (lft > l0 && lft < r0 || boxes.some(r => r.left - sr.left < r0 && r.right - sr.left > l0)) {
      const room = lft - 16;
      if (room >= 240) { const ww = Math.min(420, room); left = `${Math.round(8 + ww / 2)}px`; width = `${Math.round(ww)}px`; }
      else top = `${Math.round(bottom + 6)}px`;
    }
  }
  const key = `${top}|${left}|${width}`;
  if (key !== toastPos) { toastPos = key; t.style.top = top; t.style.left = left; t.style.width = width; }
}
function setPressed(b, on) { if (!b) return; b.classList.toggle('on', !!on); const v = on ? 'true' : 'false'; if (b.getAttribute('aria-expanded') !== v) b.setAttribute('aria-expanded', v); }

export function initSandbox() {
  const root = $('sbx'); if (!root) return;
  root.innerHTML = `<div class="sbxbar"><button class="btn" id="btnPoly" data-act="polyopen" aria-expanded="false" title="Interruttori del poligono">Poligono</button><button class="btn" id="btnMeas" data-act="measopen" aria-expanded="false" title="Misure: danni per progetto">Misure</button></div>
    <div class="sbxbox" id="polyBox" hidden></div>
    <div class="sbxbox meas" id="measBox" hidden><div class="sbxh"><b>Misure</b><button class="btn sm" data-act="measreset" title="Azzera le misure">Azzera</button><button class="dx sm" data-act="measopen" aria-label="Chiudi le misure" title="Chiudi">×</button></div><div class="mbody"></div></div>`;
  root.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) sandboxAct(b.dataset.act, b); });
  root.hidden = true;
}
