// rules.js — Données du jeu et générateurs déterministes (aucun accès au DOM).
// Tout ce qui est ici donne le même résultat sur PC, iPad et Node pour une même graine.

export const TICK_RATE = 20;              // étapes de simulation par seconde (pas de temps fixe)
export const TICK_MS = 1000 / TICK_RATE;
export const TILE = 1000;                 // une case = 1000 unités entières (pas de nombres à virgule)
export const HALF = TILE / 2;
// Taille de la carte en cours. Elle change avec le type de carte (cartes géantes) : chaque création de carte
// appelle setMapSize, et tous les fichiers qui importent ces valeurs voient la nouvelle taille (liaisons « vivantes »).
export let MAP_W = 32;
export let MAP_H = 24;
export let ZONE_DEPTH = 12;               // zone de placement de chaque camp : 12 colonnes sur 32 (8 neutres au centre)
export let BATTLE_MAX_TICKS = 120 * TICK_RATE; // 2 minutes de bataille au maximum (6 sur une carte géante)
export const GIANT_MAPS = ['geante', 'fleuve'];
export const isGiant = type => GIANT_MAPS.includes(type);
export const GIANT = { w: 250, h: 150, zone: 100, minutes: 6, foe: 5 };
export function setMapSize(type) {
  const g = isGiant(type);
  MAP_W = g ? GIANT.w : 32; MAP_H = g ? GIANT.h : 24; ZONE_DEPTH = g ? GIANT.zone : 12;
  BATTLE_MAX_TICKS = (g ? GIANT.minutes * 60 : 120) * TICK_RATE;
}

// Types de cases
export const T_GRASS = 0;
export const T_FOREST = 1;   // ralentit, protège des tirs
export const T_ROCK = 2;     // infranchissable
export const T_WATER = 3;    // infranchissable
export const T_FORD = 4;     // gué ou pont : franchissable, ralentit
export const passable = k => k !== T_ROCK && k !== T_WATER;

// Les statistiques. range : portée (1000 = 1 case) ; cd : recharge en étapes (20 = 1 s) ; speed : unités par étape.
// proj : type de projectile ('arrow' flèche, 'bolt' carreau, 'stone' pierre). armor : % des dégâts de flèches subis.
// Le prix est calculé à partir de la force de la troupe (voir costOf), puis arrondi.
export const UNITS = {
  fantassin: { name: 'Fantassin', cost: 10, hp: 110, dmg: 14, range: 1500, cd: 20, speed: 50,
    role: 'Polyvalent', desc: 'Bon marché et solide : le cœur de l’armée.' },
  piquier: { name: 'Piquier', cost: 12, hp: 100, dmg: 10, range: 1500, cd: 22, speed: 42, antiCav: 300,
    role: 'Anti-cavalerie', desc: 'Sa longue pique fait triple dégât aux cavaliers et arrête leurs charges.' },
  bouclier: { name: 'Bouclier', cost: 18, hp: 200, dmg: 9, range: 1500, cd: 25, speed: 30, armor: 25, noCharge: true,
    role: 'Mur', desc: 'Lent mais très solide : les flèches ne lui font presque rien et il brise les charges.' },
  archer: { name: 'Archer', cost: 12, hp: 65, dmg: 14, range: 5000, cd: 36, speed: 45, ranged: true, proj: 'arrow', miss: 30,
    role: 'Tir', desc: 'Tire de loin (5 cases), mais rate 30 % de ses flèches. Fragile au contact. +1 case de portée sur une colline.' },
  arbaletrier: { name: 'Arbalétrier', cost: 19, hp: 70, dmg: 30, range: 5500, cd: 60, speed: 38, ranged: true, proj: 'bolt',
    role: 'Perce-armure', desc: 'Tir lent mais puissant qui transperce boucliers et armures.' },
  cavalier: { name: 'Cavalier', cost: 14, hp: 170, dmg: 22, range: 1500, cd: 25, speed: 100, charge: 300, cavalry: true,
    role: 'Charge', desc: 'Très rapide, sa charge frappe 3 fois plus fort. Fonce sur les tireurs. Craint les piquiers.' },
  chevalier: { name: 'Chevalier', cost: 42, hp: 360, dmg: 30, range: 1500, cd: 25, speed: 70, charge: 200, cavalry: true, armor: 50,
    role: 'Choc', desc: 'Cavalier en armure lourde : résiste aux flèches et écrase les lignes. Craint piquiers et arbalètes.' },
  soigneur: { name: 'Soigneur', cost: 21, hp: 60, dmg: 0, range: 3000, cd: 25, speed: 45, heal: 11,
    role: 'Soin', desc: 'Ne combat pas : soigne sans arrêt le soldat allié le plus blessé autour de lui.' },
  catapulte: { name: 'Catapulte', cost: 60, hp: 140, dmg: 34, range: 9000, minRange: 2500, cd: 100, speed: 18, ranged: true,
    proj: 'stone', splash: 1300, role: 'Siège', desc: 'Portée immense (9 cases), dégâts de zone, mais lente et sans défense de près.' },
  tour: { name: 'Tour', cost: 30, hp: 520, dmg: 14, range: 6500, cd: 36, speed: 0, ranged: true, proj: 'arrow', miss: 30,
    armor: 100, role: 'Défense', desc: 'Tour de pierre très solide, avec un archer posté au sommet : il tire comme un archer, de plus loin (6,5 cases). Si la tour tombe, l’archer tombe avec elle.' },
  roi: { name: 'Roi', cost: 95, hp: 320, dmg: 20, range: 1500, cd: 22, speed: 42, armor: 60, unique: true, king: true,
    role: 'Commandement', desc: 'Un seul par armée. Il arrive avec son médecin royal, qui le suit partout et ne soigne que lui. Au début du combat, il choisit au hasard une de vos troupes (ni soigneur, ni tour, ni mur) : elle devient un héros entouré d’une aura dorée (vie, dégâts et cadence ×3). Si le roi meurt, le héros se déchaîne : dégâts et cadence encore ×3 (×9 en tout), mais il perd la moitié de sa vie.' },
  // Ne se pose pas : il arrive avec le roi au début du combat.
  medecin: { name: 'Médecin royal', cost: 0, hp: 110, dmg: 0, range: 2500, cd: 20, speed: 42, heal: 16, escort: true,
    role: 'Soin du roi', desc: 'Suit le roi et ne soigne que lui. Si le roi tombe, il soigne les autres troupes.' },
  // Défense du royaume : murs (immobiles, ne frappent pas ; l'ennemi les contourne s'il peut, sinon il les abat).
  barricade: { name: 'Barricade', cost: 6, hp: 260, dmg: 0, range: 0, cd: 20, speed: 0, armor: 30, wall: true,
    role: 'Mur', desc: 'Pieux et chariots renversés : bon marché, vite abattus. L’ennemi qui ne peut pas la contourner doit la détruire.' },
  palissade: { name: 'Mur de bois', cost: 14, hp: 650, dmg: 0, range: 0, cd: 20, speed: 0, armor: 25, wall: true,
    role: 'Mur', desc: 'Palissade de rondins. L’ennemi la contourne s’il le peut (2 ou 3 cases au plus), sinon il doit la détruire.' },
  muraille: { name: 'Mur de pierre', cost: 30, hp: 1500, dmg: 0, range: 0, cd: 20, speed: 0, armor: 15, wall: true,
    role: 'Mur', desc: 'Mur de pierre très solide, presque insensible aux flèches. Vos troupes le contournent toutes seules.' },
  // Le château (défense du royaume) : ne se pose pas. Trois archers tirent depuis ses remparts.
  chateau: { name: 'Château', cost: 0, hp: 6000, dmg: 16, range: 6500, cd: 12, speed: 0, ranged: true, proj: 'arrow', miss: 30, armor: 100, castle: true, fort: 40,
    role: 'Château', desc: 'Le cœur du royaume. Trois archers le défendent. Il se répare après 10 s sans être touché.' },
};
// (Une troupe de plus existe, absente de UNIT_ORDER : elle ne se pose pas et n'apparaît nulle part dans les menus.)
UNITS.goku = { name: 'Son Goku', cost: 0, hp: 60000, dmg: 420, range: 1800, cd: 6, speed: 280, armor: 40, noStun: true,
  god: 4, regen: 40, splash: 2400,
  beam: { cd: 30, dmg: 3000, range: 16000, w: 1300 }, nova: { cd: 90, dmg: 1600, r: 6500 }, role: '', desc: '' };
