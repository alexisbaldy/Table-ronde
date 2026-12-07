// backdrop.js — Fonds peints des menus (écran titre, camp, arbre…), dessinés une fois sur canvas.
// Aucune image externe : ciel, montagnes, château, fumées et deux armées faites avec les figurines du jeu.

import { sprite, shade } from './sprites.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Figurine teintée (perspective atmosphérique : les rangs du fond se fondent dans la brume).
const tintCache = new Map();
function tinted(type, color, haze, amt, flip) {
  const key = [type, color, haze, amt.toFixed(2), flip].join('|');
  let c = tintCache.get(key);
  if (c) return c;
  const s = sprite(type, color);
  c = document.createElement('canvas'); c.width = s.width; c.height = s.height;
  const g = c.getContext('2d');
  if (flip) { g.translate(s.width, 0); g.scale(-1, 1); }
  g.drawImage(s, 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (amt > 0) { g.globalCompositeOperation = 'source-atop'; g.globalAlpha = amt; g.fillStyle = haze; g.fillRect(0, 0, c.width, c.height); }
  tintCache.set(key, c);
  return c;
}

const PALETTES = {
  // Écran titre : la bataille au soleil couchant.
  title: { sky: ['#1d1530', '#5b2a45', '#c4552c', '#f3a65a'], sun: '#ffd88a', far: '#5a3a52', mid: '#3a2632', ground: ['#4a3624', '#1c140e'], haze: '#d9824a', armies: true, castle: true, smoke: true },
  // Le camp : crépuscule bleu, tentes et feux.
  camp: { sky: ['#0c1226', '#1e2a4d', '#4b4466', '#a86a52'], sun: '#f4e6c0', moon: true, far: '#2a2e4a', mid: '#1f2236', ground: ['#2c2a26', '#121110'], haze: '#5a5a80', tents: true, castle: true, smoke: true },
  // L'arbre et les écrans calmes : nuit étoilée sur les montagnes.
  night: { sky: ['#05070f', '#0d1430', '#1c2550', '#33406a'], moon: true, stars: true, far: '#151b33', mid: '#0e1324', ground: ['#10131c', '#07080c'], haze: '#2a3560' },
  // Victoire / chapitres : aube dorée sur le champ de bataille.
  dawn: { sky: ['#20304f', '#5a6a8a', '#d9a066', '#f6d59a'], sun: '#fff2c8', far: '#6a6a80', mid: '#4a4650', ground: ['#5a4a30', '#231a10'], haze: '#e8c088', armies: 'won', castle: true, smoke: true },
};

export function paintBackdrop(cv, w, h, variant = 'title') {
  const P = PALETTES[variant] || PALETTES.title;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr));
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const R = rng(variant.length * 7919 + 13);
  const hz = h * 0.56;                     // ligne d'horizon

  // Ciel
  const sky = g.createLinearGradient(0, 0, 0, hz);
  P.sky.forEach((c, i) => sky.addColorStop(i / (P.sky.length - 1), c));
  g.fillStyle = sky; g.fillRect(0, 0, w, hz + 2);
  if (P.stars) {
    for (let i = 0; i < 160; i++) {
      g.globalAlpha = 0.3 + R() * 0.7; g.fillStyle = '#fff';
      const r = R() < 0.1 ? 1.6 : 0.8;
      g.beginPath(); g.arc(R() * w, R() * hz * 0.9, r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }
  // Soleil ou lune, avec halo
  const sx = w * (P.moon ? 0.78 : 0.62), sy = P.moon ? h * 0.16 : hz - h * 0.06, sr = Math.min(w, h) * (P.moon ? 0.045 : 0.09);
  const halo = g.createRadialGradient(sx, sy, sr * 0.5, sx, sy, sr * 6);
  halo.addColorStop(0, P.moon ? 'rgba(220,230,255,.35)' : 'rgba(255,220,150,.55)'); halo.addColorStop(1, 'rgba(255,200,150,0)');
  g.fillStyle = halo; g.fillRect(0, 0, w, hz);
  g.fillStyle = P.moon ? '#eef0ff' : P.sun; g.beginPath(); g.arc(sx, sy, sr, 0, Math.PI * 2); g.fill();
  // Nuages étirés
  for (let i = 0; i < 7; i++) {
    const cx = R() * w, cy = hz * (0.15 + R() * 0.55), cw = w * (0.15 + R() * 0.25), ch = h * (0.012 + R() * 0.02);
    g.globalAlpha = 0.25 + R() * 0.25; g.fillStyle = shade(P.sky[1], -0.2);
    g.beginPath(); g.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;

  // Montagnes lointaines puis collines
  const ridge = (base, amp, color, rough, seedOff) => {
    const r2 = rng(seedOff);
    g.fillStyle = color; g.beginPath(); g.moveTo(0, h);
    let y = base - r2() * amp;
    for (let x = 0; x <= w + 20; x += 20) {
      y += (r2() - 0.5) * rough; y = Math.max(base - amp, Math.min(base, y));
      g.lineTo(x, y);
    }
    g.lineTo(w, h); g.closePath(); g.fill();
  };
  ridge(hz - h * 0.02, h * 0.16, P.far, h * 0.05, 11);
  // Château sur sa colline
  if (P.castle) castle(g, w * 0.16, hz - h * 0.05, Math.min(w, h) * 0.11, P.mid);
  ridge(hz + h * 0.03, h * 0.06, P.mid, h * 0.02, 23);

  // Sol
  const gr = g.createLinearGradient(0, hz, 0, h);
  gr.addColorStop(0, P.ground[0]); gr.addColorStop(1, P.ground[1]);
  g.fillStyle = gr; g.fillRect(0, hz + h * 0.02, w, h);
  // Herbes et cailloux
  for (let i = 0; i < 220; i++) {
    const y = hz + h * 0.04 + R() ** 0.7 * h * 0.44, k = (y - hz) / (h - hz);
    g.globalAlpha = 0.15 + k * 0.3; g.fillStyle = R() < 0.5 ? shade(P.ground[0], 0.15) : shade(P.ground[0], -0.3);
    g.fillRect(R() * w, y, 2 + k * 6, 1 + k * 2);
  }
  g.globalAlpha = 1;

  // Fumées
  if (P.smoke) for (let i = 0; i < 6; i++) smoke(g, w * (0.25 + R() * 0.55), hz + h * (0.02 + R() * 0.08), h * (0.08 + R() * 0.1), R);
  if (P.tents) camp(g, w, h, hz, P, R);
  if (P.armies) armies(g, w, h, hz, P, R);

  // Flèches dans le ciel
  if (P.armies === true) {
    g.strokeStyle = 'rgba(20,14,10,.75)'; g.lineWidth = 1.4;
    for (let i = 0; i < 26; i++) {
      const x = w * (0.2 + R() * 0.3), y = hz * (0.35 + R() * 0.4), L = Math.min(w, h) * 0.025;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + L, y + L * 0.25); g.stroke();
    }
  }

  // Vignette (plus sombre en bas et sur les côtés : les fenêtres restent lisibles)
  const vg = g.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h * 0.5, Math.max(w, h) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.6)');
  g.fillStyle = vg; g.fillRect(0, 0, w, h);
}

