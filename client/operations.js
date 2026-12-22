// Operazioni speciali sul dispositivo: quali sono vinte e il miglior tempo (localStorage, chiave wz.operazioni), più la
// difficoltà scelta. Le regole (partenza, vittoria, record) sono del motore: OPERATIONS, newGame con { operation },
// finishOperation, normalizeOps. Se il motore non le ha, qui c'è una riserva minima che non tocca il gioco.
// Le operazioni sono tutte aperte fin dall'inizio: la versione di prova (__TUTTO_SBLOCCATO__) non deve fare nulla.
import * as Eng from '../engine/index.js';
import { DIFF } from '../engine/index.js';

const KEY = 'wz.operazioni';
let ops = null, diff = 'normale';
const fn = name => (typeof Eng[name] === 'function' ? Eng[name] : null);
// Elenco delle operazioni del motore (vuoto se il motore non le conosce).
export const operations = () => (Array.isArray(Eng.OPERATIONS) ? Eng.OPERATIONS : []);
export const hasOperations = () => operations().length > 0;
export const opIndex = id => operations().findIndex(o => o.id === id);
// Stato pulito: { [id]: { done, best } } solo per le operazioni che esistono.
function normalize(raw) {
  const n = fn('normalizeOps');
  if (n) { try { return n(raw) || {}; } catch (e) { /* stato illeggibile: si riparte */ } }
  const out = {};
  for (const o of operations()) {
    const r = raw && typeof raw === 'object' ? raw[o.id] : null;
    const best = r && Number.isFinite(+r.best) && +r.best > 0 ? Math.round(+r.best) : null;
    out[o.id] = { done: !!(r && r.done), best };
  }
  return out;
}
function load() {
  let raw = null;
  try { const s = localStorage.getItem(KEY); raw = s ? JSON.parse(s) : null; } catch (e) { raw = null; }
  ops = normalize(raw && typeof raw === 'object' ? raw.ops || raw : null);
  diff = raw && DIFF[raw.diff] ? raw.diff : 'normale';
}
function save() { try { localStorage.setItem(KEY, JSON.stringify({ ops, diff })); } catch (e) { /* archivio non disponibile */ } }
export function getOps() { if (!ops) load(); return ops; }
export function opsDiff() { if (!ops) load(); return diff; }
export function setOpsDiff(d) { if (!DIFF[d]) return; if (!ops) load(); diff = d; save(); }
// Vittoria: segna l'operazione e il record (dal motore, se c'è). Restituisce { record, prev }.
// Tempo dell'operazione in secondi interi, arrotondato come in finishOperation del motore (rapporto, record e
// miglior tempo usano tutti questo).
export const opTime = time => Math.max(1, Math.round(Number(time) || 0));
export function winOperation(id, time) {
  const before = getOps(), prev = before[id] ? before[id].best : null, t = opTime(time);
  const f = fn('finishOperation');
  let next = null;
  if (f) { try { next = f(before, id, t); } catch (e) { next = null; } }
  if (!next) next = { ...before, [id]: { done: true, best: prev == null ? t : Math.min(prev, t) } };
  ops = normalize(next); save();
  return { record: prev == null || t < prev, prev };
}
export function resetOps() { ops = normalize(null); save(); }
// Partita dell'operazione (in pausa sotto il briefing). false se il motore non la conosce.
export function beginOperation(id) {
  if (opIndex(id) < 0) return false;
  const o = operations()[opIndex(id)];
  Eng.newGame(opsDiff(), Number.isFinite(o.seed) ? o.seed : 1989, { operation: id });
  return !!Eng.S && Eng.S.operation === id;
}
// Stato per i test.
export function opsState() { return { ops: getOps(), diff: opsDiff(), list: operations().map(o => o.id), current: Eng.S ? Eng.S.operation || null : null }; }