export const UNIT_ORDER = ['fantassin', 'piquier', 'bouclier', 'archer', 'arbaletrier', 'cavalier', 'chevalier', 'soigneur', 'catapulte', 'tour', 'roi',
  'barricade', 'palissade', 'muraille'];
export const WALLS = ['barricade', 'palissade', 'muraille'];
// Héros du roi : vie, dégâts (en %) et cadence ×3 au début ; à la mort du roi, dégâts et cadence encore ×3 et la moitié
// de sa vie perdue (arrondie à l'inférieur).
export const HERO = { pow: 300, haste: 3, rage: 3, minCd: 2, hp: 3, banned: ['soigneur', 'medecin', 'tour', 'roi', 'chateau', ...WALLS] };

// ---------- Défense du royaume ----------
// Château : vie et réparation par niveau de renfort ; prix du renfort qui augmente à chaque achat.
export const DEFENSE = {
  waves: 20, start: 220, castleX: 4, regenDelay: 10 * 20,
  maxHp: lvl => 6000 + 1500 * lvl, regen: lvl => 20 + 15 * lvl, upgradeCost: lvl => Math.round(50 * Math.pow(1.5, lvl)),
  waveBudget: w => Math.round(62 + 37 * w + 2.7 * w * w), killPct: 65, waveBonus: w => 30 + 9 * w,
};

// Dégâts par seconde d'une troupe (pour l'affichage).
export const dps = d => (d.heal ? d.heal : d.dmg) * TICK_RATE / d.cd;

export const BUDGETS = { petit: 400, moyen: 700, grand: 1100 };
export const BUDGET_LABELS = { petit: 'Petite (400)', moyen: 'Moyenne (700)', grand: 'Grande (1 100)' };
export const DIFFICULTIES = { facile: 80, normal: 100, difficile: 125 }; // % du budget des bots
export const DIFFICULTY_LABELS = { facile: 'Facile', normal: 'Normal', difficile: 'Difficile' };
// Défense du royaume : les trois modes (mêmes clés que la difficulté, pour le salon et le réseau).
export const DEFENSE_MODES = { facile: 'Facile', normal: 'Moyen', difficile: 'Hardcore' };
export const DEFENSE_MODE_HINTS = {
  facile: 'Si le château tombe, on reprend la vague perdue.',
  normal: 'Si le château tombe, on reprend 5 vagues plus tôt.',
  difficile: 'L’ennemi a toujours 1,5 fois vos ressources, et la vague 20 est la bataille la plus dure du jeu. Si le château tombe, tout est perdu.',
};

export const MAP_TYPES = ['aleatoire', 'vierge', 'plaine', 'collines', 'riviere', 'foret', 'defile', 'geante', 'fleuve'];
export const MAP_LABELS = { aleatoire: 'Au hasard', vierge: 'Vierge', plaine: 'Plaine', collines: 'Collines',
  riviere: 'Rivière', foret: 'Forêt', defile: 'Défilé', geante: '🗺 Géante', fleuve: '🗺 Grand fleuve' };

// Décor des cartes : thème (lié au chapitre de la campagne) et bâtiments. Les bâtiments sont des cases infranchissables,
// comme les rochers ; seul leur dessin change. Codes : voir BUILDINGS.
export const THEMES = ['village', 'marche', 'abbaye', 'barons', 'cendre'];
export const BUILDINGS = { 1: 'maison', 2: 'ferme brûlée', 3: 'moulin', 4: 'chapelle', 5: 'tour de guet', 6: 'manoir',
  7: 'ruine', 8: 'tente', 9: 'palissade', 10: 'muraille' };