function castle(g, x, base, s, color) {
  g.fillStyle = color;
  const tower = (tx, tw, th) => {
    g.fillRect(tx - tw / 2, base - th, tw, th);
    for (let k = 0; k < 3; k++) g.fillRect(tx - tw / 2 + k * tw / 2.5, base - th - s * 0.06, tw / 5, s * 0.06);
  };
  g.fillRect(x - s * 0.9, base - s * 0.45, s * 1.8, s * 0.45);
  for (let k = 0; k < 9; k++) g.fillRect(x - s * 0.9 + k * s * 0.2, base - s * 0.5, s * 0.1, s * 0.05);
  tower(x - s * 0.9, s * 0.28, s * 0.75); tower(x + s * 0.9, s * 0.28, s * 0.75); tower(x, s * 0.36, s * 1.05);
  // Fanion
  g.fillRect(x - 1, base - s * 1.4, 2, s * 0.3);
  g.fillStyle = '#b33a2a'; g.beginPath(); g.moveTo(x + 1, base - s * 1.4); g.lineTo(x + s * 0.22, base - s * 1.34); g.lineTo(x + 1, base - s * 1.28); g.fill();
  // Fenêtres éclairées
  g.fillStyle = 'rgba(255,190,90,.8)';
  g.fillRect(x - s * 0.05, base - s * 0.8, s * 0.06, s * 0.1); g.fillRect(x - s * 0.93, base - s * 0.55, s * 0.05, s * 0.08);
}

