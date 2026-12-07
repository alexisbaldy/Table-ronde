// sprites.js — Dessin des troupes (figurines vectorielles), une fois par type et par couleur, puis réutilisées.
// Chaque figurine est dessinée tournée vers la droite, dans une boîte de 128 × 128 (160 de haut pour la tour),
// les pieds au point (64, 112).

export const SPR = 128;
export const FEET = 112;
const C = {
  skin: '#f0c39a', skinD: '#d49c74', steel: '#cfd6df', steelD: '#8c96a3', steelK: '#5d6672', wood: '#93602f', woodD: '#5f3b19',
  leather: '#6f4426', dark: '#2a2e35', cloth: '#3b3f47', horse: '#8a5634', horseD: '#5f3a22', grey: '#d9d4c8', greyD: '#a7a091',
  robe: '#ece3cf', robeD: '#c9bd9f', stone: '#a9a49a', stoneD: '#7d786f', stoneK: '#5f5a52', gold: '#e8c04a',
};

export function shade(hex, f) {
  const [r, g, b] = rgbOf(hex);
  const m = v => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function fillPath(g, color, pts) { g.fillStyle = color; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); }
function circle(g, color, x, y, r) { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
function line(g, color, w, x1, y1, x2, y2) { g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
function outline(g) { g.strokeStyle = 'rgba(20,16,12,0.55)'; g.lineWidth = 2; g.stroke(); }

// ---------- Silhouette humaine ----------

function legs(g, trousers = C.cloth) {
  rr(g, 53, 86, 9, 24, 3); g.fillStyle = trousers; g.fill(); outline(g);
  rr(g, 66, 86, 9, 24, 3); g.fillStyle = shade(trousers, 0.12); g.fill(); outline(g);
  rr(g, 51, 106, 12, 6, 2); g.fillStyle = C.leather; g.fill();
  rr(g, 65, 106, 13, 6, 2); g.fillStyle = C.leather; g.fill();
}
function torso(g, col, colD, trim) {
  rr(g, 47, 56, 34, 36, 9); g.fillStyle = col; g.fill(); outline(g);
  g.fillStyle = colD; rr(g, 47, 78, 34, 14, 6); g.fill();
  if (trim) { g.fillStyle = trim; g.fillRect(62, 58, 4, 32); }
  g.fillStyle = C.leather; g.fillRect(48, 78, 32, 5);
  circle(g, C.gold, 64, 80.5, 2.5);
}
function head(g) {
  circle(g, C.skin, 64, 45, 11); g.beginPath(); g.arc(64, 45, 11, 0, Math.PI * 2); outline(g);
  circle(g, C.dark, 69, 44, 1.6);
}
function helmetNasal(g) {
  g.fillStyle = C.steel; g.beginPath(); g.arc(64, 43, 12, Math.PI, 0); g.lineTo(76, 45); g.lineTo(52, 45); g.closePath(); g.fill(); outline(g);
  g.fillStyle = C.steelD; g.fillRect(70, 43, 3, 9);
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.arc(60, 37, 4, 0, Math.PI * 2); g.fill();
}
function kettleHat(g) {
  g.fillStyle = C.steel; g.beginPath(); g.ellipse(64, 40, 19, 5, 0, 0, Math.PI * 2); g.fill(); outline(g);
  g.beginPath(); g.arc(64, 39, 11, Math.PI, 0); g.closePath(); g.fill(); outline(g);
}
function hood(g, col) {
  g.fillStyle = col; g.beginPath(); g.arc(63, 44, 14, Math.PI * 0.75, Math.PI * 2.15); g.lineTo(54, 62); g.closePath(); g.fill(); outline(g);
  circle(g, C.skin, 67, 46, 8); circle(g, C.dark, 71, 45, 1.5);
}
function arm(g, col, x1, y1, x2, y2) {
  line(g, 'rgba(20,16,12,0.55)', 11, x1, y1, x2, y2); line(g, col, 8, x1, y1, x2, y2); circle(g, C.skin, x2, y2, 4.5);
}

// ---------- Troupes ----------

const DRAW = {
  goku(g, col, colD) {
    // Moine guerrier : tunique sans manches aux couleurs du camp, large ceinture, bandes aux poignets, cheveux noirs dressés.
    legs(g, colD);
    rr(g, 46, 56, 36, 34, 9); g.fillStyle = col; g.fill(); outline(g);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(58, 57); g.lineTo(64, 72); g.lineTo(70, 57); g.closePath(); g.fill();
    g.fillStyle = C.dark; g.fillRect(46, 78, 36, 6); fillPath(g, C.dark, [76, 82, 86, 96, 80, 97, 72, 84]);
    line(g, C.skin, 8, 50, 62, 40, 76); line(g, C.skin, 8, 78, 62, 92, 70);
    circle(g, colD, 40, 78, 5); circle(g, colD, 93, 71, 5);
    head(g);
    g.fillStyle = '#16120e';
    g.beginPath(); g.moveTo(50, 46); g.lineTo(44, 30); g.lineTo(54, 36); g.lineTo(52, 20); g.lineTo(61, 31); g.lineTo(64, 15);
    g.lineTo(69, 30); g.lineTo(79, 21); g.lineTo(75, 35); g.lineTo(85, 33); g.lineTo(77, 44); g.lineTo(72, 38); g.lineTo(58, 37); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.moveTo(56, 34); g.lineTo(62, 22); g.lineTo(63, 33); g.closePath(); g.fill();
  },
  fantassin(g, col, colD) {
    circle(g, colD, 46, 72, 12); g.beginPath(); g.arc(46, 72, 12, 0, Math.PI * 2); outline(g); circle(g, C.steelD, 46, 72, 4);
    legs(g); torso(g, col, colD); head(g); helmetNasal(g);
    line(g, C.steelK, 6, 84, 70, 102, 36); line(g, C.steel, 4, 84, 70, 102, 36); line(g, C.woodD, 5, 78, 74, 88, 68);
    arm(g, col, 74, 62, 82, 72);
  },
  piquier(g, col, colD) {
    legs(g); torso(g, col, colD, colD); head(g); kettleHat(g);
    line(g, C.woodD, 5, 78, 108, 96, 6); line(g, C.wood, 3, 78, 108, 96, 6);
    fillPath(g, C.steel, [96, 6, 92, 18, 100, 17]);
    arm(g, col, 72, 62, 85, 66);
  },
  bouclier(g, col, colD) {
    legs(g); torso(g, colD, shade(colD, -0.2)); head(g); helmetNasal(g);
    line(g, C.woodD, 4, 70, 100, 84, 22); fillPath(g, C.steel, [84, 22, 81, 32, 88, 31]);
    rr(g, 64, 50, 34, 58, 12); g.fillStyle = col; g.fill(); g.strokeStyle = C.steelD; g.lineWidth = 4; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(78, 58, 6, 42); g.fillRect(68, 72, 26, 6);
    g.fillStyle = 'rgba(255,255,255,0.25)'; rr(g, 67, 53, 8, 50, 4); g.fill();
  },
  archer(g, col, colD) {
    rr(g, 38, 52, 10, 30, 3); g.fillStyle = C.leather; g.fill(); outline(g);
    for (let i = 0; i < 3; i++) fillPath(g, '#f4f0e6', [39 + i * 3, 52, 41 + i * 3, 44, 43 + i * 3, 52]);
    legs(g, C.leather); torso(g, col, colD); hood(g, colD);
    g.strokeStyle = C.woodD; g.lineWidth = 5; g.beginPath(); g.arc(70, 64, 32, -1.05, 1.05); g.stroke();
    g.strokeStyle = C.wood; g.lineWidth = 3; g.beginPath(); g.arc(70, 64, 32, -1.05, 1.05); g.stroke();
    line(g, '#efe9dc', 1.5, 86, 36, 86, 92);
    arm(g, col, 72, 62, 96, 64);
  },
  arbaletrier(g, col, colD) {
    legs(g); torso(g, col, colD);
    g.strokeStyle = colD; g.lineWidth = 2; for (let y = 62; y < 78; y += 6) { g.beginPath(); g.moveTo(48, y); g.lineTo(80, y); g.stroke(); }
    head(g);
    g.fillStyle = C.steel; g.beginPath(); g.arc(64, 42, 12, Math.PI, 0); g.closePath(); g.fill(); outline(g);
    rr(g, 62, 64, 44, 7, 2); g.fillStyle = C.wood; g.fill(); outline(g);
    g.strokeStyle = C.steelK; g.lineWidth = 4; g.beginPath(); g.arc(112, 67, 16, 2.3, 3.98); g.stroke();
    line(g, '#efe9dc', 1.5, 101, 55, 101, 79);
    arm(g, col, 72, 62, 80, 68);
  },
  cavalier(g, col, colD) {
    horse(g, C.horse, C.horseD);
    rr(g, 44, 58, 30, 14, 5); g.fillStyle = col; g.fill(); outline(g);
    rider(g, col, colD, false);
    line(g, C.steelK, 5, 70, 46, 98, 26); line(g, C.steel, 3, 70, 46, 98, 26);
  },
  chevalier(g, col, colD) {
    horse(g, C.grey, C.greyD);
    g.fillStyle = col; g.beginPath(); g.moveTo(30, 60); g.lineTo(84, 58); g.lineTo(90, 76);
    for (let x = 88; x >= 28; x -= 10) g.quadraticCurveTo(x - 5, 92, x - 10, 84);
    g.closePath(); g.fill(); outline(g);
    g.fillStyle = C.gold; for (let x = 40; x < 84; x += 14) circle(g, C.gold, x, 70, 3);
    rider(g, C.steel, C.steelD, true, col);
    line(g, C.woodD, 6, 52, 60, 126, 30); line(g, C.wood, 4, 52, 60, 126, 30);
    fillPath(g, col, [96, 42, 108, 37, 104, 46]);
  },
  soigneur(g, col, colD) {
    g.fillStyle = C.robe; g.beginPath(); g.moveTo(50, 58); g.lineTo(78, 58); g.lineTo(84, 110); g.lineTo(44, 110); g.closePath(); g.fill(); outline(g);
    g.fillStyle = C.robeD; g.fillRect(46, 100, 36, 10);
    g.fillStyle = col; g.fillRect(58, 58, 8, 50);
    hood(g, C.robeD);
    line(g, C.woodD, 5, 86, 110, 90, 30); line(g, C.wood, 3, 86, 110, 90, 30);
    const glow = g.createRadialGradient(90, 26, 1, 90, 26, 14); glow.addColorStop(0, 'rgba(180,255,170,0.95)'); glow.addColorStop(1, 'rgba(120,230,120,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(90, 26, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2fae4a'; g.fillRect(88, 18, 4, 16); g.fillRect(82, 24, 16, 4);
    arm(g, C.robe, 72, 64, 87, 70);
  },
  roi(g, col, colD) {
    // Cape (couleur du camp, foncée) derrière, longue robe bordée d'hermine, couronne d'or et épée.
    g.fillStyle = colD; g.beginPath(); g.moveTo(48, 56); g.lineTo(80, 56); g.lineTo(90, 110); g.lineTo(36, 110); g.closePath(); g.fill(); outline(g);
    legs(g, C.cloth);
    g.fillStyle = col; g.beginPath(); g.moveTo(49, 58); g.lineTo(79, 58); g.lineTo(84, 104); g.lineTo(44, 104); g.closePath(); g.fill(); outline(g);
    g.fillStyle = '#f6f2ea'; g.fillRect(44, 98, 40, 7); g.fillRect(60, 58, 8, 44);
    g.fillStyle = C.dark; for (const [x, y] of [[49, 101], [57, 101], [65, 101], [73, 101], [81, 101], [64, 66], [64, 78], [64, 90]]) g.fillRect(x - 1, y - 1, 2, 3);
    g.fillStyle = '#f6f2ea'; rr(g, 46, 54, 36, 9, 4); g.fill(); outline(g);
    g.fillStyle = C.gold; g.fillRect(48, 80, 32, 4);
    head(g);
    g.fillStyle = '#8a5a2b'; g.beginPath(); g.arc(64, 52, 9, 0.1, Math.PI - 0.1); g.fill();   // barbe
    g.fillStyle = C.gold; g.beginPath(); g.moveTo(52, 38); g.lineTo(52, 26); g.lineTo(57, 32); g.lineTo(60, 22); g.lineTo(64, 30); g.lineTo(68, 22); g.lineTo(71, 32); g.lineTo(76, 26); g.lineTo(76, 38); g.closePath(); g.fill(); outline(g);
    circle(g, '#d23b3b', 64, 34, 2.2); circle(g, '#3b7bd2', 56, 35, 1.6); circle(g, '#3b7bd2', 72, 35, 1.6);
    line(g, C.steelK, 6, 84, 74, 104, 34); line(g, C.steel, 4, 84, 74, 104, 34); line(g, C.gold, 5, 79, 77, 89, 71);
    arm(g, col, 74, 62, 84, 72);
  },
  medecin(g, col, colD) {
    // Médecin royal : robe blanche à bandes d'or, coiffe à la couleur du camp, bâton à croix dorée.
    g.fillStyle = C.robe; g.beginPath(); g.moveTo(50, 58); g.lineTo(78, 58); g.lineTo(84, 110); g.lineTo(44, 110); g.closePath(); g.fill(); outline(g);
    g.fillStyle = C.gold; g.fillRect(46, 100, 36, 6); g.fillRect(60, 58, 8, 44);
    hood(g, col);
    line(g, C.woodD, 5, 86, 110, 90, 30); line(g, C.gold, 3, 86, 110, 90, 30);
    const glow = g.createRadialGradient(90, 26, 1, 90, 26, 14); glow.addColorStop(0, 'rgba(255,240,170,0.95)'); glow.addColorStop(1, 'rgba(255,220,120,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(90, 26, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c8961e'; g.fillRect(88, 18, 4, 16); g.fillRect(82, 24, 16, 4);
    arm(g, C.robe, 72, 64, 87, 70);
  },
  // Murs (défense du royaume) : ils remplissent toute la case pour se raccorder à leurs voisins.
  barricade(g, col, colD) {
    for (const [x0, x1] of [[6, 46], [46, 6], [44, 84], [84, 44], [82, 122], [122, 82]]) {
      line(g, 'rgba(20,16,12,0.55)', 9, x0, 110, x1, 64); line(g, C.wood, 6, x0, 110, x1, 64);
      fillPath(g, '#e8dcc0', [x1 - 3, 66, x1, 58, x1 + 3, 66]);
    }
    rr(g, 0, 84, 128, 11, 5); g.fillStyle = C.woodD; g.fill(); outline(g);
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(2, 86, 124, 3);
    g.fillStyle = col; g.fillRect(58, 80, 12, 8);
  },
  palissade(g, col, colD) {
    for (let x = 0; x < 128; x += 16) {
      const top = 34 + ((x * 7) % 9);
      g.fillStyle = x % 32 ? C.wood : shade(C.wood, -0.12);
      g.beginPath(); g.moveTo(x + 1, 112); g.lineTo(x + 1, top + 8); g.lineTo(x + 8, top); g.lineTo(x + 15, top + 8); g.lineTo(x + 15, 112); g.closePath(); g.fill(); outline(g);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 3, top + 10, 3, 98 - top);
    }
    rr(g, 0, 58, 128, 8, 3); g.fillStyle = C.woodD; g.fill(); outline(g);
    rr(g, 0, 90, 128, 8, 3); g.fillStyle = C.woodD; g.fill(); outline(g);
    g.fillStyle = col; g.fillRect(56, 66, 16, 24); g.fillStyle = colD; g.fillRect(56, 84, 16, 6);
  },
  muraille(g, col, colD) {
    g.fillStyle = C.stone; g.fillRect(0, 40, 128, 72); g.strokeStyle = 'rgba(20,16,12,0.6)'; g.lineWidth = 2; g.strokeRect(0, 40, 128, 72);
    g.fillStyle = C.stoneD; g.fillRect(0, 96, 128, 16);
    g.strokeStyle = 'rgba(60,55,48,0.5)'; g.lineWidth = 1.5;
    for (let y = 52, r = 0; y < 112; y += 12, r++) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke();
      for (let x = (r % 2) * 12; x < 128; x += 24) { g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x, y); g.stroke(); }
    }
    g.fillStyle = C.stone;
    for (let x = 2; x < 128; x += 26) { g.fillRect(x, 24, 16, 18); g.strokeStyle = 'rgba(20,16,12,0.6)'; g.lineWidth = 2; g.strokeRect(x, 24, 16, 18); }
    g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(2, 42, 124, 4);
    g.fillStyle = col; g.fillRect(58, 62, 12, 18); g.fillStyle = colD; g.fillRect(58, 76, 12, 4);
  },
  catapulte(g, col, colD) {
    rr(g, 26, 84, 78, 12, 3); g.fillStyle = C.wood; g.fill(); outline(g);
    fillPath(g, C.woodD, [44, 86, 60, 46, 66, 46, 58, 86]);
    fillPath(g, C.woodD, [80, 86, 66, 46, 72, 46, 88, 86]);
    line(g, C.woodD, 8, 40, 82, 104, 30); line(g, C.wood, 5, 40, 82, 104, 30);
    g.fillStyle = C.leather; g.beginPath(); g.ellipse(106, 28, 10, 6, -0.6, 0, Math.PI * 2); g.fill(); outline(g);
    circle(g, C.stoneD, 106, 23, 6);
    for (const x of [38, 92]) {
      circle(g, C.woodD, x, 100, 12); g.beginPath(); g.arc(x, 100, 12, 0, Math.PI * 2); outline(g);
      circle(g, C.wood, x, 100, 8); circle(g, C.steelK, x, 100, 3);
    }
    line(g, C.woodD, 3, 28, 84, 28, 50); fillPath(g, col, [28, 50, 46, 55, 28, 62]);
  },
  tour(g, col, colD) {
    // Boîte de 128 × 160, pieds à y = 150.
    g.fillStyle = C.stone; g.fillRect(30, 46, 68, 104); g.strokeStyle = 'rgba(20,16,12,0.6)'; g.lineWidth = 2; g.strokeRect(30, 46, 68, 104);
    g.fillStyle = C.stoneD; g.fillRect(76, 46, 22, 104);
    g.strokeStyle = 'rgba(60,55,48,0.45)'; g.lineWidth = 1.5;
    for (let y = 58, r = 0; y < 150; y += 12, r++) {
      g.beginPath(); g.moveTo(30, y); g.lineTo(98, y); g.stroke();
      for (let x = 30 + (r % 2) * 10; x < 98; x += 20) { g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x, y); g.stroke(); }
    }
    g.fillStyle = C.stone; for (let x = 26; x < 100; x += 16) { g.fillRect(x, 30, 11, 16); g.strokeStyle = 'rgba(20,16,12,0.6)'; g.strokeRect(x, 30, 11, 16); }
    g.fillStyle = C.stoneD; g.fillRect(24, 42, 80, 8);
    g.fillStyle = '#1c1a18'; rr(g, 58, 64, 10, 22, 5); g.fill();
    g.beginPath(); g.moveTo(52, 150); g.lineTo(52, 128); g.arc(64, 128, 12, Math.PI, 0); g.lineTo(76, 150); g.closePath(); g.fillStyle = C.woodD; g.fill();
    g.fillStyle = col; g.beginPath(); g.moveTo(36, 92); g.lineTo(52, 92); g.lineTo(52, 120); g.lineTo(44, 113); g.lineTo(36, 120); g.closePath(); g.fill(); outline(g);
    // (plus de drapeau : un archer se tient au sommet, voir sprite())
  },
};

