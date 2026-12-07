// sim.js — Logique de la partie, sans DOM, entièrement déterministe.
// Une partie = paramètres (graine, mode, budget, joueurs) + journal des actions de placement.
// Le combat se calcule ensuite tout seul, étape par étape, avec des nombres entiers uniquement.

import {
  UNITS, UNIT_ORDER, HERO, DEFENSE, WALLS, BUDGETS, DIFFICULTIES, TILE, HALF, MAP_W, MAP_H, T_FOREST, T_FORD, MAP_TYPES,
  BATTLE_MAX_TICKS, TICK_RATE, generateMap, setMapSize, isGiant, GIANT, THEMES, zoneFor, inZone, planBotArmy, mix, isUnitType, passable, BOSS_MAPS,
} from './rules.js';

export const MAX_UNITS_PER_PLAYER = 150;
// Cartes géantes : argent et effectif illimités (seule la taille de la zone limite le nombre de troupes).
export const GIANT_FREE_BUDGET = 1e9;
export const GIANT_BOT_CAP = 800;        // armée ennemie d'une carte géante, au plus
export const MAX_START = 4 * 100 * 150 + GIANT_BOT_CAP;   // troupes au plus dans la liste de départ (4 zones pleines + l'ennemi)
export const MAX_PATH = 8;               // points d'une flèche de manœuvre
export const HOLD_MIN = 1, HOLD_MAX = 60;     // durée de l'ordre « tenir la position », en secondes (curseur)
const SEP = 600;                 // distance minimale entre deux troupes
const FIELD_EVERY = 10;          // recalcul des chemins toutes les 10 étapes
const INF = 1 << 30;

// Améliorations possibles d'un type de troupe (campagne), avec leurs bornes.
// hp/dmg/spd : % en plus ; rng : portée en plus ; cd : % de recharge en moins ; red : % de dégâts subis en moins ;
// rred : idem contre les tirs ; form : idem si 2 alliés sont collés ; regen : PV par seconde ; pierce : % de dégâts
// au 2e ennemi traversé ; burn : PV brûlés par seconde pendant 4 s ; stun : étapes d'étourdissement ; thorns : % des
// coups de cavalerie renvoyés ; taunt : attire les ennemis proches ; gheal : % de soin aux voisins du soigné ;
// aura : PV par seconde aux alliés à 3 cases ; csplash : la charge frappe autour ; cstun : la charge étourdit.
// acc : points de pourcentage de flèches ratées en moins (archers et tours).
export const MOD_KEYS = { acc: 30, hp: 300, dmg: 300, rng: 3000, cd: 60, spd: 100, red: 60, rred: 80, form: 60, regen: 20,
  pierce: 100, burn: 20, stun: 60, thorns: 100, taunt: 1, gheal: 100, aura: 10, csplash: 1, cstun: 60 };
const ZERO_MOD = Object.freeze(Object.fromEntries(Object.keys(MOD_KEYS).map(k => [k, 0])));
function normalizeMod(o) {
  const v = {}; let any = false;
  for (const [k, max] of Object.entries(MOD_KEYS)) {
    const x = o && Number.isInteger(o[k]) ? Math.max(0, Math.min(max, o[k])) : 0;
    v[k] = x; if (x) any = true;
  }
  return any ? v : null;
}

// ---------- Création de la partie ----------

export function normalizeParams(p) {
  const humans = Array.isArray(p.humans) ? p.humans.slice(0, p.mode === 'defense' ? 2 : 4).map(h => ({ id: String(h.id), name: String(h.name || 'Joueur').slice(0, 24) })) : [];
  if (!humans.length) humans.push({ id: 'moi', name: 'Joueur' });
  let mapType = MAP_TYPES.includes(p.mapType) || BOSS_MAPS.includes(p.mapType) ? p.mapType : 'aleatoire';
  if (p.mode === 'defense' && (isGiant(mapType) || BOSS_MAPS.includes(mapType))) mapType = 'aleatoire';   // défense : cartes normales
  setMapSize(mapType);           // la taille de la carte borne les positions reçues (troupes imposées)
  return {
    seed: (Number(p.seed) >>> 0),
    mode: p.mode === 'duel' ? 'duel' : p.mode === 'defense' ? 'defense' : 'coop',
    budget: Object.prototype.hasOwnProperty.call(BUDGETS, p.budget) ? p.budget : 'moyen',
    difficulty: Object.prototype.hasOwnProperty.call(DIFFICULTIES, p.difficulty) ? p.difficulty : 'normal',
    mapType,
    theme: THEMES.includes(p.theme) ? p.theme : 'village',
    humans,
    camp: p.mode === 'defense' ? null : normalizeCamp(p.camp),
  };
}

// Règles d'une bataille de campagne : crédits, effectif maximal, troupes débloquées, améliorations,
// et armée ennemie imposée. Tout est borné : ces paramètres peuvent venir du réseau (spectateurs).
function normalizeCamp(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const int = (v, a, b, d) => (Number.isInteger(v) ? Math.max(a, Math.min(b, v)) : d);
  const obj = o => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
  const allowed = Array.isArray(c.allowed) ? UNIT_ORDER.filter(t => c.allowed.includes(t)) : [];
  if (!allowed.length) allowed.push('fantassin');
  const up = {}, cu = obj(c.up);
  for (const t of UNIT_ORDER) { const v = normalizeMod(obj(cu[t])); if (v) up[t] = v; }
  const f = obj(c.foe), fw = obj(f.w), w = {};
  for (const t of UNIT_ORDER) { const v = int(fw[t], 0, 100, 0); if (v) w[t] = v; }
  if (!Object.keys(w).length) w.fantassin = 1;
  // Troupes ennemies placées à la main (batailles de boss) : [type, x, y].
  const fixed = Array.isArray(f.fixed) ? f.fixed.slice(0, 40).filter(r => Array.isArray(r) && r.length === 3 && isUnitType(r[0]) &&
    Number.isInteger(r[1]) && Number.isInteger(r[2]) && r[1] >= 0 && r[2] >= 0 && r[1] < MAP_W && r[2] < MAP_H).map(r => [r[0], r[1], r[2]]) : [];
  return {
    level: int(c.level, 0, 99, 0), budget: int(c.budget, 10, 5000, 100), maxUnits: int(c.maxUnits, 1, MAX_UNITS_PER_PLAYER, 10),
    allowed, up, orders: int(c.orders, 0, 3, 0),
    foe: { name: String(f.name || 'ennemie').slice(0, 60), budget: int(f.budget, 10, 5000, 100), w, fixed,
      hp: int(f.hp, 0, 200, 0), dmg: int(f.dmg, 0, 200, 0) },
  };
}

function buildPlayers(params) {
  const giant = isGiant(params.mapType);
  // Carte géante : les joueurs ont un trésor illimité ; la taille d'armée choisie règle celle de l'ennemi (× 8).
  const B = BUDGETS[params.budget] * (giant ? GIANT.foe : 1);
  const list = [];
  if (params.mode === 'duel' && params.humans.length >= 2) {
    params.humans.forEach((h, i) => list.push({ id: h.id, name: h.name, team: i % 2, bot: false }));
  } else {
    params.humans.forEach(h => list.push({ id: h.id, name: h.name, team: 0, bot: false }));
    list.push({ id: 'bot', name: 'Armée ennemie', team: 1, bot: true });
  }
  const camp = params.camp;
  if (camp) {
    const foeUp = {};
    for (const t of UNIT_ORDER) foeUp[t] = normalizeMod({ hp: camp.foe.hp, dmg: camp.foe.dmg }) || ZERO_MOD;
    for (const p of list) {
      if (p.bot) p.mod = foeUp;
      else { p.mod = camp.up; p.allowed = camp.allowed; p.maxUnits = camp.maxUnits; p.orders = camp.orders; }
    }
  }
  const sizes = [0, 1].map(t => list.filter(p => p.team === t).length);
  const maxSize = Math.max(sizes[0], sizes[1]);
  for (const t of [0, 1]) {
    list.filter(p => p.team === t).forEach((p, slot) => {
      p.slot = slot;
      p.zone = zoneFor(t, slot, sizes[t]);
      p.budget = params.mode === 'defense' ? (p.bot ? 0 : DEFENSE.start) : camp ? (p.bot ? camp.foe.budget : camp.budget) : p.bot
        ? Math.floor(B * params.humans.length * DIFFICULTIES[params.difficulty] / 100)
        : giant ? GIANT_FREE_BUDGET : Math.floor(B * maxSize / sizes[t]);
    });
  }
  return list;
}

// Effectif maximal d'un joueur : celui de la campagne, sinon 80 (aucune limite sur une carte géante).
export function unitCap(m, p) {
  return m.players[p].maxUnits || (isGiant(m.params.mapType) || m.params.mode === 'defense' ? Infinity : MAX_UNITS_PER_PLAYER);
}

