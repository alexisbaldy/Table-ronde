// Adaptateur « Table ronde » ↔ Champ de bataille.
// Construit le `ctx` attendu par le jeu (me, players, send, onMessage, save…) à partir de la couche sociale :
// un seul ami (salon « paire »), ou aucun en solo. Messages signés par la plateforme, transportés sous le type 'game'.
import game from './index.js';
import { social, pairChannel, notify, friendName, leaveGame } from '../../social/social.js';
import { put, remove, getAll, kvGet, kvSet } from '../../core/db.js';

const sessions = new Map();
export const getBataille = gid => sessions.get(gid);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

function createSession(g) {
  const me = social.me, opp = g.fp && social.state[g.fp];
  const oppName = opp ? friendName(opp) : '';
  const s = { gid: g.id, g, el: document.createElement('div'), inst: null, dead: false, msg: [], status: [], chain: Promise.resolve() };
  s.el.className = 'btmount-inner'; s.el.style.cssText = 'position:absolute;inset:0';
  const players = g.solo ? [{ fp: me.fp, name: me.name }]
    : g.host ? [{ fp: me.fp, name: me.name }, { fp: g.fp, name: oppName }] : [{ fp: g.fp, name: oppName }, { fp: me.fp, name: me.name }];
  const recId = 'active:' + g.id;

  const ctx = {
    me: { fp: me.fp, name: me.name }, players, isHost: !!(g.host || g.solo), mode: g.mode, gid: g.id, resume: !!g.resume,
    mount: s.el,
    // Les envois partent l'un après l'autre : l'ordre d'émission reste celui du jeu.
    send(to, kind, data) {
      if (s.dead || g.solo || to !== g.fp) return;
      const ch = pairChannel(g.fp); if (!ch) return;
      s.chain = s.chain.then(() => ch.send('game', { gid: g.id, kind: 'bat', k: String(kind), d: data })).catch(() => {});
    },
    onMessage(fn) { s.msg.push(fn); },
    onPlayerStatus(fn) { s.status.push(fn); },
    async save(key, value) {
      if (key === 'campagne') return kvSet('bataille:campagne', value);
      if (key !== 'partie' || !g.host && !g.solo) return;
      const d = value;       // partie reprenable : manche en cours (placement ou combat) seulement
      if (isObj(d) && isObj(d.params) && d.phase !== 'result')
        return put('games', { id: recId, game: 'bataille', gid: g.id, mode: g.mode, fp: g.fp || null, solo: !!g.solo, oppName, moves: [], data: d, at: Date.now() });
      return remove('games', recId);
    },
    async load(key) {
      if (key === 'campagne') { const v = await kvGet('bataille:campagne'); return v === undefined ? null : v; }
      if (key === 'partie') { const r = (await getAll('games')).find(x => x.id === recId); return r ? r.data : null; }
      return null;
    },
    toast() {},
    leave() { leaveGame().then(() => { location.hash = '#/'; }); },
  };
  s.ctx = ctx;
  s.status.emit = (fp, st) => s.status.forEach(fn => { try { fn(fp, st); } catch {} });
  s.start = async () => {
    const inst = await game.start(ctx);
    if (s.dead) { try { inst.destroy(); } catch {} return; }
    s.inst = inst; notify();
  };
  s.destroy = () => { s.dead = true; if (s.inst) { try { s.inst.destroy(); } catch {} s.inst = null; } s.el.remove(); };
  return s;
}

// Branchement sur la couche sociale : on chaîne les crochets déjà posés (échecs) au lieu de les écraser.
const chain = (name, fn) => { const prev = social[name]; social[name] = (...a) => { if (prev) prev(...a); fn(...a); }; };
const mine = g => g && g.game === 'bataille';

chain('onGameStart', g => {
  if (!mine(g)) return;
  const old = sessions.get(g.id); if (old) old.destroy();
  const s = createSession(g); sessions.set(g.id, s);
  s.start().catch(() => { s.destroy(); sessions.delete(g.id); });
});
chain('onGameLeave', g => { if (!mine(g)) return; const s = sessions.get(g.id); if (s) s.destroy(); sessions.delete(g.id); });
chain('onOpponentLeft', g => { const s = mine(g) && sessions.get(g.id); if (s) s.status.emit(g.fp, 'left'); });
chain('onPeerVerified', fp => sessions.forEach(s => { if (s.g.fp === fp) s.status.emit(fp, 'online'); }));
chain('onPresence', (fp, st) => sessions.forEach(s => { if (s.g.fp === fp) s.status.emit(fp, st); }));
chain('onGameMessage', (fp, d) => {
  if (!isObj(d) || d.kind !== 'bat' || typeof d.k !== 'string') return;
  const s = sessions.get(d.gid); if (!s || s.g.solo || fp !== s.g.fp || !isObj(d.d)) return;
  s.msg.forEach(fn => { try { fn(fp, d.k, d.d); } catch {} });
});
