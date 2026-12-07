// campui.js — Écrans de la campagne : difficulté, dialogues avec portraits, carte des batailles,
// arbre de compétences en étoile, bilans. Tout le texte passe par textContent (fonctions el/btn).

import { UNITS, MAP_LABELS } from './rules.js';
import { el, btn } from './ui.js';
import { sprite, portrait, PW, PH } from './sprites.js';
import {
  CAMPAIGN_TITLE, INTRO, EPILOGUE, CHAPTERS, CHARACTERS, LEVELS, CAMP_DIFFICULTIES, BRANCHES, NODES,
  newProgress, levelOpen, nextLevel, finished, effects, battleBudget, foeBudget, nodeState, buy, resetTree, starText, nodeById,
} from './campaign.js';

const EFF_ICON = { acc: '👁', hp: '❤', dmg: '⚔', rng: '🎯', cd: '⏱', spd: '👟', red: '🛡', rred: '🛡', form: '🛡', regen: '✚', pierce: '➶',
  burn: '🔥', stun: '💫', thorns: '✶', taunt: '📣', gheal: '✚', aura: '✨', csplash: '💥', cstun: '💫' };
function nodeIcon(n) {
  const f = n.eff;
  if (f.order) return f.order === 1 ? '⏸' : '➶';
  if (f.cap) return '👥';
  if (f.gold) return '💰';
  if (f.all) return f.all.dmg ? '⚑' : '♥';
  if (f.up) return EFF_ICON[Object.keys(f.up)[0]] || '★';
  return '';
}