export function createMatch(rawParams) {
  const params = normalizeParams(rawParams);
  const m = {
    params,
    seed: params.seed,
    map: generateMap(params.seed, params.mapType, params.theme),
    players: buildPlayers(params),
    phase: 'placement',          // placement → battle → result
    units: [],                   // troupes posées : { id, owner, type, x, y }
    nextIds: [],                 // compteur par joueur : l'id d'une troupe ne dépend que de son propriétaire
    ready: [],
    journal: [],                 // actions acceptées, dans l'ordre : { p, a, ... }
    botInfo: [],
    battle: null,
    result: null,
  };
  m.ready = m.players.map(p => p.bot);
  m.nextIds = m.players.map(() => 1);
  if (params.mode === 'defense') { setupDefense(m); return m; }
  m.players.forEach((p, i) => {
    if (!p.bot) return;
    const forced = params.camp ? { name: params.camp.foe.name, w: params.camp.foe.w } : null;
    let left = p.budget;
    if (params.camp) for (const [type, x, y] of params.camp.foe.fixed) {
      if (!inZone(p.zone, x, y) || !isTileFree(m, x, y) || UNITS[type].cost > left) continue;
      m.units.push({ id: newId(m, i), owner: i, type, x, y }); left -= UNITS[type].cost;
    }
    const plan = planBotArmy(mix(params.seed, 1000 + i), left, p.zone, p.team, (x, y) => isTileFree(m, x, y), forced,
      isGiant(params.mapType) ? GIANT_BOT_CAP : 999, { king: !params.camp });
    for (const u of plan.units) m.units.push(botUnit(m, i, u));
    m.botInfo[i] = plan.archetype;
  });
  return m;
}
function botUnit(m, i, u) {
  const v = { id: newId(m, i), owner: i, type: u.type, x: u.x, y: u.y };
  if (u.o && UNITS[u.type].speed) { const o = normalizeOrder(u.o); if (o) v.o = o; }
  return v;
}

// ---------- Défense du royaume ----------
// Le château est posé à gauche (pas collé au bord) ; les cases autour sont dégagées. Chaque vague ennemie est placée
// dans la zone de droite au début de sa préparation : on la voit venir.
const CASTLE_ID = 8000001;
function setupDefense(m) {
  const cy = Math.floor(MAP_H / 2), cx = DEFENSE.castleX;
  m.map = { ...m.map, tiles: m.map.tiles.slice(), height: m.map.height.slice(), deco: m.map.deco.slice() };
  for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) {
    const i = y * MAP_W + x;
    if (!passable(m.map.tiles[i])) { m.map.tiles[i] = 0; m.map.deco[i] = 0; }
    if (Math.abs(x - cx) <= 1 && Math.abs(y - cy) <= 1) m.map.height[i] = m.map.height[cy * MAP_W + cx];
  }
  m.def = { wave: 1, lvl: 0, hp: DEFENSE.maxHp(0), cx, cy, last: null, tries: 0, hist: [] };
  spawnWave(m);
  pushHist(m);
}
export const isCastleTile = (m, x, y) => !!m.def && Math.abs(x - m.def.cx) <= 1 && Math.abs(y - m.def.cy) <= 1;
function spawnWave(m) {
  const i = m.players.findIndex(p => p.bot), p = m.players[i], w = m.def.wave;
  const humans = m.params.humans.length;
  p.budget = Math.floor(DEFENSE.waveBudget(w) * (humans === 1 ? 100 : 170) / 100 * DIFFICULTIES[m.params.difficulty] / 100);
  if (m.params.difficulty === 'difficile') {       // hardcore : l'ennemi a toujours 1,5 fois les ressources des défenseurs
    let mine = 0; for (const q of m.players) if (!q.bot) mine += q.budget;
    p.budget = Math.max(p.budget, Math.floor(mine * 3 / 2));
    if (w === DEFENSE.waves) p.budget *= 2;       // vague 20 : la bataille la plus dure du jeu
  }
  waveMods(m);
  const plan = planBotArmy(mix(m.seed, 5000 + w), p.budget, p.zone, p.team, (x, y) => isTileFree(m, x, y), null, 999,
    { king: w >= 5, orders: false });
  for (const u of plan.units) m.units.push(botUnit(m, i, { type: u.type, x: u.x, y: u.y }));
  m.botInfo[i] = plan.archetype;
}
// Hardcore, vague 20 : l'armée ennemie est faite de vétérans (+50 % de vie, +35 % de dégâts) et suit toujours un roi.
function waveMods(m) {
  const last = m.params.difficulty === 'difficile' && m.def.wave === DEFENSE.waves;
  const up = {}; for (const t of UNIT_ORDER) up[t] = last ? normalizeMod({ hp: 50, dmg: 35 }) : ZERO_MOD;
  for (const p of m.players) if (p.bot) p.mod = last ? up : undefined;
}
// Facile et moyen : quand le château tombe, on reprend la vague perdue (facile) ou 5 vagues plus tôt (moyen), avec
// l'armée, les crédits et le château tels qu'ils étaient au début de cette vague. Hardcore : la partie est perdue.
const HIST = 6;
function pushHist(m) {
  const d = m.def, e = defBase(m); delete e.h; delete e.t;
  d.hist = (d.hist || []).filter(h => h.w < e.w).concat([e]).slice(-HIST);
  m.base = defBase(m);
}
function retryWave(m) {
  const d = m.def, lost = d.wave, back = m.params.difficulty === 'facile' ? 0 : 5, target = Math.max(1, lost - back);
  const hist = d.hist || [];
  const e = hist.find(h => h.w === target) || hist.find(h => h.w >= target) || hist[hist.length - 1];
  const tries = (d.tries || 0) + 1;
  if (!e || !applyBase(m, e)) { m.phase = 'result'; m.result = { winner: 1, reason: 'château', alive: [0, 0], tick: 0, wave: lost }; return; }
  d.tries = tries;
  d.hist = hist.filter(h => h.w < e.w);
  d.last = { retry: true, w: lost, to: e.w };
  m.journal = [];
  m.phase = 'placement';
  pushHist(m);
}
// État d'une manche de défense, au début de sa préparation : de quoi la reconstruire (arrivée tardive, reprise).
export function defBase(m, withUnits = true) {
  const b = { w: m.def.wave, hp: m.def.hp, lvl: m.def.lvl, b: m.players.map(p => p.budget), ids: m.nextIds.slice(), s: m.botInfo.slice(),
    g: m.players.map(p => (p.gone ? 1 : 0)), t: m.def.tries || 0, h: m.def.hist || [] };
  if (withUnits) b.u = packUnits(m.units);
  else delete b.h;           // (début de combat : les sauvegardes des vagues précédentes ne voyagent pas)
  return b;
}
// Applique un état de défense reçu (validé : il peut venir du réseau). Renvoie false s'il est mal formé.
export function applyBase(m, b) {
  if (!m.def || !b || typeof b !== 'object') return false;
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!int(b.w, 1, DEFENSE.waves) || !int(b.lvl, 0, 60) || !int(b.hp, 0, DEFENSE.maxHp(60))) return false;
  if (!Array.isArray(b.b) || b.b.length !== m.players.length || !b.b.every(v => int(v, 0, 1e9))) return false;
  if (!Array.isArray(b.ids) || b.ids.length !== m.players.length || !b.ids.every(v => int(v, 1, 1e7))) return false;
  m.def.wave = b.w; m.def.lvl = b.lvl; m.def.hp = Math.min(b.hp, DEFENSE.maxHp(b.lvl));
  m.players.forEach((p, i) => { p.budget = b.b[i]; });
  m.nextIds = b.ids.slice();
  if (Array.isArray(b.s)) m.botInfo = b.s.map(v => (typeof v === 'string' ? v.slice(0, 60) : undefined));
  if (Array.isArray(b.g)) m.players.forEach((p, i) => { p.gone = b.g[i] === 1; });
  if (b.t !== undefined) { if (!int(b.t, 0, 1e5)) return false; m.def.tries = b.t; }
  if (b.h !== undefined) {      // sauvegardes des vagues précédentes (vérifiées à nouveau quand on s'en sert)
    if (!Array.isArray(b.h) || b.h.length > HIST || !b.h.every(e => e && typeof e === 'object' && !Array.isArray(e) && int(e.w, 1, DEFENSE.waves) && e.h === undefined)) return false;
    m.def.hist = b.h.map(e => ({ ...e }));
  }
  waveMods(m);
  if (b.u !== undefined) {
    const units = parseUnits(m, b.u);
    if (!units) return false;
    m.units = units;
  }
  m.ready = m.players.map(p => p.bot || !!p.gone);
  m.base = defBase(m);
  return true;
}
// Fin d'une vague : les troupes tombées sont perdues (leur prix aussi), les survivantes reprennent leur place.
// Chaque joueur reçoit le butin des ennemis tués et une prime de vague. Le château garde ses dégâts.
function endWave(m) {
  const b = m.battle, alive = new Set(b.units.filter(u => u.alive).map(u => u.id)), d = m.def;
  const lost = m.players.map(() => 0);
  for (const u of m.units) if (!m.players[u.owner].bot && !alive.has(u.id)) lost[u.owner] += UNITS[u.type].cost;
  const bonus = DEFENSE.waveBonus(d.wave);
  m.players.forEach((p, i) => { if (!p.bot) p.budget = Math.max(0, p.budget - lost[i]) + b.loot + bonus; });
  d.hp = b.castle.hp;
  d.last = { w: d.wave, loot: b.loot, bonus, lost: lost.reduce((a, v) => a + v, 0) };
  m.units = m.units.filter(u => !m.players[u.owner].bot && alive.has(u.id));
  if (d.wave >= DEFENSE.waves) {
    m.phase = 'result';
    m.result = { winner: 0, reason: 'royaume', alive: [m.units.length, 0], tick: b.tick, wave: d.wave };
    return;
  }
  d.wave++;
  spawnWave(m);
  m.ready = m.players.map(p => p.bot || !!p.gone);    // un joueur parti laisse son armée défendre seule
  m.phase = 'placement';
  m.journal = [];
  pushHist(m);
}

