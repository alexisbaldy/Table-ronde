// net.js — Couche réseau, sans DOM. Passe UNIQUEMENT par ctx.send / ctx.onMessage / ctx.onPlayerStatus.
//
// Topologie en étoile : l'hôte (ctx.players[0]) fait autorité. Les clients envoient des INTENTIONS,
// l'hôte les valide avec les mêmes règles que le solo, puis diffuse les actions acceptées.
// Le combat n'est jamais envoyé : chaque appareil le calcule, l'hôte vérifie des empreintes.
//
// Le solo est simplement un hôte sans autre joueur : même code, aucun message envoyé.

import { BUDGETS, DIFFICULTIES, MAP_TYPES } from './rules.js';
import { MAX_START,
  createMatch, applyAction, checkAction, replay, cloneMatch, packUnits, forceStart, stepBattle, stateHash, teamTotals,
  defBase,
} from './sim.js';

export const PROTO = 1;
const FLUSH_MS = 50;          // au plus 20 messages par seconde et par joueur
const CHUNK = 12000;          // morceaux d'environ 12 Ko
const MAX_MSG = 15000;        // marge sous la limite de 16 Ko
const HASH_EVERY = 40;        // empreinte du combat toutes les 2 secondes
const TICK_EVERY = 5;
const CATCHUP_MAX = 100;       // au-delà de 5 s de retard, le client saute directement au présent         // position de l'hôte dans le combat, 4 fois par seconde
const RATE_MAX = 25;          // messages reçus par seconde au-delà desquels on ignore un joueur
const RESEND_MS = 3000;
const HELLO_MS = 2500;

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const jsonLen = v => JSON.stringify(v).length;

// Petit émetteur d'événements partagé par l'hôte et le client.
function emitter() {
  const subs = {};
  return {
    on(name, fn) { (subs[name] ||= []).push(fn); },
    emit(name, ...args) { for (const fn of subs[name] || []) { try { fn(...args); } catch (e) { console.error(e); } } },
  };
}

// ======================================================================
// HÔTE
// ======================================================================