function horse(g, body, bodyD) {
  for (const [x, c] of [[40, bodyD], [80, bodyD], [48, body], [88, body]]) { rr(g, x - 4, 78, 8, 34, 3); g.fillStyle = c; g.fill(); outline(g); circle(g, C.dark, x, 110, 4.5); }
  g.fillStyle = bodyD; g.beginPath(); g.moveTo(28, 66); g.quadraticCurveTo(14, 78, 20, 96); g.quadraticCurveTo(26, 82, 32, 72); g.closePath(); g.fill();
  g.fillStyle = body; g.beginPath(); g.ellipse(62, 72, 34, 16, 0, 0, Math.PI * 2); g.fill(); outline(g);
  g.beginPath(); g.moveTo(84, 66); g.lineTo(98, 36); g.lineTo(112, 44); g.lineTo(114, 54); g.lineTo(104, 56); g.lineTo(94, 76); g.closePath(); g.fill(); outline(g);
  g.fillStyle = bodyD; g.beginPath(); g.moveTo(86, 62); g.lineTo(97, 36); g.lineTo(92, 34); g.lineTo(82, 58); g.closePath(); g.fill();
  circle(g, C.dark, 104, 44, 1.8);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.ellipse(58, 64, 22, 5, 0, 0, Math.PI * 2); g.fill();
}