// Identifiant unique, qui ne dépend que du joueur et de son nombre de poses (8 joueurs au plus).
function newId(m, p) { return m.nextIds[p]++ * 8 + p; }

// Reconstruit exactement une partie à partir de ses paramètres et de son journal (venu de l'hôte).
export function replay(params, journal, base = null) {
  const m = createMatch(params);
  if (base && m.def && !applyBase(m, base)) throw new Error('État de défense invalide');
  for (const e of journal) {
    const { p, ...a } = e;
    const r = applyAction(m, p, a, true);
    if (!r.ok) throw new Error('Journal incohérent : ' + r.err);
  }
  return m;
}

// ---------- Placement ----------

export function tileAt(m, x, y) { return m.map.tiles[y * MAP_W + x]; }
export function unitAt(m, x, y) { return m.units.find(u => u.x === x && u.y === y) || null; }
export function spent(m, p) { let s = 0; for (const u of m.units) if (u.owner === p) s += UNITS[u.type].cost; return s; }
// Totaux par camp : [[troupes, crédits dépensés] du camp 0, [… du camp 1]].
export function teamTotals(m) {
  const t = [[0, 0], [0, 0]];
  for (const u of m.units) { const r = t[m.players[u.owner].team]; r[0]++; r[1] += UNITS[u.type].cost; }
  return t;
}
export function countUnits(m, p) { let n = 0; for (const u of m.units) if (u.owner === p) n++; return n; }

export function isTileFree(m, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < MAP_W && y < MAP_H &&
    passable(tileAt(m, x, y)) && !unitAt(m, x, y) && !isCastleTile(m, x, y);
}

const isInt = v => Number.isInteger(v) && Math.abs(v) < 1e6;

// Ordre donné à une troupe avant le combat (forme réseau) : { k: 'hold', s: 1…60 } ou { k: 'path', pts: [[x, y], …] }.
// Renvoie l'ordre nettoyé, ou null s'il est mal formé.
export function normalizeOrder(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (o.k === 'hold') return Number.isInteger(o.s) && o.s >= HOLD_MIN && o.s <= HOLD_MAX ? { k: 'hold', s: o.s } : null;
  if (o.k === 'path') {
    if (!Array.isArray(o.pts) || o.pts.length < 1 || o.pts.length > MAX_PATH) return null;
    const pts = [];
    for (const q of o.pts) {
      if (!Array.isArray(q) || q.length !== 2 || !Number.isInteger(q[0]) || !Number.isInteger(q[1]) ||
          q[0] < 0 || q[1] < 0 || q[0] >= MAP_W || q[1] >= MAP_H) return null;
      pts.push([q[0], q[1]]);
    }
    return { k: 'path', pts };
  }
  return null;
}
// Ordres permis à un joueur : en campagne, ceux débloqués dans l'arbre (1 = tenir, 2 = manœuvre) ; sinon tous.
const ORDER_BIT = { hold: 1, path: 2 };
export function canOrder(player, kind) { return player.orders === undefined || !!(player.orders & ORDER_BIT[kind]); }

// Renvoie null si l'action est permise, sinon un message d'erreur en français.
// Utilisée par le solo, et plus tard par l'hôte pour valider les intentions des autres joueurs.
export function checkAction(m, p, a, trusted = false) {
  setMapSize(m.params.mapType);   // la taille de la carte suit la partie (un aperçu a pu la changer)
  if (!a || typeof a !== 'object' || Array.isArray(a)) return 'Action mal formée.';
  if (!Number.isInteger(p) || p < 0 || p >= m.players.length || m.players[p].bot) return 'Joueur inconnu.';
  if (m.phase !== 'placement') return 'La bataille a déjà commencé.';
  // « gone » : un joueur a quitté la partie, son armée actuelle combattra. Seul l'hôte peut l'écrire.
  if (a.a === 'gone') return trusted ? null : 'Action inconnue.';
  const zone = m.players[p].zone;
  switch (a.a) {
    case 'place': {
      if (!isUnitType(a.type)) return 'Type de troupe inconnu.';
      if (m.players[p].allowed && !m.players[p].allowed.includes(a.type)) return 'Cette troupe n’est pas encore débloquée.';
      if (!isInt(a.x) || !isInt(a.y)) return 'Position invalide.';
      if (!inZone(zone, a.x, a.y)) return 'Hors de votre zone.';
      if (!isTileFree(m, a.x, a.y)) return 'Case occupée.';
      if (spent(m, p) + UNITS[a.type].cost > m.players[p].budget) return 'Pas assez de crédits.';
      if (UNITS[a.type].wall && m.params.mode !== 'defense') return 'Les murs ne servent qu’en défense du royaume.';
      if (UNITS[a.type].unique && m.units.some(u => u.owner === p && u.type === a.type)) return `Un seul ${UNITS[a.type].name.toLowerCase()} par armée.`;
      const cap = unitCap(m, p);
      if (countUnits(m, p) >= cap) return `Effectif maximal atteint (${cap} troupes).`;
      return null;
    }
    case 'move': {
      if (!isInt(a.id) || !isInt(a.x) || !isInt(a.y)) return 'Action mal formée.';
      const u = m.units.find(v => v.id === a.id);
      if (!u || u.owner !== p) return 'Cette troupe ne vous appartient pas.';
      if (!inZone(zone, a.x, a.y)) return 'Hors de votre zone.';
      if (!isTileFree(m, a.x, a.y)) return 'Case occupée.';
      return null;
    }
    case 'remove': {
      if (!isInt(a.id)) return 'Action mal formée.';
      const u = m.units.find(v => v.id === a.id);
      if (!u || u.owner !== p) return 'Cette troupe ne vous appartient pas.';
      return null;
    }
    case 'order': {
      if (!isInt(a.id)) return 'Action mal formée.';
      const u = m.units.find(v => v.id === a.id);
      if (!u || u.owner !== p) return 'Cette troupe ne vous appartient pas.';
      if (a.o === null) return null;
      const o = normalizeOrder(a.o);
      if (!o) return 'Ordre mal formé.';
      if (!UNITS[u.type].speed) return 'Cette troupe ne bouge pas : elle n’a pas besoin d’ordre.';
      if (!canOrder(m.players[p], o.k)) return 'Cet ordre n’est pas encore débloqué (arbre de compétences).';
      return null;
    }
    case 'clear': return null;
    case 'castle': {
      if (!m.def) return 'Action inconnue.';
      if (m.def.lvl >= 60) return 'Le château est déjà au plus haut.';
      if (spent(m, p) + DEFENSE.upgradeCost(m.def.lvl) > m.players[p].budget) return 'Pas assez de crédits.';
      return null;
    }
    case 'ready': {
      if (typeof a.v !== 'boolean') return 'Action mal formée.';
      if (a.v && countUnits(m, p) === 0 && !m.def) return 'Placez au moins une troupe.';
      return null;
    }
    default: return 'Action inconnue.';
  }
}

// Applique une action validée. Ne touche à rien si elle est refusée.
export function applyAction(m, p, a, trusted = false) {
  setMapSize(m.params.mapType);   // la taille de la carte suit la partie (un aperçu a pu la changer)
  const err = checkAction(m, p, a, trusted);
  if (err) return { ok: false, err };
  let entry;
  switch (a.a) {
    case 'place':
      m.units.push({ id: newId(m, p), owner: p, type: a.type, x: a.x, y: a.y });
      entry = { p, a: 'place', type: a.type, x: a.x, y: a.y }; m.ready[p] = false; break;
    case 'move': {
      const u = m.units.find(v => v.id === a.id); u.x = a.x; u.y = a.y;
      entry = { p, a: 'move', id: a.id, x: a.x, y: a.y }; m.ready[p] = false; break;
    }
    case 'remove':
      m.units = m.units.filter(v => v.id !== a.id);
      entry = { p, a: 'remove', id: a.id }; m.ready[p] = false; break;
    case 'order': {
      const u = m.units.find(v => v.id === a.id), o = a.o === null ? null : normalizeOrder(a.o);
      if (o) u.o = o; else delete u.o;
      entry = { p, a: 'order', id: a.id, o }; m.ready[p] = false; break;
    }
    case 'clear':
      m.units = m.units.filter(v => v.owner !== p);
      entry = { p, a: 'clear' }; m.ready[p] = false; break;
    case 'castle': {   // renfort du château : plus de vie, réparation plus rapide ; le prix monte à chaque achat
      m.players[p].budget -= DEFENSE.upgradeCost(m.def.lvl);
      m.def.lvl++; m.def.hp = Math.min(DEFENSE.maxHp(m.def.lvl), m.def.hp + DEFENSE.maxHp(m.def.lvl) - DEFENSE.maxHp(m.def.lvl - 1));
      entry = { p, a: 'castle' }; break;
    }
    case 'ready':
      m.ready[p] = a.v; entry = { p, a: 'ready', v: a.v }; break;
    case 'gone':
      m.ready[p] = true; m.players[p].gone = true; entry = { p, a: 'gone' }; break;
  }
  m.journal.push(entry);
  if (m.ready.every(Boolean)) startBattle(m);
  return { ok: true, entry };
}