function smoke(g, x, y, s, R) {
  for (let k = 0; k < 5; k++) {
    const cx = x + (R() - 0.3) * s * 0.6 + k * s * 0.18, cy = y - k * s * 0.45, r = s * (0.25 + k * 0.12);
    const gd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    gd.addColorStop(0, 'rgba(70,60,60,.28)'); gd.addColorStop(1, 'rgba(70,60,60,0)');
    g.fillStyle = gd; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  }
}

function banner(g, x, y, hgt, color, flip) {
  g.strokeStyle = '#2a1e14'; g.lineWidth = Math.max(1.5, hgt * 0.03);
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - hgt); g.stroke();
  const d = flip ? -1 : 1, bw = hgt * 0.42, bh = hgt * 0.3;
  g.fillStyle = color; g.beginPath(); g.moveTo(x, y - hgt); g.lineTo(x + d * bw, y - hgt + bh * 0.15);
  g.lineTo(x + d * bw * 0.8, y - hgt + bh * 0.55); g.lineTo(x + d * bw, y - hgt + bh); g.lineTo(x, y - hgt + bh); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,215,120,.8)'; g.beginPath(); g.arc(x + d * bw * 0.4, y - hgt + bh * 0.5, bh * 0.18, 0, Math.PI * 2); g.fill();
}

// Deux armées qui se chargent : bleus à gauche, rouges à droite, en rangs du fond vers l'avant.
function armies(g, w, h, hz, P, R) {
  const won = P.armies === 'won';
  const blue = ['fantassin', 'bouclier', 'piquier', 'chevalier', 'cavalier', 'archer', 'arbaletrier', 'fantassin'];
  const red = ['fantassin', 'piquier', 'cavalier', 'bouclier', 'chevalier', 'fantassin', 'arbaletrier'];
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    const k = r / (rows - 1);                         // 0 = fond, 1 = devant
    const y = hz + h * (0.06 + k * k * 0.36);
    const size = h * (0.05 + k * 0.17);
    const haze = 0.65 * (1 - k);
    const gap = w * (0.02 + (1 - k) * 0.02);
    const spacing = size * 0.55;
    // Bleus : de la gauche vers le centre
    const bEnd = w * 0.5 - gap, n1 = Math.ceil((bEnd + size) / spacing);
    for (let i = 0; i < n1; i++) {
      const x = bEnd - i * spacing + (R() - 0.5) * spacing * 0.4, t = blue[(i + r) % blue.length];
      put(g, t, '#2f6fdf', P.haze, haze, false, x, y + (R() - 0.5) * size * 0.08, size);
      if (i % 5 === 2 && k < 0.8) banner(g, x - spacing * 0.3, y - size * 0.15, size * 1.3, '#2f5fbf', false);
    }
    if (won && r < 2) continue;                      // l'aube : l'ennemi a fui, il ne reste que quelques rangs au loin
    const rStart = w * 0.5 + gap, n2 = Math.ceil((w - rStart + size) / spacing);
    for (let i = 0; i < n2; i++) {
      if (won && R() < 0.75) continue;
      const x = rStart + i * spacing + (R() - 0.5) * spacing * 0.4, t = red[(i + r * 2) % red.length];
      put(g, t, '#d23c3c', P.haze, haze, true, x, y + (R() - 0.5) * size * 0.08, size);
      if (i % 5 === 3 && k < 0.8) banner(g, x + spacing * 0.3, y - size * 0.15, size * 1.3, '#a82a2a', true);
    }
    // Poussière au point de choc
    if (!won) {
      const dx = w * 0.5, gd = g.createRadialGradient(dx, y - size * 0.2, 0, dx, y - size * 0.2, size * 1.2);
      gd.addColorStop(0, 'rgba(200,160,110,.35)'); gd.addColorStop(1, 'rgba(200,160,110,0)');
      g.fillStyle = gd; g.beginPath(); g.arc(dx, y - size * 0.2, size * 1.2, 0, Math.PI * 2); g.fill();
    }
  }
}

