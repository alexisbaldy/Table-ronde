// Partie d'échecs entre deux joueurs. Les DEUX côtés appliquent les règles (chess.js) : rien n'est cru sur parole.
// L'hôte (celui qui invite) tranche en cas de désaccord ; chacun garde l'historique pour reprendre plus tard.
// Pendules : chaque côté compte son propre temps ; le temps annoncé par l'adversaire est borné (anti-triche).
import { Chess } from '../../../vendor/chess.js';
import { social, pairChannel, notify, say, friendName } from '../../social/social.js';
import { put, remove, getAll } from '../../core/db.js';
import { getMode } from '../registry.js';

const sessions = new Map();
const KINDS = ['start', 'move', 'sync_request', 'sync', 'resign', 'draw_offer', 'draw_accept', 'draw_decline', 'rematch_offer', 'rematch_accept', 'timeout', 'flag_claim', 'flag_reject'];
const RESULTS = ['checkmate', 'stalemate', 'repetition', 'material', 'fifty', 'resign', 'agreement', 'timeout'];
const TOL = 2000;          // marge acceptée entre le temps annoncé et notre estimation (latence réseau)
const GRACE = 3000;        // délai avant de réclamer une victoire au temps
const CLAIM_WAIT = 5000;   // sans réponse à une réclamation : adversaire injoignable
const prefix = (a, b) => a.length <= b.length && a.every((x, i) => b[i] === x);
export const getSession = gid => sessions.get(gid);

export class ChessSession {
  constructor(g, me) {
    Object.assign(this, { g, me, gid: g.id, oppFp: g.fp, host: !!g.host });
    this.chess = new Chess(); this.whiteFp = null; this.status = 'waiting'; this.result = null;
    this.drawOffer = null; this.rematch = null; this.notice = ''; this.ui = { sel: null, promo: null };
    this.paused = false; this.claimAt = null; this.timer = null;
    this.setMode(g.mode); this.resetClocks();
  }
  get myColor() { return this.whiteFp ? (this.whiteFp === this.me.fp ? 'w' : 'b') : null; }
  get blackFp() { return this.whiteFp === this.me.fp ? this.oppFp : this.me.fp; }
  get oppName() { const f = social.state[this.oppFp]; return f ? friendName(f) : '?'; }
  get history() { return this.chess.history(); }
  send(kind, data = {}) { const ch = pairChannel(this.oppFp); if (ch) ch.send('game', { gid: this.gid, kind, ...data }).catch(() => {}); }

  // ---- pendules ----
  setMode(id) { this.mode = getMode('chess', id); if (this.mode.base > 0 && !this.timer) this.timer = setInterval(() => this.tick(), 250); }
  resetClocks() { this.rem = { w: this.mode.base * 1000, b: this.mode.base * 1000 }; this.stamp = Date.now(); this.claimAt = null; }
  setClocks(c) { if (c && [c.w, c.b].every(v => Number.isFinite(v) && v >= 0 && v <= 864e5)) { this.rem = { w: c.w, b: c.b }; this.stamp = Date.now(); } }
  // Les 2 premiers coups (un par camp) ne sont pas chronométrés.
  isRunning() { return this.status === 'playing' && this.mode.base > 0 && !this.paused && this.history.length >= 2; }
  remaining(c) { let v = this.rem[c]; if (this.isRunning() && this.chess.turn() === c) v -= Date.now() - this.stamp; return v; }
  clockMs(c) { return Math.max(0, this.remaining(c)); }
  pause() { if (this.isRunning()) { const t = this.chess.turn(); this.rem[t] = this.remaining(t); } this.stamp = Date.now(); this.paused = true; }
  destroy() { clearInterval(this.timer); this.timer = null; }
  clockCtx() { const mover = this.chess.turn(), was = this.isRunning(); return { mover, was, est: was ? this.remaining(mover) : 0 }; }
  clockAfterMove(ctx, reported) {
    if (ctx.was) {
      let r = ctx.est + this.mode.inc * 1000;
      if (reported !== undefined) { const t = Number(reported); if (Number.isFinite(t)) r = Math.min(Math.max(0, t), r + TOL); }   // jamais plus que notre estimation + marge
      this.rem[ctx.mover] = Math.max(0, r);
    }
    this.stamp = Date.now(); this.claimAt = null;
  }
  loseOnTime() { if (this.status !== 'playing') return; this.send('timeout'); this.finish({ type: 'timeout', winner: this.oppFp }); }
  tick() {
    if (!this.isRunning()) { this.claimAt = null; return; }
    const t = this.chess.turn();
    if (t === this.myColor) { if (this.remaining(t) <= 0) this.loseOnTime(); return; }
    if (this.claimAt) { if (Date.now() - this.claimAt > CLAIM_WAIT) this.finish({ type: 'timeout', winner: this.me.fp }); return; }
    if (this.remaining(t) <= -GRACE) { this.claimAt = Date.now(); this.send('flag_claim'); }
  }