// Copie légère d'une partie en placement (pour la prédiction côté client).
export function cloneMatch(m) {
  return { ...m, units: m.units.map(u => ({ ...u })), ready: m.ready.slice(), nextIds: m.nextIds.slice(),
    players: m.players.map(p => ({ ...p })), def: m.def ? { ...m.def } : m.def,
    journal: m.journal.slice(), battle: null, result: null };
}

// Liste compacte des troupes au début du combat : [id, propriétaire, type, x, y] (+ ordre éventuel).
export function packUnits(units) {
  return units.map(u => (u.o ? [u.id, u.owner, UNIT_ORDER.indexOf(u.type), u.x, u.y, u.o] : [u.id, u.owner, UNIT_ORDER.indexOf(u.type), u.x, u.y]));
}

// Démarre le combat avec les troupes envoyées par l'hôte (utile quand on ne voyait pas l'armée adverse).
// Renvoie false si la liste est invalide.
export function forceStart(m, packed, base = null) {
  setMapSize(m.params.mapType);
  if (m.def && base && !applyBase(m, { ...base, u: undefined })) return false;
  const units = parseUnits(m, packed);
  if (!units) return false;
  m.units = units;
  m.ready = m.players.map(() => true);
  startBattle(m);
  return true;
}
function parseUnits(m, packed) {
  if (!Array.isArray(packed) || packed.length > MAX_START) return null;
  const units = [], seen = new Set();
  for (const r of packed) {
    if (!Array.isArray(r) || (r.length !== 5 && r.length !== 6) || !r.slice(0, 5).every(Number.isInteger)) return null;
    const [id, owner, ti, x, y] = r;
    if (seen.has(id) || owner < 0 || owner >= m.players.length || !UNIT_ORDER[ti] ||
        x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return null;
    seen.add(id);
    const u = { id, owner, type: UNIT_ORDER[ti], x, y };
    if (r.length === 6) { const o = normalizeOrder(r[5]); if (!o) return null; if (UNITS[u.type].speed) u.o = o; }
    units.push(u);
  }
  return units;
}

// ---------- Combat ----------

function startBattle(m) {
  setMapSize(m.params.mapType);   // la taille de la carte suit la partie (un aperçu a pu la changer)
  // Défense : état au début de la vague (de quoi recalculer cette bataille ailleurs : arrivée tardive, sauvegarde).
  if (m.def) m.startState = { u: packUnits(m.units), b: defBase(m, false) };
  m.phase = 'battle';
  const units = m.units.slice().sort((a, b) => a.id - b.id).map(u => {
    const d = UNITS[u.type];
    const x = u.x * TILE + HALF, y = u.y * TILE + HALF;
    const mod = (m.players[u.owner].mod || {})[u.type] || ZERO_MOD;   // améliorations (campagne)
    const hp = Math.floor(d.hp * (100 + mod.hp) / 100);
    const o = u.o && d.speed ? u.o : null;
    return { id: u.id, owner: u.owner, team: m.players[u.owner].team, type: u.type, x, y, px: x, py: y,
      hp, maxHp: hp, m: mod, cd: (u.id * 7) % d.cd, run: 0, alive: true, target: 0, stun: 0, burn: 0, burnDmg: 0,
      hold: o && o.k === 'hold' ? o.s * TICK_RATE : 0,               // ordre « tenir » : étapes restantes sans bouger
      path: o && o.k === 'path' ? o.pts : null, wp: 0, still: 0,      // ordre « manœuvre » : points à suivre
      side: 0, sideT: 0, blocked: false, pref: null, scanT: (u.id * 3) % 4, pow: 100, haste: 1 };
  });
  const fused = fuseSecret(m, units);
  const heroes = fused.concat(crownKings(m, units));
  m.battle = { tick: 0, units, fields: null, events: [], wf: new Map(), heroes };
  if (m.def) { setupCastle(m, units); m.battle.wave = m.def.wave + 100 * (m.def.tries || 0); }   // numéro unique, même pour une vague rejouée
}

// Mode libre et en ligne seulement : si un camp n'a en tout que trois troupes, un roi, une catapulte et un fantassin,
// posés côte à côte, ils fusionnent au début du combat (le médecin royal aussi : il n'apparaît pas).
function fuseSecret(m, units) {
  if (m.def || m.params.camp) return [];
  const out = [];
  for (const team of [0, 1]) {
    const tu = units.filter(u => u.team === team);
    if (tu.length !== 3 || m.players.some(p => p.team === team && p.bot)) continue;
    if (tu.map(u => u.type).sort().join() !== 'catapulte,fantassin,roi') continue;
    const near = (a, b) => Math.abs(a.x - b.x) <= TILE && Math.abs(a.y - b.y) <= TILE;
    const [a, b, c] = tu;
    if (!((near(a, b) && (near(a, c) || near(b, c))) || (near(a, c) && near(b, c)))) continue;
    const k = tu.find(u => u.type === 'roi'), d = UNITS.goku;
    Object.assign(k, { type: 'goku', hp: d.hp, maxHp: d.hp, m: ZERO_MOD, cd: 0, bcd: 20, ncd: 40, path: null, hold: 0, pow: 100, haste: 1 });
    for (const u of tu) if (u !== k) units.splice(units.indexOf(u), 1);
    out.push({ k: 'fusion', id: k.id, owner: k.owner });
  }
  return out;
}

// Défense : le château (avec ses trois archers) entre dans la bataille ; murs et château bloquent leurs cases.
function setupCastle(m, units) {
  const d = m.def, cd = UNITS.chateau, x = d.cx * TILE + HALF, y = d.cy * TILE + HALF, max = DEFENSE.maxHp(d.lvl);
  const c = { id: CASTLE_ID, owner: m.players.findIndex(p => !p.bot), team: 0, type: 'chateau', x, y, px: x, py: y,
    hp: Math.min(d.hp, max), maxHp: max, m: ZERO_MOD, cd: 0, run: 0, alive: true, target: 0, stun: 0, burn: 0, burnDmg: 0,
    hold: 0, path: null, wp: 0, still: 0, side: 0, sideT: 0, blocked: false, pref: null, scanT: 0, pow: 100, haste: 1,
    cas: true, hitT: -DEFENSE.regenDelay, regen: DEFENSE.regen(d.lvl) };
  units.push(c);
  const b = m.battle, W = MAP_W, H = MAP_H;
  b.def = true; b.castle = c; b.loot = 0;
  b.block = new Array(W * H).fill(null);
  b.castleMask = new Uint8Array(W * H);
  for (let yy = d.cy - 1; yy <= d.cy + 1; yy++) for (let xx = d.cx - 1; xx <= d.cx + 1; xx++) { b.block[yy * W + xx] = c; b.castleMask[yy * W + xx] = 1; }
  for (const u of units) if (UNITS[u.type].wall) b.block[tileIndex(u)] = u;
  // Cases d'où l'ennemi frappe le château : l'anneau autour de ses 3 × 3 cases.
  b.castleRing = [];
  for (let yy = d.cy - 2; yy <= d.cy + 2; yy++) for (let xx = d.cx - 2; xx <= d.cx + 2; xx++) {
    if (xx < 0 || yy < 0 || xx >= W || yy >= H || b.castleMask[yy * W + xx] || !passable(m.map.tiles[yy * W + xx])) continue;
    b.castleRing.push(yy * W + xx);
  }
}

// Le roi : son médecin royal apparaît à côté de lui (derrière, du côté de son camp), puis il choisit un héros au hasard
// parmi les troupes de son propriétaire (ni soigneur, ni tour, ni lui-même). Tirage fixé par la graine : le même partout.
function crownKings(m, units) {
  const heroes = [];
  const taken = new Set(units.map(u => ((u.y / TILE) | 0) * MAP_W + ((u.x / TILE) | 0)));
  for (const k of units.filter(u => UNITS[u.type].king)) {
    const tx = (k.x / TILE) | 0, ty = (k.y / TILE) | 0, back = k.team === 0 ? -1 : 1;
    let px = k.x + back * 400, py = k.y;
    for (const [dx, dy] of [[back, 0], [back, 1], [back, -1], [0, 1], [0, -1], [-back, 1], [-back, -1], [-back, 0]]) {
      const nx = tx + dx, ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H || !passable(m.map.tiles[ny * MAP_W + nx]) || taken.has(ny * MAP_W + nx)) continue;
      taken.add(ny * MAP_W + nx); px = nx * TILE + HALF; py = ny * TILE + HALF; break;
    }
    const d = UNITS.medecin, mod = (m.players[k.owner].mod || {}).soigneur || ZERO_MOD;
    const hp = Math.floor(d.hp * (100 + mod.hp) / 100);
    units.push({ id: 1000000 + k.id, owner: k.owner, team: k.team, type: 'medecin', x: px, y: py, px, py,
      hp, maxHp: hp, m: ZERO_MOD, cd: 0, run: 0, alive: true, target: 0, stun: 0, burn: 0, burnDmg: 0, hold: 0, path: null, wp: 0, still: 0,
      side: 0, sideT: 0, blocked: false, pref: null, scanT: 0, pow: 100, haste: 1, kingRef: k });
    const cands = units.filter(u => u.owner === k.owner && !HERO.banned.includes(u.type));
    if (!cands.length) continue;
    const h = cands[mix(m.seed, k.id) % cands.length];
    h.hp *= HERO.hp; h.maxHp *= HERO.hp; h.pow = HERO.pow; h.haste = HERO.haste; h.hero = 1;
    k.heroRef = h;
    heroes.push({ k: 'hero', id: h.id, king: k.id, owner: k.owner });
  }
  return heroes;
}