const THEME_BUILDINGS = {
  village: [1, 1, 3, 1, 5],          // mode libre : hameaux paisibles
  marche: [2, 1, 2, 3, 2],           // chapitre I : la Marche brûle
  abbaye: [4, 1, 1, 10, 4],          // chapitre II : abbayes et cloîtres
  barons: [6, 5, 1, 10, 6],          // chapitre III : manoirs et tours des barons
  cendre: [7, 2, 7, 5, 7],           // chapitre IV : ruines et cendres
};
export const MAP_HINTS = {
  vierge: 'Terrain plat et nu : seule la stratégie compte.',
  plaine: 'Quelques bois et rochers.',
  collines: 'Des hauteurs : +25 % de dégâts en tirant d’en haut, +1 case de portée pour les tireurs.',
  riviere: 'Une rivière coupe la carte : on ne passe que par les gués.',
  foret: 'Grands bois : ils ralentissent et protègent des flèches.',
  defile: 'Des falaises ne laissent que quelques passages étroits.',
  geante: 'Carte géante (250 × 150 cases) : collines, forêts et villages. Armées 3 fois plus grandes, 200 troupes, 6 minutes.',
  fleuve: 'Carte géante (250 × 150 cases) coupée par un grand fleuve et ses ponts. Armées 3 fois plus grandes, 200 troupes, 6 minutes.',
};

// Cartes dessinées à la main pour les batailles de boss de la campagne (le joueur à gauche, le boss à droite).
// . herbe  f forêt  # rocher/muraille  ~ eau  = pont ou gué  ^ hauteur 1  A hauteur 2
export const BOSS_MAPS = ['camp', 'pont', 'col', 'citadelle'];
Object.assign(MAP_LABELS, { camp: 'Camp retranché', pont: 'Pont fortifié', col: 'Col de montagne', citadelle: 'Citadelle' });
const BOSS_LAYOUTS = {
  camp: [
    '......ff........#^^^^^^^', '.....fff........#^^^^^^^', '................#^^AA^^^', '..^^..........ff.^^AA^^^',
    '..^^..........ff.^^^^^^^', '................#^^^^^^^', '......#.........#^^^^^^^', '......#.........#^^^^^^^',
    '...........ff....^^^^^^^', '...........ff....^^^^^^^', '......#.........#^^^^^^^', '......#.........#^^^^^^^',
    '................#^^^^^^^', '..^^..........ff.^^^^^^^', '..^^..........ff.^^AA^^^', '................#^^AA^^^',
    '.....fff........#^^^^^^^', '......ff........#^^^^^^^'],
  pont: [
    '....ff....~~~~....ff....', '...fff....~~~~.....ff...', '..........====..........', '..........~~~~..........',
    '...^^.....~~~~.....^^...', '...^^.....~~~~.....^^...', '..........~~~~....#.....', '......#...~~~~..........',
    '..........====..........', '..........====..........', '......#...~~~~..........', '..........~~~~....#.....',
    '...^^.....~~~~.....^^...', '...^^.....~~~~.....^^...', '..........~~~~..........', '..........====..........',
    '...fff....~~~~.....ff...', '....ff....~~~~....ff....'],
  col: [
    '........##......#^^AAAAA', '.......####.....^^^AAAAA', '......#######...^^^AAAAA', '......#########.^^^AAAAA',
    '.......########.^^^AAAAA', '........#######^^^^AAAAA', '..........ff....^^^AAAAA', '................^^^AAAAA',
    '................^^^^AAAA', '................^^^^AAAA', '................^^^AAAAA', '..........ff....^^^AAAAA',
    '........#######^^^^AAAAA', '.......########.^^^AAAAA', '......#########.^^^AAAAA', '......#######...^^^AAAAA',
    '.......####.....^^^AAAAA', '........##......#^^AAAAA'],
  citadelle: [
    '....ff.........#########', '...............#^^^^^^^#', '...^^..........#^^^^^^^#', '...^^..........#^^^^^^^#',
    '...............^^^^^^^^#', '......#........#^^^^^^^#', '......#........#^^^AAA^#', '...............#^^^AAA^#',
    '....ff.........^^^^AAA^#', '....ff.........^^^^AAA^#', '...............#^^^AAA^#', '......#........#^^^AAA^#',
    '......#........#^^^^^^^#', '...............^^^^^^^^#', '...^^..........#^^^^^^^#', '...^^..........#^^^^^^^#',
    '...............#^^^^^^^#', '....ff.........#########'],
};
// Les plans sont dessinés sur 24 × 18 cases puis agrandis à la taille de la carte (32 × 24), en gardant la symétrie haut/bas.
const LW = 24, LH = 18;
const srcX = x => (x < MAP_W / 2 ? Math.floor(x * LW / MAP_W) : LW - 1 - Math.floor((MAP_W - 1 - x) * LW / MAP_W));
const srcY = y => (y < MAP_H / 2 ? Math.floor(y * LH / MAP_H) : LH - 1 - Math.floor((MAP_H - 1 - y) * LH / MAP_H));
// Case de la grande carte qui correspond à une case du plan (le milieu des cases agrandies).
export function bossCell(x, y) {
  const xs = [], ys = [];
  for (let i = 0; i < MAP_W; i++) if (srcX(i) === x) xs.push(i);
  for (let j = 0; j < MAP_H; j++) if (srcY(j) === y) ys.push(j);
  return [xs[(xs.length - 1) >> 1] ?? 0, ys[(ys.length - 1) >> 1] ?? 0];
}
function bossMap(kind) {
  const W = MAP_W, H = MAP_H, rows = BOSS_LAYOUTS[kind];
  const t = new Array(W * H).fill(0), h = new Array(W * H).fill(0);
  const K = { '.': [T_GRASS, 0], f: [T_FOREST, 0], '#': [T_ROCK, 0], '~': [T_WATER, 0], '=': [T_FORD, 0], '^': [T_GRASS, 1], A: [T_GRASS, 2] };
  const wall = { camp: 9, pont: 10, col: 0, citadelle: 10 }[kind];
  const deco = new Array(W * H).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [k, z] = K[rows[srcY(y)][srcX(x)]]; t[y * W + x] = k; h[y * W + x] = z;
    if (k === T_ROCK) deco[y * W + x] = wall;
  }
  // Le camp de Varrek : des tentes dans le camp ennemi (sur l'herbe en hauteur, à l'arrière).
  if (kind === 'camp') for (const [x, y] of [[29, 3], [30, 7], [29, 16], [30, 20], [31, 11]]) { t[y * W + x] = T_ROCK; deco[y * W + x] = 8; }
  return { w: W, h: H, tiles: t, height: h, deco, kind };
}