function put(g, type, color, haze, amt, flip, x, y, size) {
  const s = tinted(type, color, haze, amt, flip), k = size / 128;
  g.drawImage(s, x - s.width * k / 2, y - s.height * k * 0.88, s.width * k, s.height * k);
}

// Le camp : tentes rayées, feu de camp, sentinelles.
function camp(g, w, h, hz, P, R) {
  const tents = [[0.08, 0.7, 1.0], [0.3, 0.62, 0.7], [0.62, 0.64, 0.8], [0.86, 0.72, 1.1], [0.47, 0.58, 0.5]];
  for (const [fx, fy, sc] of tents.sort((a, b) => a[1] - b[1])) {
    const x = w * fx, y = h * fy, s = Math.min(w, h) * 0.16 * sc;
    g.fillStyle = '#d8cbb0'; g.beginPath(); g.moveTo(x - s, y); g.lineTo(x, y - s * 0.9); g.lineTo(x + s, y); g.closePath(); g.fill();
    g.save(); g.clip();
    g.fillStyle = '#2f5fbf';
    for (let k = -3; k <= 3; k += 2) { g.beginPath(); g.moveTo(x + k * s / 4, y); g.lineTo(x, y - s * 0.9); g.lineTo(x + (k + 1) * s / 4, y); g.fill(); }
    g.fillStyle = 'rgba(0,0,30,.45)'; g.fillRect(x, y - s, s, s);
    g.restore();
    g.fillStyle = '#1a1410'; g.beginPath(); g.moveTo(x - s * 0.15, y); g.lineTo(x, y - s * 0.45); g.lineTo(x + s * 0.15, y); g.fill();
    banner(g, x, y - s * 0.88, s * 0.5, '#2f5fbf', false);
  }
  // Feu de camp
  const fx = w * 0.5, fy = h * 0.82, fs = Math.min(w, h) * 0.05;
  const glow = g.createRadialGradient(fx, fy, 0, fx, fy, fs * 8);
  glow.addColorStop(0, 'rgba(255,160,60,.55)'); glow.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = glow; g.fillRect(fx - fs * 8, fy - fs * 8, fs * 16, fs * 16);
  for (const [c, s] of [['#c0391b', 1], ['#f08a24', 0.7], ['#ffd65a', 0.4]]) {
    g.fillStyle = c; g.beginPath(); g.moveTo(fx - fs * s, fy); g.quadraticCurveTo(fx - fs * s * 0.6, fy - fs * 1.4 * s, fx, fy - fs * 2.2 * s);
    g.quadraticCurveTo(fx + fs * s * 0.6, fy - fs * 1.4 * s, fx + fs * s, fy); g.fill();
  }
  // Soldats autour du feu
  const around = [['fantassin', -2.6, false], ['archer', -1.6, false], ['chevalier', 1.7, true], ['bouclier', 2.7, true]];
  for (const [t, dx, flip] of around) put(g, t, '#2f6fdf', '#ff9a40', 0.12, flip, fx + dx * fs * 1.6, fy + fs * 0.4, fs * 3.4);
  // Feux ennemis sur les collines
  for (let i = 0; i < 9; i++) {
    const x = w * (0.55 + R() * 0.4), y = hz + h * (0.0 + R() * 0.03);
    g.fillStyle = 'rgba(255,150,60,.9)'; g.beginPath(); g.arc(x, y, 1.5 + R() * 1.5, 0, Math.PI * 2); g.fill();
  }
}
