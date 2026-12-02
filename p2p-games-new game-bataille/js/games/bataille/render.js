// render.js — Dessin en relief (vue « 2,5D » de trois quarts) sur un canvas. Lit l'état, ne le modifie jamais.
// La carte est vue de biais : chaque rangée est un peu écrasée (K) et les hauteurs remontent les cases (HZ).

import { UNITS, TILE, T_ROCK, T_WATER } from './rules.js';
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
    S = defaultS(); cx = MAP_W / 2;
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
      const a = byId.get(e.from), b = byId.get(e.to);
      if (!a || !b) continue;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) / TILE;
      if (e.k === 'hit') { lunge.set(a.id, now); facing.set(a.id, b.x >= a.x ? 1 : -1); }
      const dur = e.k === 'heal' ? 700 : e.k === 'hit' ? 260 : e.p === 'stone' ? 500 + dist * 60 : e.p === 'bolt' ? 120 + dist * 25 : 180 + dist * 45;
      effects.push({ k: e.k, p: e.p, ax: a.x, ay: a.y, bx: b.x, by: b.y, charge: e.charge, t0: now, dur });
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

  function drawUnitSprite(type, color, fx, fy, face, alpha = 1, rot = 0) {
    const img = sprite(type, color);
    const scale = S * 1.15 / SPR;
    const w = img.width * scale, h = img.height * scale, feet = spriteFeet(type) * scale;
    g.save();
    g.globalAlpha = alpha;
    g.translate(fx, fy);
    if (rot) g.rotate(rot);
    if (face < 0) g.scale(-1, 1);
    g.drawImage(img, -w / 2, -feet, w, h);
    g.restore();
  }

  function shadow(fx, fy, type) {
    const r = S * (UNITS[type].cavalry || type === 'catapulte' ? 0.42 : type === 'tour' ? 0.4 : 0.24);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.beginPath(); g.ellipse(fx, fy, r, r * 0.35, 0, 0, Math.PI * 2); g.fill();
  }

  function hpBar(fx, fy, type, frac) {
    const hgt = type === 'tour' ? 1.35 : UNITS[type].cavalry ? 1.05 : 0.9;
    const w = S * 0.6, h = Math.max(3, S * 0.07), x = fx - w / 2, y = fy - S * hgt - h;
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
          face: p.team === 0 ? 1 : -1, sel: view.selUnit === u.id, mine: u.owner === myIndex });
      }
      if (view.ghost) {
        const gh = view.ghost;
        items.push({ type: gh.type, x: gh.x + 0.5, y: gh.y + 0.5, h: heightAt(gh.x, gh.y), color: gh.ok ? ALLY[0] : '#777777',
          face: me && me.team === 1 ? -1 : 1, alpha: 0.65, bad: !gh.ok });
      }
      items.sort((a, b) => a.y - b.y || a.x - b.x);
      // Ordres : flèches de manœuvre (sous les figurines), puis pastilles « tenir » (au-dessus).
      const shown = match.units.filter(u => u.o && !(view.hideEnemies && match.players[u.owner].team !== myTeam));
      for (const u of shown) if (u.o.k === 'path') drawPath(u.x, u.y, u.o.pts, u.owner === myIndex ? '#ffd24a' : 'rgba(120,220,255,0.9)', view.selUnit === u.id);
      if (view.tracing) {
        const tu = match.units.find(v => v.id === view.tracing.id);
        if (tu && view.tracing.pts.length) drawPath(tu.x, tu.y, view.tracing.pts, '#ffffff', true);
      }
      const selU = view.selUnit && match.units.find(v => v.id === view.selUnit);
      if (selU) drawRange(selU.type, selU.x + 0.5, selU.y + 0.5, heightAt(selU.x, selU.y));
      else if (view.ghost && view.ghost.ok) drawRange(view.ghost.type, view.ghost.x + 0.5, view.ghost.y + 0.5, heightAt(view.ghost.x, view.ghost.y));
      for (const it of items) {
        if (!onScreen(it.x, it.y)) continue;
        const fx = sx(it.x), fy = sy(it.y, it.h) + S * K * 0.12;
        shadow(fx, fy, it.type);
        if (it.sel) ring(fx, fy, '#ffe14d');
        else if (it.mine) ring(fx, fy, 'rgba(255,255,255,0.55)', 0.3);
        if (it.bad) ring(fx, fy, '#ff4d4d');
        drawUnitSprite(it.type, it.color, fx, fy, it.face, it.alpha || 1);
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
    live.sort((p, q) => p.y - q.y || p.x - q.x);
    // Morts : la figurine tombe et s'efface
    for (const e of effects) {
      if (e.k !== 'death') continue;
      const kk = (now - e.t0) / e.dur;
      if (kk < 0 || kk >= 1) continue;
      const [fx, fy] = ground(e.x, e.y);
      drawUnitSprite(e.type, colorOf(match, e.owner, myTeam), fx, fy, e.face, (1 - kk) * 0.9, e.face * Math.min(1, kk * 4) * Math.PI / 2 * 0.95);
    }
    for (const { u, x, y, moving } of live) {
      let [fx, fy] = ground(x, y);
      fy += S * K * 0.12;
      shadow(fx, fy, u.type);
      const face = facing.get(u.id);
      let dx = 0, dy = 0;
      if (moving && UNITS[u.type].speed) dy = -Math.abs(Math.sin(now / 90 + u.id)) * S * 0.05;
      const lt = lunge.get(u.id);
      if (lt && now - lt < 180) dx = face * Math.sin((now - lt) / 180 * Math.PI) * S * 0.14;
      if (u.owner === myIndex) ring(fx, fy, 'rgba(255,255,255,0.45)', 0.28);
      drawUnitSprite(u.type, colorOf(match, u.owner, myTeam), fx + dx, fy + dy, face);
      if (u.hp < u.maxHp) hpBar(fx, fy, u.type, u.hp / u.maxHp);
      const top = fy - S * (u.type === 'tour' ? 1.5 : UNITS[u.type].cavalry ? 1.2 : 1.05);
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
      if (u.type === 'tour' || u.type === 'catapulte') {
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
      if (e.k === 'shot' || e.k === 'blast') {
        const arc = e.p === 'stone' ? S * 2.2 : e.p === 'bolt' ? S * 0.15 : S * 0.9;
        const pos = q => [ax + (bx - ax) * q, ay - chest + (by - ay) * q - Math.sin(q * Math.PI) * arc];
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

  return { resize, setMap, screenToTile, draw, addEvents, clearEffects, zoomAt, panBy, resetView,
    get scale() { return S; } };
}