function isqrt(n) {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}
const d2 = (a, b) => { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; };

// blocked (facultatif) : cases interdites en plus du terrain (murs et château en défense du royaume).
function buildField(map, sources, blocked = null) {
  const W = map.w, H = map.h, f = new Int32Array(W * H).fill(INF), q = new Int32Array(W * H), T = map.tiles;
  const ok = blocked ? i => passable(T[i]) && !blocked[i] : i => passable(T[i]);
  let qh = 0, qt = 0;
  for (const s of sources) if (f[s] !== 0) { f[s] = 0; q[qt++] = s; }
  while (qh < qt) {
    const c = q[qh++], cx = c % W, cy = (c / W) | 0, v = f[c] + 1;
    if (cx + 1 < W && f[c + 1] === INF && ok(c + 1)) { f[c + 1] = v; q[qt++] = c + 1; }
    if (cx > 0 && f[c - 1] === INF && ok(c - 1)) { f[c - 1] = v; q[qt++] = c - 1; }
    if (cy + 1 < H && f[c + W] === INF && ok(c + W)) { f[c + W] = v; q[qt++] = c + W; }
    if (cy > 0 && f[c - W] === INF && ok(c - W)) { f[c - W] = v; q[qt++] = c - W; }
  }
  return f;
}

const tileIndex = u => ((u.y / TILE) | 0) * MAP_W + ((u.x / TILE) | 0);
const SOFT = { archer: 1, arbaletrier: 1, catapulte: 1, soigneur: 1 };   // cibles favorites des cavaliers

function buildFields(map, U, only = -1, prev = null, b = null) {
  const all = prev ? prev.all.slice() : [], cav = prev ? prev.cav.slice() : [];
  let raw = prev ? prev.raw : null;
  let blk = null;
  if (b && b.def) {      // défense : murs vivants et château bloquent leurs cases
    blk = b.castleMask.slice();
    for (const u of U) if (u.alive && UNITS[u.type].wall) blk[tileIndex(u)] = 1;
  }
  for (const team of [0, 1]) {
    if (only >= 0 && team !== only) continue;
    if (blk && team === 1) {
      // L'ennemi marche sur le château. Deux cartes : en contournant les murs, ou en passant au travers (il les abattra).
      all[1] = cav[1] = buildField(map, b.castleRing, blk);
      raw = buildField(map, b.castleRing, b.castleMask);
      continue;
    }
    const enemies = U.filter(u => u.alive && u.team !== team && !UNITS[u.type].wall);
    const soft = enemies.filter(u => SOFT[u.type]);
    all[team] = buildField(map, enemies.map(tileIndex), blk);
    cav[team] = soft.length ? buildField(map, soft.map(tileIndex), blk) : all[team];
  }
  return { all, cav, raw };
}
// Carte de marche d'une troupe. Défense : l'ennemi contourne un mur si le détour coûte 3 cases au plus,
// sinon il passe au travers (et devra abattre le mur).
function fieldFor(u, b) {
  const f = b.fields;
  if (f.raw && u.team === 1) {
    const i = tileIndex(u), fw = f.all[1][i], f0 = f.raw[i];
    return fw < INF && fw - f0 <= 3 ? f.all[1] : f.raw;
  }
  return (UNITS[u.type].cavalry ? f.cav : f.all)[u.team];
}
// Défense : le mur vivant sur la prochaine case du chemin de l'ennemi (null s'il n'y en a pas).
function wallAhead(u, b, map) {
  const g = fieldGoal(u, b, map);
  if (!g) return null;
  const w = b.block[((g[1] / TILE) | 0) * MAP_W + ((g[0] / TILE) | 0)];
  return w && w.alive && UNITS[w.type].wall ? w : null;
}

const heightOf = (map, u) => map.height[tileIndex(u)];

// Portée réelle : un tireur en hauteur voit plus loin.
function rangeOf(u, d, t, map) {
  return d.range + u.m.rng + (d.ranged && heightOf(map, u) > heightOf(map, t) ? 1000 : 0) + (t.cas ? 1300 : 0);
}

function chooseTarget(u, d, U, map, b) {
  if (u.target) {
    const cur = U[u.targetIdx];
    if (cur && cur.alive && cur.id === u.target) { const r = rangeOf(u, d, cur, map); if (d2(u, cur) <= r * r) { u.nearest = null; return cur; } }
  }
  // Recherche complète 1 étape sur 4 seulement (chaque troupe à son tour) : entre-temps on garde la cible choisie.
  if (u.scanT > 0 && u.pref && u.pref.alive) {
    u.scanT--;
    if (u.nearest && !u.nearest.alive) u.nearest = null;
    return u.pref;
  }
  const min2 = d.minRange ? d.minRange * d.minRange : -1;
  let best = null, bestD = Infinity, soft = null, softD = 10000 * 10000 + 1, taunt = null, tauntD = 3000 * 3000 + 1;
  for (const o of U) {
    if (!o.alive || o.team === u.team || UNITS[o.type].wall) continue;   // on ne vise jamais un mur exprès
    const dd = d2(u, o);
    if (dd < min2) continue;                       // trop près pour la catapulte
    if (dd < bestD) { bestD = dd; best = o; }
    if (d.cavalry && SOFT[o.type] && dd < softD) { softD = dd; soft = o; }
    if (o.m.taunt && dd < tauntD) { tauntD = dd; taunt = o; }   // un bouclier « provocateur » attire les coups
  }
  u.nearest = best;          // l'ennemi le plus proche, attaqué si la cible préférée est hors de portée
  // Ennemi lointain (plus de 20 cases) ou troupe immobile : on refait la recherche moins souvent (grandes armées).
  u.pref = taunt || soft || best; u.scanT = bestD > 20000 * 20000 ? 11 : d.speed ? 3 : 7;
  // Défense : l'ennemi marche sur le château ; il ne se détourne que pour les défenseurs tout proches.
  if (b && b.def && u.team === 1 && b.castle.alive) {
    const near2 = (d.range + 2500) * (d.range + 2500);
    if (!best || bestD > near2) { u.pref = b.castle; u.nearest = null; }
  }
  return u.pref;
}

// Soigneur : l'allié le plus blessé à moins de 6 cases, sinon l'allié combattant le plus proche (pour le suivre).
// Soigneur : l'allié vraiment blessé (moins de 90 % de sa vie) le plus atteint à moins de 6 cases ; sinon il suit
// l'allié combattant le plus avancé vers l'ennemi parmi ceux à moins de 10 cases (il avance avec l'armée au lieu de
// rester derrière à « soigner » une troupe presque intacte).
function chooseAlly(u, U, b) {
  let hurt = null, hurtPct = 90, front = null, frontV = INF, frontD = Infinity, near = null, nearD = Infinity;
  const field = b && b.fields ? b.fields.all[u.team] : null;
  for (const o of U) {
    if (!o.alive || o.team !== u.team || o === u || UNITS[o.type].wall || o.cas) continue;
    const dd = d2(u, o);
    if (dd <= 6000 * 6000) {
      const pct = Math.floor(o.hp * 100 / o.maxHp);
      if (pct < hurtPct) { hurtPct = pct; hurt = o; }
    }
    if (UNITS[o.type].heal || !UNITS[o.type].speed) continue;
    if (dd < nearD) { nearD = dd; near = o; }
    if (field && dd <= 10000 * 10000) {
      const v = field[tileIndex(o)];
      if (v < frontV || (v === frontV && dd < frontD)) { frontV = v; frontD = dd; front = o; }
    }
  }
  return { hurt, near: front || near };
}

