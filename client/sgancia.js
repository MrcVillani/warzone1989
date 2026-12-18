// Ordine «Sgancia» del bombardiere strategico: scelta del punto e conferma. La regola (volo, sgancio, danni) è del
// motore (orderNuke); qui solo il modo di mira.
//   Computer: il cerchio del danno e dell'area radioattiva segue il puntatore, il clic sgancia; Esc o clic destro
//   annullano.
//   Disposizione B (telefono): il mirino parte al centro della mappa, un tocco lo sposta (o lo si trascina), poi ✓ o ✕
//   sulla barra in basso, come per piazzare un edificio. Con tuoi edifici nel raggio l'avviso «Colpirai anche i tuoi».
import { P, S, ent, orderNuke, MW, MH, TILE, clamp } from '../engine/index.js';
import { ui, cam, view } from './state.js';
import { selUnits, setSel } from './selection.js';
import { screenToWorld, mark } from './render.js';
import { toast } from './ui.js';
import { uiSfx } from './audio.js';
import { layout } from './layout.js';
import { aimInfo } from './nuke.js';
import { closeDrawer } from './drawer.js';

// Bombardieri del giocatore che possono ancora sganciare.
export const readyBombers = () => S ? S.ents.filter(e => !e.dead && e.kind === 'unit' && e.owner === P && e.bomber && !e.spent) : [];
// Quello da usare: il primo selezionato, altrimenti il primo in campo.
function pick() { const sel = selUnits().find(u => u.bomber && !u.spent); return sel || readyBombers()[0] || null; }

// Accende o spegne il modo di mira. false (con un avviso) se non c'è un bombardiere pronto.
export function toggleNuke() {
  if (!S) return false;
  if (ui.nuke) { cancelNuke(); return true; }
  const b = pick();
  if (!b) { toast('Nessun bombardiere strategico pronto: si produce all’aeroporto.', 'warn'); return false; }
  if (!ui.sel.includes(b.id)) setSel([b.id]);
  ui.placing = null; ui.ghost = null; ui.amove = false; ui.key = '';
  if (layout.b) closeDrawer();
  ui.nuke = b.id;
  ui.aim = layout.b ? screenToWorld(view.cw / 2, view.ch / 2) : null;
  return true;
}
export function cancelNuke() { ui.nuke = 0; ui.aim = null; }
// Il bombardiere scelto non c'è più (abbattuto, già sganciato): il modo di mira si chiude da solo.
export function nukeAlive() {
  if (!ui.nuke) return false;
  const b = ent(ui.nuke);
  if (!b || b.dead || b.spent) { cancelNuke(); return false; }
  return true;
}
// Sgancia sul punto (x, y) in pixel del mondo.
export function confirmNuke(x, y) {
  if (!nukeAlive()) return false;
  const ok = orderNuke(P, ui.nuke, x, y);
  if (ok) { mark(x, y, '#ff4a3a'); uiSfx('ordAttack'); cancelNuke(); }
  return ok;
}
// Telefono: mirino spostato con un tocco o trascinato.
export function moveAim(wx, wy) { if (ui.aim) { ui.aim.x = clamp(wx, 0, MW * TILE); ui.aim.y = clamp(wy, 0, MH * TILE); } }
export function nearAim(px, py) {
  if (!ui.nuke || !ui.aim) return false;
  const sx = (ui.aim.x - cam.x) * cam.z, sy = (ui.aim.y - cam.y) * cam.z;
  return Math.hypot(px - sx, py - sy) < 56;
}
// Testo della barra di conferma (telefono): che cosa colpisce il punto scelto.
export function aimText() {
  const i = ui.aim ? aimInfo(ui.aim.x, ui.aim.y) : { structs: [], units: 0, mine: false };
  const n = i.structs.length;
  return { bad: i.mine, why: i.mine ? `Colpirai anche i tuoi: ${n} ${n === 1 ? 'edificio' : 'edifici'}${i.units ? ` e ${i.units} ${i.units === 1 ? 'mezzo' : 'mezzi'}` : ''}` : i.units ? `Nel raggio anche ${i.units} ${i.units === 1 ? 'tuo mezzo' : 'tuoi mezzi'}` : 'Sposta il mirino, poi ✓' };
}
