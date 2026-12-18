// Campagna sul dispositivo: lettura e salvataggio in localStorage (chiave wz.campagna). Le regole del passaggio tra
// missioni sono nel motore (engine/campaign.js); qui solo l'archivio e la difficoltà scelta dal giocatore.
import * as Eng from '../engine/index.js';
import { DIFF, MISSIONS, newCampaign, normalizeCampaign } from '../engine/index.js';

const KEY = 'wz.campagna';
let camp = null, diff = 'normale';

// Versione di prova (build con WZ_TUTTO_SBLOCCATO=1, vedi scripts/build.mjs): la prima volta su questo dispositivo la
// campagna salvata, se non è già tutta vinta, diventa quella completata del motore (completeCampaign: tutte le
// missioni, le ricerche, la Macchina di Villo e i veterani). Una sola volta (chiave TRIAL_KEY): «Ricomincia la
// campagna» resta possibile e non si annulla al riavvio.
export const TRIAL = typeof __TUTTO_SBLOCCATO__ !== 'undefined' && __TUTTO_SBLOCCATO__;
const TRIAL_KEY = 'wz.provaSbloccata';
export const TRIAL_NOTE = 'Versione di prova: campagna completata, tutte le missioni sbloccate.';
let trialDone = false;
function trialUnlock() {
  const complete = Eng.completeCampaign;
  if (typeof complete !== 'function') return;
  try { if (localStorage.getItem(TRIAL_KEY)) return; } catch (e) { return; }
  if (camp.done.length < MISSIONS.length) { camp = normalizeCampaign(complete(camp)); save(); trialDone = true; }
  try { localStorage.setItem(TRIAL_KEY, '1'); } catch (e) { /* archivio non disponibile */ }
}
// true una volta sola, se all'avvio la campagna è appena stata completata dalla versione di prova (per l'avviso).
export function trialJustApplied() { if (!camp) load(); const r = trialDone; trialDone = false; return r; }

// Legge la campagna salvata; un valore mancante, illeggibile o non valido diventa una campagna nuova.
function load() {
  let raw = null;
  try { const s = localStorage.getItem(KEY); raw = s ? JSON.parse(s) : null; } catch (e) { raw = null; }
  camp = normalizeCampaign(raw);
  diff = raw && typeof raw === 'object' && DIFF[raw.diff] ? raw.diff : 'normale';
  if (TRIAL) trialUnlock();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...camp, diff })); } catch (e) { /* archivio non disponibile */ }
}
export function getCampaign() { if (!camp) load(); return camp; }
export function setCampaign(c) { camp = normalizeCampaign(c); save(); return camp; }
export function resetCampaign() { camp = newCampaign(); save(); return camp; }
export function campaignDiff() { if (!camp) load(); return diff; }
export function setCampaignDiff(d) { if (!DIFF[d]) return; if (!camp) load(); diff = d; save(); }