// Grille des voisins (cases de 1,2 case de terrain) : pour savoir qui est tout près sans parcourir toute l'armée
// (indispensable sur les cartes géantes, avec des centaines de troupes). Reconstruite à chaque étape, mise à jour à chaque pas.
const CELL = 1200;
let G = null;
let BLOCK = null, TICK = 0;     // défense : cases bloquées (murs, château) et étape en cours
function buildGrid(U) {
  const gw = Math.ceil(MAP_W * TILE / CELL) + 1, gh = Math.ceil(MAP_H * TILE / CELL) + 1;
  if (!G || G.w !== gw || G.h !== gh || G.next.length < U.length) G = { w: gw, h: gh, head: new Int32Array(gw * gh), next: new Int32Array(U.length), U };
  G.head.fill(-1); G.U = U;
  for (let i = U.length - 1; i >= 0; i--) {
    const u = U[i]; u.idx = i;
    if (!u.alive) { u.cell = -1; continue; }
    const c = cellOf(u.x, u.y); u.cell = c; G.next[i] = G.head[c]; G.head[c] = i;
  }
}
const cellOf = (x, y) => ((y / CELL) | 0) * G.w + ((x / CELL) | 0);
function gridMove(u) {
  const c = cellOf(u.x, u.y);
  if (c === u.cell) return;
  const { head, next } = G;
  if (head[u.cell] === u.idx) head[u.cell] = next[u.idx];
  else for (let j = head[u.cell]; j >= 0; j = next[j]) if (next[j] === u.idx) { next[j] = next[u.idx]; break; }
  next[u.idx] = head[c]; head[c] = u.idx; u.cell = c;
}
// Appelle fn(o) pour chaque troupe vivante des 9 cellules autour de (x, y) ; fn renvoie true pour arrêter.
function near(x, y, fn) {
  const cx = (x / CELL) | 0, cy = (y / CELL) | 0, { head, next, U, w, h } = G;
  for (let gy = Math.max(0, cy - 1); gy <= Math.min(h - 1, cy + 1); gy++)
    for (let gx = Math.max(0, cx - 1); gx <= Math.min(w - 1, cx + 1); gx++)
      for (let j = head[gy * w + gx]; j >= 0; j = next[j]) if (U[j].alive && fn(U[j])) return true;
  return false;
}

function tryMove(u, mx, my, U, map) {
  if (mx === 0 && my === 0) return false;
  const nx = u.x + mx, ny = u.y + my;
  if (nx < 200 || ny < 200 || nx > MAP_W * TILE - 200 || ny > MAP_H * TILE - 200) return false;
  const ti = ((ny / TILE) | 0) * MAP_W + ((nx / TILE) | 0);
  if (!passable(map.tiles[ti])) return false;
  if (BLOCK && ti !== tileIndex(u) && BLOCK[ti] && BLOCK[ti].alive) return false;   // murs et château : infranchissables
  // on n'avance pas « dans » une autre troupe
  if (near(nx, ny, o => { if (o === u) return false; const ax = o.x - nx, ay = o.y - ny, nd = ax * ax + ay * ay; return nd < SEP * SEP && nd < d2(u, o); })) return false;
  u.x = nx; u.y = ny;
  gridMove(u);
  return true;
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// Case voisine qui rapproche le plus de l'ennemi, en contournant rochers et rivières.
function fieldGoal(u, b, map) {
  const field = fieldFor(u, b);
  const tx = (u.x / TILE) | 0, ty = (u.y / TILE) | 0, T = map.tiles;
  let best = field[ty * MAP_W + tx], bx = tx, by = ty;
  const sx = u.team === 0 ? 1 : -1; // directions en miroir pour que les deux camps soient traités pareil
  for (const [ddx, dy] of DIRS) {
    const dx = ddx * sx, nx = tx + dx, ny = ty + dy;
    if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
    if (!passable(T[ny * MAP_W + nx])) continue;
    if (dx && dy && (!passable(T[ty * MAP_W + nx]) || !passable(T[ny * MAP_W + tx]))) continue;
    const v = field[ny * MAP_W + nx];
    if (v < best) { best = v; bx = nx; by = ny; }
  }
  return bx !== tx || by !== ty ? [bx * TILE + HALF, by * TILE + HALF] : null;
}

function speedOf(u, d, map) {
  const k = map.tiles[tileIndex(u)];
  const sp = u.m.spd ? Math.floor(d.speed * (100 + u.m.spd) / 100) : d.speed;
  return k === T_FOREST ? sp >> 1 : k === T_FORD ? Math.floor(sp * 6 / 10) : sp;
}
const cdOf = (u, d) => {
  const c = u.m.cd ? Math.max(4, Math.floor(d.cd * (100 - u.m.cd) / 100)) : d.cd;
  return u.haste > 1 ? Math.max(HERO.minCd, Math.floor(c / u.haste)) : c;   // héros du roi : frappe bien plus souvent
};

// Applique des dégâts en tenant compte des protections de la cible (campagne).
function hurt(t, dmg, ranged, U) {
  const m = t.m;
  let pct = 100 - m.red - (ranged ? m.rred : 0);
  if (m.form) {
    let n = 0;
    for (const o of U) if (o !== t && o.alive && o.team === t.team && d2(o, t) <= 1500 * 1500 && ++n >= 2) break;
    if (n >= 2) pct -= m.form;
  }
  if (t.cas) { pct = Math.floor(pct * UNITS.chateau.fort / 100); t.hitT = TICK; }   // murs épais : 40 % des dégâts seulement
  const god = UNITS[t.type].god;
  if (god) { t.hp -= Math.floor(dmg * god / 100); return; }
  t.hp -= Math.floor(dmg * Math.max(10, pct) / 100);      // château touché : sa réparation attend 10 s
}

function moveUnit(u, t, d, b, map, U) {
  const speed = speedOf(u, d, map);
  let gx = t.x, gy = t.y;
  if (d2(u, t) > 2500 * 2500) {
    const g = fieldGoal(u, b, map);
    if (g) { gx = g[0]; gy = g[1]; }
  }
  if (stepToward(u, gx, gy, speed, U, map)) return;
  // Bloqué (rocher, rivière, alliés devant) : on essaie les cases voisines qui ne nous éloignent pas, pour contourner.
  const field = fieldFor(u, b);
  const tx = (u.x / TILE) | 0, ty = (u.y / TILE) | 0, cur = field[ty * MAP_W + tx], T = map.tiles;
  const sx = u.team === 0 ? 1 : -1;
  const cands = [];
  DIRS.forEach(([ddx, dy], i) => {
    const nx = tx + ddx * sx, ny = ty + dy;
    if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H || !passable(T[ny * MAP_W + nx])) return;
    const v = field[ny * MAP_W + nx];
    if (v <= cur + 1) cands.push([v, i, nx, ny]);
  });
  cands.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  for (const [, , nx, ny] of cands) if (stepToward(u, nx * TILE + HALF, ny * TILE + HALF, speed, U, map)) return;
}

// Rotation de 45° en nombres entiers (181/256 ≈ cos 45°).
const rot45 = (x, y, s) => [Math.trunc((x - s * y) * 181 / 256), Math.trunc((s * x + y) * 181 / 256)];   // trunc : symétrique gauche/droite

function stepToward(u, gx, gy, speed, U, map) {
  const dx = gx - u.x, dy = gy - u.y, len = isqrt(dx * dx + dy * dy);
  if (len === 0) return false;
  const s = Math.min(speed, len);
  const mx = Math.trunc(dx * s / len), my = Math.trunc(dy * s / len);
  if (u.sideT > 0) u.sideT--;
  if (tryMove(u, mx, my, U, map)) { u.run += s; return true; }
  // Quelque chose bloque (souvent un allié arrêté qui tire) : on le contourne par le côté le plus libre,
  // et on garde ce côté un moment pour ne pas hésiter. Sinon, glissement le long des axes.
  if (!u.sideT) { u.side = blockSide(u, mx, my, U); u.sideT = 20; }
  const sd = u.side;
  const a1 = rot45(mx, my, sd), a2 = rot45(a1[0], a1[1], sd), b1 = rot45(mx, my, -sd), a3 = rot45(a2[0], a2[1], sd);
  for (const [vx, vy] of [a1, a2, b1, [mx, 0], [0, my], rot45(b1[0], b1[1], -sd), a3]) {
    if (tryMove(u, vx, vy, U, map)) { u.run += s; return true; }
  }
  u.sideT = 0;           // tout est bouché : on réessaiera l'autre côté
  u.side = -sd;
  return false;
}

function crowded(u, U) {
  return near(u.x, u.y, o => o !== u && o.team === u.team && d2(o, u) < (SEP + 200) * (SEP + 200));
}

// Côté (+1 ou −1) par lequel contourner : à l'opposé de la troupe la plus proche devant soi.
function blockSide(u, mx, my, U) {
  let best = null, bd = (SEP * 2) * (SEP * 2);
  near(u.x, u.y, o => {
    if (o === u) return false;
    const ox = o.x - u.x, oy = o.y - u.y, dd = ox * ox + oy * oy;
    // à distance égale, la troupe de plus petit indice (le même choix sur toutes les machines, quel que soit l'ordre de la grille)
    if (ox * mx + oy * my > 0 && (dd < bd || (dd === bd && best && o.idx < best.idx))) { bd = dd; best = o; }
    return false;
  });
  if (best) { const cr = mx * (best.y - u.y) - my * (best.x - u.x); if (cr !== 0) return cr > 0 ? -1 : 1; }
  return u.side || (u.team === 0 ? 1 : -1);
}