export function createHost(ctx, { now = () => Date.now() } = {}) {
  const ev = emitter();
  const me = ctx.me.fp;
  const lobby = { budget: 'moyen', difficulty: 'normal', seed: 1, mapType: 'aleatoire' };
  let match = null, lastFlush = 0, lastHashTick = -1, saveTimer = 0;
  const peers = new Map();       // fp → { seq, out:[], lastN, times:[], status, snap }
  const status = new Map();      // fp → 'online' | 'unstable' | 'offline' | 'left'
  let snapId = 0;

  for (const p of ctx.players) status.set(p.fp, 'online');

  const humanIndex = fp => (match ? match.params.humans.findIndex(h => h.id === fp) : -1);
  const myIndex = () => humanIndex(me);

  function peer(fp) {
    let p = peers.get(fp);
    if (!p) { p = { seq: 0, out: [], lastN: 0, times: [], snap: null }; peers.set(fp, p); }
    return p;
  }

  // Ce qu'un joueur a le droit de voir : en duel, les placements adverses restent cachés jusqu'au combat.
  function visibleTo(fp, entry) {
    if (!match || match.params.mode !== 'duel') return true;
    const p = humanIndex(fp);
    if (p < 0) return false;
    return match.players[entry.p].team === match.players[p].team;
  }

  function push(fp, item) { if (fp !== me) peer(fp).out.push(item); }
  function pushAll(item) { for (const fp of peers.keys()) push(fp, item); }

  function remotes() { return ctx.players.filter(p => p.fp !== me && status.get(p.fp) !== 'left'); }

  // ---------- Partie ----------

  function setLobby(o) {
    if (o.budget && BUDGETS[o.budget]) lobby.budget = o.budget;
    if (o.difficulty && DIFFICULTIES[o.difficulty]) lobby.difficulty = o.difficulty;
    if (Number.isInteger(o.seed)) lobby.seed = o.seed >>> 0;
    if (MAP_TYPES.includes(o.mapType)) lobby.mapType = o.mapType;
    if (!match || match.phase === 'result') pushAll({ k: 'lobby', l: { ...lobby } });
    ev.emit('change');
  }

  // opts.onlyMe : seul l'hôte joue (campagne, mode libre), les autres regardent.
  // opts.params : paramètres imposés (bataille de campagne) à la place des réglages du salon.
  function newMatch(keepArmy, opts = {}) {
    const prev = match;
    const humans = ctx.players.filter(p => status.get(p.fp) !== 'left' && (!opts.onlyMe || p.fp === me)).slice(0, 4).map(p => ({ id: p.fp, name: p.name }));
    const base = opts.params || { seed: lobby.seed, mode: ctx.mode, budget: lobby.budget, difficulty: lobby.difficulty, mapType: lobby.mapType };
    match = createMatch({ ...base, humans });
    lastHashTick = -1;
    pushAll({ k: 'new', params: match.params });
    if (keepArmy && prev && !match.def) {
      prev.params.humans.forEach((h, pp) => {
        const p = humanIndex(h.id);
        if (p < 0) return;
        for (const u of prev.units) {
          if (u.owner !== pp) continue;
          const r = apply(p, { a: 'place', type: u.type, x: u.x, y: u.y }, null, null);
          const nu = r.ok && match.units[match.units.length - 1];
          if (nu && u.o) apply(p, { a: 'order', id: nu.id, o: u.o }, null, null);
        }
      });
    }
    ev.emit('new'); ev.emit('change'); scheduleSave();
  }

  // Applique une action pour le joueur p (déjà identifié). fromFp/n servent à confirmer ou refuser au client.
  function apply(p, a, fromFp, n, trusted = false) {
    if (!match) return { ok: false, err: 'Aucune partie en cours.' };
    const wasPlacement = match.phase === 'placement';
    const r = applyAction(match, p, a, trusted);
    if (!r.ok) {
      if (fromFp && fromFp !== me) push(fromFp, { k: 'rej', n, err: r.err });
      return r;
    }
    for (const fp of peers.keys()) {
      if (visibleTo(fp, r.entry)) push(fp, fp === fromFp ? { k: 'e', x: r.entry, n } : { k: 'e', x: r.entry });
      else if (fp === fromFp) push(fp, { k: 'ack', n });
    }
    if (r.entry.a === 'ready' || r.entry.a === 'gone' || r.entry.a === 'place' || r.entry.a === 'remove' || r.entry.a === 'clear' || r.entry.a === 'order') {
      pushAll(readyItem());
    }
    if (wasPlacement && match.phase === 'battle') {
      // Liste découpée en morceaux (c: true = la suite arrive) pour rester sous la taille maximale d'un message.
      const all = packUnits(match.units), parts = [];
      let cur = [], size = 0;
      for (const row of all) {
        const len = jsonLen(row);
        if (cur.length && size + len > CHUNK - 1000) { parts.push(cur); cur = []; size = 0; }
        cur.push(row); size += len + 1;
      }
      parts.push(cur);
      // Défense : la dernière partie porte aussi l'état du royaume (vague, château, crédits) au début de la vague.
      parts.forEach((u, i) => pushAll(i < parts.length - 1 ? { k: 'start', u, c: true } : match.def ? { k: 'start', u, b: match.startState.b } : { k: 'start', u }));
      ev.emit('start');
    }
    ev.emit('change'); scheduleSave();
    return r;
  }

  function submit(a) {
    const p = myIndex();
    if (p < 0) return { ok: false, err: 'Vous regardez la partie.' };
    return apply(p, a, me, null);
  }

  // ---------- Combat ----------

  function step() {
    if (!match || match.phase !== 'battle') return;
    stepBattle(match);
    ev.emit('events', match.battle.events);
    const t = match.battle.tick, w = match.battle.wave;
    const waveOver = match.phase === 'placement';      // défense : vague repoussée, retour à la préparation
    if (t % HASH_EVERY === 0 || match.phase === 'result' || waveOver) {
      pushAll(w ? { k: 'h', t, h: stateHash(match), w } : { k: 'h', t, h: stateHash(match) });
      lastHashTick = t;
    } else if (t % TICK_EVERY === 0) pushAll(w ? { k: 't', t, w } : { k: 't', t });   // où en est l'hôte : les clients avancent au même pas
    if (waveOver) { pushAll(readyItem()); ev.emit('wave'); ev.emit('change'); scheduleSave(); return; }
    if (match.phase === 'result') { ev.emit('result'); scheduleSave(); }
    else if (t % 100 === 0) scheduleSave();       // sauvegarde régulière pendant la bataille
  }

  // Qui est prêt, et en duel les totaux de chaque camp (nombre de troupes et crédits dépensés) : le client ne voit pas
  // les placements adverses, mais il peut afficher combien l'adversaire a posé. Jamais les positions.
  function readyItem() {
    const it = { k: 'ready', r: match.ready.slice() };
    if (match.params.mode === 'duel') it.c = teamTotals(match).flat();
    return it;
  }

  // ---------- Instantané (arrivée, reconnexion, désynchronisation) ----------

  function snapshotFor(fp) {
    const base = { v: PROTO, lobby: { ...lobby } };
    if (!match) return { ...base, phase: 'lobby' };
    if (match.phase === 'placement') {
      return { ...base, phase: 'placement', params: match.params,
        journal: match.journal.filter(e => visibleTo(fp, e)), ready: match.ready.slice(),
        c: match.params.mode === 'duel' ? teamTotals(match).flat() : undefined, base: match.def ? match.base : undefined };
    }
    if (match.def) return { ...base, phase: match.phase, params: match.params, units: match.startState.u, base: match.startState.b, tick: match.battle.tick };
    return { ...base, phase: match.phase, params: match.params, units: packUnits(match.battle ? startUnits() : match.units),
      tick: match.battle ? match.battle.tick : 0 };
  }

  // Les troupes telles qu'au début du combat (le combat se recalcule à partir d'elles).
  function startUnits() {
    return match.units;
  }

  function sendSnapshot(fp) {
    const pr = peer(fp);
    const data = JSON.stringify({ ...snapshotFor(fp), s: pr.seq });
    const parts = [];
    for (let i = 0; i < data.length; i += CHUNK) parts.push(data.slice(i, i + CHUNK));
    pr.out = [];                 // tout ce qui était en attente est déjà dans l'instantané
    pr.snap = { id: ++snapId, parts, i: 0 };
  }

  // ---------- Messages reçus ----------

  function rateOk(pr, t) {
    pr.times = pr.times.filter(x => t - x < 1000);
    pr.times.push(t);
    return pr.times.length <= RATE_MAX;
  }

  function onMessage(fp, kind, data) {
    if (fp === me || typeof fp !== 'string' || !ctx.players.some(p => p.fp === fp)) return;
    const pr = peer(fp);
    if (!rateOk(pr, now())) return;
    if (!isObj(data)) return;
    if (kind === 'hello' || kind === 'sync') {
      if (status.get(fp) !== 'left') status.set(fp, 'online');
      sendSnapshot(fp);
      ev.emit('change');
    } else if (kind === 'acts') {
      if (!Array.isArray(data.l) || data.l.length > 30) return;
      const p = humanIndex(fp);
      for (const it of data.l) {
        if (!isObj(it) || !Number.isInteger(it.n) || it.n <= 0 || !isObj(it.a)) continue;
        // Déjà traité (renvoi, par exemple après une resynchronisation) : on le reconfirme pour que le client l'oublie.
        if (it.n <= pr.lastN) { push(fp, { k: 'ack', n: it.n }); continue; }
        // Une intention manque avant celle-ci (message perdu) : on attend qu'elle soit renvoyée, pour garder l'ordre
        // et ne rien sauter (le client renvoie tout ce qui n'est pas confirmé).
        if (pr.lastN && it.n !== pr.lastN + 1) break;
        pr.lastN = it.n;
        if (p < 0) { push(fp, { k: 'rej', n: it.n, err: 'Vous regardez la partie.' }); continue; }
        apply(p, it.a, fp, it.n);
      }
    }
  }

  function onPlayerStatus(fp, st) {
    if (fp === me || !['online', 'unstable', 'offline', 'left'].includes(st)) return;
    const before = status.get(fp);
    status.set(fp, st);
    if (!ctx.players.some(p => p.fp === fp)) return;
    if (st === 'online' && (before === 'offline' || before === 'left')) sendSnapshot(fp); // reconnexion
    if (st === 'left') {
      peers.delete(fp);
      const p = humanIndex(fp);
      if (match && match.phase === 'placement' && p >= 0 && !match.ready[p]) apply(p, { a: 'gone' }, null, null, true);
    }
    ev.emit('status', fp, st); ev.emit('change');
  }

  ctx.onMessage(onMessage);
  ctx.onPlayerStatus(onPlayerStatus);

  // ---------- Envoi régulier (au plus un message toutes les 50 ms par joueur) ----------

  function update() {
    const t = now();
    if (t - lastFlush < FLUSH_MS) return;
    lastFlush = t;
    for (const [fp, pr] of peers) {
      if (status.get(fp) === 'left' || status.get(fp) === 'offline') continue;
      if (pr.snap) {
        const s = pr.snap;
        ctx.send(fp, 'snap', { id: s.id, i: s.i, n: s.parts.length, d: s.parts[s.i] });
        if (++s.i >= s.parts.length) pr.snap = null;
        continue;
      }
      if (!pr.out.length) continue;
      const items = [];
      let size = 40;
      while (pr.out.length) {
        const len = jsonLen(pr.out[0]);
        if (items.length && size + len > MAX_MSG - 200) break;
        items.push(pr.out.shift()); size += len + 1;
      }
      ctx.send(fp, 'batch', { s: pr.seq, i: items });
      pr.seq += items.length;
    }
  }

  // ---------- Sauvegarde (reprise de partie) ----------

  function saveData() {
    if (!match) return { lobby: { ...lobby } };
    if (match.phase === 'placement') return { lobby: { ...lobby }, params: match.params, journal: match.journal, base: match.def ? match.base : undefined };
    if (match.def) return { lobby: { ...lobby }, params: match.params, units: match.startState.u, base: match.startState.b, phase: match.phase, tick: match.battle.tick };
    return { lobby: { ...lobby }, params: match.params, units: packUnits(match.units), phase: match.phase,
      tick: match.battle ? match.battle.tick : 0 };
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    try { Promise.resolve(ctx.save('partie', saveData())).catch(() => {}); } catch {}
  }

  // Recharge une partie sauvegardée. Renvoie true si quelque chose a été repris.
  function restore(data) {
    if (!isObj(data)) return false;
    if (isObj(data.lobby)) setLobby(data.lobby);
    if (!isObj(data.params)) return false;
    try {
      if (Array.isArray(data.journal)) {
        match = replay(data.params, data.journal, isObj(data.base) ? data.base : null);
        // Les joueurs qui ne sont plus là laissent leur armée telle quelle.
        match.params.humans.forEach((h, p) => {
          if (!ctx.players.some(q => q.fp === h.id) && match.phase === 'placement' && !match.ready[p]) apply(p, { a: 'gone' }, null, null, true);
        });
      } else if (Array.isArray(data.units)) {
        match = createMatch(data.params);
        if (!forceStart(match, data.units, isObj(data.base) ? data.base : null)) throw new Error('troupes invalides');
        // On recalcule le combat jusqu'au moment de la sauvegarde, puis il reprend en direct.
        const target = data.phase === 'result' ? Infinity : Math.max(0, data.tick | 0);
        while (match.phase === 'battle' && match.battle.tick < target) stepBattle(match);
      } else return false;
    } catch { match = null; return false; }
    for (const fp of peers.keys()) sendSnapshot(fp);
    ev.emit('new'); ev.emit('change');
    return true;
  }

  function end() {
    saveNow();
    pushAll({ k: 'end' });
    update(); lastFlush = 0; update();
  }

  return {
    isHost: true,
    on: ev.on,
    get match() { return match; },
    get view() { return match; },
    get myIndex() { return myIndex(); },
    get lobby() { return lobby; },
    get ready() { return match ? match.ready : []; },
    get totals() { return match ? teamTotals(match) : null; },
    status,
    setLobby, newMatch, submit, step, update, restore, saveNow, end,
    check(a) { const p = myIndex(); return p < 0 ? 'Vous regardez la partie.' : checkAction(match, p, a); },
    // Pour les tests et le banc d'essai.
    _peers: peers,
  };
}

