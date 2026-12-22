// Operazioni speciali (piano 11, fase C): partite sciolte con un superboss. Dati in OPERATIONS e BOSSES (data.js),
// regole dei boss in boss.js. Qui la preparazione della partita e le funzioni pure dello stato delle operazioni che il
// client tiene sul dispositivo: ops = { [id]: { done, best } } (done: vinta almeno una volta; best: miglior tempo di
// vittoria in secondi, oppure null).
import { MW, P, E, TECH_BY, OPERATIONS, OPERATION_BY, DEFAULT_DESIGNS } from './data.js';
import { S, makeStruct, makeHero, homeOf, validDesign } from './world.js';
import { buildBase, spawnUnits, heroSpot, enemyConfig, startObjective } from './mission.js';
import { formation } from './path.js';
import { spawnBoss } from './boss.js';

// Casella a `k` caselle dalla base b verso f e `s` di lato.
function toward(b, f, k, s) {
  const dx = f.x - b.x, dy = f.y - b.y, dl = Math.hypot(dx, dy) || 1, fx = dx / dl, fy = dy / dl;
  return [Math.round(b.x + fx * k - fy * s), Math.round(b.y + fy * k + fx * s)];
}

// Prepara l'operazione OP sullo stato appena creato (mappa già pronta): configurazione e ricerche del nemico (come in
// missione, enemyConfig), ricerche e progetti di partenza del giocatore, le due basi, il boss, la Macchina di Villo
// (per ultima) e l'obiettivo «distruggi il boss».
export function setupOperation(OP) {
  const pl = OP.player || {}, en = OP.enemy || {};
  S.ecfg = enemyConfig(en, S.diff);
  S.ai.waveSize = S.ecfg.w0; S.ai.nextAttack = S.ecfg.first;
  for (const id of en.tech || []) if (TECH_BY[id]) S.tech[E][id] = true;
  for (const id of pl.tech || []) if (TECH_BY[id]) S.tech[P][id] = true;
  const ds = (pl.designs || []).filter(validDesign).map(d => ({ c: d.c, p: d.p, w: d.w }));
  S.designs = ds.length ? ds : DEFAULT_DESIGNS.map(d => ({ ...d }));
  S.res = [pl.res ?? 600, en.res ?? 600];
  S.timeLimit = null;
  const hp = homeOf(P), he = homeOf(E);
  // giocatore: comando, edifici, genieri di lato e mezzi davanti, verso il nemico
  const hqP = makeStruct('hq', P, hp.x - 1, hp.y - 1, true);
  buildBase(P, hp.x, hp.y, he, pl.structs || []);
  const tb = toward(hp, he, 0, 3), tu = toward(hp, he, 3.5, 0);
  spawnUnits(P, tb[0], tb[1], Array(pl.builders ?? 2).fill(null));
  spawnUnits(P, tu[0], tu[1], pl.units || []);
  // nemico: una o più basi
  for (const b of en.bases || []) {
    const cx = b.x ?? he.x, cy = b.y ?? he.y, c = { x: cx, y: cy };
    if (b.hq) makeStruct('hq', E, cx - 1, cy - 1, true);
    const list = [];
    for (const t of ['factory', 'lab', 'depot', 'tower', 'bunker', 'pump']) for (let i = 0; i < (b[t === 'tower' ? 'towers' : t === 'bunker' ? 'bunkers' : t === 'pump' ? 'pumps' : t] || 0); i++) list.push(t);
    buildBase(E, cx, cy, hp, list);
    const eb = toward(c, hp, 0, -3), eu = toward(c, hp, -3, 0);
    spawnUnits(E, eb[0], eb[1], Array(b.builders || 0).fill(null));
    spawnUnits(E, eu[0], eu[1], b.units || []);
  }
  const boss = spawnBoss(OP.boss);
  if (!boss) throw new Error(`Operazione ${OP.id}: il boss ${OP.boss} non ha posto sulla mappa`);
  // Macchina di Villo accanto al comando, fuori dalle caselle dei mezzi di partenza
  const taken = new Set();
  for (const t of formation(tu[0], tu[1], (pl.units || []).length, false)) taken.add(t[0] + t[1] * MW);
  for (const t of formation(tb[0], tb[1], pl.builders ?? 2, false)) taken.add(t[0] + t[1] * MW);
  if (S.hero) { const at = heroSpot(hqP, taken); if (at) makeHero(at[0], at[1]); }
  startObjective({ type: 'boss', eid: boss.id, boss: OP.boss });
}

/* ---------- stato delle operazioni sul dispositivo ---------- */
// Stato reso valido: una voce per ogni operazione di OPERATIONS, { done: booleano, best: secondi interi > 0 o null };
// voci sconosciute e valori sbagliati spariscono. Un valore non riconoscibile vale «nessuna operazione vinta».
export function normalizeOps(ops) {
  const out = {};
  for (const o of OPERATIONS) {
    const v = ops && typeof ops === 'object' ? ops[o.id] : null;
    const b = v && typeof v === 'object' ? Number(v.best) : NaN;
    const best = Number.isFinite(b) && b > 0 ? Math.round(b) : null;
    out[o.id] = { done: !!(v && typeof v === 'object' && v.done) || best != null, best };
  }
  return out;
}
// Nuovo stato dopo la vittoria dell'operazione `id` in `time` secondi di gioco: vinta, e miglior tempo se più basso.
// Un id sconosciuto lascia lo stato com'è (normalizzato); un tempo non valido segna la vittoria senza toccare il
// miglior tempo. Non modifica `ops`.
export function finishOperation(ops, id, time) {
  const out = normalizeOps(ops);
  if (!OPERATION_BY[id]) return out;
  const t = Number(time), cur = out[id];
  const best = Number.isFinite(t) && t > 0 ? Math.max(1, Math.round(t)) : null;
  out[id] = { done: true, best: best == null ? cur.best : cur.best != null && cur.best <= best ? cur.best : best };
  return out;
}