  async begin() {
    const rec = (await getAll('games')).find(r => r.id === 'active:' + this.gid);
    if (rec && this.g.resume) { if (rec.mode) this.setMode(rec.mode); this.load(rec.whiteFp, rec.moves, rec.clock); }
    if (this.host) { if (this.status === 'waiting') this.startNew(Math.random() < 0.5 ? this.me.fp : this.oppFp); else this.sendSync(); }
    notify();
  }
  // Reconstruit une partie en rejouant chaque coup avec les règles : un historique truqué est refusé.
  load(whiteFp, moves, clock) {
    const c = new Chess();
    try { for (const m of moves) c.move(String(m)); } catch { return false; }
    this.chess = c; this.whiteFp = whiteFp; this.status = 'playing'; this.result = null; this.drawOffer = this.rematch = null; this.ui = { sel: null, promo: null };
    this.resetClocks(); this.setClocks(clock); this.checkEnd(); return true;
  }
  startNew(whiteFp) {
    this.chess = new Chess(); this.whiteFp = whiteFp; this.status = 'playing'; this.result = null; this.paused = false;
    this.drawOffer = this.rematch = null; this.notice = ''; this.ui = { sel: null, promo: null }; this.resetClocks();
    if (this.host) this.send('start', { white: whiteFp, mode: this.mode.id });
    this.save(); notify();
  }

  // ---- coups locaux ----
  tryMove(from, to, promotion) {
    if (this.status !== 'playing' || this.chess.turn() !== this.myColor) return false;
    const ctx = this.clockCtx(); if (ctx.was && ctx.est <= 0) { this.loseOnTime(); return false; }
    let m; try { m = this.chess.move({ from, to, promotion }); } catch { return false; }   // illégal : refusé
    this.drawOffer = null; this.ui = { sel: null, promo: null };
    this.clockAfterMove(ctx);
    this.send('move', { n: this.history.length, san: m.san, ...(this.mode.base ? { t: Math.round(this.rem[ctx.mover]) } : {}) });
    this.afterMove(); return true;
  }
  afterMove() { this.checkEnd(); this.save(); notify(); }
  checkEnd() {
    const c = this.chess; if (!c.isGameOver() || this.status === 'over') return false;
    const r = c.isCheckmate() ? { type: 'checkmate', winner: c.turn() === 'w' ? this.blackFp : this.whiteFp }
      : c.isStalemate() ? { type: 'stalemate' } : c.isThreefoldRepetition() ? { type: 'repetition' }
      : c.isInsufficientMaterial() ? { type: 'material' } : { type: 'fifty' };
    this.finish(r); return true;
  }
  finish(result) {
    if (this.status === 'over') return;
    for (const c of ['w', 'b']) this.rem[c] = Math.max(0, this.remaining(c));   // fige les pendules
    this.status = 'over'; this.result = { winner: null, ...result }; this.drawOffer = null; this.claimAt = null; this.ui = { sel: null, promo: null };
    remove('games', 'active:' + this.gid).catch(() => {});
    put('games', { id: `done:${this.gid}:${Date.now()}`, game: 'chess', mode: this.mode.id, fp: this.oppFp, oppName: this.oppName, whiteFp: this.whiteFp, moves: this.history, result: this.result, at: Date.now() }).catch(() => {});
    notify();
  }
  save() {
    if (this.status !== 'playing') return;
    put('games', { id: 'active:' + this.gid, game: 'chess', gid: this.gid, mode: this.mode.id, clock: { w: Math.round(this.remaining('w')), b: Math.round(this.remaining('b')) }, fp: this.oppFp, oppName: this.oppName, whiteFp: this.whiteFp, moves: this.history, at: Date.now() }).catch(() => {});
  }