function rider(g, col, colD, armored, plume) {
  rr(g, 56, 52, 9, 22, 3); g.fillStyle = armored ? C.steelD : C.cloth; g.fill(); outline(g);
  rr(g, 48, 26, 28, 30, 8); g.fillStyle = col; g.fill(); outline(g);
  g.fillStyle = colD; g.fillRect(48, 46, 28, 8);
  if (armored) {
    rr(g, 52, 4, 22, 24, 5); g.fillStyle = C.steel; g.fill(); outline(g);
    g.fillStyle = C.steelK; g.fillRect(64, 13, 10, 3);
    if (plume) { g.fillStyle = plume; g.beginPath(); g.moveTo(60, 6); g.quadraticCurveTo(48, -2, 42, 14); g.quadraticCurveTo(52, 6, 62, 10); g.closePath(); g.fill(); }
  } else {
    circle(g, C.skin, 63, 17, 10); g.beginPath(); g.arc(63, 17, 10, 0, Math.PI * 2); outline(g);
    circle(g, C.dark, 68, 16, 1.5);
    g.fillStyle = C.steel; g.beginPath(); g.arc(63, 15, 11, Math.PI, 0); g.closePath(); g.fill(); outline(g);
  }
}

// Le château (défense du royaume) : donjon, deux tours, courtine crénelée, porte, bannières aux couleurs du camp,
// et trois archers sur les remparts. Image de CW × CH, pieds (bas de la muraille) à CH − 14.
const CW = 330, CH = 330;
function drawCastle(g, col, colD) {
  const base = CH - 14, wall = (x, y, w, h, light) => {
    g.fillStyle = light ? C.stone : C.stoneD; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(20,16,12,0.6)'; g.lineWidth = 2.5; g.strokeRect(x, y, w, h);
    g.strokeStyle = 'rgba(60,55,48,0.45)'; g.lineWidth = 1.5;
    for (let yy = y + 14, r = 0; yy < y + h; yy += 14, r++) {
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke();
      for (let xx = x + (r % 2) * 12; xx < x + w; xx += 24) { g.beginPath(); g.moveTo(xx, yy - 14); g.lineTo(xx, yy); g.stroke(); }
    }
  };
  const merlons = (x, y, w) => { g.fillStyle = C.stone; for (let xx = x; xx < x + w - 6; xx += 18) { g.fillRect(xx, y - 14, 12, 14); g.strokeStyle = 'rgba(20,16,12,0.6)'; g.lineWidth = 2; g.strokeRect(xx, y - 14, 12, 14); } };
  // donjon (derrière)
  wall(110, 40, 110, base - 150, true); merlons(110, 40, 110);
  g.fillStyle = '#1c1a18'; rr(g, 156, 70, 18, 34, 9); g.fill();
  // drapeau du donjon
  line(g, C.woodD, 4, 165, 26, 165, -2); fillPath(g, col, [167, 0, 205, 8, 167, 18]);
  // courtine
  wall(40, base - 120, 250, 120, true); merlons(40, base - 120, 250);
  g.fillStyle = C.stoneD; g.fillRect(40, base - 22, 250, 22);
  // tours latérales
  for (const x of [14, 256]) {
    wall(x, base - 168, 60, 168, x < 100); merlons(x, base - 168, 60);
    g.fillStyle = '#1c1a18'; rr(g, x + 24, base - 140, 12, 26, 6); g.fill();
    g.fillStyle = colD; g.beginPath(); g.moveTo(x - 4, base - 182); g.lineTo(x + 30, base - 236); g.lineTo(x + 64, base - 182); g.closePath(); g.fill(); outline(g);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(x + 4, base - 184); g.lineTo(x + 30, base - 228); g.lineTo(x + 24, base - 184); g.closePath(); g.fill();
  }
  // porte et herse
  g.beginPath(); g.moveTo(140, base); g.lineTo(140, base - 52); g.arc(165, base - 52, 25, Math.PI, 0); g.lineTo(190, base); g.closePath();
  g.fillStyle = '#2a1c10'; g.fill(); g.strokeStyle = 'rgba(20,16,12,0.7)'; g.lineWidth = 3; g.stroke();
  g.strokeStyle = '#4b4238'; g.lineWidth = 3;
  for (let x = 146; x <= 184; x += 9) { g.beginPath(); g.moveTo(x, base - 70); g.lineTo(x, base); g.stroke(); }
  for (let y = base - 60; y < base; y += 12) { g.beginPath(); g.moveTo(141, y); g.lineTo(189, y); g.stroke(); }
  // bannières
  for (const x of [80, 236]) {
    g.fillStyle = col; g.beginPath(); g.moveTo(x, base - 100); g.lineTo(x + 26, base - 100); g.lineTo(x + 26, base - 52); g.lineTo(x + 13, base - 62); g.lineTo(x, base - 52); g.closePath(); g.fill(); outline(g);
    g.fillStyle = C.gold; circle(g, C.gold, x + 13, base - 82, 5);
  }
}