export function isUnitType(t) {
  return typeof t === 'string' && UNIT_ORDER.includes(t);   // le médecin royal ne se pose pas : il vient avec le roi
}

// Générateur pseudo-aléatoire déterministe (mulberry32), uniquement des opérations entières.
export function makeRng(seed) {
  let a = seed >>> 0;
  function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  return { next, int(n) { return n <= 0 ? 0 : next() % n; } };
}

export function mix(a, b) {
  let h = Math.imul((a >>> 0) ^ 0x85ebca6b, 0xc2b2ae35) ^ Math.imul((b >>> 0) + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return h >>> 0;
}

// ---------- Cartes ----------

function isConnected(tiles, W, H) {
  let start = -1, total = 0;
  for (let i = 0; i < tiles.length; i++) if (passable(tiles[i])) { total++; if (start < 0) start = i; }
  if (start < 0) return false;
  const seen = new Uint8Array(tiles.length); const q = [start]; seen[start] = 1; let n = 0;
  while (q.length) {
    const c = q.pop(); n++;
    const x = c % W, y = (c / W) | 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const k = ny * W + nx;
      if (!seen[k] && passable(tiles[k])) { seen[k] = 1; q.push(k); }
    }
  }
  return n === total;
}

export function resolveMapType(type, seed) {
  if (MAP_TYPES.includes(type) && type !== 'aleatoire') return type;
  const pool = ['plaine', 'collines', 'riviere', 'foret', 'defile'];
  return pool[mix(seed, 0xA11) % pool.length];
}

// Carte symétrique (miroir gauche/droite) pour que les deux camps soient à égalité.
// Chaque case a un type (tiles) et une hauteur 0, 1 ou 2 (height).
export function generateMap(seed, type = 'aleatoire', theme = 'village') {
  setMapSize(type);
  const th = THEMES.includes(theme) ? theme : 'village';
  const mp = BOSS_MAPS.includes(type) ? bossMap(type) : isGiant(type) ? giantMap(seed, type, th) : baseMap(seed, type, th);
  mp.theme = th;                 // pour le dessin : couleurs du sol, arbres brûlés du dernier chapitre…
  return mp;
}

function baseMap(seed, type, theme) {
  const kind = resolveMapType(type, seed);
  const builds = kind === 'vierge' ? null : THEME_BUILDINGS[theme] || THEME_BUILDINGS.village;
  const W = MAP_W, H = MAP_H, halfW = W / 2;
  const rng = makeRng(mix(seed, 0x51ED));
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  for (let attempt = 0; attempt < 60; attempt++) {
    const t = new Array(W * H).fill(T_GRASS);
    const h = new Array(W * H).fill(0);
    const walk = (count, xmin, xmax, len, fn) => {
      for (let i = 0; i < count; i++) {
        let x = xmin + rng.int(xmax - xmin + 1), y = rng.int(H);
        const n = len[0] + rng.int(len[1] - len[0] + 1);
        for (let k = 0; k < n; k++) {
          fn(x, y);
          x = clamp(x + rng.int(3) - 1, xmin, xmax);
          y = clamp(y + rng.int(3) - 1, 0, H - 1);
        }
      }
    };
    const set = v => (x, y) => { t[y * W + x] = v; };
    const blob = (cx, cy, r, fn) => {
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= halfW || y >= H) continue;
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= r * r + rng.int(2)) fn(x, y);
      }
    };
    if (kind === 'plaine') {
      walk(5 + rng.int(4), 0, halfW - 1, [3, 9], set(T_FOREST));
      walk(3 + rng.int(3), 3, halfW - 1, [2, 5], set(T_ROCK));
    } else if (kind === 'collines') {
      const hills = 3 + rng.int(2);
      for (let i = 0; i < hills; i++) {
        const cx = 2 + rng.int(halfW - 3), cy = 2 + rng.int(H - 4), r = 2 + rng.int(3);
        blob(cx, cy, r, (x, y) => { h[y * W + x] = Math.max(h[y * W + x], 1); });
        if (rng.int(2)) blob(cx, cy, r - 2 + rng.int(2), (x, y) => { h[y * W + x] = 2; });
      }
      walk(3 + rng.int(3), 0, halfW - 1, [3, 7], set(T_FOREST));
    } else if (kind === 'riviere') {
      // Rivière au centre (2 colonnes), avec 2 ou 3 gués symétriques.
      for (let y = 0; y < H; y++) t[y * W + halfW - 1] = T_WATER;
      const fords = 3 + rng.int(2);
      for (let i = 0; i < fords; i++) {
        const y = 1 + Math.floor((i + 0.5) * (H - 2) / fords) + rng.int(3) - 1;
        t[y * W + halfW - 1] = T_FORD;
      }
      walk(5 + rng.int(3), 0, halfW - 2, [3, 8], set(T_FOREST));
      walk(2 + rng.int(2), 2, halfW - 3, [1, 3], set(T_ROCK));
      // Une petite butte de chaque côté de la rivière.
      blob(halfW - 4, 2 + rng.int(H - 4), 1, (x, y) => { if (t[y * W + x] === T_GRASS) h[y * W + x] = 1; });
    } else if (kind === 'foret') {
      walk(12 + rng.int(5), 0, halfW - 1, [6, 13], set(T_FOREST));
      walk(2 + rng.int(2), 3, halfW - 1, [1, 3], set(T_ROCK));
    } else if (kind === 'defile') {
      // Une falaise au milieu de chaque moitié, percée de quelques passages.
      const x = halfW - 3 - rng.int(2);
      const gaps = new Set();
      const ng = 3 + rng.int(2);
      for (let i = 0; i < ng; i++) {
        const gy = 1 + Math.floor((i + 0.5) * (H - 2) / ng) + rng.int(3) - 1;
        gaps.add(gy); gaps.add(gy + 1);
      }
      for (let y = 0; y < H; y++) if (!gaps.has(y)) { t[y * W + x] = T_ROCK; if (rng.int(3) === 0) t[y * W + x - 1] = T_ROCK; }
      for (let y = 0; y < H; y++) if (t[y * W + x] !== T_ROCK) h[y * W + x] = 0;
      blob(x - 3, 2 + rng.int(H - 4), 2, (xx, yy) => { if (t[yy * W + xx] === T_GRASS) h[yy * W + xx] = 1; });
      walk(3 + rng.int(3), 0, x - 2, [3, 7], set(T_FOREST));
    }
    // Pas de hauteur sous l'eau ni sous les gués.
    for (let i = 0; i < W * H; i++) if (t[i] === T_WATER || t[i] === T_FORD) h[i] = 0;
    // Hameaux : 2 groupes de bâtiments dans le no man's land (et leur reflet), sur de l'herbe plate.
    const deco = new Array(W * H).fill(0);
    if (builds) for (let i = 0; i < 2; i++) {
      let x = ZONE_DEPTH + rng.int(halfW - ZONE_DEPTH - 1), y = 1 + rng.int(H - 2);
      const n = 2 + rng.int(2);
      for (let k = 0; k < n; k++) {
        const j = y * W + x;
        if (t[j] === T_GRASS && h[j] === 0) { t[j] = T_ROCK; deco[j] = builds[rng.int(builds.length)]; }
        if (rng.int(2)) x = clamp(x + (rng.int(2) ? 1 : -1), ZONE_DEPTH, halfW - 2); else y = clamp(y + (rng.int(2) ? 1 : -1), 0, H - 1);
      }
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < halfW; x++) {
      t[y * W + (W - 1 - x)] = t[y * W + x];
      h[y * W + (W - 1 - x)] = h[y * W + x];
      deco[y * W + (W - 1 - x)] = deco[y * W + x];
    }
    if (isConnected(t, W, H)) return { w: W, h: H, tiles: t, height: h, deco, kind };
  }
  return { w: W, h: H, tiles: new Array(W * H).fill(T_GRASS), height: new Array(W * H).fill(0), deco: new Array(W * H).fill(0), kind: 'vierge' };
}