  // ---- actions de la partie ----
  resign() { if (this.status !== 'playing') return; this.send('resign'); this.finish({ type: 'resign', winner: this.oppFp }); }
  offerDraw() { if (this.status !== 'playing' || this.drawOffer) return; this.drawOffer = 'me'; this.send('draw_offer'); notify(); }
  acceptDraw() { if (this.drawOffer !== 'them') return; this.send('draw_accept'); this.finish({ type: 'agreement' }); }
  declineDraw() { if (this.drawOffer !== 'them') return; this.drawOffer = null; this.send('draw_decline'); notify(); }
  offerRematch() { if (this.status !== 'over' || this.rematch) return; this.rematch = 'me'; this.send('rematch_offer'); notify(); }
  acceptRematch() { if (this.rematch !== 'them') return; this.rematch = null; if (this.host) this.startNew(this.blackFp); else { this.send('rematch_accept'); notify(); } }

  // ---- réseau ----
  receive(d) {
    switch (d.kind) {
      case 'start': return this.onStart(d);
      case 'move': return this.onMove(d);
      case 'sync_request': return this.host && this.sendSync();
      case 'sync': return this.onSync(d);
      case 'resign': if (this.status === 'playing') this.finish({ type: 'resign', winner: this.me.fp }); return;
      case 'timeout': if (this.status === 'playing') this.finish({ type: 'timeout', winner: this.me.fp }); return;   // il reconnaît avoir perdu au temps
      case 'flag_claim':
        if (this.isRunning() && this.chess.turn() === this.myColor) { if (this.remaining(this.myColor) <= GRACE) this.loseOnTime(); else this.send('flag_reject', { t: Math.round(this.remaining(this.myColor)) }); }
        return;
      case 'flag_reject':
        this.claimAt = null; if (this.isRunning() && Number.isFinite(d.t) && d.t > 0 && d.t <= 864e5) { this.rem[this.chess.turn()] = d.t; this.stamp = Date.now(); } return;
      case 'draw_offer': if (this.status === 'playing') { this.drawOffer = 'them'; say(`${this.oppName} propose la nulle`); notify(); } return;
      case 'draw_accept': if (this.drawOffer === 'me' && this.status === 'playing') this.finish({ type: 'agreement' }); return;
      case 'draw_decline': if (this.drawOffer === 'me') { this.drawOffer = null; say(`${this.oppName} refuse la nulle`); notify(); } return;
      case 'rematch_offer': if (this.status !== 'over') return; if (this.rematch === 'me' && this.host) return this.startNew(this.blackFp);
        this.rematch = 'them'; say(`${this.oppName} propose de rejouer`); notify(); return;
      case 'rematch_accept': if (this.host && this.status === 'over' && this.rematch === 'me') this.startNew(this.blackFp); return;
    }
  }
  validWhite(fp) { return fp === this.me.fp || fp === this.oppFp; }
  onStart(d) {
    if (this.host || !this.validWhite(d.white) || !(this.status === 'waiting' || this.status === 'over')) return;
    const m = getMode('chess', d.mode, true); if (m) this.setMode(m.id);
    this.chess = new Chess(); this.whiteFp = d.white; this.status = 'playing'; this.result = null; this.paused = false; this.drawOffer = this.rematch = null; this.notice = ''; this.ui = { sel: null, promo: null };
    this.resetClocks(); this.save(); notify();
  }
  onMove(d) {
    if (this.status !== 'playing' || !this.whiteFp) return;
    if (this.chess.turn() === this.myColor) return this.requestSync();           // ce n'est pas son tour
    const n = this.history.length;
    if (!Number.isInteger(d.n) || d.n <= n) return;                              // doublon déjà appliqué
    if (d.n > n + 1) return this.requestSync();                                  // coup manquant
    const ctx = this.clockCtx();
    try { this.chess.move(String(d.san)); } catch { this.notice = 'Coup illégal reçu : ignoré.'; say(this.notice); return this.requestSync(); }
    this.clockAfterMove(ctx, d.t); this.drawOffer = null; this.afterMove();
  }
  requestSync() { if (this.host) this.sendSync(); else this.send('sync_request'); }
  sendSync() { if (this.whiteFp) this.send('sync', { white: this.whiteFp, moves: this.history, result: this.result, mode: this.mode.id, clock: { w: Math.round(this.remaining('w')), b: Math.round(this.remaining('b')) } }); }
  onSync(d) {
    if (this.host || !this.validWhite(d.white) || !Array.isArray(d.moves) || d.moves.length > 600) return;
    const t = new Chess(); try { for (const m of d.moves) t.move(String(m)); } catch { this.notice = 'Historique reçu invalide : ignoré.'; return notify(); }
    const mine = this.history, theirs = t.history();
    if (this.whiteFp === d.white && this.status === 'playing' && theirs.length < mine.length && prefix(theirs, mine)) {   // je suis en avance : je renvoie mes coups
      for (let i = theirs.length; i < mine.length; i++) this.send('move', { n: i + 1, san: mine[i] });
      return;
    }
    if (this.status === 'over' && !d.result && theirs.length === 0) return;      // revanche déjà finie ici, pas encore là-bas
    const m = getMode('chess', d.mode, true); if (m) this.setMode(m.id);
    this.chess = t; this.whiteFp = d.white; this.result = null; this.status = 'playing'; this.paused = false; this.drawOffer = null; this.ui = { sel: null, promo: null };
    this.resetClocks(); this.setClocks(d.clock);
    const r = d.result; if (r && RESULTS.includes(r.type) && [null, undefined, this.me.fp, this.oppFp].includes(r.winner)) this.finish({ type: r.type, winner: r.winner || null }); else this.checkEnd();
    this.save(); notify();
  }
  reconnected() { if (this.host) this.sendSync(); else this.send('sync_request'); }
}

