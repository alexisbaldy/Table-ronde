// terrain.js — Dessin du terrain : herbe, collines, forêts, eau, ponts, rochers et bâtiments.
// Le terrain est peint en morceaux (« tuiles » de 8 à 64 cases), gardés en mémoire et repeints à la bonne finesse
// après un zoom. Seuls les morceaux visibles sont peints : une carte géante (250 × 150) ne coûte pas plus cher
// qu'une petite. Les textures (brins d'herbe, reflets de l'eau) sont ancrées sur la carte : aucune couture
// ni quadrillage entre les cases.

import { T_FOREST, T_ROCK, T_WATER, T_FORD } from './rules.js';

export const K = 0.72;           // écrasement vertical (vue inclinée)
export const HZ = 0.42;          // hauteur d'un niveau de colline, en cases
export const TOPPAD = 1.6;       // marge au-dessus de la carte (collines, arbres, tours, moulins)
export const SLAB = 0.45;        // épaisseur du socle de terre sous la carte

export function hash(x, y, s = 0) {
  let h = Math.imul(x * 374761393 + y * 668265263 + s * 2147483647, 1274126177);
  h ^= h >>> 13; h = Math.imul(h, 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Couleurs du sol selon le chapitre : la Marche verte, l'abbaye fleurie, les terres riches des barons, la cendre.
const PALETTES = {
  village: { g: ['#6aa244', '#79b04e', '#8bbd5a'], forest: '#2f5f2a', earth: '#8a6a42', tree: ['#245a26', '#2f7230', '#3f8f3a'], sand: '#cdb985' },
  marche: { g: ['#6f9f45', '#7dab4f', '#8eb95c'], forest: '#30592a', earth: '#8a6a42', tree: ['#2a5a26', '#36702f', '#4a8a3a'], sand: '#cdb985' },
  abbaye: { g: ['#64a34c', '#72b257', '#86c065'], forest: '#2c5e30', earth: '#8f7350', tree: ['#225b2e', '#2d7438', '#3e9046'], sand: '#d3c193' },
  barons: { g: ['#7a9e3e', '#89aa47', '#9bb656'], forest: '#3a5a26', earth: '#8a6440', tree: ['#3a5a20', '#4f7228', '#6a8a30'], sand: '#cfb27a' },
  cendre: { g: ['#7d8650', '#8a8f58', '#989b66'], forest: '#3e4630', earth: '#6e5640', tree: ['#3c4a2c', '#4a5a34', '#5d6c40'], sand: '#a89a78' },
};
const BUCKETS = [4, 6, 8, 11, 16, 22, 32, 45, 64, 90, 128];
const PIXEL_BUDGET = 14e6;       // pixels de terrain gardés en mémoire au plus (iPad : la mémoire des canvas est comptée)
const chunkTiles = T => (T >= 64 ? 8 : T >= 32 ? 16 : T >= 16 ? 32 : 64);

export function createTerrain() {
  let map = null, MW = 32, MH = 24, pal = PALETTES.village;
  let cache = new Map(), used = 0, frame = 0, flat = null;
  const tex = new Map();

  function setMap(m) {
    map = m; MW = m.w; MH = m.h; pal = PALETTES[m.theme] || PALETTES.village;
    cache = new Map(); used = 0; flat = null; tex.clear();
  }
  const H = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH ? -1 : map.height[y * MW + x]);
  const KD = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH ? -1 : map.tiles[y * MW + x]);
  const DC = (x, y) => (map.deco ? map.deco[y * MW + x] : 0);
  const totalRows = () => MH * K + TOPPAD + SLAB;

  // ---------- Textures (une par finesse) : brins d'herbe et reflets, qui se répètent sans couture ----------
  function textures(T) {
    if (tex.has(T)) return tex.get(T);
    const P = 6, w = Math.round(P * T), h = Math.round(P * T * K);
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const wrap = (g, fn) => { for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { g.save(); g.translate(dx, dy); fn(); g.restore(); } };
    const grass = mk(), gg = grass.getContext('2d');
    let seed = 1;
    const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
    // Grandes taches claires et sombres (le sol n'est jamais d'une seule couleur)
    for (let i = 0; i < 14; i++) {
      const x = rnd() * w, y = rnd() * h, r = (0.8 + rnd() * 1.6) * T, light = rnd() < 0.5;
      wrap(gg, () => {
        const gr = gg.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, light ? 'rgba(255,255,200,0.06)' : 'rgba(20,40,0,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        gg.fillStyle = gr; gg.beginPath(); gg.ellipse(x, y, r, r * K, 0, 0, Math.PI * 2); gg.fill();
      });
    }
    if (T >= 11) {
      // Touffes d'herbe : petits traits courbés
      const n = Math.round(P * P * (T >= 32 ? 26 : 12));
      gg.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const x = rnd() * w, y = rnd() * h, len = T * (0.06 + rnd() * 0.07), lean = (rnd() - 0.5) * len;
        const c = rnd();
        gg.strokeStyle = c < 0.45 ? 'rgba(20,50,10,0.22)' : c < 0.85 ? 'rgba(230,255,170,0.18)' : 'rgba(255,240,150,0.30)';
        gg.lineWidth = Math.max(0.7, T * 0.018);
        gg.beginPath(); gg.moveTo(x, y); gg.quadraticCurveTo(x + lean * 0.3, y - len * 0.6, x + lean, y - len); gg.stroke();
      }
      // Quelques fleurs et cailloux
      for (let i = 0; i < P * P * 0.6; i++) {
        const x = rnd() * w, y = rnd() * h, c = rnd();
        gg.fillStyle = c < 0.3 ? 'rgba(255,255,255,0.7)' : c < 0.55 ? 'rgba(255,220,80,0.7)' : c < 0.7 ? 'rgba(200,120,220,0.6)' : 'rgba(120,110,100,0.45)';
        gg.beginPath(); gg.arc(x, y, Math.max(0.8, T * 0.022), 0, Math.PI * 2); gg.fill();
      }
    }
    const water = mk(), wg = water.getContext('2d');
    wg.lineCap = 'round';
    for (let i = 0; i < P * P * 1.6; i++) {
      const x = rnd() * w, y = rnd() * h, len = T * (0.15 + rnd() * 0.3);
      wrap(wg, () => {
        wg.strokeStyle = rnd() < 0.7 ? 'rgba(255,255,255,0.22)' : 'rgba(10,40,80,0.20)';
        wg.lineWidth = Math.max(0.8, T * 0.025);
        wg.beginPath(); wg.moveTo(x, y); wg.quadraticCurveTo(x + len / 2, y - T * 0.05, x + len, y); wg.stroke();
      });
    }
    // Textures opaques (couleur + détails) : repeindre deux fois un même bord ne fait pas de trait.
    const bake = (col, over) => { const c = mk(), g2 = c.getContext('2d'); g2.fillStyle = col; g2.fillRect(0, 0, w, h); g2.drawImage(over, 0, 0); return c; };
    const r = { grass: pal.g.map(c => bake(c, grass)), forest: pal.g.map(c => bake(mix(c, pal.forest, 0.6), grass)), water: bake('#3678b4', water) };
    tex.set(T, r);
    return r;
  }

  // ---------- Formes ----------
  // Case aux coins arrondis là où elle dépasse de ses voisines (collines, bois, plans d'eau) : plus de carrés.
  function rtile(t, X, Y, w, h, c, rx, ry) {
    t.moveTo(X + (c & 1 ? rx : 0), Y);
    t.lineTo(X + w - (c & 2 ? rx : 0), Y); if (c & 2) t.quadraticCurveTo(X + w, Y, X + w, Y + ry);
    t.lineTo(X + w, Y + h - (c & 4 ? ry : 0)); if (c & 4) t.quadraticCurveTo(X + w, Y + h, X + w - rx, Y + h);
    t.lineTo(X + (c & 8 ? rx : 0), Y + h); if (c & 8) t.quadraticCurveTo(X, Y + h, X, Y + h - ry);
    t.lineTo(X, Y + (c & 1 ? ry : 0)); if (c & 1) t.quadraticCurveTo(X, Y, X + rx, Y);
    t.closePath();
  }
  // Coins saillants : 1 haut-gauche, 2 haut-droit, 4 bas-droit, 8 bas-gauche. same(x, y) : la voisine fait partie du même bloc.
  function corners(x, y, same) {
    const l = same(x - 1, y), r = same(x + 1, y), u = same(x, y - 1), d = same(x, y + 1);
    return (!l && !u ? 1 : 0) | (!r && !u ? 2 : 0) | (!r && !d ? 4 : 0) | (!l && !d ? 8 : 0);
  }

  // ---------- Peinture d'un morceau ----------
  function paint(t, T, xs, xe, ys, ye) {
    const lod = T >= 11 ? 2 : T >= 7 ? 1 : 0;
    const TX = textures(T);
    const rich = T >= 22, pat = c => t.createPattern(c, 'repeat');
    const grassP = rich ? TX.grass.map(pat) : null, forestP = rich ? TX.forest.map(pat) : null, waterP = lod ? pat(TX.water) : null;
    // Bords des rangées sur des pixels entiers : deux rangées voisines se touchent sans se chevaucher (pas de liseré).
    const ty = (y, h) => Math.round((TOPPAD + y * K - h * HZ) * T);
    const rh = (y, h) => ty(y + 1, h) - ty(y, h);
    const TK = T * K, ov = 0.6;
    const isWater = k => k === T_WATER || k === T_FORD;
    for (let y = ys; y <= ye; y++) {
      // 1. Sol (par niveau de hauteur, en un seul tracé : aucune couture entre les cases)
      for (let lvl = 0; lvl <= 2; lvl++) {
        t.beginPath(); let any = false;
        for (let x = xs; x <= xe; x++) {
          const h = H(x, y), X = x * T;
          const below = y < MH - 1 ? H(x, y + 1) : 0;
          if (h > lvl && below <= lvl && lvl === Math.max(0, below)) { t.rect(X, ty(y, lvl), T + ov, rh(y, lvl)); any = true; }   // sol sous une colline (coins arrondis)
          if (h !== lvl) continue;
          const c = h > 0 ? corners(x, y, (a, b) => H(a, b) === -1 || H(a, b) >= h) : 0;
          rtile(t, X, ty(y, h), T + ov, rh(y, h), c, T * 0.42, TK * 0.42); any = true;
        }
        if (!any) continue;
        t.fillStyle = grassP ? grassP[lvl] : pal.g[lvl]; t.fill();
      }
      // 2. Sous-bois : sol plus sombre, aux bords arrondis
      for (let lvl = 0; lvl <= 2; lvl++) {
      t.beginPath(); let anyF = false;
      for (let x = xs; x <= xe; x++) {
        if (KD(x, y) !== T_FOREST || H(x, y) !== lvl) continue;
        const h = lvl;
        const c = corners(x, y, (a, b) => KD(a, b) === -1 || (KD(a, b) === T_FOREST && H(a, b) === h)) |
          (h > 0 ? corners(x, y, (a, b) => H(a, b) === -1 || H(a, b) >= h) : 0);
        rtile(t, x * T, ty(y, h), T + ov, rh(y, h), c, T * 0.45, TK * 0.45); anyF = true;
      }
      if (anyF) { t.fillStyle = forestP ? forestP[lvl] : mix(pal.g[lvl], pal.forest, 0.6); t.fill(); }
      }
      // 3. Eau : berge de sable, eau, reflets, talus de terre sur la rive du fond
      const wx = [];
      for (let x = xs; x <= xe; x++) if (isWater(KD(x, y))) wx.push(x);
      if (wx.length) {
        const same = (a, b) => KD(a, b) === -1 || isWater(KD(a, b));
        const e = T * 0.1;
        t.beginPath();
        for (const x of wx) {
          const X = x * T, Y = ty(y, 0), l = !same(x - 1, y), r = !same(x + 1, y), u = !same(x, y - 1);
          rtile(t, X - (l ? e : 0), Y - (u ? e * K : 0), T + ov + (l ? e : 0) + (r ? e : 0), rh(y, 0) + (u ? e * K : 0), corners(x, y, same), T * 0.5, TK * 0.5);
        }
        t.fillStyle = pal.sand; t.fill();
        t.beginPath();
        for (const x of wx) rtile(t, x * T, ty(y, 0), T + ov, rh(y, 0), corners(x, y, same), T * 0.45, TK * 0.45);
        t.fillStyle = waterP || '#3678b4'; t.fill();
        for (const x of wx) {
          if (same(x, y - 1)) continue;
          const X = x * T, Y = ty(y, 0), c = corners(x, y, same);
          const b = t.createLinearGradient(0, Y, 0, Y + TK * 0.28);
          b.addColorStop(0, 'rgba(70,45,20,0.55)'); b.addColorStop(1, 'rgba(70,45,20,0)');
          t.fillStyle = b; t.beginPath(); rtile(t, X, Y, T + ov, TK * 0.28, c & 3, T * 0.45, TK * 0.45); t.fill();
        }
        for (const x of wx) if (KD(x, y) === T_FORD) drawBridge(t, x, y, x * T, ty(y, 0), T, TK, lod);
      }
      // 4. Faces avant des collines (et socle de la carte), aux coins arrondis comme le dessus
      for (let x = xs; x <= xe; x++) {
        const h = H(x, y), k = KD(x, y);
        const below = y < MH - 1 ? H(x, y + 1) : -SLAB / HZ;
        if (h <= below) continue;
        const X = x * T, Yb = ty(y + 1, h), dh = ty(y + 1, below) - Yb;
        const c = h > 0 && y < MH - 1 ? corners(x, y, (a, b) => H(a, b) === -1 || H(a, b) >= h) : 0;
        const rx = T * 0.42, ry = TK * 0.42, L = c & 8, R = c & 4, w = T + ov;
        const base = isWater(k) ? '#2b4f6e' : y === MH - 1 && h === 0 ? '#6e5236' : pal.earth;
        const gr = t.createLinearGradient(0, Yb, 0, Yb + dh);
        gr.addColorStop(0, shade(base, 0.08)); gr.addColorStop(1, shade(base, -0.38));
        t.fillStyle = gr;
        t.beginPath();
        t.moveTo(X, Yb - (L ? ry : 0));
        if (L) t.quadraticCurveTo(X, Yb, X + rx, Yb);
        t.lineTo(X + w - (R ? rx : 0), Yb);
        if (R) t.quadraticCurveTo(X + w, Yb, X + w, Yb - ry);
        t.lineTo(X + w, Yb + dh - (R ? ry : 0));
        if (R) t.quadraticCurveTo(X + w, Yb + dh, X + w - rx, Yb + dh);
        t.lineTo(X + (L ? rx : 0), Yb + dh);
        if (L) t.quadraticCurveTo(X, Yb + dh, X, Yb + dh - ry);
        t.closePath(); t.fill();
        if (lod >= 1 && !isWater(k)) {
          // Lèvre d'herbe qui retombe, et couches de terre
          t.strokeStyle = shade(pal.g[Math.max(0, h)], -0.25); t.lineWidth = Math.max(1, T * 0.07); t.lineCap = 'round';
          t.beginPath(); t.moveTo(X + (L ? rx * 0.6 : 0), Yb + T * 0.02); t.lineTo(X + w - (R ? rx * 0.6 : 0), Yb + T * 0.02); t.stroke();
          if (lod === 2) {
            t.strokeStyle = 'rgba(0,0,0,0.10)'; t.lineWidth = Math.max(1, T * 0.015);
            for (let i = 1; i < 3; i++) {
              const yy = Yb + dh * i / 3 + (hash(x, y, i) - 0.5) * T * 0.04;
              t.beginPath(); t.moveTo(X + (L ? rx * 0.3 : 0), yy); t.lineTo(X + w - (R ? rx * 0.3 : 0), yy); t.stroke();
            }
            for (let i = 0; i < 2; i++) {          // pierres dans la terre
              t.fillStyle = 'rgba(60,50,40,0.25)';
              t.beginPath(); t.ellipse(X + T * (0.2 + hash(x, y, 90 + i) * 0.6), Yb + dh * (0.3 + hash(x, y, 95 + i) * 0.5), T * 0.06, T * 0.035, 0, 0, Math.PI * 2); t.fill();
            }
          }
        }
      }
      // 5. Lumière sur le bord du fond des hauteurs
      if (lod >= 1) {
        t.strokeStyle = 'rgba(255,255,220,0.13)'; t.lineWidth = Math.max(1, T * 0.035); t.lineCap = 'round';
        t.beginPath();
        for (let x = xs; x <= xe; x++) {
          const h = H(x, y);
          if (h <= 0 || (y > 0 && H(x, y - 1) >= h)) continue;
          const c = corners(x, y, (a, b) => H(a, b) === -1 || H(a, b) >= h), Y = ty(y, h) + T * 0.03;
          t.moveTo(x * T + (c & 1 ? T * 0.4 : 0), Y); t.lineTo(x * T + T - (c & 2 ? T * 0.4 : 0), Y);
        }
        t.stroke();
      }
      // 6. Ce qui dépasse du sol : rochers, bâtiments, arbres
      for (let x = xs; x <= xe; x++) {
        const k = KD(x, y), h = H(x, y), X = x * T, Y = ty(y, h);
        if (k === T_ROCK) { const d = DC(x, y); if (d) drawBuilding(t, d, X, Y, T, TK, x, y, lod); else drawRock(t, X, Y, T, TK, x, y, lod); }
        else if (k === T_FOREST) {
          const n = lod === 0 ? 1 : lod === 1 ? 2 : 3;
          for (let i = 0; i < n; i++) {
            const ox = X + T * (0.2 + hash(x, y, 40 + i) * 0.6), oy = Y + TK * (n === 1 ? 0.6 : 0.3 + i * (0.5 / (n - 1)));
            drawTree(t, ox, oy, T * (0.3 + hash(x, y, 50 + i) * 0.1), x, y, i, lod);
          }
        } else if (lod === 2 && k !== T_WATER && k !== T_FORD && hash(x, y, 77) < 0.05) {
          // un buisson isolé de temps en temps
          drawBush(t, X + T * (0.2 + hash(x, y, 78) * 0.6), Y + TK * (0.3 + hash(x, y, 79) * 0.5), T * 0.13);
        }
      }
    }
  }

  function drawBridge(t, x, y, X, Y, T, TK, lod) {
    const left = KD(x - 1, y) !== T_FORD, right = KD(x + 1, y) !== T_FORD;
    const y0 = Y + TK * 0.16, y1 = Y + TK * 0.84, w = T + 0.6;
    t.fillStyle = 'rgba(0,0,0,0.25)'; t.fillRect(X, y1, w, TK * 0.1);                 // ombre sur l'eau
    const gr = t.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, '#b98a52'); gr.addColorStop(1, '#8c6235');
    t.fillStyle = gr; t.fillRect(X, y0, w, y1 - y0);
    if (lod) {
      t.strokeStyle = 'rgba(70,40,15,0.55)'; t.lineWidth = Math.max(1, T * 0.02);
      for (let i = 0; i < 6; i++) { const xx = X + (i + 0.5) * T / 6; t.beginPath(); t.moveTo(xx, y0); t.lineTo(xx + T * 0.01, y1); t.stroke(); }
    }
    // Rambardes et poteaux
    t.fillStyle = '#5b3a1a';
    t.fillRect(X, y0 - T * 0.08, w, T * 0.05); t.fillRect(X, y1 - T * 0.03, w, T * 0.05);
    for (const px of [X + T * 0.05, X + T * 0.55]) {
      t.fillRect(px, y0 - T * 0.16, T * 0.06, T * 0.16);
      t.fillRect(px, y1 - T * 0.1, T * 0.06, T * 0.14);
    }
    if (left || right) { t.fillStyle = 'rgba(160,140,110,0.9)'; const ex = left ? X - T * 0.08 : X + T - T * 0.04; t.fillRect(ex, y0, T * 0.12, y1 - y0); }
  }

  function drawRock(t, X, Y, T, TK, x, y, lod) {
    const n = lod === 0 ? 1 : 2 + Math.floor(hash(x, y, 7) * 2);
    const col = map.theme === 'cendre' ? ['#55535a', '#7b7880', '#9a97a0'] : ['#686b73', '#8d929c', '#b1b5bd'];
    for (let i = 0; i < n; i++) {
      const w = T * (0.45 + hash(x, y, 60 + i) * 0.3), hgt = T * (0.45 + hash(x, y, 70 + i) * 0.45);
      const bx = X + T * (0.08 + hash(x, y, 80 + i) * 0.45), by = Y + TK * (0.55 + i * 0.2);
      t.fillStyle = 'rgba(0,0,0,0.2)'; t.beginPath(); t.ellipse(bx + w / 2, by, w * 0.52, T * 0.06, 0, 0, Math.PI * 2); t.fill();
      const pts = [[0, 0], [0.12, -0.75], [0.42, -1], [0.78, -0.82], [1, -0.3], [0.96, 0]];
      t.beginPath(); pts.forEach(([a, b], j) => (j ? t.lineTo : t.moveTo).call(t, bx + a * w, by + b * hgt)); t.closePath();
      const gr = t.createLinearGradient(bx, by - hgt, bx + w, by);
      gr.addColorStop(0, col[2]); gr.addColorStop(0.45, col[1]); gr.addColorStop(1, col[0]);
      t.fillStyle = gr; t.fill();
      if (lod) {
        t.strokeStyle = 'rgba(25,25,30,0.55)'; t.lineWidth = Math.max(1, T * 0.02); t.stroke();
        t.strokeStyle = 'rgba(30,30,35,0.35)';
        t.beginPath(); t.moveTo(bx + w * 0.42, by - hgt); t.lineTo(bx + w * 0.5, by - hgt * 0.45); t.lineTo(bx + w * 0.38, by); t.stroke();
        if (map.theme !== 'cendre' && hash(x, y, 66 + i) < 0.5) {     // mousse
          t.fillStyle = 'rgba(90,140,60,0.55)'; t.beginPath(); t.ellipse(bx + w * 0.3, by - hgt * 0.8, w * 0.18, hgt * 0.08, -0.3, 0, Math.PI * 2); t.fill();
        }
      }
    }
  }

  function drawTree(t, x, y, r, tx, ty, i, lod) {
    const P = pal.tree, burnt = map.theme === 'cendre' && hash(tx, ty, 120 + i) < 0.35;
    t.fillStyle = 'rgba(0,0,0,0.2)'; t.beginPath(); t.ellipse(x, y, r * 0.5, r * 0.18, 0, 0, Math.PI * 2); t.fill();   // (l'ombre portée suit le soleil : render.js)
    if (burnt) {                 // arbre mort, calciné
      t.strokeStyle = '#2e2620'; t.lineCap = 'round';
      t.lineWidth = r * 0.2; t.beginPath(); t.moveTo(x, y); t.lineTo(x, y - r * 2); t.stroke();
      t.lineWidth = r * 0.1;
      t.beginPath(); t.moveTo(x, y - r * 1.2); t.lineTo(x - r * 0.6, y - r * 1.8); t.moveTo(x, y - r * 1.5); t.lineTo(x + r * 0.55, y - r * 2.1); t.stroke();
      return;
    }
    const conifer = hash(tx, ty, 130 + i) < (map.theme === 'barons' ? 0.25 : 0.4);
    t.fillStyle = '#5b3b1c'; t.fillRect(x - r * 0.11, y - r * 0.9, r * 0.22, r * 0.9);
    if (lod === 0) { t.fillStyle = P[1]; t.beginPath(); t.arc(x, y - r * 1.3, r * 0.9, 0, Math.PI * 2); t.fill(); return; }
    if (conifer) {               // sapin : trois étages de branches
      for (let k = 0; k < 3; k++) {
        const wy = y - r * (0.5 + k * 0.62), ww = r * (1 - k * 0.22);
        t.fillStyle = k === 0 ? '#1f4a26' : k === 1 ? '#265a2c' : '#2f6c34';
        t.beginPath(); t.moveTo(x - ww, wy); t.lineTo(x, wy - r * 1.05); t.lineTo(x + ww, wy); t.closePath(); t.fill();
        if (lod === 2) { t.fillStyle = 'rgba(255,255,220,0.12)'; t.beginPath(); t.moveTo(x - ww * 0.1, wy - r * 0.95); t.lineTo(x - ww * 0.75, wy - r * 0.05); t.lineTo(x - ww * 0.3, wy - r * 0.05); t.closePath(); t.fill(); }
      }
      return;
    }
    // feuillu : boules de feuillage ombrées, éclairées par le haut à gauche
    const blobs = [[0, -1.35, 0.85, P[0]], [-0.4, -1.5, 0.58, P[1]], [0.38, -1.45, 0.55, P[1]], [-0.12, -1.85, 0.5, P[2]]];
    for (const [dx, dy, rr, c] of blobs) {
      t.fillStyle = c; t.beginPath(); t.arc(x + dx * r, y + dy * r, rr * r, 0, Math.PI * 2); t.fill();
    }
    if (lod === 2) {
      t.fillStyle = 'rgba(255,255,200,0.16)'; t.beginPath(); t.arc(x - r * 0.3, y - r * 1.9, r * 0.25, 0, Math.PI * 2); t.fill();
      t.strokeStyle = 'rgba(10,30,10,0.35)'; t.lineWidth = Math.max(1, r * 0.05);
      t.beginPath(); t.arc(x, y - r * 1.35, r * 0.85, 0.2, Math.PI - 0.2); t.stroke();
    }
  }

  function drawBush(t, x, y, r) {
    t.fillStyle = 'rgba(0,0,0,0.2)'; t.beginPath(); t.ellipse(x, y, r * 1.2, r * 0.4, 0, 0, Math.PI * 2); t.fill();
    t.fillStyle = pal.tree[0]; t.beginPath(); t.arc(x - r * 0.5, y - r * 0.5, r * 0.7, 0, Math.PI * 2); t.arc(x + r * 0.5, y - r * 0.5, r * 0.65, 0, Math.PI * 2); t.fill();
    t.fillStyle = pal.tree[2]; t.beginPath(); t.arc(x, y - r * 0.85, r * 0.6, 0, Math.PI * 2); t.fill();
  }

  // ---------- Bâtiments ----------
  // Vus de face, en relief : mur avant, toit, détails. Chaque chapitre a les siens (voir rules.js, THEME_BUILDINGS).
  function drawBuilding(t, code, X, Y, T, TK, x, y, lod) {
    const ol = Math.max(1, T * 0.025), cx = X + T / 2, base = Y + TK * 0.78;
    const v = hash(x, y, 140);
    const poly = (pts, fill, stroke = true) => {
      t.beginPath(); pts.forEach(([a, b], j) => (j ? t.lineTo : t.moveTo).call(t, a, b)); t.closePath();
      t.fillStyle = fill; t.fill(); if (stroke && lod) { t.strokeStyle = 'rgba(30,20,10,0.75)'; t.lineWidth = ol; t.stroke(); }
    };
    const rect = (x0, y0, w, h, fill) => poly([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]], fill);
    const shadowE = (w) => { t.fillStyle = 'rgba(0,0,0,0.18)'; t.beginPath(); t.ellipse(cx, base + T * 0.01, w * 0.9, T * 0.06, 0, 0, Math.PI * 2); t.fill(); };
    const win = (x0, y0, w, h, lit) => { t.fillStyle = lit ? '#f3cf6a' : '#2a2018'; t.fillRect(x0, y0, w, h); };
    const banner = (px, py, col) => {
      t.fillStyle = '#3a2a1a'; t.fillRect(px - T * 0.015, py - T * 0.5, T * 0.03, T * 0.5);
      poly([[px, py - T * 0.5], [px + T * 0.26, py - T * 0.46], [px + T * 0.2, py - T * 0.38], [px + T * 0.26, py - T * 0.3], [px, py - T * 0.3]], col);
    };
    // Petite cour de terre battue
    t.fillStyle = map.theme === 'cendre' ? 'rgba(60,50,40,0.45)' : 'rgba(150,120,80,0.45)';
    t.beginPath(); t.ellipse(cx, base - TK * 0.05, T * 0.55, TK * 0.42, 0, 0, Math.PI * 2); t.fill();
    switch (code) {
      case 1: {      // maison à colombages, toit de chaume ou de tuiles
        shadowE(T * 0.45);
        const w = T * 0.74, h = T * 0.42, x0 = cx - w / 2, y0 = base - h;
        rect(x0, y0, w, h, '#e2d3ae');
        if (lod) {
          t.strokeStyle = '#5b3a1f'; t.lineWidth = Math.max(1, T * 0.03);
          t.beginPath(); t.moveTo(x0, y0 + h * 0.45); t.lineTo(x0 + w, y0 + h * 0.45);
          t.moveTo(x0 + w * 0.33, y0); t.lineTo(x0 + w * 0.33, y0 + h); t.moveTo(x0 + w * 0.66, y0); t.lineTo(x0 + w * 0.66, y0 + h);
          t.moveTo(x0, y0); t.lineTo(x0 + w * 0.33, y0 + h * 0.45); t.stroke();
          rect(x0 + w * 0.42, y0 + h * 0.5, w * 0.17, h * 0.5, '#6b4423');
          win(x0 + w * 0.73, y0 + h * 0.55, w * 0.14, h * 0.22, v < 0.4);
        }
        const roof = v < 0.5 ? '#b8913f' : '#a24d2c';
        poly([[x0 - T * 0.08, y0 + T * 0.02], [x0 + w * 0.12, y0 - T * 0.38], [x0 + w * 0.88, y0 - T * 0.38], [x0 + w + T * 0.08, y0 + T * 0.02]], roof);
        if (lod === 2) { t.strokeStyle = 'rgba(0,0,0,0.18)'; t.lineWidth = Math.max(1, T * 0.015); for (let i = 1; i < 4; i++) { const yy = y0 - T * 0.38 * i / 4; t.beginPath(); t.moveTo(x0, yy); t.lineTo(x0 + w, yy); t.stroke(); } }
        rect(x0 + w * 0.68, y0 - T * 0.5, T * 0.09, T * 0.2, '#7a6a5a');      // cheminée
        break;
      }
      case 2: {      // ferme brûlée : murs noircis, poutres effondrées, fumée
        shadowE(T * 0.45);
        const w = T * 0.74, h = T * 0.4, x0 = cx - w / 2, y0 = base - h;
        poly([[x0, base], [x0, y0], [x0 + w * 0.2, y0 + h * 0.2], [x0 + w * 0.35, y0 - h * 0.1], [x0 + w * 0.55, y0 + h * 0.35], [x0 + w * 0.75, y0 + h * 0.1], [x0 + w, y0 + h * 0.3], [x0 + w, base]], '#4a3b32');
        if (lod) {
          t.fillStyle = '#1e1612'; t.fillRect(x0 + w * 0.4, y0 + h * 0.5, w * 0.2, h * 0.5);
          t.strokeStyle = '#2a1c12'; t.lineWidth = T * 0.05;
          t.beginPath(); t.moveTo(x0 - T * 0.02, y0 + h * 0.1); t.lineTo(x0 + w * 0.6, y0 - h * 0.6); t.moveTo(x0 + w * 0.5, y0 - h * 0.3); t.lineTo(x0 + w * 1.05, y0 + h * 0.3); t.stroke();
          for (let i = 0; i < 4; i++) { t.fillStyle = 'rgba(255,120,30,0.85)'; t.beginPath(); t.arc(x0 + w * (0.15 + hash(x, y, 150 + i) * 0.7), base - h * 0.1 * hash(x, y, 155 + i), T * 0.025, 0, Math.PI * 2); t.fill(); }
          for (let i = 0; i < 3; i++) { t.fillStyle = `rgba(70,70,70,${0.35 - i * 0.09})`; t.beginPath(); t.arc(cx + T * 0.1 * i, y0 - T * (0.35 + i * 0.28), T * (0.14 + i * 0.06), 0, Math.PI * 2); t.fill(); }
        }
        break;
      }
      case 3: {      // moulin à vent
        shadowE(T * 0.35);
        const w = T * 0.42, h = T * 0.85, y0 = base - h;
        poly([[cx - w / 2, base], [cx - w * 0.36, y0], [cx + w * 0.36, y0], [cx + w / 2, base]], '#d8ccb4');
        if (lod) { rect(cx - w * 0.12, base - h * 0.28, w * 0.24, h * 0.28, '#6b4423'); win(cx - w * 0.08, y0 + h * 0.3, w * 0.16, h * 0.12, false); }
        poly([[cx - w * 0.46, y0 + T * 0.02], [cx, y0 - T * 0.3], [cx + w * 0.46, y0 + T * 0.02]], '#8c4a2c');
        // ailes
        const hx = cx, hy = y0 + T * 0.05, L = T * 0.62, a0 = hash(x, y, 160) * Math.PI;
        t.save(); t.translate(hx, hy);
        for (let i = 0; i < 4; i++) {
          t.save(); t.rotate(a0 + i * Math.PI / 2);
          t.fillStyle = '#5b3a1f'; t.fillRect(-T * 0.015, 0, T * 0.03, L);
          if (lod) { t.fillStyle = 'rgba(240,230,205,0.92)'; t.fillRect(T * 0.02, L * 0.25, T * 0.12, L * 0.72); t.strokeStyle = 'rgba(90,60,30,0.6)'; t.lineWidth = Math.max(1, T * 0.012); t.strokeRect(T * 0.02, L * 0.25, T * 0.12, L * 0.72); }
          t.restore();
        }
        t.fillStyle = '#3a2a1a'; t.beginPath(); t.arc(0, 0, T * 0.04, 0, Math.PI * 2); t.fill();
        t.restore();
        break;
      }
      case 4: {      // chapelle : pierre claire, toit d'ardoise, clocher et croix, vitrail
        shadowE(T * 0.5);
        const w = T * 0.8, h = T * 0.46, x0 = cx - w / 2, y0 = base - h;
        rect(x0, y0, w, h, '#e9e2d0');
        poly([[x0 - T * 0.05, y0 + T * 0.02], [x0 + w * 0.15, y0 - T * 0.32], [x0 + w * 0.85, y0 - T * 0.32], [x0 + w + T * 0.05, y0 + T * 0.02]], '#55617a');
        const bx = x0 + w * 0.06, bw = w * 0.3;      // clocher
        rect(bx, y0 - T * 0.6, bw, T * 0.6 + h, '#efe8d8');
        poly([[bx - T * 0.03, y0 - T * 0.6], [bx + bw / 2, y0 - T * 0.95], [bx + bw + T * 0.03, y0 - T * 0.6]], '#4a556c');
        t.fillStyle = '#d9b44a'; t.fillRect(bx + bw / 2 - T * 0.012, y0 - T * 1.12, T * 0.024, T * 0.18); t.fillRect(bx + bw / 2 - T * 0.05, y0 - T * 1.07, T * 0.1, T * 0.024);
        if (lod) {
          t.fillStyle = '#2a2a30'; t.beginPath(); t.arc(bx + bw / 2, y0 - T * 0.4, bw * 0.22, Math.PI, 0); t.fillRect(bx + bw * 0.28, y0 - T * 0.4, bw * 0.44, T * 0.08); t.fill();
          const vx = x0 + w * 0.62, vy = y0 + h * 0.25;           // vitrail en arc
          t.fillStyle = v < 0.5 ? '#3d6fd0' : '#c8423a'; t.beginPath(); t.arc(vx, vy + h * 0.12, w * 0.08, Math.PI, 0); t.fillRect(vx - w * 0.08, vy + h * 0.12, w * 0.16, h * 0.25); t.fill();
          t.fillStyle = '#f0d070'; t.fillRect(vx - T * 0.01, vy + h * 0.02, T * 0.02, h * 0.35);
          rect(x0 + w * 0.36, y0 + h * 0.45, w * 0.14, h * 0.55, '#6b4423');
        }
        break;
      }
      case 5: {      // tour de guet en pierre, créneaux et bannière
        shadowE(T * 0.3);
        const w = T * 0.4, h = T * 1.05, x0 = cx - w / 2, y0 = base - h;
        rect(x0, y0, w, h, '#b9b2a2');
        if (lod) {
          t.strokeStyle = 'rgba(60,50,40,0.35)'; t.lineWidth = Math.max(1, T * 0.012);
          for (let i = 1; i < 7; i++) { const yy = y0 + h * i / 7; t.beginPath(); t.moveTo(x0, yy); t.lineTo(x0 + w, yy); t.stroke(); }
          t.fillStyle = '#2a2018'; t.fillRect(cx - w * 0.08, y0 + h * 0.25, w * 0.16, h * 0.12); t.fillRect(cx - w * 0.15, base - h * 0.22, w * 0.3, h * 0.22);
        }
        for (let i = 0; i < 3; i++) rect(x0 - T * 0.03 + i * (w + T * 0.06) / 3, y0 - T * 0.1, (w + T * 0.06) / 3 - T * 0.04, T * 0.12, '#c8c1b0');
        banner(cx, y0 - T * 0.1, map.theme === 'barons' ? '#b3262d' : map.theme === 'cendre' ? '#2b2b30' : '#2f6fdf');
        break;
      }
      case 6: {      // manoir de baron : deux étages, toit sombre, bannières rouge et or
        shadowE(T * 0.55);
        const w = T * 0.9, h = T * 0.62, x0 = cx - w / 2, y0 = base - h;
        rect(x0, y0, w, h, '#c9bda2');
        if (lod) {
          for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) win(x0 + w * (0.12 + i * 0.3), y0 + h * (0.14 + r * 0.42), w * 0.14, h * 0.2, (i + r + (v * 3 | 0)) % 3 === 0);
          rect(cx - w * 0.08, base - h * 0.32, w * 0.16, h * 0.32, '#5b3a1f');
        }
        poly([[x0 - T * 0.05, y0 + T * 0.02], [x0 + w * 0.1, y0 - T * 0.32], [x0 + w * 0.9, y0 - T * 0.32], [x0 + w + T * 0.05, y0 + T * 0.02]], '#4e4a5a');
        rect(x0 + w * 0.78, y0 - T * 0.45, T * 0.08, T * 0.18, '#7a6a5a');
        banner(x0 + w * 0.08, y0 - T * 0.3, '#b3262d'); banner(x0 + w * 0.92, y0 - T * 0.3, '#d9a520');
        break;
      }
      case 7: {      // ruine : pans de murs écroulés, gravats
        shadowE(T * 0.45);
        const x0 = cx - T * 0.38;
        poly([[x0, base], [x0, base - T * 0.62], [x0 + T * 0.1, base - T * 0.5], [x0 + T * 0.16, base - T * 0.7], [x0 + T * 0.26, base - T * 0.38], [x0 + T * 0.26, base]], '#7d776c');
        poly([[x0 + T * 0.45, base], [x0 + T * 0.45, base - T * 0.3], [x0 + T * 0.58, base - T * 0.42], [x0 + T * 0.7, base - T * 0.22], [x0 + T * 0.76, base - T * 0.28], [x0 + T * 0.76, base]], '#6c665c');
        if (lod) {
          t.fillStyle = '#2a2420'; t.beginPath(); t.arc(x0 + T * 0.13, base - T * 0.28, T * 0.05, Math.PI, 0); t.fillRect(x0 + T * 0.08, base - T * 0.28, T * 0.1, T * 0.1); t.fill();
          for (let i = 0; i < 5; i++) { t.fillStyle = i % 2 ? '#8a8479' : '#5e584f'; t.beginPath(); t.ellipse(x0 + T * (0.2 + hash(x, y, 170 + i) * 0.5), base - T * 0.02, T * 0.06, T * 0.035, 0, 0, Math.PI * 2); t.fill(); }
          t.fillStyle = 'rgba(70,90,40,0.6)'; t.beginPath(); t.ellipse(x0 + T * 0.05, base - T * 0.1, T * 0.08, T * 0.05, 0, 0, Math.PI * 2); t.fill();
        }
        break;
      }
      case 8: {      // tente du camp ennemi : toile rayée, fanion
        shadowE(T * 0.42);
        const w = T * 0.8, h = T * 0.6, x0 = cx - w / 2;
        poly([[x0, base], [cx, base - h], [x0 + w, base]], '#8e2a24');
        if (lod) {
          t.save(); t.beginPath(); t.moveTo(x0, base); t.lineTo(cx, base - h); t.lineTo(x0 + w, base); t.closePath(); t.clip();
          t.fillStyle = '#2a1a18'; for (let i = 0; i < 4; i++) t.fillRect(x0 + w * (0.12 + i * 0.22), base - h, w * 0.08, h);
          t.restore();
          poly([[cx - w * 0.1, base], [cx, base - h * 0.45], [cx + w * 0.1, base]], '#1a100c');
        }
        t.fillStyle = '#3a2a1a'; t.fillRect(cx - T * 0.012, base - h - T * 0.25, T * 0.024, T * 0.25);
        poly([[cx, base - h - T * 0.25], [cx + T * 0.22, base - h - T * 0.19], [cx, base - h - T * 0.13]], '#1e1e22');
        break;
      }
      case 9: {      // palissade : pieux taillés en pointe
        const n = 5, w = T + 0.6;
        t.fillStyle = 'rgba(0,0,0,0.25)'; t.fillRect(X, base - T * 0.02, w, T * 0.08);
        for (let i = 0; i < n; i++) {
          const px = X + (i + 0.5) * w / n, hh = T * (0.62 + hash(x, y, 180 + i) * 0.12), ww = w / n * 0.46;
          poly([[px - ww, base], [px - ww, base - hh], [px, base - hh - T * 0.14], [px + ww, base - hh], [px + ww, base]], i % 2 ? '#7a5530' : '#8a6238');
        }
        t.fillStyle = '#4a3018'; t.fillRect(X, base - T * 0.42, w, T * 0.05);
        break;
      }
      case 10: {     // muraille : grosses pierres et créneaux (se raccorde à ses voisines)
        const w = T + 0.6, h = T * 0.78, y0 = base - h;
        const gr = t.createLinearGradient(0, y0, 0, base);
        gr.addColorStop(0, '#a9a59b'); gr.addColorStop(1, '#7c786f');
        t.fillStyle = gr; t.fillRect(X, y0, w, h);
        if (lod) {
          t.strokeStyle = 'rgba(40,36,30,0.45)'; t.lineWidth = Math.max(1, T * 0.015);
          for (let r = 0; r < 4; r++) {
            const yy = y0 + h * r / 4; t.beginPath(); t.moveTo(X, yy); t.lineTo(X + w, yy); t.stroke();
            for (let i = 0; i < 3; i++) { const xx = X + T * ((i + (r % 2) * 0.5) / 3 + 0.08); t.beginPath(); t.moveTo(xx, yy); t.lineTo(xx, yy + h / 4); t.stroke(); }
          }
        }
        t.fillStyle = '#b6b2a8';
        for (let i = 0; i < 3; i++) t.fillRect(X + i * T / 3 + T * 0.03, y0 - T * 0.13, T / 3 - T * 0.09, T * 0.14);
        t.fillStyle = 'rgba(255,255,230,0.25)'; t.fillRect(X, y0, w, T * 0.03);
        t.fillStyle = 'rgba(0,0,0,0.3)'; t.fillRect(X, base, w, T * 0.06);
        break;
      }
      default: drawRock(t, X, Y, T, TK, x, y, lod);
    }
  }

  // ---------- Morceaux et cache ----------
  function key(T, i, j) { return T + ':' + i + ':' + j; }
  function chunkBox(T, i, j) {
    const C = chunkTiles(T), x0 = i * C, y0 = j * C, x1 = Math.min(MW, x0 + C), y1 = Math.min(MH, y0 + C);
    const px0 = x0 * T - 1, py0 = Math.floor((y0 === 0 ? 0 : (TOPPAD + y0 * K) * T)) - 1;
    const px1 = x1 * T + 1, py1 = Math.ceil((y1 === MH ? totalRows() : TOPPAD + y1 * K) * T) + 1;
    return { x0, y0, x1, y1, px0, py0, px1, py1 };
  }
  function build(T, i, j) {
    const b = chunkBox(T, i, j);
    const c = document.createElement('canvas');
    c.width = Math.ceil(b.px1 - b.px0); c.height = Math.ceil(b.py1 - b.py0);
    const t = c.getContext('2d');
    t.setTransform(1, 0, 0, 1, -b.px0, -b.py0);
    // On peint aussi les voisins qui débordent dans ce morceau (arbres, collines, toits) ; le reste est coupé.
    paint(t, T, Math.max(0, b.x0 - 1), Math.min(MW - 1, b.x1), Math.max(0, b.y0 - 1), Math.min(MH - 1, b.y1 + 4));
    const e = { c, b, T, last: frame, px: c.width * c.height };
    cache.set(key(T, i, j), e); used += e.px;
    return e;
  }
  // Aperçu instantané (1 pixel par case) affiché le temps que les morceaux soient peints.
  function buildFlat() {
    const c = document.createElement('canvas'); c.width = MW; c.height = MH;
    const t = c.getContext('2d'), img = t.createImageData(MW, MH);
    const rgb = s => { const n = parseInt(s.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const cols = { g: pal.g.map(rgb), f: rgb(pal.forest), w: [58, 124, 184], r: [130, 132, 136], b: [150, 110, 70] };
    for (let i = 0; i < MW * MH; i++) {
      const k = map.tiles[i], h = map.height[i];
      const c3 = k === T_WATER ? cols.w : k === T_FORD ? cols.b : k === T_ROCK ? cols.r : k === T_FOREST ? cols.f : cols.g[h] || cols.g[0];
      img.data.set([c3[0], c3[1], c3[2], 255], i * 4);
    }
    t.putImageData(img, 0, 0);
    flat = c;
  }

  // Dessine le terrain. ox, oy : position à l'écran du coin haut-gauche du terrain (marge comprise) ; S : taille d'une case
  // à l'écran ; settled : le zoom est stable (on peut peindre à la nouvelle finesse).
  function draw(g, { ox, oy, S, dpr, W, H: SH, settled, budgetMs = 8 }) {
    if (!map) return;
    frame++;
    const want = S * dpr;
    let T = BUCKETS[BUCKETS.length - 1];
    for (const b of BUCKETS) if (b >= want * 0.92) { T = b; break; }
    const k = S / T;
    // Morceaux visibles
    const C = chunkTiles(T);
    const ni = Math.ceil(MW / C), nj = Math.ceil(MH / C);
    const vis = [];
    for (let j = 0; j < nj; j++) {
      const y0 = j * C, y1 = Math.min(MH, y0 + C);
      const top = oy + (y0 === 0 ? 0 : TOPPAD + y0 * K) * S, bot = oy + (y1 === MH ? totalRows() : TOPPAD + y1 * K) * S;
      if (bot < 0 || top > SH) continue;
      for (let i = 0; i < ni; i++) {
        const l = ox + i * C * S, r = ox + Math.min(MW, (i + 1) * C) * S;
        if (r < 0 || l > W) continue;
        vis.push([i, j]);
      }
    }
    // Peindre ce qui manque (au centre de l'écran d'abord), dans la limite du temps donné par image.
    const t0 = performance.now();
    const missing = vis.filter(([i, j]) => !cache.has(key(T, i, j)));
    const anyOld = (i, j) => BUCKETS.some(b => b !== T && cache.has(key(b, ...toBucket(b, i, j, T))));
    if (missing.length && (settled || missing.some(([i, j]) => !anyOld(i, j)))) {
      const mx = (W / 2 - ox) / S, my = ((SH / 2 - oy) / S - TOPPAD) / K;
      missing.sort((a, b) => Math.hypot((a[0] + 0.5) * C - mx, (a[1] + 0.5) * C - my) - Math.hypot((b[0] + 0.5) * C - mx, (b[1] + 0.5) * C - my));
      for (const [i, j] of missing) {
        if (!settled && anyOld(i, j)) continue;
        build(T, i, j);
        if (performance.now() - t0 > budgetMs) break;
      }
    }
    // Dessin : aperçu flou en dessous si un morceau manque, puis les morceaux (à la bonne finesse, ou une autre en attendant).
    const ready = vis.map(([i, j]) => cache.get(key(T, i, j)));
    if (ready.some(e => !e)) {
      if (!flat) buildFlat();
      g.imageSmoothingEnabled = true;
      g.drawImage(flat, ox, oy + TOPPAD * S, MW * S, MH * K * S);
      // morceaux d'une autre finesse qui couvrent les trous
      for (const b of BUCKETS) {
        if (b === T) continue;
        const Cb = chunkTiles(b);
        for (const e of cache.values()) {
          if (e.T !== b) continue;
          const bb = e.b;
          if (ox + bb.x1 * S < 0 || ox + bb.x0 * S > W) continue;
          e.last = frame;
          blit(g, e, ox, oy, S / b, dpr);
        }
        void Cb;
      }
    }
    g.imageSmoothingEnabled = true;
    for (const e of ready) {
      if (!e) continue;
      e.last = frame;
      blit(g, e, ox, oy, k, dpr);
    }
    // Mémoire : on oublie les morceaux les moins récemment vus.
    if (used > PIXEL_BUDGET) {
      const old = [...cache.entries()].filter(([, e]) => e.last !== frame).sort((a, b) => a[1].last - b[1].last);
      for (const [kk, e] of old) { if (used <= PIXEL_BUDGET * 0.8) break; cache.delete(kk); used -= e.px; }
    }
    return missing.length > 0;
  }
  // Pose un morceau sans sa marge d'un pixel, bords calés sur les pixels de l'écran : deux morceaux voisins
  // partagent exactement le même bord (pas de fine ligne entre eux).
  function blit(g, e, ox, oy, k, dpr) {
    const b = e.b, snap = v => Math.round(v * dpr) / dpr;
    const x0 = snap(ox + (b.px0 + 1) * k), x1 = snap(ox + (b.px1 - 1) * k), y0 = snap(oy + (b.py0 + 1) * k), y1 = snap(oy + (b.py1 - 1) * k);
    g.drawImage(e.c, 1, 1, b.px1 - b.px0 - 2, b.py1 - b.py0 - 2, x0, y0, x1 - x0, y1 - y0);
  }
  // Indices d'un morceau de finesse b qui recouvre (en partie) le morceau (i, j) de finesse T.
  function toBucket(b, i, j, T) {
    const C = chunkTiles(T), Cb = chunkTiles(b);
    return [Math.floor(i * C / Cb), Math.floor(j * C / Cb)];
  }

  // Ce qui projette une ombre au soleil (arbres, rochers, bâtiments), rangé par ligne de cases : [x, y, rayon, hauteur]
  // en cases. Mêmes positions que les dessins (finesse maximale).
  const BUILD_H = { 1: 1.0, 2: 0.6, 3: 1.6, 4: 1.5, 5: 1.8, 6: 1.3, 7: 0.5, 8: 0.8, 9: 0.6, 10: 0.8 };
  let shadowRows = null;
  function casters() {
    if (shadowRows) return shadowRows;
    shadowRows = [];
    for (let y = 0; y < MH; y++) {
      const row = [];
      for (let x = 0; x < MW; x++) {
        const k = KD(x, y);
        if (k === T_ROCK) {
          const d = DC(x, y);
          if (d) row.push([x + 0.5, y + 0.78, d === 3 || d === 5 ? 0.28 : 0.42, BUILD_H[d] || 1]);
          else row.push([x + 0.45, y + 0.72, 0.36, 0.5 + hash(x, y, 70) * 0.3]);
        } else if (k === T_FOREST) {
          for (let i = 0; i < 3; i++) {
            const r = 0.3 + hash(x, y, 50 + i) * 0.1;
            row.push([x + 0.2 + hash(x, y, 40 + i) * 0.6, y + 0.3 + i * 0.25, r * 0.8, r * 2.3]);
          }
        }
      }
      shadowRows.push(row);
    }
    return shadowRows;
  }
  return { setMap: m => { shadowRows = null; setMap(m); }, casters, draw, totalRows, get busy() { return false; } };
}

// Mélange de deux couleurs #rrggbb (k = part de la seconde).
function mix(a, b, k) {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  const c = s => Math.round(((p >> s) & 255) * (1 - k) + ((q >> s) & 255) * k);
  return '#' + ((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1);
}

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const m = v => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}