// Cartes géantes (250 × 150) : même principe (moitié gauche tirée au hasard, puis reflet), à plus grande échelle.
function giantMap(seed, type, theme) {
  const W = MAP_W, H = MAP_H, halfW = W / 2, builds = THEME_BUILDINGS[theme];
  const rng = makeRng(mix(seed, 0x6EA7));
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  for (let attempt = 0; attempt < 20; attempt++) {
    const t = new Uint8Array(W * H), h = new Uint8Array(W * H), deco = new Uint8Array(W * H);
    const walk = (count, xmin, xmax, len, fn) => {
      for (let i = 0; i < count; i++) {
        let x = xmin + rng.int(xmax - xmin + 1), y = rng.int(H);
        const n = len[0] + rng.int(len[1] - len[0] + 1);
        for (let k = 0; k < n; k++) { fn(x, y); x = clamp(x + rng.int(3) - 1, xmin, xmax); y = clamp(y + rng.int(3) - 1, 0, H - 1); }
      }
    };
    const blob = (cx, cy, r, fn) => {
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= halfW || y >= H) continue;
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= r * r + rng.int(3)) fn(x, y);
      }
    };
    // Collines (parfois avec un sommet), bois, rochers.
    for (let i = 0; i < 26; i++) {
      const cx = rng.int(halfW), cy = rng.int(H), r = 3 + rng.int(6);
      blob(cx, cy, r, (x, y) => { h[y * W + x] = Math.max(h[y * W + x], 1); });
      if (rng.int(3) === 0) blob(cx, cy, r - 2, (x, y) => { h[y * W + x] = 2; });
    }
    for (let i = 0; i < 70; i++) { const cx = rng.int(halfW), cy = rng.int(H); walk(1, Math.max(0, cx - 6), Math.min(halfW - 1, cx + 6), [12, 40], (x, y) => { t[y * W + x] = T_FOREST; }); }
    walk(30, 0, halfW - 1, [1, 4], (x, y) => { t[y * W + x] = T_ROCK; });
    if (type === 'fleuve') {
      // Grand fleuve (6 colonnes au centre, qui serpente un peu), avec 7 ponts.
      let cx = halfW - 3;
      for (let y = 0; y < H; y++) {
        if (y % 6 === 0) cx = clamp(cx + rng.int(3) - 1, halfW - 6, halfW - 3);
        for (let x = cx; x < halfW; x++) { t[y * W + x] = T_WATER; h[y * W + x] = 0; }
      }
      for (let i = 0; i < 7; i++) {
        const y = 6 + Math.floor(i * (H - 12) / 6) + rng.int(3) - 1;
        for (let x = halfW - 8; x < halfW; x++) if (t[y * W + x] === T_WATER) t[y * W + x] = T_FORD;
      }
      // Quelques lacs dans les campagnes
      for (let i = 0; i < 4; i++) blob(10 + rng.int(halfW - 30), 5 + rng.int(H - 10), 2 + rng.int(3), (x, y) => { t[y * W + x] = T_WATER; h[y * W + x] = 0; });
    }
    // Villages : 12 groupes de bâtiments du thème.
    for (let i = 0; i < 12; i++) {
      let x = 4 + rng.int(halfW - 12), y = 2 + rng.int(H - 4);
      const n = 3 + rng.int(5);
      for (let k = 0; k < n; k++) {
        const j = y * W + x;
        if (t[j] === T_GRASS) { t[j] = T_ROCK; deco[j] = builds[rng.int(builds.length)]; }
        x = clamp(x + rng.int(3) - 1, 0, halfW - 1); y = clamp(y + rng.int(3) - 1, 0, H - 1);
      }
    }
    for (let i = 0; i < W * H; i++) if (t[i] === T_WATER || t[i] === T_FORD) h[i] = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < halfW; x++) {
      const a = y * W + x, b = y * W + (W - 1 - x);
      t[b] = t[a]; h[b] = h[a]; deco[b] = deco[a];
    }
    if (isConnected(t, W, H)) return { w: W, h: H, tiles: t, height: h, deco, kind: type };
  }
  return { w: W, h: H, tiles: new Uint8Array(W * H), height: new Uint8Array(W * H), deco: new Uint8Array(W * H), kind: type };
}