export function resultText(s) {
  const r = s.result; if (!r) return ''; const me = r.winner === s.me.fp, opp = s.oppName;
  return { checkmate: me ? 'Échec et mat : tu as gagné !' : `Échec et mat : ${opp} a gagné.`,
    resign: me ? `${opp} a abandonné : tu as gagné.` : 'Tu as abandonné.',
    timeout: me ? `${opp} n'a plus de temps : tu as gagné !` : 'Temps écoulé : tu as perdu.',
    stalemate: 'Pat : match nul.', repetition: 'Nulle par triple répétition.', material: 'Nulle : matériel insuffisant.',
    fifty: 'Nulle : règle des 50 coups.', agreement: 'Nulle par accord mutuel.' }[r.type] || 'Partie terminée.';
}

// Branchement sur la couche sociale (session créée au démarrage de la partie, messages filtrés par adversaire).
social.onGameStart = g => {
  if (g.game !== 'chess') return;
  const old = sessions.get(g.id); if (old) old.destroy();
  const s = new ChessSession(g, social.me); sessions.set(g.id, s); s.begin();
};
social.onGameLeave = g => { const s = sessions.get(g.id); if (s) { s.save(); s.destroy(); } sessions.delete(g.id); };
social.onOpponentLeft = g => { const s = sessions.get(g.id); if (s) s.pause(); };       // l'ami quitte : les pendules s'arrêtent
social.onGameMessage = (fp, d) => { const s = d && sessions.get(d.gid); if (s && fp === s.oppFp && KINDS.includes(d.kind)) s.receive(d); };
social.onPeerVerified = fp => sessions.forEach(s => { if (s.oppFp === fp) s.reconnected(); });