// h : { progress() → progression ou null, save(p), play(i), title(), preview(i) }
export function createCampaignScreens(ui, h) {
  const end = (box, buttons) => {
    const e = el('div', 'bt-end');
    for (const b of buttons) end1(e, b);
    box.append(e);
  };
  const end1 = (e, b) => e.append(btn(b.label, b.primary ? 'bt-primary' : '', b.onClick));
  const unitNames = list => list.map(t => UNITS[t].name).join(', ');

  // ---------- Dialogue : un personnage parle, une réplique à la fois ----------
  function dialogue(lines, done, header = '', bg = 'camp') {
    let k = 0;
    ui.setBackdrop(bg);
    const show = () => {
      const [who, text] = lines[k], C = CHARACTERS[who] || CHARACTERS.narr;
      ui.showPanel(box => {
        box.classList.add('bt-dlg');
        if (header) box.append(el('div', 'bt-ch', header));
        const row = el('div', 'bt-dlg-row');
        const pc = document.createElement('canvas'); pc.width = PW; pc.height = PH; pc.className = 'bt-portrait';
        pc.getContext('2d').drawImage(portrait(who, C.look), 0, 0);
        const right = el('div', 'bt-dlg-txt');
        right.append(el('div', 'bt-who', C.name), el('div', 'bt-role', C.title), el('p', 'bt-say', text));
        row.append(pc, right);
        box.append(row);
        const e = el('div', 'bt-end');
        if (k < lines.length - 1) end1(e, { label: 'Passer', onClick: ev => { ev.stopPropagation(); done(); } });
        end1(e, { label: k < lines.length - 1 ? 'Suite ▶' : 'Continuer ▶', primary: true, onClick: ev => { ev.stopPropagation(); next(); } });
        box.append(e, el('div', 'bt-dots', lines.map((_, j) => (j === k ? '●' : '○')).join(' ')));
        row.addEventListener('click', next);
      }, false, 'dialog');
    };
    const next = () => { if (++k < lines.length) show(); else done(); };
    show();
  }

  // ---------- Accueil : continuer, ou commencer avec une difficulté ----------
  function menu() {
    const p = h.progress();
    ui.setBackdrop('title');
    ui.showPanel(box => {
      box.append(el('h2', null, '📜 ' + CAMPAIGN_TITLE));
      box.append(el('p', null, `${LEVELS.length} batailles en ${CHAPTERS.length} chapitres, dont ${LEVELS.filter(l => l.boss).length} contre des chefs ennemis sur des terrains uniques. Vous commencez avec peu de soldats et peu d’argent ; chaque victoire remplit le trésor et rapporte de la gloire pour faire grandir votre arbre de compétences.`));
      if (p) {
        const done = p.stars.filter(Boolean).length;
        box.append(el('div', 'bt-stats', `En cours : ${CAMP_DIFFICULTIES[p.diff].label} · ${done} / ${LEVELS.length} batailles gagnées`));
        end(box, [{ label: '▶ Continuer la campagne', primary: true, onClick: hub }]);
        box.append(el('div', 'bt-lbl', 'Ou recommencer depuis le début (la progression actuelle sera effacée) :'));
      } else box.append(el('div', 'bt-lbl', 'Choisissez la difficulté :'));
      const wrap = el('div', 'bt-big');
      for (const [k, d] of Object.entries(CAMP_DIFFICULTIES)) {
        const b = btn('', p ? '' : k === 'capitaine' ? 'bt-primary' : '', () => {
          if (p && !b.dataset.sure) { b.dataset.sure = '1'; b.querySelector('small').textContent = 'Touchez encore pour confirmer : la campagne en cours sera effacée.'; return; }
          h.save(newProgress(k)); h.preview(0); dialogue(INTRO, hub, CAMPAIGN_TITLE, 'title');
        });
        const txt = el('span'); txt.append(el('b', null, d.label), el('small', null, d.desc));
        b.append(el('span', 'bt-bi', k === 'recrue' ? '🌱' : k === 'capitaine' ? '⚔' : k === 'marechal' ? '💀' : '🔥'), txt);
        wrap.append(b);
      }
      box.append(wrap);
      end(box, [{ label: '← Menu', onClick: h.title }]);
    });
  }

  // ---------- Le camp : les batailles par chapitre ----------
  function hub() {
    const p = h.progress();
    if (!p) { menu(); return; }
    const e = effects(p), next = nextLevel(p);
    h.preview(next);
    ui.setBackdrop('camp');
    ui.showPanel(box => {
      box.append(el('h2', null, '⛺ Le camp — ' + CAMPAIGN_TITLE));
      box.append(el('div', 'bt-stats',
        `💰 Trésor : ${p.treasury}${e.gold ? ` (+${e.gold} % → ${battleBudget(p)})` : ''} · ✨ Gloire : ${p.glory} · 👥 Effectif : ${e.cap}`));
      box.append(el('p', 'bt-hint', 'Troupes disponibles : ' + unitNames(e.allowed) + '.'));
      const top = el('div', 'bt-end');
      end1(top, { label: '▶ Bataille ' + (next + 1) + ' : ' + LEVELS[next].title, primary: true, onClick: () => brief(next) });
      end1(top, { label: `🌳 Arbre de compétences (${p.glory} ✨)`, onClick: () => tree(hub) });
      box.append(top);
      for (let c = 0; c < CHAPTERS.length; c++) {
        const lv = LEVELS.filter(L => L.ch === c);
        const won = lv.filter(L => p.stars[L.i]).length;
        box.append(el('div', 'bt-ch', `${CHAPTERS[c]} · ${won} / ${lv.length}`));
        const grid = el('div', 'bt-lvgrid');
        for (const L of lv) {
          const open = levelOpen(p, L.i);
          const b = btn('', 'bt-lvt' + (L.boss ? ' bt-boss' : '') + (open && L.i === next && !p.stars[L.i] ? ' bt-next' : ''), () => { if (open) brief(L.i); });
          b.disabled = !open; b.title = L.title;
          b.append(el('span', 'bt-n', L.boss ? '👑' : String(L.i + 1)), el('span', 'bt-st', open ? starText(p.stars[L.i]) : '🔒'));
          grid.append(b);
        }
        box.append(grid);
      }
      const bottom = [{ label: '← Menu principal', onClick: h.title }];
      if (finished(p)) bottom.unshift({ label: '📖 Épilogue', onClick: () => dialogue(EPILOGUE, hub, 'Épilogue', 'dawn') });
      end(box, bottom);
    }, true);
  }

  // ---------- Avant une bataille : dialogue, puis fiche ----------
  function brief(i) {
    const L = LEVELS[i];
    h.preview(i);
    dialogue(L.pre, () => card(i), `${CHAPTERS[L.ch]} · bataille ${i + 1}${L.boss ? ' · ⚠ chef ennemi' : ''}`, L.boss ? 'title' : 'camp');
  }

  function card(i) {
    const p = h.progress(), L = LEVELS[i], e = effects(p);
    h.preview(i);
    ui.setBackdrop(L.boss ? 'title' : 'camp');
    ui.showPanel(box => {
      box.append(el('div', 'bt-ch', `${CHAPTERS[L.ch]} · bataille ${i + 1} / ${LEVELS.length}`));
      box.append(el('h2', null, (L.boss ? '👑 ' : '') + L.title));
      const leg = el('div', 'bt-legend');
      const vet = L.foe.hp ? ` (vétérans : +${L.foe.hp} % ❤ et ⚔)` : '';
      leg.append(el('span', null, 'Terrain'), el('span', null, MAP_LABELS[L.map] + (L.boss ? ' (carte unique)' : '')),
        el('span', null, 'Ennemi'), el('span', null, `${L.foe.name}, environ ${foeBudget(p, i)} crédits${vet}`),
        el('span', null, 'Votre armée'), el('span', null, `${battleBudget(p)} crédits, ${e.cap} soldats au plus`),
        el('span', null, 'Meilleur score'), el('span', null, starText(p.stars[i])));
      box.append(leg);
      box.append(el('p', 'bt-hint', 'L’armée ennemie est visible avant le combat : adaptez votre placement. ★ victoire, ★★ si 30 % de votre armée est encore debout, ★★★ à partir de 60 %.'));
      end(box, [{ label: '← Camp', onClick: hub }, { label: '💬 Revoir', onClick: () => brief(i) },
        { label: '🌳 Arbre', onClick: () => tree(() => card(i)) }, { label: '⚔ Au combat', primary: true, onClick: () => h.play(i) }]);
    });
  }

  // ---------- Arbre de compétences en étoile (plein écran) ----------
  // En haut : titre, gloire, « Retour ». Au centre : l'arbre. En bas : la fiche du point choisi (Acheter / Quitter).
  function tree(back) {
    const p = h.progress();
    let sel = null, raf = 0, closed = false;
    const leave = () => {
      if (closed) return;
      closed = true; cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey, true);
      back();
    };
    const onKey = ev => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation(); ev.preventDefault();
      if (sel) { sel = null; showInfo(); } else leave();
    };
    window.addEventListener('keydown', onKey, true);
    ui.setBackdrop('night');
    ui.showPanel(box => {
      const head = el('div', 'bt-thead');
      const glory = el('div', 'bt-stats');
      head.append(btn('← Retour', '', leave), el('h2', null, '🌳 Arbre de compétences'), glory,
        btn('↺ Rembourser', '', () => {
          resetTree(p); h.save(p); sel = null; ui.toast('Gloire remboursée.'); showInfo();
        }));
      const wrap = el('div', 'bt-treewrap');
      const cv = document.createElement('canvas');
      const zb = el('div', 'bt-treezoom');
      let zoom = 1, panX = 0, panY = 0;
      const setZoom = f => { zoom = Math.max(1, Math.min(3.5, zoom * f)); if (zoom === 1) { panX = 0; panY = 0; } };
      zb.append(btn('+', '', () => setZoom(1.4)), btn('−', '', () => setZoom(1 / 1.4)));
      const hint = el('div', 'bt-thint', 'Touchez un point de l’arbre pour voir l’amélioration. Les points dorés en pointillés peuvent être achetés.');
      const sheet = el('div', 'bt-sheet');
      wrap.append(cv, zb, hint, sheet);
      box.append(head, wrap);

      let geo = null;
      function layout() {
        const w = wrap.clientWidth || 600, hgt = wrap.clientHeight || 400;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hgt * dpr)) {
          cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr); cv.style.width = w + 'px'; cv.style.height = hgt + 'px';
        }
        // Cadrage : on ne montre que ce qui est révélé (l'arbre s'agrandit, la vue recule avec lui).
        const vis = NODES.filter(n => nodeState(p, n.id) !== 'hidden');
        let x0 = -1.9, x1 = 1.9, y0 = -1.9, y1 = 1.9;
        for (const n of vis) { x0 = Math.min(x0, n.x - 0.8); x1 = Math.max(x1, n.x + 0.8); y0 = Math.min(y0, n.y - 0.8); y1 = Math.max(y1, n.y + 1.0); }
        // La fiche du bas cache une partie de l'écran : on remonte l'arbre quand elle est ouverte.
        const sheetH = sel ? Math.min(sheet.offsetHeight || 0, hgt * 0.5) : 0, avail = hgt - sheetH;
        const s0 = Math.min(w / (x1 - x0), avail / (y1 - y0)) * zoom;
        geo = { w, hgt, dpr, s: s0, cx: w / 2 - (x0 + x1) / 2 * s0 + panX, cy: avail / 2 - (y0 + y1) / 2 * s0 + panY, vis };
      }
      const pos = n => [geo.cx + n.x * geo.s, geo.cy + n.y * geo.s];
      const R = () => Math.max(13, Math.min(28, geo.s * 0.3));

      function draw(now = performance.now()) {
        layout();
        glory.textContent = `✨ ${p.glory} gloire · ${p.nodes.length} / ${NODES.length}`;
        const g = cv.getContext('2d');
        g.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0);
        g.clearRect(0, 0, geo.w, geo.hgt);
        const bgr = g.createRadialGradient(geo.cx, geo.cy, 10, geo.cx, geo.cy, Math.max(geo.w, geo.hgt) * 0.7);
        bgr.addColorStop(0, 'rgba(60,72,110,.55)'); bgr.addColorStop(1, 'rgba(5,7,15,.25)');
        g.fillStyle = bgr; g.fillRect(0, 0, geo.w, geo.hgt);
        const r = R(), pulse = 0.5 + 0.5 * Math.sin(now / 350);
        // Liens
        for (const n of geo.vis) {
          const [x, y] = pos(n), [px, py] = n.p ? pos(nodeById(n.p)) : [geo.cx, geo.cy];
          const owned = p.nodes.includes(n.id);
          if (owned) { g.strokeStyle = 'rgba(255,210,110,.35)'; g.lineWidth = 10; g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke(); }
          g.strokeStyle = owned ? '#f0c860' : 'rgba(200,210,230,.4)'; g.lineWidth = owned ? 4 : 2;
          g.setLineDash(owned ? [] : [5, 6]); g.beginPath(); g.moveTo(px, py); g.lineTo(x, y); g.stroke();
        }
        g.setLineDash([]);
        // Centre : l'armée
        const cg = g.createRadialGradient(geo.cx, geo.cy, 0, geo.cx, geo.cy, r * 2.4);
        cg.addColorStop(0, 'rgba(255,215,120,.6)'); cg.addColorStop(1, 'rgba(255,215,120,0)');
        g.fillStyle = cg; g.beginPath(); g.arc(geo.cx, geo.cy, r * 2.4, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#e0b84a'; g.beginPath(); g.arc(geo.cx, geo.cy, r * 1.3, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#fff2c0'; g.lineWidth = 2; g.stroke();
        g.font = `${Math.round(r * 1.2)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#2a1a06'; g.fillText('⚔', geo.cx, geo.cy + 1);
        // Points
        for (const n of geo.vis) {
          const [x, y] = pos(n), st = nodeState(p, n.id);
          if (st === 'buyable') {
            const gg = g.createRadialGradient(x, y, r * 0.8, x, y, r * (1.6 + pulse * 0.5));
            gg.addColorStop(0, 'rgba(255,210,90,.55)'); gg.addColorStop(1, 'rgba(255,210,90,0)');
            g.fillStyle = gg; g.beginPath(); g.arc(x, y, r * 2.1, 0, Math.PI * 2); g.fill();
          }
          const fill = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
          if (st === 'owned') { fill.addColorStop(0, '#4f8a5c'); fill.addColorStop(1, '#214630'); }
          else if (st === 'buyable') { fill.addColorStop(0, '#6a5a30'); fill.addColorStop(1, '#2e2610'); }
          else { fill.addColorStop(0, '#3a4252'); fill.addColorStop(1, '#1c212c'); }
          g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
          g.lineWidth = sel === n.id ? 4 : 3;
          g.strokeStyle = sel === n.id ? '#ffffff' : st === 'owned' ? '#f0c860' : st === 'buyable' ? '#ffcf4a' : '#6b7587';
          if (st === 'buyable' && sel !== n.id) g.setLineDash([6, 4]);
          g.stroke(); g.setLineDash([]);
          g.globalAlpha = st === 'poor' ? 0.55 : 1;
          if (n.eff.unlock) {
            const spr = sprite(n.eff.unlock, '#2f6fdf'), k = (r * 1.7) / Math.max(spr.width, spr.height);
            g.drawImage(spr, x - spr.width * k / 2, y - spr.height * k * 0.62, spr.width * k, spr.height * k);
          } else {
            g.font = `${Math.round(r * 0.95)}px system-ui`; g.fillStyle = '#fff'; g.fillText(nodeIcon(n), x, y + 1);
          }
          g.globalAlpha = 1;
          if (st !== 'owned') {
            g.font = `bold ${Math.round(Math.max(11, r * 0.55))}px system-ui`;
            g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(n.cost + '✨', x, y + r + 10);
            g.fillStyle = st === 'buyable' ? '#ffd866' : '#aab3c2'; g.fillText(n.cost + '✨', x, y + r + 10);
          }
        }
      }
      // Petite animation (les points achetables brillent) tant que l'arbre est affiché.
      const loop = now => {
        if (closed || !cv.isConnected) { closed = true; window.removeEventListener('keydown', onKey, true); return; }
        draw(now); raf = requestAnimationFrame(loop);
      };

      // Fiche du bas : ce que fait l'amélioration, puis « Acheter » et « Quitter ».
      function showInfo() {
        hint.classList.toggle('bt-hidden', !!sel);
        sheet.classList.toggle('bt-open', !!sel);
        if (!sel) return;
        sheet.replaceChildren();
        const n = nodeById(sel), st = nodeState(p, sel), br = BRANCHES.find(b => b.id === n.br);
        const ico = el('div', 'bt-sico');
        if (n.eff.unlock) {
          const c = document.createElement('canvas'); c.width = c.height = 96;
          const spr = sprite(n.eff.unlock, '#2f6fdf'), k = 96 / Math.max(spr.width, spr.height);
          c.getContext('2d').drawImage(spr, (96 - spr.width * k) / 2, 96 - spr.height * k, spr.width * k, spr.height * k);
          ico.append(c);
        } else ico.textContent = nodeIcon(n) || '★';
        const tt = el('div');
        tt.append(el('div', 'bt-who', n.name), el('div', 'bt-role', 'Branche : ' + br.name));
        const shead = el('div', 'bt-shead'); shead.append(ico, tt);
        const state = st === 'owned' ? '✓ Déjà acquise.'
          : st === 'buyable' ? `Coût : ${n.cost} ✨ (vous avez ${p.glory} ✨).`
          : `Coût : ${n.cost} ✨. Il vous manque ${n.cost - p.glory} ✨ : gagnez des batailles et des étoiles.`;
        sheet.append(shead, el('p', null, n.desc), el('div', 'bt-sstate', state));
        const row = el('div', 'bt-end');
        if (st !== 'owned') {
          const b = btn(`Acheter · ${n.cost} ✨`, 'bt-primary', () => {
            if (buy(p, n.id)) { h.save(p); ui.toast(`${n.name} : acquise !`); showInfo(); }
            else ui.toast('Pas assez de gloire : gagnez des batailles et des étoiles.');
          });
          if (st !== 'buyable') b.disabled = true;
          row.append(b);
        }
        row.append(btn('Quitter', '', () => { sel = null; showInfo(); }));
        sheet.append(row);
      }

      // Toucher un point : le sélectionner. Toucher le vide : fermer la fiche. Glisser : déplacer l'arbre (zoomé). Molette : zoom.
      let drag = null;
      cv.addEventListener('pointerdown', ev => {
        try { cv.setPointerCapture(ev.pointerId); } catch {}
        drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, lx: ev.clientX, ly: ev.clientY, moved: false };
      });
      cv.addEventListener('pointermove', ev => {
        if (!drag || ev.pointerId !== drag.id) return;
        if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > 8) drag.moved = true;
        if (drag.moved && zoom > 1) { panX += ev.clientX - drag.lx; panY += ev.clientY - drag.ly; }
        drag.lx = ev.clientX; drag.ly = ev.clientY;
      });
      cv.addEventListener('pointerup', ev => {
        if (!drag || ev.pointerId !== drag.id) return;
        const moved = drag.moved; drag = null;
        if (moved || !geo) return;
        const rc = cv.getBoundingClientRect(), x = ev.clientX - rc.left, y = ev.clientY - rc.top, r = R() + 10;
        let best = null, bd = r * r;
        for (const n of geo.vis) { const [nx, ny] = pos(n), d = (nx - x) ** 2 + (ny - y) ** 2; if (d <= bd) { bd = d; best = n.id; } }
        sel = best; showInfo();
      });
      cv.addEventListener('pointercancel', () => { drag = null; });
      cv.addEventListener('wheel', ev => { ev.preventDefault(); setZoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
      raf = requestAnimationFrame(loop);
      // On ouvre directement la fiche du premier point achetable, s'il y en a un.
      const first = NODES.find(n => nodeState(p, n.id) === 'buyable');
      sel = first ? first.id : null;
      showInfo();
    }, true, 'full');
  }

  // ---------- Après la bataille ----------
  function win(i, r, retry) {
    const L = LEVELS[i];
    const summary = () => { ui.setBackdrop('dawn'); ui.showPanel(box => {
      box.append(el('h2', null, `🏆 Victoire — ${L.title}`));
      box.append(el('div', 'bt-stats bt-bigstars', starText(r.stars)));
      const gains = [];
      if (r.gold) gains.push(`+${r.gold} crédits au trésor`);
      if (r.glory) gains.push(`+${r.glory} ✨ gloire`);
      box.append(el('p', null, gains.length ? 'Récompense : ' + gains.join(', ') + '.'
        : 'Pas de nouvelle récompense : faites mieux que votre meilleur score pour gagner de la gloire.'));
      const last = i === LEVELS.length - 1;
      end(box, [{ label: 'Rejouer', onClick: retry },
        { label: last && r.first ? 'Épilogue' : 'Continuer', primary: true, onClick: () => (last && r.first ? dialogue(EPILOGUE, hub, 'Épilogue', 'dawn') : hub()) }]);
    }); };
    if (r.first) dialogue(L.post, summary, `🏆 Victoire — ${L.title}`, 'dawn'); else summary();
  }

  function loss(i, retry) {
    const L = LEVELS[i];
    ui.setBackdrop('night');
    ui.showPanel(box => {
      box.append(el('h2', null, `💀 Défaite — ${L.title}`));
      box.append(el('p', null, 'Vos troupes se replient. Changez votre placement, essayez d’autres troupes, ou faites grandir votre arbre de compétences avant de retenter.'));
      end(box, [{ label: '← Camp', onClick: hub }, { label: '🌳 Arbre', onClick: () => tree(() => loss(i, retry)) },
        { label: 'Réessayer', primary: true, onClick: retry }]);
    });
  }

  return { menu, hub, brief, tree, win, loss };
}