// Zone de placement d'un joueur : son camp (gauche ou droite), découpé en bandes s'il y a plusieurs alliés.
export function zoneFor(team, slot, slots) {
  const x0 = team === 0 ? 0 : MAP_W - ZONE_DEPTH;
  const rows = Math.floor(MAP_H / slots);
  const y0 = slot * rows;
  const y1 = slot === slots - 1 ? MAP_H - 1 : y0 + rows - 1;
  return { x0, y0, x1: x0 + ZONE_DEPTH - 1, y1 };
}

export function inZone(z, x, y) {
  return x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1;
}

// ---------- Armée des bots ----------

// Chaque stratégie s'inspire d'une doctrine réelle : une composition (poids par type de troupe) et une manière de
// disposer l'armée (« formation »). La formation donne, pour la k-ième troupe d'un groupe de n, une profondeur
// (0 = premier rang, face à l'ennemi) et une rangée (0 = haut de la zone, 1 = bas), en fractions.
const GROUP = { fantassin: 'inf', piquier: 'inf', bouclier: 'inf', archer: 'tir', arbaletrier: 'tir', cavalier: 'cav', chevalier: 'cav',
  soigneur: 'sou', roi: 'sou', catapulte: 'sie', tour: 'sie' };
// Une ligne (plusieurs rangs si elle est pleine) entre les rangées lo et hi, à la profondeur d0, une case sur « gap ».
const line = (k, n, d0, lo, hi, R, gap = 1) => {
  const cap = Math.max(1, Math.floor((hi - lo) * R / gap) + 1), rank = Math.floor(k / cap), i = k % cap;
  const m = Math.min(cap, n - rank * cap);
  return [d0 + rank, m <= 1 ? (lo + hi) / 2 : lo + (hi - lo) * i / (m - 1)];
};
// Un bloc serré (carré) centré sur la rangée c, à la profondeur d0.
const block = (k, n, d0, c, R) => {
  const side = Math.max(1, Math.ceil(Math.sqrt(n))), r = Math.floor(k / side), i = k % side;
  return [d0 + r, c + (i - (side - 1) / 2) / R];
};
// Plusieurs blocs (hérissons, poings) : la troupe k va dans le bloc k % nb.
const blocks = (k, n, d0, centers, R) => {
  const nb = centers.length, j = k % nb, kk = Math.floor(k / nb), nn = Math.ceil((n - j) / nb);
  return block(kk, nn, d0, centers[j], R);
};
export const STRATEGIES = [
  { id: 'napoleon', name: 'ordre napoléonien', desc: 'tireurs en longues rangées derrière un rideau d’infanterie, grande batterie au centre',
    w: { archer: 30, arbaletrier: 20, fantassin: 14, bouclier: 12, catapulte: 7, cavalier: 8, soigneur: 5 },
    f: { inf: (k, n, R) => line(k, n, 0, 0.05, 0.95, R, 2), tir: (k, n, R) => line(k, n, 2, 0.03, 0.97, R, 1),
      cav: (k, n, R) => blocks(k, n, 5, [0.08, 0.92], R), sou: (k, n, R) => line(k, n, 5, 0.3, 0.7, R, 2), sie: (k, n, R) => line(k, n, 7, 0.35, 0.65, R, 2) } },
  { id: 'blitz', name: 'blitzkrieg', desc: 'cavalerie et chevaliers concentrés en poings serrés à l’avant, l’infanterie suit',
    w: { cavalier: 34, chevalier: 24, fantassin: 16, archer: 8, soigneur: 8, piquier: 4 }, orders: 'none',
    f: { cav: (k, n, R, Z) => blocks(k, n, 0, Z.fists, R), inf: (k, n, R, Z) => blocks(k, n, 3, Z.fists, R),
      tir: (k, n, R) => block(k, n, 5, 0.5, R), sou: (k, n, R, Z) => blocks(k, n, 4, Z.fists, R), sie: (k, n, R) => line(k, n, 7, 0.3, 0.7, R, 3) } },
  { id: 'azincourt', name: 'herse d’Azincourt', desc: 'archers en coins avancés sur les ailes, hommes d’armes à pied au centre (1415)',
    w: { archer: 40, fantassin: 18, bouclier: 12, piquier: 12, chevalier: 6, soigneur: 6 },
    f: { tir: (k, n, R) => { const side = k % 2, kk = k >> 1, nn = Math.ceil((n - side) / 2); const [d, r] = block(kk, nn, 0, side ? 0.82 : 0.18, R); return [d, r]; },
      inf: (k, n, R) => line(k, n, 1, 0.36, 0.64, R, 1), cav: (k, n, R) => block(k, n, 5, 0.5, R),
      sou: (k, n, R) => line(k, n, 4, 0.4, 0.6, R, 1), sie: (k, n, R) => line(k, n, 6, 0.4, 0.6, R, 2) } },
  { id: 'schiltron', name: 'schiltrons écossais', desc: 'hérissons serrés de piques et de boucliers, tireurs à l’abri au cœur (Stirling, 1297)',
    w: { piquier: 38, bouclier: 18, fantassin: 10, archer: 18, soigneur: 10, cavalier: 6 },
    f: { inf: (k, n, R) => blocks(k, n, 0, [0.2, 0.5, 0.8], R), tir: (k, n, R) => blocks(k, n, 3, [0.2, 0.5, 0.8], R),
      sou: (k, n, R) => blocks(k, n, 4, [0.2, 0.5, 0.8], R), cav: (k, n, R) => line(k, n, 6, 0.35, 0.65, R, 2), sie: (k, n, R) => line(k, n, 7, 0.4, 0.6, R, 2) } },
  { id: 'mur', name: 'mur de boucliers', desc: 'une ligne continue de boucliers, l’infanterie juste derrière (Hastings, 1066)',
    w: { bouclier: 36, fantassin: 26, piquier: 8, archer: 18, soigneur: 8, catapulte: 2 },
    f: { inf: (k, n, R) => line(k, n, 0, 0.04, 0.96, R, 1), tir: (k, n, R) => line(k, n, 4, 0.1, 0.9, R, 2),
      cav: (k, n, R) => blocks(k, n, 5, [0.1, 0.9], R), sou: (k, n, R) => line(k, n, 3, 0.2, 0.8, R, 3), sie: (k, n, R) => line(k, n, 7, 0.4, 0.6, R, 2) } },
  { id: 'haie', name: 'charge en haie', desc: 'chevaliers alignés au premier rang pour une charge frontale (chevalerie franque)',
    w: { chevalier: 40, cavalier: 14, fantassin: 18, arbaletrier: 14, soigneur: 8 },
    f: { cav: (k, n, R) => line(k, n, 0, 0.06, 0.94, R, 1), inf: (k, n, R) => line(k, n, 3, 0.1, 0.9, R, 2),
      tir: (k, n, R) => line(k, n, 5, 0.15, 0.85, R, 2), sou: (k, n, R) => line(k, n, 4, 0.3, 0.7, R, 2), sie: (k, n, R) => line(k, n, 7, 0.4, 0.6, R, 2) } },
  { id: 'zhengqi', name: 'zheng et qi (Sun Tzu)', desc: 'un centre solide fixe l’ennemi, la cavalerie cachée sur les ailes le prend à revers',
    w: { fantassin: 20, bouclier: 14, piquier: 10, arbaletrier: 18, cavalier: 24, chevalier: 6, soigneur: 8 }, orders: 'qi',
    f: { inf: (k, n, R) => block(k, n, 0, 0.5, R), tir: (k, n, R) => block(k, n, 3, 0.5, R),
      cav: (k, n, R) => { const side = k % 2, kk = k >> 1; return [1 + (kk % 3), side ? 1 - (Math.floor(kk / 3) / R) : Math.floor(kk / 3) / R]; },
      sou: (k, n, R) => block(k, n, 6, 0.5, R), sie: (k, n, R) => line(k, n, 7, 0.4, 0.6, R, 2) } },
  { id: 'yanxing', name: 'vol d’oies sauvages (Yanxing)', desc: 'formation en V ouvert vers l’ennemi : arbalétriers sur les branches, choc au fond du V',
    w: { arbaletrier: 30, archer: 16, fantassin: 16, piquier: 12, cavalier: 10, soigneur: 8, catapulte: 4 },
    f: { tir: (k, n, R) => { const side = k % 2, kk = k >> 1, nn = Math.max(1, Math.ceil(n / 2)), t = kk / nn; return [Math.round(t * 5), side ? 0.95 - t * 0.38 : 0.05 + t * 0.38]; },
      inf: (k, n, R) => block(k, n, 5, 0.5, R), cav: (k, n, R) => block(k, n, 7, 0.5, R), sou: (k, n, R) => line(k, n, 6, 0.4, 0.6, R, 1),
      sie: (k, n, R) => line(k, n, 8, 0.4, 0.6, R, 2) } },
  { id: 'bagua', name: 'huit trigrammes (Zhuge Liang)', desc: 'anneaux concentriques : piques dehors, tireurs ensuite, soigneurs, tours et roi au cœur',
    w: { piquier: 18, bouclier: 14, archer: 18, arbaletrier: 12, soigneur: 12, tour: 8, catapulte: 4, fantassin: 8 },
    f: { inf: (k, n, R) => ring(k, n, 3.6, R), tir: (k, n, R) => ring(k, n, 2.3, R), sou: (k, n, R) => ring(k, n, 1.1, R),
      sie: (k, n, R) => ring(k, n, 0.01, R), cav: (k, n, R) => line(k, n, 8, 0.2, 0.8, R, 3) } },
  { id: 'yuli', name: 'écailles de poisson (Yu Li)', desc: 'un coin serré, pointe vers l’ennemi : infanterie lourde devant, tireurs au cœur',
    w: { bouclier: 22, fantassin: 22, piquier: 10, archer: 16, arbaletrier: 10, chevalier: 8, soigneur: 8 },
    f: { inf: (k, n, R) => wedge(k, 0, R), tir: (k, n, R, Z) => wedge(k, Z.wedgeInf, R), cav: (k, n, R) => blocks(k, n, 6, [0.25, 0.75], R),
      sou: (k, n, R, Z) => wedge(k, Z.wedgeInf + Z.wedgeTir, R), sie: (k, n, R) => line(k, n, 8, 0.4, 0.6, R, 2) } },
  { id: 'forteresse', name: 'forteresse', desc: 'tours et catapultes à l’abri d’une ligne de piques',
    w: { fantassin: 15, piquier: 15, bouclier: 20, archer: 20, catapulte: 10, tour: 15, soigneur: 5 },
    f: { inf: (k, n, R) => line(k, n, 0, 0.05, 0.95, R, 1), tir: (k, n, R) => line(k, n, 2, 0.1, 0.9, R, 1),
      sie: (k, n, R) => line(k, n, 4, 0.08, 0.92, R, 2), sou: (k, n, R) => line(k, n, 3, 0.3, 0.7, R, 2), cav: (k, n, R) => blocks(k, n, 6, [0.1, 0.9], R) } },
];
// Anneau (huit trigrammes) de rayon r cases autour du centre de la formation (profondeur 4, mi-hauteur).
function ring(k, n, r, R) {
  const a = (k + 0.5) * 2 * Math.PI / Math.max(1, n), rr = r + Math.floor(k / Math.max(8, Math.round(r * 6.3))) * 0.9;
  return [4 + rr * Math.cos(a), 0.5 + rr * Math.sin(a) / R];
}
// Coin (écailles de poisson) : la rangée j du coin compte 2j + 1 troupes ; « from » = troupes déjà placées devant.
function wedge(k, from, R) {
  let i = k + from, j = 0;
  while (i >= 2 * j + 1) { i -= 2 * j + 1; j++; }
  return [j, 0.5 + (i - j) / R];
}
// Ancien comportement (armée imposée par la campagne) : profondeur par type, rangée au hasard.
const DEPTH = { bouclier: [0, 1], piquier: [0, 2], fantassin: [0, 2], cavalier: [1, 3], chevalier: [1, 3],
  archer: [3, 5], arbaletrier: [3, 5], soigneur: [2, 4], catapulte: [6, 8], tour: [5, 8], roi: [5, 7] };