// ======================================================================
// CLIENT
// ======================================================================

export function createClient(ctx, { now = () => Date.now() } = {}) {
  const ev = emitter();
  const me = ctx.me.fp;
  const hostFp = ctx.players[0].fp;
  let auth = null, view = null, lobby = null, ready = [];
  let foeTotals = null;           // duel : totaux du camp adverse envoyés par l'hôte (les placements restent cachés)
  // Totaux reçus : 4 entiers positifs [troupes, crédits] × 2 camps, sinon rien.
  const readTotals = c => (Array.isArray(c) && c.length === 4 && c.every(v => Number.isInteger(v) && v >= 0 && v < 1e13) ? [[c[0], c[1]], [c[2], c[3]]] : null);
  let expected = -1, synced = false, lastHello = -Infinity, nextN = 0, lastFlush = 0, hostGone = false;
  let startAcc = [];              // début d'une liste « start » découpée en morceaux
  let pending = [];               // intentions envoyées, pas encore confirmées : { n, a, sent }
  let snap = null;                // { id, n, parts }
  const hashes = new Map();       // tick → empreinte locale, pour comparer avec l'hôte
  const hostHashes = new Map();   // tick → empreinte de l'hôte pas encore atteinte ici
  let hostTick = 0;

  const myIndex = () => (auth ? auth.params.humans.findIndex(h => h.id === me) : -1);

  function rebuildView() {
    if (!auth || auth.phase !== 'placement' || !pending.length) { view = auth; return; }
    view = cloneMatch(auth);
    const p = myIndex();
    for (const it of pending) applyAction(view, p, it.a);   // prédiction locale
  }

  function requestSync() {
    if (!synced && now() - lastHello < HELLO_MS) return;
    synced = false; lastHello = now();
    ctx.send(hostFp, expected < 0 ? 'hello' : 'sync', { v: PROTO });
  }

  function hello() { synced = false; lastHello = now(); ctx.send(hostFp, 'hello', { v: PROTO }); }

  function fastForward(t) {
    let n = 0;
    while (auth && auth.phase === 'battle' && auth.battle.tick < t && n++ < 5000) localStep(false);
  }

  function localStep(emitEvents = true) {
    stepBattle(auth);
    const t = auth.battle.tick, waveOver = auth.phase === 'placement';
    // L'empreinte ne se calcule qu'aux étapes où l'hôte envoie la sienne (pas à chaque étape).
    if (t % HASH_EVERY === 0 || auth.phase === 'result' || waveOver) {
      const h = stateHash(auth);
      hashes.set(t, h);
      if (hashes.size > 20) hashes.delete(hashes.keys().next().value);
      if (hostHashes.has(t) && hostHashes.get(t) !== h) { hostHashes.clear(); ev.emit('notice', 'Resynchronisation avec l’hôte…'); requestSync(); }
      hostHashes.delete(t);
    }
    if (emitEvents) ev.emit('events', auth.battle.events);
    if (auth.phase === 'result') ev.emit('result');
    if (waveOver) { pending = []; view = auth; ev.emit('wave'); ev.emit('change'); }
  }
  // Défense : l'hôte a fini la vague avant nous (il est déjà en préparation) : on termine la nôtre d'un coup.
  function finishWave() {
    let n = 0;
    while (auth && auth.def && auth.phase === 'battle' && n++ < 20000) localStep(false);
  }

  // ---------- Éléments du flux de l'hôte ----------

  function applyItem(it) {
    if (!isObj(it)) return true;
    switch (it.k) {
      case 'lobby': if (isObj(it.l)) lobby = it.l; ev.emit('change'); return true;
      case 'new':
        auth = createMatch(it.params); pending = []; ready = auth.ready.slice(); foeTotals = null; hashes.clear(); hostHashes.clear(); hostTick = 0;
        view = auth;
        ev.emit('new'); return true;
      case 'e': {
        if (!auth || !isObj(it.x)) return false;
        finishWave();
        const { p, ...a } = it.x;
        const r = applyAction(auth, p, a, true);
        if (Number.isInteger(it.n)) pending = pending.filter(q => q.n > it.n);
        return r.ok;
      }
      case 'ack': if (Number.isInteger(it.n)) pending = pending.filter(q => q.n > it.n); return true;
      case 'rej':
        if (Number.isInteger(it.n)) pending = pending.filter(q => q.n !== it.n);
        if (typeof it.err === 'string') ev.emit('notice', it.err.slice(0, 120));
        return true;
      case 'ready': if (Array.isArray(it.r)) ready = it.r.map(Boolean); if (it.c !== undefined) foeTotals = readTotals(it.c); return true;
      case 'start':
        if (!auth || !Array.isArray(it.u)) return false;
        if (it.c === true) { if (startAcc.length + it.u.length > MAX_START) return false; startAcc.push(...it.u); return true; }
        const list = startAcc.concat(it.u); startAcc = [];
        if (auth.def && auth.phase === 'battle' && auth.battle.tick > 0) finishWave();
        if (auth.phase === 'placement' || auth.phase === 'battle' && auth.battle.tick === 0) {
          if (!forceStart(auth, list, auth.def && isObj(it.b) ? it.b : null)) return false;
          pending = []; hashes.clear(); hostHashes.clear(); hostTick = 0; view = auth;
          ev.emit('start');
        }
        return true;
      case 't':
      case 'h': {
        if (!auth || !auth.battle || !Number.isInteger(it.t)) return true;
        // Défense : une empreinte d'une autre vague que la nôtre ne se compare pas.
        if (auth.def && (it.w !== auth.battle.wave)) return true;
        hostTick = Math.max(hostTick, it.t);
        // Très en retard (onglet en veille, reconnexion) : on rattrape d'un coup. Sinon, step() rattrape en douceur.
        if (auth.battle.tick < it.t - CATCHUP_MAX) fastForward(it.t - 4);
        if (it.k === 't') return true;
        const mine = hashes.get(it.t);
        if (mine !== undefined) { if (mine !== it.h) { ev.emit('notice', 'Resynchronisation avec l’hôte…'); return false; } }
        else if (auth.battle.tick < it.t && Number.isInteger(it.h)) { hostHashes.set(it.t, it.h); if (hostHashes.size > 20) hostHashes.delete(hostHashes.keys().next().value); }
        return true;
      }
      case 'end': hostGone = true; ev.emit('hostLeft'); return true;
      default: return true;
    }
  }

  function onBatch(data) {
    if (!synced || !Number.isInteger(data.s) || !Array.isArray(data.i)) return;
    if (data.s !== expected) { requestSync(); return; }        // message perdu : on redemande l'état complet
    for (const it of data.i) {
      expected++;
      if (!applyItem(it)) { requestSync(); return; }
    }
    rebuildView(); ev.emit('change');
  }

  function onSnap(data) {
    if (!Number.isInteger(data.id) || !Number.isInteger(data.i) || !Number.isInteger(data.n) || typeof data.d !== 'string') return;
    if (data.n < 1 || data.n > 500 || data.i < 0 || data.i >= data.n) return;
    if (!snap || snap.id !== data.id) snap = { id: data.id, n: data.n, parts: [] };
    snap.parts[data.i] = data.d;
    ev.emit('progress', snap.parts.filter(Boolean).length, snap.n);
    if (snap.parts.filter(Boolean).length < snap.n) return;
    let s;
    try { s = JSON.parse(snap.parts.join('')); } catch { snap = null; return; }
    snap = null;
    restoreSnapshot(s);
  }

  function restoreSnapshot(s) {
    if (!isObj(s) || !Number.isInteger(s.s)) return;
    try {
      lobby = isObj(s.lobby) ? s.lobby : lobby;
      hashes.clear(); hostHashes.clear();
      if (s.phase === 'lobby') auth = null;
      else if (s.phase === 'placement') { auth = replay(s.params, s.journal, isObj(s.base) ? s.base : null); ready = Array.isArray(s.ready) ? s.ready.map(Boolean) : ready; foeTotals = readTotals(s.c); }
      else {
        auth = createMatch(s.params);
        if (!forceStart(auth, s.units, isObj(s.base) ? s.base : null)) throw new Error('troupes invalides');
        fastForward(Math.max(0, s.tick | 0));
        if (s.phase === 'result') while (auth.phase === 'battle') localStep(false);
      }
    } catch (e) {
      console.warn('Instantané invalide', e); auth = null; return;
    }
    // Les intentions encore en attente sont gardées : l'hôte les traitera (ou les a déjà traitées).
    expected = s.s; synced = true;
    rebuildView();
    ev.emit('new'); ev.emit('synced'); ev.emit('change');
  }

  function onMessage(fp, kind, data) {
    if (fp !== hostFp || !isObj(data)) return;    // un client n'écoute que l'hôte
    if (kind === 'batch') onBatch(data);
    else if (kind === 'snap') onSnap(data);
  }

  function onPlayerStatus(fp, st) {
    if (fp === hostFp) {
      if (st === 'left') { hostGone = true; ev.emit('hostLeft'); }
      else if (st === 'online' && !hostGone) hello();
    }
    ev.emit('status', fp, st); ev.emit('change');
  }

  ctx.onMessage(onMessage);
  ctx.onPlayerStatus(onPlayerStatus);

  // ---------- Actions du joueur ----------

  function submit(a) {
    if (hostGone) return { ok: false, err: 'L’hôte a quitté la partie.' };
    const p = myIndex();
    if (!view || p < 0) return { ok: false, err: 'Vous regardez la partie.' };
    const err = checkAction(view, p, a);
    if (err) return { ok: false, err };
    pending.push({ n: ++nextN, a, sent: 0 });
    rebuildView(); ev.emit('change');
    return { ok: true };
  }

  function update() {
    const t = now();
    if (hostGone) return;
    if (!synced && t - lastHello > HELLO_MS) hello();
    if (t - lastFlush < FLUSH_MS) return;
    lastFlush = t;
    const due = pending.filter(q => !q.sent || t - q.sent > RESEND_MS).slice(0, 30);
    if (due.length && synced) {
      for (const q of due) q.sent = t;
      ctx.send(hostFp, 'acts', { l: due.map(q => ({ n: q.n, a: q.a })) });
    }
  }

  function step() {
    if (!auth || auth.phase !== 'battle') return;
    // On ne prend pas plus d'une seconde d'avance sur l'hôte.
    if (hostTick && auth.battle.tick > hostTick + 20) return;
    localStep(true);
    // Un peu en retard sur l'hôte : une étape de plus de temps en temps, pour le rejoindre sans saut visible.
    if (auth.phase === 'battle' && hostTick - auth.battle.tick > 6 && auth.battle.tick % 2 === 0) localStep(true);
  }

  hello();

  return {
    isHost: false,
    on: ev.on,
    get match() { return auth; },
    get view() { return view; },
    get myIndex() { return myIndex(); },
    get lobby() { return lobby; },
    get ready() { return ready; },
    // Totaux de chaque camp. Le sien vient de ce qu'on voit (prédictions comprises) ; en duel, celui de l'adversaire vient de l'hôte.
    get totals() {
      if (!view) return null;
      const t = teamTotals(view), p = myIndex();
      if (view.params.mode === 'duel' && p >= 0) { const foe = 1 - view.players[p].team; t[foe] = foeTotals ? foeTotals[foe] : t[foe]; }
      return t;
    },
    get synced() { return synced; },
    get hostGone() { return hostGone; },
    get pendingCount() { return pending.length; },
    submit, step, update,
    check(a) { const p = myIndex(); return !view || p < 0 ? 'Vous regardez la partie.' : checkAction(view, p, a); },
  };
}
