// render.js — Dessin en relief (vue « 2,5D » de trois quarts) sur un canvas. Lit l'état, ne le modifie jamais.
// La carte est vue de biais : chaque rangée est un peu écrasée (K) et les hauteurs remontent les cases (HZ).

import { UNITS, TILE, T_ROCK, T_WATER, DEFENSE, BATTLE_MAX_TICKS } from './rules.js';
import { sprite, spriteFeet, SPR } from './sprites.js';
import { createTerrain, K, HZ, TOPPAD, SLAB } from './terrain.js';

const ALLY = ['#2f6fdf', '#11a3b5'];
const ENEMY = ['#d23c3c', '#e07a1f'];

export function createRenderer(canvas) {
  const g = canvas.getContext('2d');
  let dpr = 1, W = 0, H = 0, top = 0, bottom = 0;
  let MAP_W = 32, MAP_H = 24;                     // taille de la carte affichée
  let S = 40, cx = MAP_W / 2, cy = MAP_H / 2;      // caméra : taille d'une case et point regardé (en cases)
  let userZoomed = false;
  let anchorLeft = false;     // défense du royaume : la vue de départ montre le bord gauche (le château) en entier
  let map = null, lastZoomAt = 0;
  const terrain = createTerrain();
  const effects = [], facing = new Map(), lunge = new Map();

  // ---------- Caméra ----------

  const mapHeightTiles = () => MAP_H * K + TOPPAD + SLAB;
  const fitS = () => Math.min(W / MAP_W, (H - top - bottom) / mapHeightTiles());
  const coverS = () => Math.max(W / MAP_W, H / mapHeightTiles());
  // De base, la carte remplit l'écran (si cela ne coupe pas trop) ; sinon elle tient entière.
  const defaultS = () => (coverS() / fitS() <= 1.5 ? coverS() : fitS());
  const minS = () => Math.min(fitS(), defaultS()) * 0.9;
  const maxS = () => Math.max(fitS() * 4, 90);

  function clampView() {
    S = Math.max(minS(), Math.min(maxS(), S));
    // Si la carte dépasse l'écran, on ne peut pas sortir de ses bords ; si elle est plus petite, elle reste entière à l'écran.
    const clamp = (v, a, b) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
    const halfW = W / 2 / S;
    cx = clamp(cx, halfW, MAP_W - halfW);
    // En hauteur, on peut amener le bas de la carte juste au-dessus de la barre du bas (pour poser tout en bas).
    const mh = mapHeightTiles(), halfH = H / 2 / S;
    const yc = clamp(cy * K + TOPPAD, halfH - top / S, mh - halfH + bottom / S);
    cy = (yc - TOPPAD) / K;
  }

  function resetView() {
    S = defaultS(); cx = anchorLeft ? 0 : MAP_W / 2;      // (clampView ramène ensuite le bord gauche au bord de l'écran)
    // Centre vertical : on tient compte des barres pour que la carte soit au milieu de l'espace libre.
    const mh = mapHeightTiles();
    const freeMid = (top + (H - bottom)) / 2;
    const yc = mh / 2 + (H / 2 - freeMid) / S;
    cy = (yc - TOPPAD) / K;
    userZoomed = false;
    clampView();
  }

  function resize(w, h, t, b) {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = w; H = h; top = t; bottom = b;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    if (!userZoomed) resetView(); else clampView();
  }

  function zoomAt(f, sx, sy) {
    const wx = cx + (sx - W / 2) / S, wyK = cy * K + (sy - H / 2) / S;
    S *= f; clampView();
    cx = wx - (sx - W / 2) / S; cy = (wyK - (sy - H / 2) / S) / K;
    clampView(); userZoomed = true; lastZoomAt = performance.now();
  }
  function panBy(dx, dy) { cx -= dx / S; cy -= dy / S / K; clampView(); userZoomed = true; }

  const onScreen = (x, y) => { const X = sx(x), Y = sy(y); return X > -S * 2 && X < W + S * 2 && Y > -S * 3 && Y < H + S * 2; };
  // Coordonnées écran d'un point du monde (en cases), à la hauteur h.
  const sx = wx => W / 2 + (wx - cx) * S;
  const sy = (wy, h = 0) => H / 2 + (wy - cy) * S * K - h * HZ * S;

  function setMap(m) {
    if (m === map) return;
    map = m; MAP_W = m.w; MAP_H = m.h; terrain.setMap(m);
    if (W) clampView();
  }
  const heightAt = (x, y) => (map ? map.height[y * MAP_W + x] || 0 : 0);
  const kindAt = (x, y) => map.tiles[y * MAP_W + x];

  // Quelle case est sous le doigt ? On teste d'abord les rangées de devant (elles cachent celles de derrière).
  function screenToTile(px, py) {
    if (!map) return null;
    const x = Math.floor(cx + (px - W / 2) / S);
    if (x < 0 || x >= MAP_W) return null;
    const guess = Math.floor(cy + (py - H / 2) / (S * K));
    for (let y = Math.min(MAP_H - 1, guess + 3); y >= Math.max(0, guess - 1); y--) {
      const t = sy(y, heightAt(x, y));
      if (py >= t && py < t + S * K) return { x, y };
    }
    return null;
  }

  // ---------- Effets (tirs, coups, soins, morts) ----------

  function addEvents(events, battle, now) {
    const byId = new Map(battle.units.map(u => [u.id, u]));
    for (const e of events) {
      if (e.k === 'death') {
        const u = byId.get(e.id);
        if (u) effects.push({ k: 'death', x: u.x, y: u.y, type: u.type, team: u.team, owner: u.owner, face: facing.get(u.id) || 1, t0: now, dur: 1400 });
        continue;
      }
      if (e.k === 'beam') { effects.push({ k: 'beam', ax: e.x1, ay: e.y1, bx: e.x2, by: e.y2, t0: now, dur: 650 }); continue; }
      if (e.k === 'nova') { const u = byId.get(e.id); if (u) effects.push({ k: 'nova', ax: u.x, ay: u.y, bx: u.x, by: u.y, r: e.r / TILE, t0: now, dur: 700 }); continue; }
      if (e.k === 'fusion') { const u = byId.get(e.id); if (u) effects.push({ k: 'fusion', ax: u.x, ay: u.y, bx: u.x, by: u.y, t0: now, dur: 1600 }); continue; }
      const a = byId.get(e.from), b = byId.get(e.to);
      if (!a || !b) continue;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) / TILE;
      if (e.k === 'hit') { lunge.set(a.id, now); facing.set(a.id, b.x >= a.x ? 1 : -1); }
      const dur = e.k === 'heal' ? 700 : e.k === 'hit' ? 260 : e.p === 'stone' ? 500 + dist * 60 : e.p === 'bolt' ? 120 + dist * 25 : 180 + dist * 45;
      // Flèche ratée : elle se plante dans le sol à côté de la cible.
      const off = e.miss ? (((a.id * 7 + b.id * 13 + Math.floor(now)) % 9) - 4) * 140 + (b.x >= a.x ? 300 : -300) : 0;
      effects.push({ k: e.k, p: e.p, ax: a.x, ay: a.y, bx: b.x + off, by: b.y + (e.miss ? 250 : 0), charge: e.charge, t0: now, dur,
        miss: !!e.miss, hi: a.type === 'tour' || a.type === 'chateau' });
    }
    if (effects.length > 400) effects.splice(0, effects.length - 400);
  }
  function clearEffects() { effects.length = 0; facing.clear(); lunge.clear(); }

  // Position écran d'un point du monde (unités entières), posé sur le sol.
  function ground(x, y) {
    const tx = Math.min(MAP_W - 1, Math.max(0, Math.floor(x / TILE))), ty = Math.min(MAP_H - 1, Math.max(0, Math.floor(y / TILE)));
    return [sx(x / TILE), sy(y / TILE, heightAt(tx, ty))];
  }

  function colorOf(match, owner, myTeam) {
    const p = match.players[owner];
    return (p.team === myTeam ? ALLY : ENEMY)[p.slot % 2];
  }

  function drawUnitSprite(type, color, fx, fy, face, alpha = 1, rot = 0, k = 1) {
    const img = sprite(type, color);
    const scale = S * 1.15 * k / SPR;
    const w = img.width * scale, h = img.height * scale, feet = spriteFeet(type) * scale;
    g.save();
    g.globalAlpha = alpha;
    g.translate(fx, fy);
    if (rot) g.rotate(rot);
    if (face < 0) g.scale(-1, 1);
    g.drawImage(img, -w / 2, -feet, w, h);
    g.restore();
  }

  // ---------- Ombres au soleil ----------
  // Le soleil se lève à gauche et se couche à droite pendant la durée d'un combat ; pendant la préparation il reste à
  // gauche (les ombres partent vers la droite, longues). À midi, l'ombre est courte et part vers le fond.
  function sunVector(match, view) {
    const b = match.battle;
    let p = 0;
    if (b && match.phase !== 'placement') p = Math.min(1, (b.tick + (match.phase === 'battle' ? view.alpha || 0 : 0)) / BATTLE_MAX_TICKS);
    p = Math.round(p * 400) / 400;    // le soleil avance par petits pas : l'image des ombres est réutilisée entre deux pas
    const th = Math.PI * (0.06 + 0.88 * p), L = 0.45 + 1.4 * Math.abs(Math.cos(th));
    return [Math.cos(th) * L, -Math.sin(th) * L * 0.55, p];
  }
  // Une ombre allongée (capsule) au sol, de la base vers la pointe : ajoutée au chemin courant (tout est rempli d'un coup,
  // donc deux ombres qui se chevauchent ne foncent pas davantage).
  function capsule(c, X, Y, dx, dy, r) {
    const len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx), rx = len / 2 + r, ry = r * K * 1.1;
    const cxm = X + dx / 2, cym = Y + dy / 2;
    c.moveTo(cxm + rx * Math.cos(ang), cym + rx * Math.sin(ang));
    c.ellipse(cxm, cym, rx, ry, ang, 0, Math.PI * 2);
  }
  // Ombre d'un bloc (mur, château) : enveloppe convexe de son emprise et de l'emprise décalée par le soleil.
  function hullShadow(c, pts, h, b, vx, vy) {
    const P2 = [];
    for (const [x, y] of pts) { P2.push([sx(x), sy(y, b)]); P2.push([sx(x + vx * h), sy(y + vy * h, b)]); }
    P2.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cr = (o, a, q) => (a[0] - o[0]) * (q[1] - o[1]) - (a[1] - o[1]) * (q[0] - o[0]);
    const lo = [], up = [];
    for (const p of P2) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = P2.length - 1; i >= 0; i--) { const p = P2[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    const hull = lo.slice(0, -1).concat(up.slice(0, -1));
    hull.forEach(([X, Y], k) => (k ? c.lineTo(X, Y) : c.moveTo(X, Y)));
    c.closePath();
  }
  // Les ombres sont dessinées dans une image à part, refaite seulement quand la vue, le soleil ou les murs changent :
  // sur une grande carte, des milliers d'ombres à chaque image coûteraient trop cher à l'iPad.
  const shade = { cv: null, key: '' };
  function sunShadows(match, view) {
    if (S < 6) return;
    const [vx, vy, p] = sunVector(match, view);
    const d = match.def, walls = [];
    if (d) {
      if (match.phase === 'placement') { for (const u of match.units) if (UNITS[u.type].wall) walls.push([u.type, u.x, u.y]); }
      else if (match.battle) for (const u of match.battle.units) if (u.alive && UNITS[u.type].wall) walls.push([u.type, (u.x / TILE) | 0, (u.y / TILE) | 0]);
    }
    const key = [Math.round(sx(0) * 8), Math.round(sy(0) * 8), S, W, H, dpr, p, d ? d.cx + ',' + walls.map(w => w.join()).join(';') : ''].join('|');
    if (!shade.cv) shade.cv = document.createElement('canvas');
    const cv = shade.cv;
    const rows = terrain.casters();     // nouvelle liste à chaque nouvelle carte
    if (key !== shade.key || rows !== shade.rows) {
      shade.key = key; shade.rows = rows;
      if (cv.width !== canvas.width || cv.height !== canvas.height) { cv.width = canvas.width; cv.height = canvas.height; }
      const c = cv.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawShadows(c, match, vx, vy, walls);
    }
    g.drawImage(cv, 0, 0, W, H);
  }
  function drawShadows(c, match, vx, vy, walls) {
    const rows = terrain.casters();
    c.beginPath();
    const yTop = Math.max(0, Math.floor(cy - (H / 2 + S * 3) / (S * K)) - 2), yBot = Math.min(MAP_H - 1, Math.ceil(cy + (H / 2 + S * 4) / (S * K)) + 2);
    const xL = cx - W / 2 / S - 3, xR = cx + W / 2 / S + 3;
    for (let y = yTop; y <= yBot; y++) {
      const row = rows[y]; if (!row) continue;
      for (const [x, yy, r, h] of row) {
        if (x < xL || x > xR) continue;
        capsule(c, sx(x), sy(yy, heightAt(x | 0, y)), vx * h * S, vy * h * S * K, r * S);
      }
    }
    // château et murs (défense du royaume)
    const d = match.def;
    if (d) {
      const b0 = heightAt(d.cx, d.cy), x0 = d.cx - 1, y0 = d.cy - 1;
      hullShadow(c, [[x0, y0 + 0.1], [x0 + 3, y0 + 0.1], [x0 + 3, y0 + 2.9], [x0, y0 + 2.9]], 1.0, b0, vx, vy);
      for (const [tx, ty] of [[x0, y0], [x0 + 2.2, y0], [x0, y0 + 2.2], [x0 + 2.2, y0 + 2.2]]) hullShadow(c, [[tx, ty], [tx + 0.8, ty], [tx + 0.8, ty + 0.8], [tx, ty + 0.8]], 2.2, b0, vx, vy);
      hullShadow(c, [[d.cx - 0.1, d.cy - 0.25], [d.cx + 1.1, d.cy - 0.25], [d.cx + 1.1, d.cy + 0.95], [d.cx - 0.1, d.cy + 0.95]], 2.6, b0, vx, vy);
      const ws = new Set(walls.map(([, x, y]) => y * MAP_W + x));
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) ws.add((d.cy + yy) * MAP_W + d.cx + xx);
      const isW = (x, y) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && ws.has(y * MAP_W + x);
      for (const [type, x, y] of walls) {
        const w = WALL3D[type], t = w.t, hb = heightAt(x, y), c0 = x + 0.5, c1 = y + 0.5;
        hullShadow(c, [[c0 - t, c1 - t], [c0 + t, c1 - t], [c0 + t, c1 + t], [c0 - t, c1 + t]], w.h, hb, vx, vy);
        for (const [dx, dy] of wallArms(x, y, isW)) {
          const len = Math.hypot(dx, dy), nx = -dy / len * t, ny = dx / len * t, ex = c0 + dx * 0.5, ey = c1 + dy * 0.5;
          hullShadow(c, [[c0 + nx, c1 + ny], [ex + nx, ey + ny], [ex - nx, ey - ny], [c0 - nx, c1 - ny]], w.h, hb, vx, vy);
        }
      }
    }
    c.fillStyle = 'rgba(16,28,12,0.26)'; c.fill('nonzero');
  }

  // ---------- Château et murs en relief (défense du royaume) ----------
  // Un « prisme » : une emprise au sol (polygone, en cases) montée sur une hauteur h (en cases). Vue de trois quarts :
  // on voit les faces tournées vers le bas de l'écran, puis le dessus. b = hauteur du sol (niveau de colline).
  const STONE = { top: '#b8b1a3', front: '#a39d91', mid: '#8f8a7f', dark: '#7d786f', line: 'rgba(55,50,44,0.45)', edge: 'rgba(25,20,16,0.6)' };
  const C_GOLD = '#e8c04a';
  const TOOTH = { top: '#cfc8ba', front: '#9a9488', mid: '#8a8478', dark: '#6f6a61' };
  const WOOD = { top: '#b08452', front: '#8a6034', mid: '#7a542d', dark: '#6b4826', line: 'rgba(45,28,12,0.5)', edge: 'rgba(25,16,8,0.65)' };
  // Légère inclinaison : le haut d'un bâtiment est décalé vers la gauche, ce qui montre sa face est (côté ennemi),
  // dans l'ombre, comme la face droite de la tour : c'est ce qui donne la profondeur.
  const SKEW = 0.34;
  const P = (x, y, h, b) => [sx(x) - h * S * SKEW, sy(y, b) - h * S];
  function prism(pts, h, b, pal, tex = 'stone', h0 = 0, edges = true) {
    const n = pts.length;
    // aire signée : sens des sommets, pour savoir de quel côté pointe la normale de chaque arête
    let a = 0; for (let i = 0; i < n; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n]; a += x1 * y2 - x2 * y1; }
    const sg = a > 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n];
      const len = Math.hypot(x2 - x1, y2 - y1);
      const q = [P(x1, y1, h0, b), P(x2, y2, h0, b), P(x2, y2, h, b), P(x1, y1, h, b)];
      let qa = 0; for (let k = 0; k < 4; k++) { const [u1, v1] = q[k], [u2, v2] = q[(k + 1) % 4]; qa += u1 * v2 - u2 * v1; }
      if (qa * sg <= 0.5) continue;        // face tournée vers l'arrière : cachée
      g.beginPath(); g.moveTo(q[0][0], q[0][1]); for (let k = 1; k < 4; k++) g.lineTo(q[k][0], q[k][1]); g.closePath();
      // face de face : couleur pleine ; face en biais : plus sombre (effet de profondeur)
      const facing = Math.abs(x2 - x1) / (len || 1);      // 1 = face sud (vers nous), 0 = face est (dans l'ombre)
      g.fillStyle = facing > 0.85 ? pal.front : facing > 0.4 ? pal.mid : pal.dark; g.fill();
      const gr = g.createLinearGradient(0, q[2][1], 0, q[0][1]);
      gr.addColorStop(0, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.22)');
      g.fillStyle = gr; g.fill();
      if (S > 14 && tex !== 'none') {          // texture : assises de pierres, ou planches
        g.save(); g.clip(); g.strokeStyle = pal.line; g.lineWidth = Math.max(1, S * 0.025);
        if (tex === 'stone') {
          const rows = Math.max(1, Math.round((h - h0) / 0.22));
          for (let r = 1; r <= rows; r++) {
            const t = r / rows, ya = q[0][1] + (q[3][1] - q[0][1]) * t, yb = q[1][1] + (q[2][1] - q[1][1]) * t;
            g.beginPath(); g.moveTo(q[0][0], ya); g.lineTo(q[1][0], yb); g.stroke();
            const cols = Math.max(1, Math.round(len / 0.34));
            for (let c = 0; c < cols; c++) {
              const u = (c + (r % 2) * 0.5) / cols; if (u <= 0 || u >= 1) continue;
              const x = q[0][0] + (q[1][0] - q[0][0]) * u, y = ya + (yb - ya) * u, hgt = (q[0][1] - q[3][1]) / rows;
              g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + hgt); g.stroke();
            }
          }
        } else {
          const cols = Math.max(2, Math.round(len / 0.16));
          for (let c = 1; c < cols; c++) {
            const u = c / cols, x0 = q[0][0] + (q[1][0] - q[0][0]) * u, y0 = q[0][1] + (q[1][1] - q[0][1]) * u, y3 = q[3][1] + (q[2][1] - q[3][1]) * u;
            g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, y3); g.stroke();
          }
        }
        g.restore();
      }
      if (edges) { g.strokeStyle = pal.edge; g.lineWidth = Math.max(1, S * 0.03); g.stroke(); }
    }
    g.beginPath();
    pts.forEach(([x, y], k) => { const [X, Y] = P(x, y, h, b); k ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.closePath(); g.fillStyle = pal.top; g.fill();
    if (edges) { g.strokeStyle = pal.edge; g.lineWidth = Math.max(1, S * 0.03); g.stroke(); }
  }
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  // Créneaux le long du bord avant (y1) et arrière (y0) du dessus d'un mur.
  function merlons(x0, y0, x1, y1, h, b, pal) {
    // un seul rang de créneaux, du côté de l'ennemi (devant pour un mur est-ouest, à droite pour un mur nord-sud)
    if (S < 10) return;
    const w = x1 - x0, d = y1 - y0, n = Math.max(1, Math.round(Math.max(w, d) / 0.2) | 1), m = Math.min(0.1, Math.min(w, d) / 3);
    for (let i = 0; i < n; i += 2) {
      const t0 = i / n, t1 = Math.min(1, (i + 1) / n);
      if (w >= d) prism(rect(x0 + w * t0, y1 - m, x0 + w * t1, y1), h + 0.1, b, pal, 'none', h);
      else prism(rect(x1 - m, y0 + d * t0, x1, y0 + d * t1), h + 0.1, b, pal, 'none', h);
    }
  }
  // Toit pointu (tour d'angle, donjon) aux couleurs du camp.
  function roof(x0, y0, x1, y1, h, b, col, tall) {
    const [ax, ay] = P(x0, y1, h, b), [bx, by] = P(x1, y1, h, b), [cx2, cy2] = P(x1, y0, h, b), [dx, dy] = P(x0, y0, h, b);
    const [tx, ty] = P((x0 + x1) / 2, (y0 + y1) / 2, h + tall, b);
    g.lineWidth = Math.max(1, S * 0.03); g.strokeStyle = 'rgba(25,20,16,0.6)';
    g.fillStyle = shadeHex(col, -0.35); g.beginPath(); g.moveTo(bx, by); g.lineTo(cx2, cy2); g.lineTo(tx, ty); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = shadeHex(col, -0.2); g.beginPath(); g.moveTo(dx, dy); g.lineTo(ax, ay); g.lineTo(tx, ty); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = col; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(tx, ty); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(ax + (bx - ax) * 0.15, ay); g.lineTo(ax + (bx - ax) * 0.4, ay); g.lineTo(tx, ty); g.closePath(); g.fill();
  }
  function shadeHex(hex, k) {
    const n = parseInt(hex.slice(1), 16), f = v => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
    return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(f).map(v => v.toString(16).padStart(2, '0')).join('');
  }
  // Dessine sur la face avant (sud) d'un bâtiment : l'origine est le point (x, y) au sol, y négatif vers le haut, et la
  // même inclinaison que les arêtes verticales du bâtiment. Ainsi les détails (porte, fenêtres, bannières) collent au mur.
  function onFace(x, y, b, fn) {
    const [X, Y] = P(x, y, 0, b);
    g.save(); g.transform(1, 0, SKEW, 1, X, Y); fn(); g.restore();
  }
  function windowSlit(x, y, h, b) {
    onFace(x, y, b, () => {
      g.fillStyle = '#1c1a18'; g.beginPath(); g.moveTo(-S * 0.035, -h * S); g.lineTo(-S * 0.035, -h * S - S * 0.16);
      g.arc(0, -h * S - S * 0.16, S * 0.035, Math.PI, 0); g.lineTo(S * 0.035, -h * S); g.closePath(); g.fill();
    });
  }
  // Le château : 3 × 3 cases autour de (cx, cy). Courtines crénelées, quatre tours d'angle, donjon, porte, et ses trois
  // archers postés sur le rempart de devant.
  function drawCastle3D(c, color, alpha = 1, now = 0) {
    const x0 = c.cx - 1, y0 = c.cy - 1, x1 = c.cx + 2, y1 = c.cy + 2, b = heightAt(c.cx, c.cy);
    g.save(); g.globalAlpha = alpha;
    // ombre portée et cour pavée
    g.beginPath(); rect(x0, y0, x1, y1).forEach(([x, y], k) => { const [X, Y] = P(x, y, 0.02, b); k ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.closePath(); g.fillStyle = '#9a8f7a'; g.fill();
    const T = 0.8, W = 0.34, HT = 1.45, HW = 0.95, HK = 1.85;
    const tower = (tx, ty) => { prism(rect(tx, ty, tx + T, ty + T), HT, b, STONE); merlons(tx, ty, tx + T, ty + T, HT, b, STONE); windowSlit(tx + T / 2, ty + T, HT * 0.55, b); roof(tx - 0.04, ty - 0.04, tx + T + 0.04, ty + T + 0.04, HT + 0.1, b, color, 0.75); };
    // derrière : courtine du fond et tours du fond
    prism(rect(x0 + T, y0 + 0.1, x1 - T, y0 + 0.1 + W), HW, b, STONE); merlons(x0 + T, y0 + 0.1, x1 - T, y0 + 0.1 + W, HW, b, STONE);
    tower(x0, y0); tower(x1 - T, y0);
    // courtines de côté
    prism(rect(x0 + 0.1, y0 + T, x0 + 0.1 + W, y1 - T), HW, b, STONE); merlons(x0 + 0.1, y0 + T, x0 + 0.1 + W, y1 - T, HW, b, STONE);
    prism(rect(x1 - 0.1 - W, y0 + T, x1 - 0.1, y1 - T), HW, b, STONE); merlons(x1 - 0.1 - W, y0 + T, x1 - 0.1, y1 - T, HW, b, STONE);
    // donjon au centre, avec sa bannière
    const kx = c.cx + 0.5, ky = c.cy + 0.35, K2 = 0.6;
    prism(rect(kx - K2, ky - K2, kx + K2, ky + K2), HK, b, STONE); merlons(kx - K2, ky - K2, kx + K2, ky + K2, HK, b, STONE);
    windowSlit(kx - 0.25, ky + K2, HK * 0.6, b); windowSlit(kx + 0.25, ky + K2, HK * 0.6, b);
    onFace(kx, ky, b, () => {        // mât et bannière, inclinés comme le donjon
      const top = -(HK + 0.14) * S, wv = Math.sin(now / 300) * S * 0.05;
      g.strokeStyle = '#4a3420'; g.lineWidth = Math.max(1.5, S * 0.04); g.beginPath(); g.moveTo(0, top); g.lineTo(0, top - S * 0.9); g.stroke();
      g.fillStyle = color; g.beginPath(); g.moveTo(0, top - S * 0.9); g.lineTo(S * 0.5, top - S * 0.78 + wv); g.lineTo(0, top - S * 0.62); g.closePath(); g.fill();
    });
    // devant : courtine avec la porte, puis les deux tours de devant
    const fy0 = y1 - 0.1 - W, fy1 = y1 - 0.1;
    prism(rect(x0 + T, fy0, x1 - T, fy1), HW, b, STONE); merlons(x0 + T, fy0, x1 - T, fy1, HW, b, STONE);
    onFace(c.cx + 0.5, fy1, b, () => {
      const gw = S * 0.3, gh = S * 0.62;
      // encadrement de pierre, puis l'ouverture et sa herse
      g.fillStyle = STONE.mid; g.beginPath(); g.moveTo(-gw - S * 0.07, 0); g.lineTo(-gw - S * 0.07, -gh + gw); g.arc(0, -gh + gw, gw + S * 0.07, Math.PI, 0); g.lineTo(gw + S * 0.07, 0); g.closePath(); g.fill();
      g.fillStyle = '#2a1c10'; g.beginPath(); g.moveTo(-gw, 0); g.lineTo(-gw, -gh + gw); g.arc(0, -gh + gw, gw, Math.PI, 0); g.lineTo(gw, 0); g.closePath(); g.fill();
      g.save(); g.clip();
      g.strokeStyle = '#5a5046'; g.lineWidth = Math.max(1, S * 0.03);
      for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * gw * 0.4, -gh); g.lineTo(i * gw * 0.4, -S * 0.12); g.stroke(); }
      for (let j = 1; j <= 3; j++) { g.beginPath(); g.moveTo(-gw, -j * gh / 4); g.lineTo(gw, -j * gh / 4); g.stroke(); }
      g.restore();
      // deux bannières accrochées sous les créneaux, de part et d'autre de la porte
      for (const sx2 of [-1, 1]) {
        const bx = sx2 * 0.62 * S, by = -(HW - 0.1) * S;
        g.fillStyle = color; g.beginPath(); g.moveTo(bx - S * 0.12, by); g.lineTo(bx + S * 0.12, by); g.lineTo(bx + S * 0.12, by + S * 0.5); g.lineTo(bx, by + S * 0.4); g.lineTo(bx - S * 0.12, by + S * 0.5); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(25,20,16,0.5)'; g.lineWidth = Math.max(1, S * 0.02); g.stroke();
        g.fillStyle = C_GOLD; g.beginPath(); g.arc(bx, by + S * 0.2, S * 0.05, 0, Math.PI * 2); g.fill();
      }
    });
    // les trois archers sur le chemin de ronde de devant (au-dessus de la porte et des deux côtés)
    for (const ax of [x0 + T + 0.18, c.cx + 0.5, x1 - T - 0.18]) {
      const [X, Y] = P(ax, (fy0 + fy1) / 2, HW, b);
      drawUnitSprite('archer', color, X, Y + S * 0.05, 1, alpha, 0, 0.62);
    }
    merlons(x0 + T, fy1 - 0.09, x1 - T, fy1, HW, b, STONE);     // créneaux devant leurs jambes
    tower(x0, y1 - T); tower(x1 - T, y1 - T);
    g.restore();
  }
  // Les murs : un pilier au centre de la case et un bras vers chaque mur voisin (raccord). Sans voisin, le mur se place
  // en travers, du nord au sud, pour protéger vers la droite (d'où vient l'ennemi).
  const WALL3D = { barricade: { h: 0.3, t: 0.14, pal: WOOD, tex: 'wood' }, palissade: { h: 0.6, t: 0.16, pal: WOOD, tex: 'wood' },
    muraille: { h: 0.75, t: 0.3, pal: STONE, tex: 'stone' } };
  const DIRS8 = [[0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1], [0, 1]];   // du fond vers l'avant
  function wallArms(x, y, isWall) {
    let arms = DIRS8.filter(([dx, dy]) => (dx === 0 || dy === 0) && isWall(x + dx, y + dy));
    // diagonales : seulement si aucun voisin droit ne fait déjà le lien
    for (const [dx, dy] of DIRS8) if (dx && dy && isWall(x + dx, y + dy) && !isWall(x + dx, y) && !isWall(x, y + dy)) arms.push([dx, dy]);
    if (arms.length === 1) arms.push([-arms[0][0], -arms[0][1]]);      // un seul voisin : un tronçon droit qui le prolonge
    if (!arms.length) arms = [[0, -1], [0, 1]];                         // seul : face à l'est
    return arms.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  }
  function drawWall3D(type, x, y, color, isWall, alpha = 1, hpFrac = 1) {
    const w = WALL3D[type], b = heightAt(x, y), cxx = x + 0.5, cyy = y + 0.5, t = w.t;
    g.save(); g.globalAlpha = alpha;
    const arms = wallArms(x, y, isWall);
    const arm = ([dx, dy]) => {
      const ex = cxx + dx * 0.5, ey = cyy + dy * 0.5, len = Math.hypot(dx, dy), nx = -dy / len * t, ny = dx / len * t;
      const pts = [[cxx + nx, cyy + ny], [ex + nx, ey + ny], [ex - nx, ey - ny], [cxx - nx, cyy - ny]];
      prism(pts, w.h, b, w.pal, w.tex, 0, false);
      if (type === 'palissade' && S > 12) stakes(pts, w.h, b);
    };
    for (const a of arms) if (a[1] < 0 || (a[1] === 0 && a[0] < 0)) arm(a);
    // pilier central : à la même taille qu'un tronçon droit (pas de bosse), un peu plus haut aux angles et aux bouts
    const straight = arms.length === 2 && arms[0][0] === -arms[1][0] && arms[0][1] === -arms[1][1];
    const pk = straight ? 1 : 1.2, ph = straight ? w.h : w.h + 0.1;
    prism(rect(cxx - t * pk, cyy - t * pk, cxx + t * pk, cyy + t * pk), ph, b, w.pal, w.tex, 0, !straight);
    for (const a of arms) if (!(a[1] < 0 || (a[1] === 0 && a[0] < 0))) arm(a);
    if (type === 'muraille' && S > 10) {     // créneaux du côté de l'ennemi, sur toute la longueur de la case
      const ns = arms.some(a => !a[0]), ew = arms.some(a => !a[1]);
      const tooth = (x0, y0, x1, y1) => prism(rect(x0, y0, x1, y1), w.h + 0.12, b, TOOTH, 'none', w.h, false);
      if (ew) for (let k = 0; k < 3; k++) { const xa = x + k / 3 + 0.08; if ((arms.some(a => a[0] < 0 && !a[1]) || xa >= cxx - t) && (arms.some(a => a[0] > 0 && !a[1]) || xa <= cxx + t)) tooth(xa, cyy + t - 0.13, xa + 0.17, cyy + t); }
      if (ns) for (let k = 0; k < 3; k++) { const ya = y + k / 3 + 0.08; if ((arms.some(a => a[1] < 0 && !a[0]) || ya >= cyy - t) && (arms.some(a => a[1] > 0 && !a[0]) || ya <= cyy + t)) tooth(cxx + t - 0.15, ya, cxx + t, ya + 0.17); }
    }
    if (type === 'barricade') {           // pieux pointés vers l'ennemi
      for (const s of [-0.28, 0, 0.28]) {
        const [X, Y] = P(cxx + 0.05, cyy + s, w.h * 0.6, b), [X2, Y2] = P(cxx + 0.5, cyy + s - 0.05, w.h * 1.2, b);
        g.strokeStyle = '#5a3c20'; g.lineWidth = Math.max(1.5, S * 0.06); g.lineCap = 'round'; g.beginPath(); g.moveTo(X, Y); g.lineTo(X2, Y2); g.stroke();
        g.fillStyle = '#e8dcc0'; g.beginPath(); g.arc(X2, Y2, Math.max(1, S * 0.03), 0, Math.PI * 2); g.fill();
      }
    }
    // marque du camp sur le pilier
    const pf = straight ? t : t * 1.2;          // face avant du pilier
    onFace(cxx, cyy + pf, b, () => {
      const Y = -w.h * 0.5 * S;
      g.fillStyle = color; g.fillRect(-S * 0.06, Y - S * 0.08, S * 0.12, S * 0.16);
      if (hpFrac < 0.6 && S > 12) {         // fissures quand il est abîmé
        const Yc = -w.h * 0.8 * S;
        g.strokeStyle = 'rgba(20,14,10,0.8)'; g.lineWidth = Math.max(1, S * 0.03); g.beginPath();
        g.moveTo(-S * 0.1, Yc); g.lineTo(0, Yc + S * 0.12); g.lineTo(-S * 0.04, Yc + S * 0.2);
        if (hpFrac < 0.3) { g.moveTo(S * 0.12, Yc - S * 0.03); g.lineTo(S * 0.04, Yc + S * 0.1); g.lineTo(S * 0.13, Yc + S * 0.22); }
        g.stroke();
      }
    });
    g.restore();
  }
  // Palissade : pointes taillées au sommet des pieux.
  function stakes(pts, h, b) {
    const [a, c] = [pts[0], pts[1]], [d] = [pts[3]];
    const fx = (a[0] + d[0]) / 2, fy = (a[1] + d[1]) / 2, gx = (c[0] + pts[2][0]) / 2, gy = (c[1] + pts[2][1]) / 2;
    const len = Math.hypot(gx - fx, gy - fy), n = Math.max(2, Math.round(len / 0.16));
    g.fillStyle = WOOD.top; g.strokeStyle = WOOD.edge; g.lineWidth = Math.max(1, S * 0.025);
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, x = fx + (gx - fx) * u, y = fy + (gy - fy) * u, [X, Y] = P(x, y, h, b), r = S * 0.07;
      g.beginPath(); g.moveTo(X - r, Y); g.lineTo(X, Y - S * 0.16); g.lineTo(X + r, Y); g.closePath(); g.fill(); g.stroke();
    }
  }

  function shadow(fx, fy, type) {
    if (type === 'chateau' || UNITS[type].wall) return;      // ils dessinent leur propre ombre
    const r = S * (UNITS[type].cavalry || type === 'catapulte' ? 0.42 : type === 'tour' ? 0.4 : 0.24);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.beginPath(); g.ellipse(fx, fy, r, r * 0.35, 0, 0, Math.PI * 2); g.fill();
  }

  function hpBar(fx, fy, type, frac) {
    const hgt = type === 'chateau' ? 3 : type === 'tour' ? 1.75 : UNITS[type].cavalry ? 1.05 : 0.9;
    const w = S * (type === 'chateau' ? 2.4 : 0.6), h = Math.max(3, S * 0.07), x = fx - w / 2, y = fy - S * hgt - h;
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x - 1, y - 1, w + 2, h + 2);
    g.fillStyle = frac > 0.5 ? '#5bd75b' : frac > 0.25 ? '#f0c419' : '#ef4444';
    g.fillRect(x, y, w * Math.max(0, frac), h);
  }

  function ring(fx, fy, color, r = 0.36) {
    g.strokeStyle = color; g.lineWidth = Math.max(2, S * 0.05);
    g.beginPath(); g.ellipse(fx, fy, S * r, S * r * 0.4, 0, 0, Math.PI * 2); g.stroke();
  }

  // Zone de placement : un voile coloré d'un seul tenant (pas de quadrillage), et un liseré sur son pourtour.
  function drawZone(z, fill, edge) {
    const xa = Math.max(z.x0, Math.floor(cx - W / 2 / S) - 1), xb = Math.min(z.x1, Math.ceil(cx + W / 2 / S) + 1);
    if (xa > xb) return;
    g.fillStyle = fill; g.beginPath();
    for (let y = z.y0; y <= z.y1; y++) {
      const Y0 = sy(y, 0);
      if (Y0 < -S * 2 || Y0 > H + S) continue;
      let run = -1, rh = 0;
      for (let x = xa; x <= xb + 1; x++) {
        const k = x <= xb ? kindAt(x, y) : -1, h = x <= xb ? heightAt(x, y) : -1;
        const ok = k !== -1 && k !== T_ROCK && k !== T_WATER;
        if (run >= 0 && (!ok || h !== rh)) { g.rect(sx(run), sy(y, rh), (x - run) * S + 0.5, S * K + 0.5); run = -1; }
        if (ok && run < 0) { run = x; rh = h; }
      }
    }
    g.fill();
    if (!edge) return;
    g.strokeStyle = edge; g.lineWidth = Math.max(2, S * 0.06); g.lineCap = 'round'; g.beginPath();
    for (let y = z.y0; y <= z.y1; y++) {
      for (const x of [z.x0, z.x1]) {
        if (x < xa || x > xb) continue;
        const X = sx(x === z.x0 ? x : x + 1), Y = sy(y, heightAt(x, y));
        g.moveTo(X, Y); g.lineTo(X, Y + S * K);
      }
      if (y === z.y0 || y === z.y1) for (let x = xa; x <= xb; x++) {
        const Y = sy(y === z.y0 ? y : y + 1, heightAt(x, y));
        g.moveTo(sx(x), Y); g.lineTo(sx(x + 1), Y);
      }
    }
    g.stroke();
  }

  // view : { match, myIndex, alpha, now, selUnit, ghost: {type,x,y,ok}, drag, hideEnemies }
  function draw(view) {
    const { match, myIndex, now } = view;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#1f2a36'); bg.addColorStop(1, '#121820');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    if (!map) return;
    // Le terrain est repeint net (par morceaux) quand le zoom est stable depuis un instant.
    terrain.draw(g, { ox: sx(0), oy: sy(0) - TOPPAD * S, S, dpr, W, H, settled: now - lastZoomAt > 160 });
    if (!match) return;
    sunShadows(match, view);
    const me = match.players[myIndex];
    const myTeam = me ? me.team : 0;
    const items = [];

    if (match.phase === 'placement') {
      // Zones de placement
      for (let i = 0; i < match.players.length; i++) {
        const p = match.players[i], mine = i === myIndex;
        drawZone(p.zone, mine ? 'rgba(90,160,255,0.2)' : p.team === myTeam ? 'rgba(80,200,220,0.11)' : 'rgba(255,80,80,0.12)',
          mine ? 'rgba(200,230,255,0.75)' : p.team === myTeam ? 'rgba(120,230,240,0.45)' : 'rgba(255,120,120,0.45)');
      }
      for (const u of match.units) {
        const p = match.players[u.owner];
        if (view.hideEnemies && p.team !== myTeam) continue;
        if (view.drag && view.drag.id === u.id) continue;
        items.push({ type: u.type, x: u.x + 0.5, y: u.y + 0.5, h: heightAt(u.x, u.y), color: colorOf(match, u.owner, myTeam),
          face: p.team === 0 ? 1 : -1, sel: view.selUnit === u.id || (!!view.group && view.group.has(u.id)), mine: u.owner === myIndex,
          king: UNITS[u.type].king ? p.name : null });
      }
      // Défense du royaume : le château est déjà là pendant la préparation.
      if (match.def) items.push({ type: 'chateau', x: match.def.cx + 0.5, y: match.def.cy + 1.9, h: heightAt(match.def.cx, match.def.cy),
        color: ALLY[0], face: 1, castle: true });
      // murs posés (et celui qu'on s'apprête à poser) : pour les raccorder entre eux et au château
      const wallSet = new Set();
      if (match.def) {
        for (const u of match.units) if (UNITS[u.type].wall && !(view.drag && view.drag.id === u.id)) wallSet.add(u.y * MAP_W + u.x);
        for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) wallSet.add((match.def.cy + yy) * MAP_W + match.def.cx + xx);
        if (view.ghost && UNITS[view.ghost.type] && UNITS[view.ghost.type].wall && view.ghost.ok) wallSet.add(view.ghost.y * MAP_W + view.ghost.x);
      }
      const isWallP = (x, y) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && wallSet.has(y * MAP_W + x);
      if (view.ghost) {
        const gh = view.ghost;
        items.push({ type: gh.type, x: gh.x + 0.5, y: gh.y + 0.5, h: heightAt(gh.x, gh.y), color: gh.ok ? ALLY[0] : '#777777',
          face: me && me.team === 1 ? -1 : 1, alpha: 0.65, bad: !gh.ok });
      }
      items.sort((a, b) => a.y - b.y || a.x - b.x);
      // Ordres : flèches de manœuvre (sous les figurines), puis pastilles « tenir » (au-dessus).
      const shown = match.units.filter(u => u.o && !(view.hideEnemies && match.players[u.owner].team !== myTeam));
      for (const u of shown) if (u.o.k === 'path') drawPath(u.x, u.y, u.o.pts, u.owner === myIndex ? '#ffd24a' : 'rgba(120,220,255,0.9)', view.selUnit === u.id || (!!view.group && view.group.has(u.id)));
      if (view.tracing) {
        const tu = match.units.find(v => v.id === view.tracing.id);
        if (tu && view.tracing.pts.length) {
          drawPath(tu.x, tu.y, view.tracing.pts, '#ffffff', true);
          // Groupe : chaque troupe suivra le même tracé, décalé de sa place dans le groupe (aperçu léger).
          let shownN = 0;
          if (view.group) for (const id of view.group) {
            if (++shownN > 60) break;
            const v = id !== tu.id && match.units.find(w => w.id === id);
            if (v) drawPath(v.x, v.y, view.tracing.pts.map(q => [Math.max(0, Math.min(MAP_W - 1, q[0] + v.x - tu.x)), Math.max(0, Math.min(MAP_H - 1, q[1] + v.y - tu.y))]), 'rgba(255,255,255,0.45)', false);
          }
        }
      }
      const selU = view.selUnit && match.units.find(v => v.id === view.selUnit);
      if (selU) drawRange(selU.type, selU.x + 0.5, selU.y + 0.5, heightAt(selU.x, selU.y));
      else if (view.ghost && view.ghost.ok) drawRange(view.ghost.type, view.ghost.x + 0.5, view.ghost.y + 0.5, heightAt(view.ghost.x, view.ghost.y));
      for (const it of items) {
        if (!onScreen(it.x, it.y)) continue;
        const fx = sx(it.x), fy = sy(it.y, it.h) + S * K * 0.12;
        shadow(fx, fy, it.type);
        if (UNITS[it.type].wall) {
          if (it.sel) ring(fx, fy, '#ffe14d'); if (it.bad) ring(fx, fy, '#ff4d4d');
          drawWall3D(it.type, Math.floor(it.x), Math.floor(it.y), it.color, isWallP, it.alpha || 1);
          continue;
        }
        if (it.sel) ring(fx, fy, '#ffe14d');
        else if (it.mine) ring(fx, fy, 'rgba(255,255,255,0.55)', 0.3);
        if (it.bad) ring(fx, fy, '#ff4d4d');
        // Le roi : son médecin royal l'accompagne (il apparaît à côté de lui au début du combat).
        if (it.castle) { drawCastle3D(match.def, it.color, 1, now); const d = match.def, mx = DEFENSE.maxHp(d.lvl); if (d.hp < mx) hpBar(fx, fy, 'chateau', d.hp / mx); continue; }
        if (it.king !== undefined && it.king !== null) drawUnitSprite('medecin', it.color, fx - it.face * S * 0.5, fy - S * 0.08, it.face, 0.8 * (it.alpha || 1));
        drawUnitSprite(it.type, it.color, fx, fy, it.face, it.alpha || 1);
        if (it.king) crownLabel(fx, fy - S * 1.2, it.king);
      }
      for (const u of shown) if (u.o.k === 'hold') {
        const [fx, fy] = [sx(u.x + 0.5), sy(u.y + 0.5, heightAt(u.x, u.y)) + S * K * 0.12];
        badge(fx + S * 0.5, fy - S * 0.55, '⏸' + u.o.s);
      }
      return;
    }

    const b = match.battle;
    if (!b) return;
    const a = view.alpha;
    const live = [];
    for (const u of b.units) {
      if (!u.alive) continue;
      const x = u.px + (u.x - u.px) * a, y = u.py + (u.y - u.py) * a;
      const moving = u.x !== u.px || u.y !== u.py;
      if (moving && Math.abs(u.x - u.px) > 2) facing.set(u.id, u.x > u.px ? 1 : -1);
      if (!facing.has(u.id)) facing.set(u.id, u.team === 0 ? 1 : -1);
      if (!onScreen(x / TILE, y / TILE)) continue;      // hors de l'écran (cartes géantes) : rien à dessiner
      live.push({ u, x, y, moving });
    }
    const sk = p => p.y + (p.u.cas ? 1400 : 0);      // le château se dessine après ce qui longe ses côtés
    live.sort((p, q) => sk(p) - sk(q) || p.x - q.x);
    // Morts : la figurine tombe et s'efface
    for (const e of effects) {
      if (e.k !== 'death' || UNITS[e.type].wall || e.type === 'chateau') continue;
      const kk = (now - e.t0) / e.dur;
      if (kk < 0 || kk >= 1) continue;
      const [fx, fy] = ground(e.x, e.y);
      drawUnitSprite(e.type, colorOf(match, e.owner, myTeam), fx, fy, e.face, (1 - kk) * 0.9, e.face * Math.min(1, kk * 4) * Math.PI / 2 * 0.95);
    }
    const isWallB = (x, y) => {
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H || !b.block) return false;
      const o = b.block[y * MAP_W + x]; return !!o && o.alive;
    };
    for (const { u, x, y, moving } of live) {
      let [fx, fy] = ground(x, y);
      fy += S * K * 0.12;
      shadow(fx, fy, u.type);
      const face = UNITS[u.type].wall || u.type === 'chateau' ? 1 : facing.get(u.id);
      let dx = 0, dy = 0;
      if (moving && UNITS[u.type].speed) dy = -Math.abs(Math.sin(now / 90 + u.id)) * S * 0.05;
      const lt = lunge.get(u.id);
      if (lt && now - lt < 180) dx = face * Math.sin((now - lt) / 180 * Math.PI) * S * 0.14;
      if (u.owner === myIndex && !UNITS[u.type].wall && !UNITS[u.type].castle) ring(fx, fy, 'rgba(255,255,255,0.45)', 0.28);
      if (u.hero) heroAura(fx, fy, u.rage, now, u.id);
      if (u.type === 'goku') kiAura(fx, fy, now, u.id);
      if (UNITS[u.type].wall) {
        drawWall3D(u.type, (u.x / TILE) | 0, (u.y / TILE) | 0, colorOf(match, u.owner, myTeam), isWallB, 1, u.hp / u.maxHp);
        if (u.hp < u.maxHp) hpBar(fx, fy, u.type, u.hp / u.maxHp);
        continue;
      }
      if (u.type === 'chateau' && match.def) {
        drawCastle3D(match.def, colorOf(match, u.owner, myTeam), 1, now);
        if (u.hp < u.maxHp) hpBar(fx, fy - S * 0.9, u.type, u.hp / u.maxHp);
        continue;
      }
      drawUnitSprite(u.type, colorOf(match, u.owner, myTeam), fx + dx, fy + dy, face);
      if (u.hp < u.maxHp) hpBar(fx, fy, u.type, u.hp / u.maxHp);
      const top = fy - S * (u.type === 'chateau' ? 3.1 : u.type === 'tour' ? 1.9 : UNITS[u.type].cavalry ? 1.2 : 1.05);
      if (u.burn > 0) {          // en feu : petites flammes qui dansent
        for (let k = 0; k < 3; k++) {
          const fl = Math.sin(now / 70 + k * 2 + u.id) * 0.5 + 0.5;
          g.fillStyle = k === 1 ? 'rgba(255,214,74,0.9)' : 'rgba(255,110,30,0.85)';
          g.beginPath(); g.ellipse(fx + (k - 1) * S * 0.14, fy - S * (0.25 + 0.12 * fl), S * 0.06, S * (0.12 + 0.06 * fl), 0, 0, Math.PI * 2); g.fill();
        }
      }
      if (u.stun > 0) {          // étourdi : étoiles qui tournent au-dessus de la tête
        g.fillStyle = '#ffe14d';
        for (let k = 0; k < 3; k++) {
          const a = now / 200 + k * 2.1;
          g.beginPath(); g.arc(fx + Math.cos(a) * S * 0.2, top + Math.sin(a) * S * 0.06, Math.max(2, S * 0.045), 0, Math.PI * 2); g.fill();
        }
      }
      if (u.owner === myIndex && u.hold > 0) badge(fx, top - S * 0.08, '⏸' + Math.ceil(u.hold / 20));
      if (UNITS[u.type].king) { const pl = match.players[u.owner]; if (pl) crownLabel(fx, top - S * 0.12, pl.name); }
      if (u.type === 'catapulte') {
        const d = UNITS[u.type], frac = 1 - u.cd / d.cd;
        g.strokeStyle = frac >= 1 ? '#ffe14d' : 'rgba(255,255,255,0.75)'; g.lineWidth = Math.max(2, S * 0.05);
        g.beginPath(); g.arc(fx + S * 0.42, fy - S * 0.2, S * 0.12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); g.stroke();
      }
    }
    drawEffects(now);
  }

  // Flèche de manœuvre : de la troupe (case x, y) à travers les points tracés, avec une pointe au bout.
  function drawPath(x0, y0, pts, color, strong) {
    const P = [[x0, y0], ...pts].map(([x, y]) => [sx(x + 0.5), sy(y + 0.5, heightAt(x, y))]);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [w, c] of [[Math.max(5, S * 0.16), 'rgba(0,0,0,0.45)'], [Math.max(3, S * (strong ? 0.1 : 0.07)), color]]) {
      g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(P[0][0], P[0][1]);
      for (let i = 1; i < P.length; i++) g.lineTo(P[i][0], P[i][1]);
      g.stroke();
    }
    const [ax, ay] = P[P.length - 1], [bx, by] = P[P.length - 2];
    const ang = Math.atan2(ay - by, ax - bx), L = Math.max(10, S * 0.4);
    g.fillStyle = color; g.beginPath(); g.moveTo(ax + Math.cos(ang) * L * 0.4, ay + Math.sin(ang) * L * 0.4);
    g.lineTo(ax + Math.cos(ang + 2.5) * L, ay + Math.sin(ang + 2.5) * L); g.lineTo(ax + Math.cos(ang - 2.5) * L, ay + Math.sin(ang - 2.5) * L);
    g.closePath(); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1.5; g.stroke();
  }

  // Petite pastille de texte (ordre « tenir » et secondes restantes).
  // Pseudo du joueur au-dessus de son roi, avec une couronne (dessiné sur le canvas : aucun HTML).
  function crownLabel(x, y, name) {
    const text = '👑 ' + String(name || 'Roi').slice(0, 16);
    const fs = Math.max(9, Math.min(13, S * 0.26));
    g.font = `bold ${fs}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(text).width + fs * 0.7, hh = fs * 1.35;
    g.fillStyle = 'rgba(30,20,6,0.78)'; g.strokeStyle = '#f2cf5b'; g.lineWidth = 1.2;
    g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, y - hh / 2, w, hh, hh / 2) : g.rect(x - w / 2, y - hh / 2, w, hh); g.fill(); g.stroke();
    g.fillStyle = '#ffe9a8'; g.fillText(text, x, y + 1);
  }
  // Aura du héros du roi : halo doré qui pulse (rouge-orangé quand il se déchaîne).
  function heroAura(fx, fy, rage, now, id) {
    const p = 0.5 + 0.5 * Math.sin(now / (rage ? 110 : 260) + id);
    const r = S * (rage ? 0.95 : 0.8) * (0.9 + 0.12 * p), cy = fy - S * 0.45;
    const gr = g.createRadialGradient(fx, cy, S * 0.1, fx, cy, r);
    gr.addColorStop(0, rage ? 'rgba(255,120,40,0.7)' : 'rgba(255,225,90,0.68)');
    gr.addColorStop(0.6, rage ? 'rgba(255,70,20,0.38)' : 'rgba(255,210,60,0.36)');
    gr.addColorStop(1, 'rgba(255,200,60,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(fx, cy, r * 0.8, r, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rage ? `rgba(255,110,40,${0.5 + 0.4 * p})` : `rgba(255,224,90,${0.45 + 0.4 * p})`; g.lineWidth = Math.max(2, S * 0.05);
    g.beginPath(); g.ellipse(fx, fy, S * 0.45, S * 0.45 * K, 0, 0, Math.PI * 2); g.stroke();
  }

  // Aura d'énergie bleue et blanche, qui crépite.
  function kiAura(fx, fy, now, id) {
    const p = 0.5 + 0.5 * Math.sin(now / 90 + id), cy = fy - S * 0.5, r = S * (0.85 + 0.1 * p);
    const gr = g.createRadialGradient(fx, cy, S * 0.1, fx, cy, r);
    gr.addColorStop(0, 'rgba(200,240,255,0.65)'); gr.addColorStop(0.6, 'rgba(90,180,255,0.35)'); gr.addColorStop(1, 'rgba(90,180,255,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(fx, cy, r * 0.7, r * 1.1, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `rgba(170,225,255,${0.5 + 0.4 * p})`; g.lineWidth = Math.max(1.5, S * 0.03);
    for (let i = 0; i < 3; i++) {
      const a = now / 120 + i * 2.1 + id, x = fx + Math.cos(a) * S * 0.35, y = cy + Math.sin(a * 1.3) * S * 0.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + S * 0.08, y - S * 0.12); g.lineTo(x - S * 0.02, y - S * 0.16); g.lineTo(x + S * 0.06, y - S * 0.3); g.stroke();
    }
  }

  function badge(x, y, text) {
    const fs = Math.max(10, Math.min(15, S * 0.32));
    g.font = `bold ${fs}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(text).width + fs * 0.8, hh = fs * 1.4;
    g.fillStyle = 'rgba(20,14,8,0.85)'; g.strokeStyle = '#e8c068'; g.lineWidth = 1.5;
    g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, y - hh / 2, w, hh, hh / 2) : g.rect(x - w / 2, y - hh / 2, w, hh); g.fill(); g.stroke();
    g.fillStyle = '#fff2c0'; g.fillText(text, x, y + 1);
  }

  function drawRange(type, x, y, h) {
    const d = UNITS[type];
    const r = (d.heal ? d.range : d.range) / TILE;
    if (r <= 1.6) return;
    g.strokeStyle = d.heal ? 'rgba(140,255,150,0.75)' : 'rgba(255,255,255,0.65)'; g.lineWidth = 1.5; g.setLineDash([5, 5]);
    g.beginPath(); g.ellipse(sx(x), sy(y, h), r * S, r * S * K, 0, 0, Math.PI * 2); g.stroke();
    if (d.minRange) { g.beginPath(); g.ellipse(sx(x), sy(y, h), d.minRange / TILE * S, d.minRange / TILE * S * K, 0, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([]);
  }

  function drawEffects(now) {
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i], k = (now - e.t0) / e.dur;
      if (k >= 1) { effects.splice(i, 1); continue; }
      if (k < 0 || e.k === 'death') continue;
      const [ax, ay] = ground(e.ax, e.ay), [bx, by] = ground(e.bx, e.by);
      const chest = S * 0.45;
      if (e.k === 'beam') {          // rayon d'énergie : un trait bleu et blanc qui grossit puis s'éteint
        const w = S * 0.32 * Math.sin(Math.min(1, k * 1.4) * Math.PI) + S * 0.04;
        g.save(); g.lineCap = 'round';
        g.strokeStyle = 'rgba(80,170,255,0.35)'; g.lineWidth = w * 2.2; g.beginPath(); g.moveTo(ax, ay - chest); g.lineTo(bx, by - chest); g.stroke();
        g.strokeStyle = 'rgba(120,200,255,0.85)'; g.lineWidth = w; g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = w * 0.4; g.stroke();
        g.fillStyle = 'rgba(190,235,255,0.9)'; g.beginPath(); g.arc(ax, ay - chest, w * 0.9, 0, Math.PI * 2); g.fill();
        g.restore();
        continue;
      }
      if (e.k === 'nova') {          // onde de choc : un anneau d'énergie qui s'élargit au sol
        const r = S * e.r * (0.15 + 0.85 * k);
        g.save(); g.strokeStyle = `rgba(150,215,255,${0.9 * (1 - k)})`; g.lineWidth = Math.max(3, S * 0.25 * (1 - k));
        g.beginPath(); g.ellipse(ax, ay, r, r * K, 0, 0, Math.PI * 2); g.stroke();
        g.fillStyle = `rgba(200,240,255,${0.18 * (1 - k)})`; g.fill(); g.restore();
        continue;
      }
      if (e.k === 'fusion') {        // éclair de lumière et onde qui s'élargit
        const r = S * (0.4 + k * 3);
        g.fillStyle = `rgba(255,250,210,${0.85 * (1 - k)})`; g.beginPath(); g.ellipse(ax, ay - chest, r * 0.6, r, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = `rgba(255,220,90,${1 - k})`; g.lineWidth = Math.max(2, S * 0.08); g.beginPath(); g.ellipse(ax, ay, r, r * K, 0, 0, Math.PI * 2); g.stroke();
        continue;
      }
      if (e.k === 'shot' || e.k === 'blast') {
        const arc = e.p === 'stone' ? S * 2.2 : e.p === 'bolt' ? S * 0.15 : S * 0.9;
        const from = e.hi ? S * 1.55 : chest, to = e.miss ? 0 : chest;     // l'archer de la tour tire d'en haut
        const pos = q => [ax + (bx - ax) * q, ay - from + (from - to) * q + (by - ay) * q - Math.sin(q * Math.PI) * arc];
        const [x1, y1] = pos(k), [x0, y0] = pos(Math.max(0, k - 0.06));
        if (e.p === 'stone') {
          g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(ax + (bx - ax) * k, ay + (by - ay) * k, S * 0.12, S * 0.05, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#6b665d'; g.beginPath(); g.arc(x1, y1, S * 0.11, 0, Math.PI * 2); g.fill();
          if (k > 0.9) { g.fillStyle = 'rgba(160,130,90,0.5)'; g.beginPath(); g.ellipse(bx, by, S * 0.9 * (k - 0.6), S * 0.35 * (k - 0.6), 0, 0, Math.PI * 2); g.fill(); }
        } else {
          const n = e.k === 'blast' ? 3 : 1;
          for (let j = 0; j < n; j++) {
            const o = j * S * 0.18;
            g.strokeStyle = e.k === 'blast' ? '#ffcf4d' : e.p === 'bolt' ? '#2a2a2a' : '#f4ead2';
            g.lineWidth = Math.max(1.5, S * (e.p === 'bolt' ? 0.05 : 0.035));
            g.beginPath(); g.moveTo(x0 + o, y0); g.lineTo(x1 + o, y1); g.stroke();
          }
          if (e.k === 'blast' && k > 0.85) {
            g.fillStyle = `rgba(255,140,40,${(1 - k) * 4})`;
            g.beginPath(); g.ellipse(bx, by, UNITS.tour.splash / TILE * S, UNITS.tour.splash / TILE * S * K, 0, 0, Math.PI * 2); g.fill();
          }
        }
      } else if (e.k === 'hit') {
        g.globalAlpha = 1 - k;
        g.strokeStyle = e.charge ? '#ffe14d' : '#ffffff'; g.lineWidth = Math.max(2, S * (e.charge ? 0.08 : 0.04));
        const r = S * (e.charge ? 0.5 : 0.25) * (0.5 + k);
        g.beginPath(); g.arc(bx, by - chest, r, -0.9, 0.9); g.stroke();
        if (e.charge) { g.fillStyle = 'rgba(200,170,120,0.45)'; g.beginPath(); g.ellipse(bx, by, S * 0.7 * k, S * 0.25 * k, 0, 0, Math.PI * 2); g.fill(); }
        g.globalAlpha = 1;
      } else if (e.k === 'heal') {
        g.globalAlpha = 1 - k;
        g.fillStyle = '#4ee06a';
        const y = by - chest - k * S * 0.6, s = S * 0.08;
        g.fillRect(bx - s / 2, y - s * 1.5, s, s * 3); g.fillRect(bx - s * 1.5, y - s / 2, s * 3, s);
        g.globalAlpha = 1;
      }
    }
  }

  // Position écran du pied d'une troupe posée en (x, y) (sélection au rectangle).
  const tileToScreen = (x, y) => ({ x: sx(x + 0.5), y: sy(y + 0.5, heightAt(x, y)) });
  const setAnchorLeft = v => { if (anchorLeft !== !!v) { anchorLeft = !!v; if (!userZoomed) resetView(); } };
  return { setAnchorLeft, resize, setMap, screenToTile, tileToScreen, draw, addEvents, clearEffects, zoomAt, panBy, resetView,
    get scale() { return S; } };
}