const LIMIT = { tour: 150, catapulte: 120, chevalier: 60, soigneur: 70 }; // au plus 1 par tranche de crédits
export const KING_MIN_BUDGET = 330;   // un bot n'emmène un roi qu'avec une armée assez grande pour en profiter

// isFree(x, y) dit si une case est libre. Renvoie { archetype, strategy, units: [{ type, x, y, o? }] }.
// forced : armée imposée (campagne) { name, w: poids par type } ; maxUnits : effectif maximal.
// opts.king : le bot peut emmener un roi (mode libre, en ligne, défense) ; opts.strategy : identifiant imposé.
export function planBotArmy(seed, budget, zone, team, isFree, forced = null, maxUnits = 999, opts = {}) {
  const rng = makeRng(seed);
  const strat = forced ? null : STRATEGIES.find(s => s.id === opts.strategy) || STRATEGIES[rng.int(STRATEGIES.length)];
  const arch = forced || strat;
  const picks = [], count = {};
  let left = budget, guard = 0;
  // Le roi d'abord (une fois sur deux, si l'armée est assez grande) : il compte dans le budget.
  if (opts.king && !forced && budget >= KING_MIN_BUDGET && maxUnits > 1 && rng.int(2) === 0) { picks.push('roi'); left -= UNITS.roi.cost; }
  while (left >= 10 && picks.length < maxUnits && guard++ < 4000) {
    const opts2 = UNIT_ORDER.filter(k => UNITS[k].cost <= left && (arch.w[k] || 0) > 0 &&
      (!LIMIT[k] || (count[k] || 0) < Math.max(1, Math.floor(budget / LIMIT[k]))));
    if (!opts2.length) break;
    let total = 0; for (const k of opts2) total += arch.w[k];
    let r = rng.int(total), k = opts2[0];
    for (const o of opts2) { if (r < arch.w[o]) { k = o; break; } r -= arch.w[o]; }
    picks.push(k); left -= UNITS[k].cost; count[k] = (count[k] || 0) + 1;
  }
  const rows = zone.y1 - zone.y0 + 1, cols = zone.x1 - zone.x0 + 1;
  const depthToX = d => (team === 0 ? zone.x1 - d : zone.x0 + d);
  const taken = new Set();
  const free = (x, y) => inZone(zone, x, y) && !taken.has(y * MAP_W + x) && isFree(x, y);
  const units = [];
  const zk = Math.max(1, Math.floor(cols / 12));
  const put = (k, d, row) => {
    const spot = nearestFree(depthToX(Math.max(0, Math.min(cols - 1, d))), Math.max(zone.y0, Math.min(zone.y1, row)), free);
    if (spot) { taken.add(spot.y * MAP_W + spot.x); units.push({ type: k, x: spot.x, y: spot.y }); return units[units.length - 1]; }
    return null;
  };
  if (!strat) {
    for (const k of picks) {
      const [dmin, dmax] = DEPTH[k];
      const d = (dmin + rng.int(dmax - dmin + 1)) * zk + rng.int(zk);
      let row;
      if (UNITS[k].cavalry) {
        const edge = Math.max(1, rows >> 2);
        row = rng.int(2) === 0 ? zone.y0 + rng.int(edge) : zone.y1 - rng.int(edge);
      } else row = zone.y0 + ((rng.int(rows) + rng.int(rows)) >> 1);
      put(k, d, row);
    }
    return { archetype: arch.name, strategy: null, units };
  }
  // Formation : on range les troupes par groupe (rang de devant d'abord), puis chacune à sa place.
  const byGroup = { inf: [], tir: [], cav: [], sou: [], sie: [] };
  for (const k of picks) byGroup[GROUP[k]].push(k);
  // tri stable dans le groupe : boucliers et piquiers devant les fantassins, chevaliers avant cavaliers…
  const RANK = { bouclier: 0, piquier: 1, fantassin: 2, arbaletrier: 0, archer: 1, chevalier: 0, cavalier: 1, roi: 0, soigneur: 1, tour: 0, catapulte: 1 };
  for (const gk in byGroup) byGroup[gk].sort((a, b) => RANK[a] - RANK[b]);
  // Carte géante : l'armée se divise en plusieurs corps (comme les corps d'armée de Napoléon), chacun avec la même
  // formation, répartis sur toute la hauteur. Sur une carte normale, un seul corps.
  const nc = Math.max(1, Math.round(rows / 24)), band = rows / nc;
  const R = band;   // une rangée = 1/R de la hauteur d'un corps
  const Z = { fists: rng.int(2) ? [0.3, 0.7] : [0.5], wedgeInf: Math.ceil(byGroup.inf.length / nc), wedgeTir: Math.ceil(byGroup.tir.length / nc) };
  for (const gk of ['inf', 'tir', 'cav', 'sou', 'sie']) {
    const list = byGroup[gk], n = list.length;
    list.forEach((k, i) => {
      const c = i % nc, [d, fr] = strat.f[gk](Math.floor(i / nc), Math.ceil((n - c) / nc), R, Z);
      const u = put(k, Math.round(d * zk), Math.round(zone.y0 + c * band + fr * (band - 1)));
      if (!u) return;
      // Zheng et qi : la cavalerie des ailes contourne l'ennemi par les bords (ordre « manœuvre »).
      if (strat.orders === 'qi' && gk === 'cav' && opts.orders !== false) {
        const edge = u.y < zone.y0 + rows / 2 ? Math.max(0, zone.y0) : Math.min(MAP_H - 1, zone.y1);
        const dir = team === 0 ? 1 : -1, x1 = Math.max(0, Math.min(MAP_W - 1, Math.round(MAP_W / 2 + dir * MAP_W * 0.22)));
        u.o = { k: 'path', pts: [[u.x, edge], [Math.round(MAP_W / 2), edge], [x1, edge], [x1, Math.round(MAP_H * (edge < MAP_H / 2 ? 0.3 : 0.7))]] };
      }
    });
  }
  return { archetype: strat.name, strategy: strat.id, units };
}

function nearestFree(cx, cy, free) {
  for (let r = 0; r < 30; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (free(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return null;
}