// Crée (ou retrouve) l'image d'une troupe pour une couleur donnée.
const cache = new Map();
export function sprite(type, color) {
  const key = type + color;
  let c = cache.get(key);
  if (c) return c;
  const w = type === 'chateau' ? CW : SPR, h = type === 'tour' ? TOWER_H : type === 'chateau' ? CH : SPR;
  const mk = () => { const k = document.createElement('canvas'); k.width = w; k.height = h; return k; };
  const base = mk();
  if (type === 'tour') {
    // La tour, et un archer posté au sommet, derrière les créneaux (il tombe avec elle).
    const bg = base.getContext('2d');
    const arch = document.createElement('canvas'); arch.width = arch.height = SPR;
    DRAW.archer(arch.getContext('2d'), color, shade(color, -0.3));
    bg.save(); bg.translate(0, TOWER_H - 160); DRAW.tour(bg, color, shade(color, -0.3)); bg.restore();
    const k = 0.62, top = TOWER_H - 160 + 44;               // pieds de l'archer sur le chemin de ronde
    bg.drawImage(arch, 64 - SPR * k / 2 + 2, top - FEET * k, SPR * k, SPR * k);
    // créneaux redessinés devant ses jambes
    bg.save(); bg.translate(0, TOWER_H - 160);
    bg.fillStyle = C.stone; for (let x = 26; x < 100; x += 16) { bg.fillRect(x, 34, 11, 12); bg.strokeStyle = 'rgba(20,16,12,0.6)'; bg.lineWidth = 2; bg.strokeRect(x, 34, 11, 12); }
    bg.fillStyle = C.stoneD; bg.fillRect(24, 42, 80, 8);
    bg.restore();
  } else if (type === 'chateau') {
    const bg = base.getContext('2d');
    drawCastle(bg, color, shade(color, -0.3));
    // trois archers sur la courtine, derrière les créneaux
    const arch = document.createElement('canvas'); arch.width = arch.height = SPR;
    DRAW.archer(arch.getContext('2d'), color, shade(color, -0.3));
    const k = 0.62, top = CH - 14 - 120;
    for (const x of [92, 165, 238]) bg.drawImage(arch, x - SPR * k / 2, top - FEET * k + 4, SPR * k, SPR * k);
    bg.fillStyle = C.stone;
    for (let xx = 40; xx < 284; xx += 18) { bg.fillRect(xx, top - 8, 12, 8); }
  } else DRAW[type](base.getContext('2d'), color, shade(color, -0.3));
  // Finition : contour sombre autour de la silhouette (lisible sur l'herbe), modelé de lumière (haut-gauche)
  // et reflet sur le bord éclairé.
  const sil = mk(), sg = sil.getContext('2d');
  sg.drawImage(base, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#1b130c'; sg.fillRect(0, 0, w, h);
  c = mk();
  const g = c.getContext('2d');
  for (let a = 0; a < 8; a++) g.drawImage(sil, Math.round(Math.cos(a * Math.PI / 4) * 3), Math.round(Math.sin(a * Math.PI / 4) * 3));
  g.drawImage(base, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  const lg = g.createLinearGradient(20, 0, w - 10, h);
  lg.addColorStop(0, 'rgba(255,250,225,0.22)'); lg.addColorStop(0.45, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(10,10,40,0.28)');
  g.fillStyle = lg; g.fillRect(0, 0, w, h);
  g.globalAlpha = 0.2; g.drawImage(sil, 3, 3);            // ombre propre sur le côté droit-bas (sur la figurine seulement)
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  cache.set(key, c);
  return c;
}
const TOWER_H = 196;
export const spriteFeet = type => (type === 'tour' ? TOWER_H - 10 : type === 'chateau' ? CH - 14 : FEET);

// ---------- Portraits des personnages de la campagne : bustes peints, façon tableau (360 × 440) ----------
// Tout est dessiné par le programme (dégradés, ombres douces, mèches, reflets) : aucune image n'est téléchargée.
// look : { skin, hair, style: short|long|tail|tonsure, beard, head: helmet|greathelm|crown|circlet|hood|veil|scar|none, cloth, trim }

export const PW = 360, PH = 440;
const portraitCache = new Map();
export function portrait(key, look) {
  if (portraitCache.has(key)) return portraitCache.get(key);
  const cv = document.createElement('canvas'); cv.width = PW; cv.height = PH;
  const g = cv.getContext('2d');
  paintBackground(g, look, key);
  if (!look) drawScroll(g); else paintBust(g, look, key);
  paintFrame(g);
  portraitCache.set(key, cv);
  return cv;
}

// Petit générateur pseudo-aléatoire, fixe pour un personnage (le même portrait à chaque fois).
function rng(key) {
  let s = 7; for (const ch of key) s = Math.imul(s ^ ch.charCodeAt(0), 2654435761) >>> 0;
  return () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
}
// Couleur « #rrggbb » ou « rgb(r,g,b) » (ce que renvoie shade) en trois nombres.
const rgbOf = c => {
  if (c[0] === '#') { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  return c.slice(c.indexOf('(') + 1, c.indexOf(')')).split(',').map(Number);
};
const rgba = (hex, a) => { const [r, gg, b] = rgbOf(hex); return `rgba(${r},${gg},${b},${a})`; };
// Tache floue (ombre ou lumière douce) : la forme est dessinée hors champ, seule son ombre floue tombe sur le tableau.
function soft(g, color, blur, draw) {
  g.save();
  g.shadowColor = color; g.shadowBlur = blur; g.shadowOffsetX = 2000;
  g.translate(-2000, 0); g.fillStyle = '#000'; g.beginPath(); draw(); g.fill();
  g.restore();
}
const ell = (g, x, y, rx, ry, a = 0) => g.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);

function paintBackground(g, look, key) {
  const R = rng(key + 'bg');
  const base = look ? shade(look.cloth, -0.62) : '#3a2c1a';
  const bg = g.createLinearGradient(0, 0, PW, PH);
  bg.addColorStop(0, shade(base, 0.25)); bg.addColorStop(1, shade(base, -0.45));
  g.fillStyle = bg; g.fillRect(0, 0, PW, PH);
  // touches de peinture floues, comme un fond d'atelier
  for (let i = 0; i < 9; i++) soft(g, rgba(i % 3 ? '#d8b98a' : look ? look.trim : '#8a6a3a', 0.09 + R() * 0.07), 40 + R() * 40, () => ell(g, R() * PW, R() * PH, 30 + R() * 60, 30 + R() * 60));
  soft(g, 'rgba(255,225,170,0.22)', 70, () => ell(g, 110, 140, 90, 110));     // halo derrière la tête
}

function paintFrame(g) {
  // Vignettage, grain de toile, puis cadre doré
  const v = g.createRadialGradient(PW / 2, PH * 0.42, PH * 0.25, PW / 2, PH / 2, PH * 0.72);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,5,0,0.6)');
  g.fillStyle = v; g.fillRect(0, 0, PW, PH);
  const R = rng('toile');
  for (let i = 0; i < 2200; i++) { g.fillStyle = R() < 0.5 ? 'rgba(255,240,210,0.035)' : 'rgba(0,0,0,0.05)'; g.fillRect(R() * PW, R() * PH, 1.5, 1.5); }
  const f = 14;
  const fr = g.createLinearGradient(0, 0, PW, PH);
  fr.addColorStop(0, '#f3d47a'); fr.addColorStop(0.35, '#a8792a'); fr.addColorStop(0.6, '#e6c060'); fr.addColorStop(1, '#7a531a');
  g.strokeStyle = fr; g.lineWidth = f; g.strokeRect(f / 2, f / 2, PW - f, PH - f);
  g.strokeStyle = 'rgba(40,24,6,0.7)'; g.lineWidth = 2; g.strokeRect(f, f, PW - 2 * f, PH - 2 * f); g.strokeRect(1, 1, PW - 2, PH - 2);
  g.strokeStyle = 'rgba(255,240,190,0.5)'; g.lineWidth = 1; g.strokeRect(4, 4, PW - 8, PH - 8);
}

function drawScroll(g) {
  // Parchemin du chroniqueur, plume et encrier
  g.save(); g.translate(PW / 2, PH / 2); g.rotate(-0.08);
  const pg = g.createLinearGradient(-110, -140, 110, 140);
  pg.addColorStop(0, '#f6ead0'); pg.addColorStop(1, '#d9c495');
  g.fillStyle = pg; g.beginPath(); g.moveTo(-100, -130); g.quadraticCurveTo(0, -145, 100, -130); g.lineTo(100, 130); g.quadraticCurveTo(0, 145, -100, 130); g.closePath(); g.fill();
  soft(g, 'rgba(120,80,30,0.35)', 30, () => { g.rect(-100, -130, 200, 260); });
  for (const y of [-138, 134]) {
    const rg = g.createLinearGradient(0, y - 12, 0, y + 12); rg.addColorStop(0, '#e6d3a8'); rg.addColorStop(0.5, '#fff6e0'); rg.addColorStop(1, '#a8915e');
    g.fillStyle = rg; g.beginPath(); g.ellipse(0, y, 112, 13, 0, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(70,50,25,0.75)'; g.lineWidth = 2.2; g.lineCap = 'round';
  const R = rng('scroll');
  for (let i = 0; i < 11; i++) { const y = -100 + i * 20, w = i === 10 ? 80 : 150 - R() * 20; g.beginPath(); g.moveTo(-75, y); for (let x = -75; x < -75 + w; x += 6) g.lineTo(x, y + Math.sin(x * 0.7 + i) * 1.4); g.stroke(); }
  g.restore();
  g.save(); g.translate(250, 120); g.rotate(0.6);
  const qg = g.createLinearGradient(-10, -90, 10, 60); qg.addColorStop(0, '#ffffff'); qg.addColorStop(1, '#bfb7a6');
  g.fillStyle = qg; g.beginPath(); g.moveTo(0, 70); g.quadraticCurveTo(-26, -20, -4, -90); g.quadraticCurveTo(22, -20, 0, 70); g.fill();
  g.strokeStyle = 'rgba(60,50,40,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 70); g.lineTo(-4, -80); g.stroke();
  g.restore();
}

function paintBust(g, L, key) {
  const R = rng(key);
  const cx = 180, eyeY = 196;
  const [hr, hg, hb] = rgbOf(L.hair);
  const old = Math.abs(hr - hg) < 16 && Math.abs(hg - hb) < 16 && hr > 90;      // cheveux gris ou blancs
  const woman = !L.beard && (L.style === 'long' || L.style === 'tail');
  const skinL = shade(L.skin, 0.22), skinD = shade(L.skin, -0.25), skinDD = shade(L.skin, -0.45);
  const irisCol = ['#4d7aa8', '#5e7a4a', '#5b3e26', '#6e8796', '#3d2a1a'][Math.floor(R() * 5)];
  const helm = L.head === 'helmet', great = L.head === 'greathelm', hood = L.head === 'hood';

  // Silhouette du visage (mâchoire plus fine pour les femmes)
  const jaw = woman ? 38 : 46, chinY = woman ? 286 : 292;
  const facePath = () => {
    g.moveTo(cx, 112);
    g.bezierCurveTo(cx + 52, 112, cx + 64, 150, cx + 62, 196);
    g.bezierCurveTo(cx + 60, 236, cx + jaw, 262, cx + 22, chinY - 8);
    g.quadraticCurveTo(cx, chinY + 2, cx - 22, chinY - 8);
    g.bezierCurveTo(cx - jaw, 262, cx - 60, 236, cx - 62, 196);
    g.bezierCurveTo(cx - 64, 150, cx - 52, 112, cx, 112);
  };

  // --- Cheveux longs, voile, capuche : derrière tout le reste ---
  if ((L.style === 'long') && !hood) {
    const hgd = g.createLinearGradient(0, 120, 0, 420);
    hgd.addColorStop(0, shade(L.hair, 0.05)); hgd.addColorStop(1, shade(L.hair, -0.4));
    g.fillStyle = hgd; g.beginPath();
    g.moveTo(cx - 70, 150); g.bezierCurveTo(cx - 98, 250, cx - 110, 340, cx - 90, 420); g.lineTo(cx + 90, 420);
    g.bezierCurveTo(cx + 110, 340, cx + 98, 250, cx + 70, 150); g.closePath(); g.fill();
  }
  if (L.head === 'veil') {
    const vg = g.createLinearGradient(cx - 120, 0, cx + 120, 0);
    vg.addColorStop(0, shade(L.trim, 0.35)); vg.addColorStop(0.45, shade(L.trim, 0.75)); vg.addColorStop(1, shade(L.trim, -0.1));
    g.fillStyle = vg; g.beginPath(); g.moveTo(cx - 72, 140); g.bezierCurveTo(cx - 120, 260, cx - 130, 380, cx - 116, 440); g.lineTo(cx + 116, 440);
    g.bezierCurveTo(cx + 130, 380, cx + 120, 260, cx + 72, 140); g.closePath(); g.fill();
    g.strokeStyle = rgba(L.trim, 0.25); g.lineWidth = 2;
    for (let i = 0; i < 7; i++) { const x = cx - 100 + i * 33; g.beginPath(); g.moveTo(x * 0.6 + cx * 0.4, 170); g.quadraticCurveTo(x, 320, x * 1.05 - cx * 0.05, 440); g.stroke(); }
  }
  if (hood) {
    const hd = g.createRadialGradient(cx - 40, 120, 20, cx, 220, 190);
    hd.addColorStop(0, shade(L.trim, 0.35)); hd.addColorStop(1, shade(L.trim, -0.45));
    g.fillStyle = hd; g.beginPath(); g.moveTo(cx - 120, 440); g.bezierCurveTo(cx - 128, 200, cx - 100, 70, cx, 66);
    g.bezierCurveTo(cx + 100, 70, cx + 128, 200, cx + 120, 440); g.closePath(); g.fill();
    g.fillStyle = shade(L.trim, -0.65); g.beginPath(); ell(g, cx, 205, 80, 112); g.fill();          // creux sombre de la capuche
  }

  // --- Buste et vêtements ---
  const cg = g.createLinearGradient(40, 300, 330, 440);
  cg.addColorStop(0, shade(L.cloth, 0.22)); cg.addColorStop(0.5, L.cloth); cg.addColorStop(1, shade(L.cloth, -0.45));
  g.fillStyle = cg; g.beginPath();
  g.moveTo(10, 440); g.bezierCurveTo(16, 360, 60, 330, 128, 318); g.lineTo(232, 318); g.bezierCurveTo(300, 330, 344, 360, 350, 440); g.closePath(); g.fill();
  // plis du tissu
  for (let i = 0; i < 6; i++) {
    const x = 60 + i * 48 + R() * 16;
    soft(g, 'rgba(0,0,0,0.28)', 10, () => { g.moveTo(x, 440); g.quadraticCurveTo(x + 10, 380, x + 26 - i * 4, 340); g.lineTo(x + 32 - i * 4, 342); g.quadraticCurveTo(x + 18, 384, x + 12, 440); });
    soft(g, 'rgba(255,255,255,0.10)', 8, () => { g.moveTo(x + 14, 440); g.quadraticCurveTo(x + 22, 390, x + 34 - i * 4, 350); g.lineTo(x + 36 - i * 4, 352); g.quadraticCurveTo(x + 26, 392, x + 20, 440); });
  }
  if (helm || great) {
    // cotte de mailles et épaulières d'acier
    g.save(); g.beginPath(); g.moveTo(10, 440); g.bezierCurveTo(16, 360, 60, 330, 128, 318); g.lineTo(232, 318); g.bezierCurveTo(300, 330, 344, 360, 350, 440); g.closePath(); g.clip();
    g.strokeStyle = 'rgba(210,215,225,0.35)'; g.lineWidth = 1.6;
    for (let y = 318; y < 440; y += 6) for (let x = (y / 6 % 2) * 4; x < PW; x += 8) { g.beginPath(); g.arc(x, y, 3.2, 0.2, Math.PI - 0.2); g.stroke(); }
    g.restore();
    for (const s of [-1, 1]) {
      const px = cx + s * 112, mg = g.createRadialGradient(px - 24, 340, 4, px, 362, 70);
      mg.addColorStop(0, '#f4f7fb'); mg.addColorStop(0.35, '#aab3bf'); mg.addColorStop(1, '#3f4651');
      g.fillStyle = mg; g.beginPath(); g.ellipse(px, 368, 72, 42, s * 0.35, Math.PI, 0); g.lineTo(px + s * 60, 400); g.lineTo(px - s * 60, 410); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(20,22,28,0.6)'; g.lineWidth = 2; g.stroke();
      for (let k = 0; k < 3; k++) { g.fillStyle = '#d8dde4'; g.beginPath(); g.arc(px - s * 30 + s * k * 26, 352 + k * 4, 3, 0, Math.PI * 2); g.fill(); }
    }
  }
  // col / bordure
  const tg = g.createLinearGradient(cx - 70, 0, cx + 70, 0);
  tg.addColorStop(0, shade(L.trim, 0.3)); tg.addColorStop(0.5, shade(L.trim, 0.55)); tg.addColorStop(1, shade(L.trim, -0.35));
  g.strokeStyle = tg; g.lineWidth = 12; g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - 74, 322); g.quadraticCurveTo(cx, 372, cx + 74, 322); g.stroke();
  if (L.head === 'crown' || L.head === 'circlet') {      // broche
    const bg2 = g.createRadialGradient(cx - 3, 352, 1, cx, 355, 12); bg2.addColorStop(0, '#fff3c4'); bg2.addColorStop(1, '#a8781e');
    g.fillStyle = bg2; g.beginPath(); g.arc(cx, 355, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = L.head === 'crown' ? '#b8243a' : '#3c86c4'; g.beginPath(); g.arc(cx, 355, 5.5, 0, Math.PI * 2); g.fill();
  }

  // --- Cou ---
  const ng = g.createLinearGradient(cx - 34, 0, cx + 34, 0);
  ng.addColorStop(0, L.skin); ng.addColorStop(1, skinDD);
  g.fillStyle = ng; g.beginPath(); g.moveTo(cx - (woman ? 28 : 34), 250); g.lineTo(cx - (woman ? 32 : 40), 336); g.quadraticCurveTo(cx, 352, cx + (woman ? 32 : 40), 336); g.lineTo(cx + (woman ? 28 : 34), 250); g.closePath(); g.fill();
  soft(g, rgba(skinDD, 0.8), 14, () => ell(g, cx + 4, chinY + 6, 40, 14));      // ombre sous le menton

  if (great) { paintGreatHelm(g, cx, L); return; }

  // --- Oreilles ---
  for (const s of [-1, 1]) {
    const eg = g.createRadialGradient(cx + s * 62, 200, 2, cx + s * 62, 204, 16);
    eg.addColorStop(0, s < 0 ? L.skin : skinD); eg.addColorStop(1, skinDD);
    g.fillStyle = eg; g.beginPath(); g.ellipse(cx + s * 61, 204, 11, 21, s * 0.15, 0, Math.PI * 2); g.fill();
  }
  // --- Visage : modelé par la lumière venant de la gauche ---
  const fg = g.createRadialGradient(cx - 26, 170, 8, cx + 8, 205, 92);
  fg.addColorStop(0, skinL); fg.addColorStop(0.45, L.skin); fg.addColorStop(0.85, skinD); fg.addColorStop(1, skinDD);
  g.fillStyle = fg; g.beginPath(); facePath(); g.fill();
  g.save(); g.beginPath(); facePath(); g.clip();
  soft(g, rgba(skinDD, 0.55), 30, () => ell(g, cx + 58, 210, 26, 70));        // côté dans l'ombre
  soft(g, rgba(skinDD, 0.35), 16, () => { ell(g, cx - 22, eyeY - 4, 20, 11); ell(g, cx + 22, eyeY - 4, 20, 11); });   // orbites
  soft(g, rgba(skinD, 0.35), 18, () => { ell(g, cx - 40, 238, 16, 22); ell(g, cx + 42, 236, 14, 24); });               // sous les pommettes
  soft(g, woman ? 'rgba(220,90,90,0.30)' : 'rgba(200,90,80,0.18)', 22, () => { ell(g, cx - 36, 228, 18, 12); ell(g, cx + 36, 228, 18, 12); });   // joues
  soft(g, rgba(skinL, 0.55), 14, () => { ell(g, cx - 16, 142, 26, 12); ell(g, cx - 34, 210, 10, 8); });             // front et pommette éclairés
  if (old) {               // rides
    g.strokeStyle = rgba(skinDD, 0.45); g.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(cx - 30, 136 + i * 9); g.quadraticCurveTo(cx, 131 + i * 9, cx + 30, 136 + i * 9); g.stroke(); }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(cx + s * 40, eyeY + 2 + i * 5); g.lineTo(cx + s * 50, eyeY - 3 + i * 7); g.stroke(); }
    g.beginPath(); g.moveTo(cx - 24, 236); g.quadraticCurveTo(cx - 32, 252, cx - 28, 262); g.moveTo(cx + 24, 236); g.quadraticCurveTo(cx + 32, 252, cx + 28, 262); g.stroke();
  }
  g.restore();

  // --- Yeux ---
  for (const s of [-1, 1]) {
    const ex = cx + s * 22, ey = eyeY, w = 15;
    g.save();
    g.beginPath(); g.moveTo(ex - w, ey); g.quadraticCurveTo(ex, ey - 10, ex + w, ey); g.quadraticCurveTo(ex, ey + 8, ex - w, ey); g.closePath();
    g.fillStyle = '#ece6dc'; g.fill(); g.clip();
    const ig = g.createRadialGradient(ex + s, ey - 1, 1, ex + s, ey, 7.5);
    ig.addColorStop(0, shade(irisCol, 0.35)); ig.addColorStop(0.7, irisCol); ig.addColorStop(1, shade(irisCol, -0.6));
    g.fillStyle = ig; g.beginPath(); g.arc(ex + s, ey, 7.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#120c08'; g.beginPath(); g.arc(ex + s, ey, 3.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(ex - w, ey - 10, w * 2, 5);       // ombre de la paupière
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(ex - 2, ey - 3, 1.8, 0, Math.PI * 2); g.fill();   // reflet
    g.strokeStyle = '#2a1a12'; g.lineWidth = woman ? 3 : 2.4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(ex - w - 1, ey + 1); g.quadraticCurveTo(ex, ey - 11, ex + w + 1, ey); g.stroke();             // paupière supérieure
    if (woman) for (let k = 0; k < 4; k++) { const t = 0.55 + k * 0.13, lx = ex + s * (w * (t * 2 - 1)); g.beginPath(); g.moveTo(lx, ey - 6 + Math.abs(t - 0.5) * 6); g.lineTo(lx + s * 3, ey - 9 + Math.abs(t - 0.5) * 6); g.stroke(); }
    g.strokeStyle = rgba(skinDD, 0.6); g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(ex - w + 3, ey - 13); g.quadraticCurveTo(ex, ey - 19, ex + w - 1, ey - 12); g.stroke();       // pli de la paupière
    g.beginPath(); g.moveTo(ex - w + 4, ey + 6); g.quadraticCurveTo(ex, ey + 9, ex + w - 3, ey + 5); g.stroke();          // paupière inférieure
  }
  // --- Sourcils : poils courts ---
  const browC = shade(L.hair, old ? -0.1 : -0.3);
  g.strokeStyle = browC; g.lineCap = 'round';
  for (const s of [-1, 1]) for (let i = 0; i < 16; i++) {
    const t = i / 15, bx = cx + s * (9 + t * 28), by = eyeY - 20 - Math.sin(t * Math.PI) * (woman ? 6 : 4) + t * 2;
    g.lineWidth = woman ? 1.6 : 2.3; g.beginPath(); g.moveTo(bx, by + 2); g.lineTo(bx + s * 5, by - 2 + R() * 2); g.stroke();
  }
  // --- Nez ---
  soft(g, rgba(skinDD, 0.55), 8, () => { g.moveTo(cx + 6, eyeY + 2); g.quadraticCurveTo(cx + 12, 226, cx + 14, 240); g.lineTo(cx + 8, 240); g.quadraticCurveTo(cx + 6, 224, cx + 2, eyeY + 2); });
  soft(g, rgba(skinL, 0.6), 6, () => { g.moveTo(cx - 3, eyeY + 4); g.lineTo(cx - 1, 232); g.lineTo(cx - 6, 232); g.closePath(); });
  soft(g, rgba(skinL, 0.7), 5, () => ell(g, cx - 2, 240, 5, 4));
  g.fillStyle = rgba(skinDD, 0.9);
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 8, 248, 5, 2.6, s * 0.3, 0, Math.PI * 2); g.fill(); }
  soft(g, rgba(skinDD, 0.5), 6, () => { g.moveTo(cx - 14, 246); g.quadraticCurveTo(cx, 258, cx + 14, 246); g.lineTo(cx + 12, 250); g.quadraticCurveTo(cx, 260, cx - 12, 250); });
  // --- Bouche ---
  const lip = woman ? '#b4505a' : shade(L.skin, -0.32);
  const my = 268;
  g.fillStyle = shade(lip, -0.15); g.beginPath(); g.moveTo(cx - 20, my); g.quadraticCurveTo(cx - 8, my - 7, cx, my - 4); g.quadraticCurveTo(cx + 8, my - 7, cx + 20, my); g.quadraticCurveTo(cx, my + 1, cx - 20, my); g.fill();
  const lg = g.createLinearGradient(0, my, 0, my + 9); lg.addColorStop(0, lip); lg.addColorStop(1, shade(lip, 0.15));
  g.fillStyle = lg; g.beginPath(); g.moveTo(cx - 19, my); g.quadraticCurveTo(cx, my + 14, cx + 19, my); g.quadraticCurveTo(cx, my + 2, cx - 19, my); g.fill();
  g.strokeStyle = 'rgba(60,20,15,0.6)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(cx - 20, my); g.quadraticCurveTo(cx, my + 2, cx + 20, my); g.stroke();
  soft(g, 'rgba(255,240,230,0.4)', 4, () => ell(g, cx - 4, my + 5, 6, 2));
  if (L.head === 'scar') {        // balafre
    g.strokeStyle = 'rgba(150,60,55,0.85)'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(cx + 18, eyeY - 30); g.quadraticCurveTo(cx + 32, eyeY + 10, cx + 30, eyeY + 46); g.stroke();
    g.strokeStyle = 'rgba(240,190,170,0.5)'; g.lineWidth = 1.2; g.stroke();
    for (let i = 0; i < 4; i++) { const y = eyeY - 22 + i * 18; g.strokeStyle = 'rgba(150,60,55,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(cx + 22 + i * 3, y); g.lineTo(cx + 34 + i * 2, y + 2); g.stroke(); }
  }
  // --- Barbe et moustache : une masse, puis des centaines de poils ---
  if (L.beard) {
    const bd = g.createLinearGradient(0, 220, 0, 330);
    bd.addColorStop(0, shade(L.beard, 0.1)); bd.addColorStop(1, shade(L.beard, -0.35));
    const beardPath = () => {
      g.moveTo(cx - 60, 214); g.bezierCurveTo(cx - 58, 290, cx - 30, 326, cx, 330); g.bezierCurveTo(cx + 30, 326, cx + 58, 290, cx + 60, 214);
      g.bezierCurveTo(cx + 46, 262, cx + 30, 252, cx + 20, 262); g.quadraticCurveTo(cx, 288, cx - 20, 262); g.bezierCurveTo(cx - 30, 252, cx - 46, 262, cx - 60, 214);
    };
    g.fillStyle = bd; g.beginPath(); beardPath(); g.fill();
    g.save(); g.beginPath(); beardPath(); g.clip();
    for (let i = 0; i < 420; i++) {
      const x = cx - 60 + R() * 120, y = 214 + R() * 116, len = 6 + R() * 12, dir = (x - cx) * 0.012;
      g.strokeStyle = R() < 0.5 ? rgba(shade(L.beard, 0.35), 0.55) : rgba(shade(L.beard, -0.45), 0.55); g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + dir * len, y + len * 0.6, x + dir * len * 1.4, y + len); g.stroke();
    }
    soft(g, 'rgba(0,0,0,0.35)', 18, () => ell(g, cx + 50, 280, 26, 60));
    g.restore();
    // moustache
    g.fillStyle = shade(L.beard, -0.1);
    g.beginPath(); g.moveTo(cx, 256); g.bezierCurveTo(cx - 14, 252, cx - 28, 258, cx - 30, 274); g.quadraticCurveTo(cx - 18, 264, cx, 266);
    g.quadraticCurveTo(cx + 18, 264, cx + 30, 274); g.bezierCurveTo(cx + 28, 258, cx + 14, 252, cx, 256); g.fill();
    g.strokeStyle = rgba(shade(L.beard, 0.4), 0.5); g.lineWidth = 1;
    for (let i = 0; i < 40; i++) { const s = i % 2 ? 1 : -1, t = R(); g.beginPath(); g.moveTo(cx + s * t * 6, 257 + t * 2); g.lineTo(cx + s * (8 + t * 20), 264 + t * 8); g.stroke(); }
  }

  // --- Chevelure ---
  if (!hood) paintHair(g, cx, L, R, woman);
  if (L.style === 'tonsure') {
    // tonsure de moine : le haut du crâne est rasé, il ne reste qu'une couronne de cheveux
    const sk = g.createRadialGradient(cx - 14, 104, 2, cx, 110, 40);
    sk.addColorStop(0, shade(L.skin, 0.4)); sk.addColorStop(1, shade(L.skin, -0.1));
    g.fillStyle = sk; g.beginPath(); ell(g, cx, 112, 38, 17); g.fill();
    g.strokeStyle = rgba(shade(L.hair, -0.3), 0.6); g.lineWidth = 2; g.stroke();
  }

  // --- Coiffes ---
  if (helm) paintHelmet(g, cx);
  if (L.head === 'crown') paintCrown(g, cx);
  if (L.head === 'circlet') {
    const cg2 = g.createLinearGradient(cx - 60, 0, cx + 60, 0);
    cg2.addColorStop(0, '#f6dc8a'); cg2.addColorStop(0.5, '#c8962e'); cg2.addColorStop(1, '#6e4a12');
    g.strokeStyle = cg2; g.lineWidth = 5; g.beginPath(); g.ellipse(cx, 146, 60, 12, 0, 0.1, Math.PI - 0.1, true); g.stroke();
    const gem = g.createRadialGradient(cx - 2, 132, 1, cx, 134, 8); gem.addColorStop(0, '#dff3ff'); gem.addColorStop(1, '#2a6aa8');
    g.fillStyle = gem; g.beginPath(); g.moveTo(cx, 124); g.lineTo(cx + 7, 134); g.lineTo(cx, 144); g.lineTo(cx - 7, 134); g.closePath(); g.fill();
  }
  if (L.head === 'veil') {
    const vg = g.createLinearGradient(cx - 80, 100, cx + 80, 160);
    vg.addColorStop(0, shade(L.trim, 0.8)); vg.addColorStop(1, shade(L.trim, 0.2));
    g.fillStyle = vg; g.beginPath(); g.moveTo(cx - 72, 176); g.bezierCurveTo(cx - 76, 100, cx - 30, 86, cx, 86); g.bezierCurveTo(cx + 30, 86, cx + 76, 100, cx + 72, 176);
    g.bezierCurveTo(cx + 54, 130, cx + 30, 124, cx, 126); g.bezierCurveTo(cx - 30, 124, cx - 54, 130, cx - 72, 176); g.fill();
    g.strokeStyle = shade(L.trim, -0.1); g.lineWidth = 6; g.beginPath(); g.moveTo(cx - 60, 136); g.quadraticCurveTo(cx, 112, cx + 60, 136); g.stroke();
    for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#7a1f3a' : '#f6e6b0'; g.beginPath(); g.arc(cx - 40 + i * 20, 126 + Math.abs(i - 2) * 3, 3.5, 0, Math.PI * 2); g.fill(); }
  }
  if (hood) {           // bord de la capuche par-dessus le front
    const hb = g.createLinearGradient(0, 80, 0, 170); hb.addColorStop(0, shade(L.trim, 0.25)); hb.addColorStop(1, shade(L.trim, -0.3));
    g.fillStyle = hb; g.beginPath(); g.moveTo(cx - 92, 230); g.bezierCurveTo(cx - 96, 120, cx - 50, 84, cx, 84); g.bezierCurveTo(cx + 50, 84, cx + 96, 120, cx + 92, 230);
    g.bezierCurveTo(cx + 74, 150, cx + 40, 128, cx, 130); g.bezierCurveTo(cx - 40, 128, cx - 74, 150, cx - 92, 230); g.fill();
    soft(g, 'rgba(0,0,0,0.45)', 24, () => ell(g, cx, 150, 64, 18));
    // mèche qui dépasse
    g.strokeStyle = L.hair; g.lineWidth = 3; for (let i = 0; i < 18; i++) { const x = cx - 40 + i * 3; g.beginPath(); g.moveTo(x, 132); g.quadraticCurveTo(x - 6, 150, x - 10 + R() * 4, 166); g.stroke(); }
  }
  // Lumière d'ensemble : chaude à gauche, ombre fraîche à droite
  const lt = g.createLinearGradient(0, 0, PW, 0);
  lt.addColorStop(0, 'rgba(255,220,160,0.10)'); lt.addColorStop(0.55, 'rgba(0,0,0,0)'); lt.addColorStop(1, 'rgba(20,20,60,0.22)');
  g.fillStyle = lt; g.fillRect(0, 0, PW, PH);
}

function paintHair(g, cx, L, R, woman) {
  const hairD = shade(L.hair, -0.4), hairL = shade(L.hair, 0.3);
  // masse
  const hg = g.createRadialGradient(cx - 30, 110, 10, cx, 150, 90);
  hg.addColorStop(0, hairL); hg.addColorStop(0.5, L.hair); hg.addColorStop(1, hairD);
  g.fillStyle = hg; g.beginPath();
  if (L.style === 'long') {
    g.moveTo(cx - 66, 260); g.bezierCurveTo(cx - 78, 160, cx - 60, 92, cx, 90); g.bezierCurveTo(cx + 60, 92, cx + 78, 160, cx + 66, 260);
    g.bezierCurveTo(cx + 62, 200, cx + 56, 150, cx + 20, 132); g.quadraticCurveTo(cx - 10, 150, cx - 52, 156); g.bezierCurveTo(cx - 60, 190, cx - 62, 220, cx - 66, 260);
  } else {
    g.moveTo(cx - 64, 196); g.bezierCurveTo(cx - 74, 120, cx - 44, 90, cx, 90); g.bezierCurveTo(cx + 46, 90, cx + 76, 120, cx + 64, 196);
    g.bezierCurveTo(cx + 60, 160, cx + 52, 142, cx + 30, 134); g.quadraticCurveTo(cx - 6, 146, cx - 46, 140); g.bezierCurveTo(cx - 56, 152, cx - 60, 170, cx - 64, 196);
  }
  g.fill();
  // mèches
  g.lineCap = 'round';
  const n = L.style === 'long' ? 340 : 240;
  for (let i = 0; i < n; i++) {
    const t = R(), side = t < 0.5 ? -1 : 1, a = R();
    const x0 = cx + (R() - 0.5) * 40, y0 = 94 + R() * 10;
    const x1 = cx + side * (20 + a * 48), y1 = L.style === 'long' ? 140 + a * 120 : 130 + a * 60;
    g.strokeStyle = R() < 0.45 ? rgba(hairL, 0.55) : rgba(hairD, 0.6); g.lineWidth = 0.9 + R() * 1.4;
    g.beginPath(); g.moveTo(x0, y0); g.bezierCurveTo(x0 + side * 30, y0 + 6, x1 + side * 6, y1 - 40, x1, y1); g.stroke();
  }
  soft(g, 'rgba(255,250,230,0.35)', 16, () => ell(g, cx - 26, 108, 22, 8, -0.4));      // reflet de lumière
  if (L.style === 'tail') {
    g.strokeStyle = L.hair; g.lineWidth = 18; g.beginPath(); g.moveTo(cx + 56, 160); g.bezierCurveTo(cx + 92, 200, cx + 84, 280, cx + 98, 330); g.stroke();
    g.strokeStyle = rgba(hairL, 0.5); g.lineWidth = 1.5;
    for (let i = 0; i < 20; i++) { const o = (i - 10) * 0.8; g.beginPath(); g.moveTo(cx + 56 + o, 160); g.bezierCurveTo(cx + 92 + o, 200, cx + 84 + o, 280, cx + 98 + o, 330); g.stroke(); }
    g.fillStyle = '#5b3a1f'; g.fillRect(cx + 62, 172, 14, 8);
  }
  void woman;
}

function metal(g, x0, y0, x1, y1) {
  const m = g.createLinearGradient(x0, y0, x1, y1);
  m.addColorStop(0, '#f2f5f9'); m.addColorStop(0.25, '#aeb6c1'); m.addColorStop(0.55, '#6c7480'); m.addColorStop(0.75, '#c9d0d9'); m.addColorStop(1, '#3a414b');
  return m;
}

function paintHelmet(g, cx) {
  g.fillStyle = metal(g, cx - 70, 80, cx + 70, 180);
  g.beginPath(); g.moveTo(cx - 70, 184); g.bezierCurveTo(cx - 74, 100, cx - 40, 74, cx, 72); g.bezierCurveTo(cx + 40, 74, cx + 74, 100, cx + 70, 184);
  g.quadraticCurveTo(cx, 166, cx - 70, 184); g.fill();
  g.strokeStyle = 'rgba(20,22,28,0.7)'; g.lineWidth = 2; g.stroke();
  // bandeau, arête et nasal
  g.fillStyle = metal(g, cx - 70, 160, cx + 70, 190);
  g.beginPath(); g.moveTo(cx - 72, 186); g.quadraticCurveTo(cx, 164, cx + 72, 186); g.lineTo(cx + 72, 172); g.quadraticCurveTo(cx, 150, cx - 72, 172); g.closePath(); g.fill(); g.stroke();
  for (let i = -3; i <= 3; i++) { g.fillStyle = '#e8edf3'; g.beginPath(); g.arc(cx + i * 20, 172 - (3 - Math.abs(i)) * 2.4, 2.6, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = metal(g, cx - 8, 0, cx + 8, 0); g.beginPath(); g.moveTo(cx - 6, 168); g.lineTo(cx + 6, 168); g.lineTo(cx + 5, 236); g.lineTo(cx - 5, 236); g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 10, 80); g.quadraticCurveTo(cx - 50, 92, cx - 58, 150); g.stroke();
}

function paintCrown(g, cx) {
  const gold = g.createLinearGradient(cx - 70, 70, cx + 70, 150);
  gold.addColorStop(0, '#fff0b0'); gold.addColorStop(0.3, '#d8a63a'); gold.addColorStop(0.6, '#8a5f14'); gold.addColorStop(0.8, '#e8c060'); gold.addColorStop(1, '#5c3c08');
  g.fillStyle = gold; g.beginPath();
  g.moveTo(cx - 66, 150); g.lineTo(cx - 68, 96); g.lineTo(cx - 48, 120); g.lineTo(cx - 34, 80); g.lineTo(cx - 16, 114); g.lineTo(cx, 70);
  g.lineTo(cx + 16, 114); g.lineTo(cx + 34, 80); g.lineTo(cx + 48, 120); g.lineTo(cx + 68, 96); g.lineTo(cx + 66, 150); g.quadraticCurveTo(cx, 136, cx - 66, 150); g.fill();
  g.strokeStyle = 'rgba(60,35,5,0.8)'; g.lineWidth = 2; g.stroke();
  for (const [x, y] of [[-34, 80], [0, 70], [34, 80], [-68, 96], [68, 96]]) { g.fillStyle = '#fff2c0'; g.beginPath(); g.arc(cx + x, y, 4.5, 0, Math.PI * 2); g.fill(); }
  const gems = [[-40, 136, '#b8243a'], [0, 130, '#2a6ac4'], [40, 136, '#b8243a']];
  for (const [x, y, c] of gems) {
    const gg = g.createRadialGradient(cx + x - 2, y - 2, 1, cx + x, y, 8); gg.addColorStop(0, '#ffffff'); gg.addColorStop(0.3, c); gg.addColorStop(1, shade(c, -0.6));
    g.fillStyle = gg; g.beginPath(); g.ellipse(cx + x, y, 7, 8, 0, 0, Math.PI * 2); g.fill();
  }
}

function paintGreatHelm(g, cx, L) {
  // heaume fermé : le visage est caché
  g.fillStyle = metal(g, cx - 80, 70, cx + 80, 300);
  g.beginPath(); g.moveTo(cx - 66, 296); g.lineTo(cx - 70, 130); g.bezierCurveTo(cx - 66, 80, cx - 30, 68, cx, 68); g.bezierCurveTo(cx + 30, 68, cx + 66, 80, cx + 70, 130); g.lineTo(cx + 66, 296);
  g.quadraticCurveTo(cx, 312, cx - 66, 296); g.fill();
  g.strokeStyle = 'rgba(15,18,24,0.8)'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = '#0d0f13'; g.beginPath(); g.moveTo(cx - 58, 188); g.lineTo(cx + 58, 188); g.lineTo(cx + 56, 198); g.lineTo(cx - 56, 198); g.closePath(); g.fill();   // fente de vision
  g.fillStyle = metal(g, cx - 6, 0, cx + 6, 0); g.fillRect(cx - 5, 120, 10, 170);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) { g.fillStyle = '#0d0f13'; g.beginPath(); g.arc(cx + (i < 2 ? -34 + i * 12 : 10 + (i - 2) * 12), 220 + r * 12, 2.4, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx - 54, 110); g.lineTo(cx - 58, 270); g.stroke();
  // croix de l'ordre et plumet
  g.fillStyle = L.trim; g.fillRect(cx - 34, 236, 8, 40);
  const pg = g.createLinearGradient(cx, 0, cx + 60, 60); pg.addColorStop(0, '#d13a3a'); pg.addColorStop(1, '#6e1212');
  g.fillStyle = pg; g.beginPath(); g.moveTo(cx - 6, 72); g.bezierCurveTo(cx - 40, 20, cx + 30, 0, cx + 80, 30); g.bezierCurveTo(cx + 40, 22, cx + 14, 40, cx + 8, 72); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,180,170,0.4)'; g.lineWidth = 1.4;
  for (let i = 0; i < 14; i++) { g.beginPath(); g.moveTo(cx, 70); g.quadraticCurveTo(cx + i * 3, 20 + i, cx + 20 + i * 4, 18 + i * 1.5); g.stroke(); }
}