// Manœuvre : suit les points tracés par le joueur (en contournant le terrain), sans s'arrêter pour combattre.
// Renvoie false quand le chemin est fini ou abandonné (troupe coincée plus de 3 s) : la troupe reprend alors son comportement normal.
function followPath(u, d, b, map, U) {
  while (u.wp < u.path.length) {
    const [px, py] = u.path[u.wp], gx = px * TILE + HALF, gy = py * TILE + HALF;
    if (d2(u, { x: gx, y: gy }) <= 450 * 450) { u.wp++; continue; }
    const key = py * MAP_W + px;
    let f = b.wf.get(key);
    if (!f) { f = buildField(map, [key]); b.wf.set(key, f); }
    let tx = gx, ty = gy;
    if (d2(u, { x: gx, y: gy }) > 1200 * 1200 && f[tileIndex(u)] < INF) {
      const g = descend(u, f, map);
      if (g) { tx = g[0]; ty = g[1]; }
    }
    const ox = u.x, oy = u.y;
    stepToward(u, tx, ty, speedOf(u, d, map), U, map);
    if (u.x === ox && u.y === oy) { if (++u.still > 3 * TICK_RATE) break; } else u.still = 0;
    return true;
  }
  u.path = null;
  return false;
}

// Case voisine où un champ de distances est le plus bas.
function descend(u, field, map) {
  const tx = (u.x / TILE) | 0, ty = (u.y / TILE) | 0, T = map.tiles;
  let best = field[ty * MAP_W + tx], bx = tx, by = ty;
  for (const [dx, dy] of DIRS) {
    const nx = tx + dx, ny = ty + dy;
    if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H || !passable(T[ny * MAP_W + nx])) continue;
    if (dx && dy && (!passable(T[ty * MAP_W + nx]) || !passable(T[ny * MAP_W + tx]))) continue;
    const v = field[ny * MAP_W + nx];
    if (v < best) { best = v; bx = nx; by = ny; }
  }
  return bx !== tx || by !== ty ? [bx * TILE + HALF, by * TILE + HALF] : null;
}

// Dégâts d'une attaque, avec tous les modificateurs (armure, forêt, hauteur, anti-cavalerie).
export function damageFor(att, d, target, map) {
  const td = UNITS[target.type];
  let pct = 100;
  const armor = td.armor || 100;
  if (d.proj === 'arrow') pct = armor;
  else if (d.proj === 'bolt') pct = Math.floor((armor + 100) / 2);
  if (d.ranged && map.tiles[tileIndex(target)] === T_FOREST) pct = Math.floor(pct * 70 / 100);
  if (d.antiCav && td.cavalry) pct = Math.floor(pct * d.antiCav / 100);
  if (heightOf(map, att) > heightOf(map, target)) pct = Math.floor(pct * 125 / 100);
  return Math.floor(d.dmg * pct / 100);
}

// Avance la bataille d'une étape. Les événements (tirs, morts…) servent uniquement à l'affichage.
export function stepBattle(m) {
  setMapSize(m.params.mapType);   // la taille de la carte suit la partie (un aperçu a pu la changer)
  const b = m.battle;
  if (!b || m.phase !== 'battle') return;
  const U = b.units, map = m.map;
  b.events = b.tick === 0 && b.heroes ? b.heroes.slice() : [];   // annonce des héros à la première étape
  buildGrid(U);
  BLOCK = b.block || null; TICK = b.tick;
  if (b.def) { if (!b.fields || b.tick % FIELD_EVERY === 0) b.fields = buildFields(map, U, -1, null, b); }
  else if (!b.fields) b.fields = buildFields(map, U);
  else if (map.w * map.h > 5000) {      // carte géante : un camp à la fois, pour éviter les à-coups
    const ph = b.tick % FIELD_EVERY;
    if (ph === 0 || ph === FIELD_EVERY / 2) b.fields = buildFields(map, U, ph ? 1 : 0, b.fields);
  } else if (b.tick % FIELD_EVERY === 0) b.fields = buildFields(map, U);
  for (const u of U) { u.px = u.x; u.py = u.y; }
  const hits = [], heals = [];
  // Une étape sur deux, on parcourt les troupes dans l'autre sens : aucun camp n'a l'avantage de jouer « en premier ».
  const rev = b.tick & 1;
  for (let k = 0; k < U.length; k++) {
    const u = U[rev ? U.length - 1 - k : k];
    if (!u.alive) continue;
    const d = UNITS[u.type];
    if (d.wall) continue;                           // un mur ne fait rien : il encaisse
    if (u.cd > 0) u.cd--;
    if (d.noStun) u.stun = 0;
    if (u.stun > 0) { u.stun--; continue; }        // étourdi : ne fait rien
    if (u.path && followPath(u, d, b, map, U)) continue;   // manœuvre en cours : on avance sans combattre
    const holding = u.hold > 0;
    if (holding) u.hold--;                          // ordre « tenir » : on frappe ce qui est à portée, sans bouger
    if (d.heal) {
      // recherche complète 1 étape sur 4 (chaque soigneur à son tour), sinon on garde le choix précédent
      const kg = u.kingRef && u.kingRef.alive ? u.kingRef : null;    // médecin royal : ne s'occupe que de son roi
      if (kg) u.ally = { hurt: kg.hp < kg.maxHp ? kg : null, near: kg };
      else if (!u.ally || (b.tick + u.id) % 4 === 0 || (u.ally.hurt && !u.ally.hurt.alive) || (u.ally.near && !u.ally.near.alive)) u.ally = chooseAlly(u, U, b);
      const { hurt, near } = u.ally;
      if (hurt && hurt.hp * 100 >= hurt.maxHp * 95) u.ally = null;       // déjà soigné : on cherchera un autre blessé
      if (hurt && d2(u, hurt) <= d.range * d.range) { if (u.cd === 0) { heals.push([u, hurt]); u.cd = cdOf(u, d); } continue; }
      const goal = hurt || near;
      const keep = kg ? 1300 : 1800;
      if (goal && !holding && d2(u, goal) > keep * keep) {
        const sp = speedOf(u, d, map);
        if (!stepToward(u, goal.x, goal.y, sp, U, map)) { const g = fieldGoal(u, b, map); if (g && !hurt) stepToward(u, g[0], g[1], sp, U, map); }
      }
      continue;
    }
    if (u.cas) {          // château : ses trois archers visent chacun l'un des trois ennemis les plus proches
      if (u.cd > 0) continue;
      const r2 = (d.range + 1300) * (d.range + 1300), near3 = [];
      for (const o of U) {
        if (!o.alive || o.team === u.team) continue;
        const dd = d2(u, o);
        if (dd > r2) continue;
        near3.push([dd, o.id, o]); near3.sort((p, q) => p[0] - q[0] || p[1] - q[1]); if (near3.length > 3) near3.pop();
      }
      if (near3.length) { u.shot = (u.shot || 0) + 1; hits.push([u, near3[u.shot % near3.length][2]]); u.cd = cdOf(u, d); }
      continue;
    }
    let t = chooseTarget(u, d, U, map, b);
    if (!t) continue;
    if (d.regen && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + d.regen);
    if (d.nova) {          // onde de choc : tous les ennemis proches sont frappés d'un coup
      if (u.ncd > 0) u.ncd--;
      else {
        let n = 0;
        for (const o of U) {
          if (!o.alive || o.team === u.team || o.cas || d2(o, u) > d.nova.r * d.nova.r) continue;
          hurt(o, d.nova.dmg, false, U); n++;
        }
        if (n) { b.events.push({ k: 'nova', id: u.id, r: d.nova.r }); u.ncd = d.nova.cd; }
      }
    }
    if (d.beam) {          // rayon d'énergie : tout ce qui est sur la ligne, jusqu'à 8 cases, est touché
      if (u.bcd > 0) u.bcd--;
      else if (d2(u, t) <= d.beam.range * d.beam.range) {
        const dx = t.x - u.x, dy = t.y - u.y, len = isqrt(dx * dx + dy * dy) || 1, R = d.beam.range;
        const ex = u.x + Math.trunc(dx * R / len), ey = u.y + Math.trunc(dy * R / len);
        for (const o of U) {
          if (!o.alive || o.team === u.team || o.cas) continue;
          const ox = o.x - u.x, oy = o.y - u.y, along = Math.trunc((ox * dx + oy * dy) / len);
          if (along < 0 || along > R) continue;
          const off = Math.abs(Math.trunc((ox * dy - oy * dx) / len));
          if (off <= d.beam.w) hurt(o, d.beam.dmg, true, U);
        }
        b.events.push({ k: 'beam', from: u.id, x1: u.x, y1: u.y, x2: ex, y2: ey });
        u.bcd = d.beam.cd;
        continue;
      }
    }
    let r = rangeOf(u, d, t, map);
    if (d2(u, t) > r * r && u.nearest && u.nearest !== t && !t.m.taunt) {
      const rn = rangeOf(u, d, u.nearest, map);
      if (d2(u, u.nearest) <= rn * rn) { t = u.nearest; r = rn; }
    }
    // Un tireur bloqué derrière ses alliés tire par-dessus leurs têtes s'il est presque à portée (2e rang).
    const reach = d.ranged && u.blocked ? r + 1500 : r;
    if (d2(u, t) <= reach * reach) {
      u.target = t.id; u.targetIdx = t.idx;
      if (u.cd === 0) { hits.push([u, t]); u.cd = cdOf(u, d); }
      continue;
    }
    u.target = 0;
    // Défense : un mur sur le chemin de l'ennemi (pas de détour assez court) : il l'abat pour passer.
    if (b.def && u.team === 1 && d.speed > 0 && !holding) {
      const w = wallAhead(u, b, map), reachW = (d.ranged ? Math.min(d.range, 3000) : d.range) + 400;
      if (w && d2(u, w) <= reachW * reachW) { if (u.cd === 0) { hits.push([u, w]); u.cd = cdOf(u, d); } continue; }
    }
    if (d.speed > 0 && !holding) {
      const before = isqrt(d2(u, t));
      moveUnit(u, t, d, b, map, U);
      // « Bloqué » : ne s'est presque pas rapproché de sa cible (des alliés devant lui).
      u.blocked = before - isqrt(d2(u, t)) < (speedOf(u, d, map) / 3 | 0) && crowded(u, U);
    }
  }
  // Les coups d'une même étape sont simultanés : on les applique tous à la fin.
  const ignite = (u, o) => { if (u.m.burn) { o.burn = 4; o.burnDmg = Math.max(o.burnDmg, u.m.burn); } };
  for (const [u, t] of hits) {
    const d = UNITS[u.type], td = UNITS[t.type], um = u.m, dm = u.pow === 100 ? 100 + um.dmg : Math.floor((100 + um.dmg) * u.pow / 100);
    // Flèche ratée (archers et tours) : tirage fixé par la graine, l'étape et la troupe (le même sur toutes les machines).
    if (d.miss && mix(m.seed ^ b.tick, u.id) % 100 < Math.max(0, d.miss - um.acc)) {
      u.run = 0;
      b.events.push({ k: 'shot', p: d.proj, from: u.id, to: t.id, charge: false, miss: true });
      continue;
    }
    let dmg = Math.floor(damageFor(u, d, t, map) * dm / 100), charge = false;
    if (d.charge && u.run >= 2000 && !td.noCharge && !td.antiCav) { dmg = Math.floor(dmg * d.charge / 100); charge = true; }
    u.run = 0;
    hurt(t, dmg, d.ranged, U);
    ignite(u, t);
    if (um.stun) t.stun = Math.max(t.stun, um.stun);
    if (charge && um.cstun) t.stun = Math.max(t.stun, um.cstun);
    if (d.cavalry && !d.ranged && t.m.thorns) u.hp -= Math.floor(dmg * t.m.thorns / 100);   // piques en hérisson
    b.events.push({ k: d.ranged ? 'shot' : 'hit', p: d.proj || null, from: u.id, to: t.id, charge });
    if (d.splash) {
      for (const o of U) {
        if (o === t || !o.alive || o.team === u.team || d2(o, t) > d.splash * d.splash) continue;
        hurt(o, Math.floor(damageFor(u, d, o, map) * dm / 200), true, U); ignite(u, o);
      }
    }
    if (charge && um.csplash) {          // charge dévastatrice : renverse aussi les voisins de la cible
      for (const o of U) {
        if (o === t || !o.alive || o.team === u.team || d2(o, t) > 1200 * 1200) continue;
        hurt(o, dmg >> 1, false, U);
      }
    }
    if (um.pierce && d.proj === 'arrow') {  // flèche perforante : continue sa course derrière la cible
      const dx = t.x - u.x, dy = t.y - u.y, len = isqrt(dx * dx + dy * dy) || 1;
      const px = t.x + Math.trunc(dx * 1000 / len), py = t.y + Math.trunc(dy * 1000 / len);
      let o2 = null, best = 1300 * 1300 + 1;
      for (const o of U) {
        if (o === t || !o.alive || o.team === u.team) continue;
        const ax = o.x - px, ay = o.y - py, dd = ax * ax + ay * ay;
        if (dd < best) { best = dd; o2 = o; }
      }
      if (o2) { hurt(o2, Math.floor(dmg * um.pierce / 100), true, U); ignite(u, o2); b.events.push({ k: 'shot', p: 'arrow', from: t.id, to: o2.id, charge: false }); }
    }
  }
  for (const [u, t] of heals) {
    if (t.hp <= 0) continue;
    const amount = Math.floor(UNITS[u.type].heal * (100 + u.m.dmg) / 100);
    t.hp = Math.min(t.maxHp, t.hp + amount);
    b.events.push({ k: 'heal', from: u.id, to: t.id });
    if (u.m.gheal) for (const o of U) {
      if (o === t || !o.alive || o.team !== t.team || o.hp <= 0 || d2(o, t) > 1500 * 1500) continue;
      o.hp = Math.min(o.maxHp, o.hp + Math.floor(amount * u.m.gheal / 100));
    }
  }
  if (b.tick % TICK_RATE === 0) {        // une fois par seconde : régénération, auras, brûlures
    for (const u of U) {
      if (!u.alive || u.hp <= 0) continue;
      if (u.m.regen) u.hp = Math.min(u.maxHp, u.hp + u.m.regen);
      if (u.cas && b.tick - u.hitT >= DEFENSE.regenDelay) u.hp = Math.min(u.maxHp, u.hp + u.regen);
      if (u.m.aura) for (const o of U) if (o !== u && o.alive && o.hp > 0 && o.team === u.team && d2(o, u) <= 3000 * 3000) o.hp = Math.min(o.maxHp, o.hp + u.m.aura);
    }
    for (const u of U) if (u.alive && u.burn > 0) { u.hp -= u.burnDmg; if (--u.burn === 0) u.burnDmg = 0; }
  }
  for (const u of U) if (u.alive && u.hp <= 0) {
    u.alive = false; b.events.push({ k: 'death', id: u.id });
    // Le roi tombe : son héros se déchaîne (dégâts et cadence encore multipliés).
    const h = u.heroRef;
    if (h && h.alive && h.hp > 0) {
      h.pow *= HERO.rage; h.haste *= HERO.rage; h.rage = 1;
      h.hp -= Math.floor(h.hp / 2);            // il perd la moitié de sa vie (arrondie à l'inférieur)
      b.events.push({ k: 'rage', id: h.id, king: u.id, owner: u.owner });
    }
    if (b.def && u.team === 1) b.loot += Math.floor(UNITS[u.type].cost * DEFENSE.killPct / 100);   // butin
  }
  b.tick++;
  checkEnd(m);
}

function teamValue(U, team) {
  let v = 0;
  for (const u of U) if (u.alive && u.team === team) v += Math.floor(UNITS[u.type].cost * u.hp * 100 / u.maxHp);
  return v;
}

function checkEnd(m) {
  const U = m.battle.units;
  if (m.battle.def) {
    const b = m.battle;
    if (!b.castle.alive && m.params.difficulty !== 'difficile') { retryWave(m); return; }
    if (!b.castle.alive) {
      m.phase = 'result';
      m.result = { winner: 1, reason: 'château', alive: [U.filter(u => u.alive && u.team === 0).length, U.filter(u => u.alive && u.team === 1).length], tick: b.tick, wave: m.def.wave };
    } else if (!U.some(u => u.alive && u.team === 1) || b.tick >= BATTLE_MAX_TICKS) endWave(m);   // vague repoussée (ou en retraite)
    return;
  }
  const alive = [0, 0];
  let mobile = 0;
  for (const u of U) if (u.alive) { alive[u.team]++; const d = UNITS[u.type]; if (d.speed > 0 && d.dmg > 0) mobile++; }
  let winner = null, reason = null;
  if (alive[0] === 0 || alive[1] === 0) {
    winner = alive[0] > 0 ? 0 : alive[1] > 0 ? 1 : -1; reason = 'anéantissement';
  } else if (mobile === 0 || m.battle.tick >= BATTLE_MAX_TICKS) {
    const v0 = teamValue(U, 0), v1 = teamValue(U, 1);
    winner = v0 > v1 ? 0 : v1 > v0 ? 1 : -1; reason = mobile === 0 ? 'tours' : 'temps';
  }
  if (reason) {
    m.phase = 'result';
    m.result = { winner, reason, alive, tick: m.battle.tick };
  }
}

export function runToEnd(m, maxSteps = BATTLE_MAX_TICKS + 5) {
  let n = 0;
  while (m.phase === 'battle' && n++ < maxSteps) stepBattle(m);
  return m.result;
}

// Empreinte de l'état : deux appareils qui calculent la même bataille ont la même empreinte.
export function stateHash(m) {
  let h = 0x811c9dc5;
  const add = v => { h ^= v & 0xffff; h = Math.imul(h, 0x01000193); h ^= (v >>> 16) & 0xffff; h = Math.imul(h, 0x01000193); };
  add(m.phase === 'placement' ? 1 : m.phase === 'battle' ? 2 : 3);
  if (m.def) { add(m.def.wave); add(m.def.hp); add(m.def.lvl); add(m.def.tries || 0); for (const p of m.players) add(p.budget); }
  if (m.battle && m.phase !== 'placement') {      // (défense : entre deux vagues, l'ancienne bataille reste en mémoire)
    add(m.battle.tick);
    for (const u of m.battle.units) { add(u.id); add(u.x); add(u.y); add(u.hp); add(u.alive ? 1 : 0); }
  } else {
    for (const u of m.units) {
      add(u.id); add(u.owner); add(u.x); add(u.y); add(UNIT_ORDER.indexOf(u.type));
      if (u.o) { add(u.o.k === 'hold' ? u.o.s : 1000); if (u.o.pts) for (const [x, y] of u.o.pts) { add(x); add(y); } }
    }
  }
  return h >>> 0;
}
