// game.js — Chef d'orchestre côté navigateur : relie la session (solo/hôte/client), le dessin, l'interface et les commandes.
// Le solo est un hôte sans autre joueur : il passe par exactement le même code que le multijoueur.

import { UNITS, UNIT_ORDER, TICK_MS, TICK_RATE, BATTLE_MAX_TICKS, generateMap } from './rules.js';
const previewMap = l => generateMap(l.seed, l.mapType);
import { unitAt, spent, countUnits, canOrder, MAX_PATH } from './sim.js';
import { loadProgress, levelParams, starsFor, recordWin, LEVELS, nextLevel } from './campaign.js';
import { createCampaignScreens } from './campui.js';
import { createHost, createClient } from './net.js';
import { createRenderer } from './render.js';
import { createUI } from './ui.js';

function randomSeed() {
  const a = new Uint32Array(1);
  (globalThis.crypto || window.crypto).getRandomValues(a);
  return a[0] % 1000000;
}

const STATUS_TEXT = { online: 'en ligne', unstable: 'connexion instable', offline: 'déconnecté', left: 'parti' };

export async function startGame(ctx) {
  const root = document.createElement('div');
  root.className = 'bt-root';
  ctx.mount.appendChild(root);
  const canvas = document.createElement('canvas');
  root.appendChild(canvas);
  const renderer = createRenderer(canvas);

  const solo = ctx.players.length <= 1;
  const session = ctx.isHost ? createHost(ctx) : createClient(ctx);
  const nameOf = fp => (ctx.players.find(p => p.fp === fp) || { name: 'Joueur' }).name;
  const statusOf = new Map(ctx.players.map(p => [p.fp, 'online']));

  let speed = 1, acc = 0, last = performance.now(), raf = 0, destroyed = false, active = false;
  let selType = 'fantassin', selUnit = 0, drag = null, ghost = null, hudTimer = 0;
  let brush = false;       // pinceau : glisser pose une troupe par case
  let tracing = null;      // tracé d'un chemin en cours : { id, pts: [[x, y], …] }
  let panel = '';          // fenêtre affichée : '', 'title', 'camp', 'lobby', 'wait', 'result', 'pause', 'hostLeft'
  let scene = 'title';     // ce que l'hôte a choisi à l'écran titre : 'camp', 'free' ou 'online'
  let progress = null;     // progression de la campagne (sauvegardée sous la clé 'campagne')

  const ui = createUI(root, {
    onCardDown, onRemove, onClear, onReady, onSpeed, onSkip, onMenu,
    onLobby: (k, v) => { session.setLobby({ [k]: v }); if (k === 'mapType') { renderer.setMap(previewMap(session.lobby)); renderer.resetView(); } },
    onZoom: f => renderer.zoomAt(f, canvas.clientWidth / 2, canvas.clientHeight / 2),
    onResetView: () => renderer.resetView(),
    onStart: () => { session.newMatch(false, { onlyMe: scene === 'free' }); },
    onNewMap: () => { session.setLobby({ seed: randomSeed() }); renderer.setMap(previewMap(session.lobby)); showLobby(); },
    onResume: resumeSaved,
    onBrush: () => { brush = !brush; ui.toast(brush ? '🖌 Pinceau : glissez dans votre zone pour poser des troupes.' : 'Pinceau rangé : glisser déplace la carte.'); refresh(); },
    onOrder, onDeselect: () => { selUnit = 0; tracing = null; refresh(); }, onBarResize: relayoutSoon,
    onFullscreen: () => (isFull() ? exitFull() : enterFull()),
  });

  // ---------- Plein écran ----------
  // Le jeu demande le plein écran dès son lancement. Les navigateurs ne l'acceptent qu'après un geste du joueur :
  // si la première demande est refusée, on réessaie au premier toucher ou clic dans le jeu (une seule fois).
  // Le bouton ⛶ en haut à droite permet ensuite d'entrer ou de sortir. Sans plein écran possible (iPhone), il est masqué.
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const fsAvail = !!(root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled !== false || document.webkitFullscreenEnabled);
  const isFull = () => fsEl() === root;
  let fsAuto = true;
  function enterFull() {
    if (!fsAvail || isFull()) return;
    try {
      const r = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen();
      if (r && r.catch) r.catch(() => {});
    } catch {}
  }
  function exitFull() {
    try {
      const r = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen && document.webkitExitFullscreen();
      if (r && r.catch) r.catch(() => {});
    } catch {}
  }
  const onFsChange = () => { if (isFull()) fsAuto = false; ui.setFullscreen(fsAvail, isFull()); relayoutSoon(); };
  const onFirstGesture = () => {
    root.removeEventListener('click', onFirstGesture, true);
    root.removeEventListener('pointerup', onFirstGesture, true);
    if (fsAuto && !destroyed) { fsAuto = false; enterFull(); }
  };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  root.addEventListener('click', onFirstGesture, true);
  root.addEventListener('pointerup', onFirstGesture, true);
  ui.setFullscreen(fsAvail, false);
  enterFull();

  const campUI = createCampaignScreens(ui, {
    progress: () => progress,
    save: p => { progress = p; try { Promise.resolve(ctx.save('campagne', p)).catch(() => {}); } catch {} },
    play: i => playLevel(i, false),
    title: () => showTitle(),
    preview: i => { const L = LEVELS[i]; if (L) { renderer.setMap(generateMap(L.seed, L.map, L.theme)); renderer.resetView(); } },
  });
  function openCamp(fn) { scene = 'camp'; panel = 'camp'; ui.setIdle(); fn(); }
  function playLevel(i, keepArmy) {
    if (!progress) return;
    session.newMatch(keepArmy, { onlyMe: true, params: levelParams(progress, i) });
  }

  const view = () => session.view;
  const myIndex = () => session.myIndex;

  // ---------- Réactions aux événements de la session ----------

  session.on('new', () => {
    const m = view();
    selUnit = 0; tracing = null; speed = 1; acc = 0; renderer.clearEffects();
    if (m) {
      renderer.setMap(m.map);
      closePanel();
      const bot = m.botInfo.find(Boolean);
      const me = m.players[myIndex()];
      if (me && me.allowed && !me.allowed.includes(selType)) selType = me.allowed[0];
      if (m.params.camp) { scene = 'camp'; if (me) ui.toast(`Face à vous : ${bot}.`); }
      else if (bot && myIndex() >= 0) ui.toast(`L'ennemi a choisi une armée « ${bot} ».`);
      if (myIndex() < 0) ui.toast('Vous regardez la partie.');
    }
    refresh(); relayoutSoon();
  });
  session.on('start', () => { selUnit = 0; tracing = null; acc = 0; drag = null; ghost = null; refresh(); relayoutSoon(); });
  session.on('events', evs => { const m = view(); if (m && m.battle) renderer.addEvents(evs, m.battle, performance.now()); });
  session.on('notice', t => ui.toast(t));
  session.on('change', () => { refresh(); if (panel === 'lobby' || panel === 'wait') refreshLobby(); });
  session.on('progress', (i, n) => { if (n > 1) ui.toast(`Chargement de la partie… ${Math.round(i * 100 / n)} %`); });
  session.on('status', (fp, st) => {
    if (fp === ctx.me.fp) return;
    const before = statusOf.get(fp); statusOf.set(fp, st);
    if (before !== st) ui.toast(`${nameOf(fp)} : ${STATUS_TEXT[st] || st}`);
  });
  session.on('hostLeft', () => {
    panel = 'hostLeft';
    ui.showWaiting({ title: 'Partie terminée', text: 'L’hôte a quitté la partie. Elle est sauvegardée chez lui : il pourra la reprendre plus tard.',
      buttons: [{ label: 'Quitter', primary: true, onClick: () => ctx.leave() }] });
  });

  // ---------- Fenêtres ----------

  function closePanel() { panel = ''; ui.hidePanel(); }

  function lobbyPlayers() {
    return ctx.players.map((p, i) => ({ name: p.name, icon: i === 0 ? '👑' : '👤',
      note: p.fp === ctx.me.fp ? 'vous' : STATUS_TEXT[statusOf.get(p.fp)] }));
  }

  // Écran titre (hôte et solo) : campagne, mode libre, en ligne.
  function showTitle() {
    if (!ctx.isHost) { showClientWait(); return; }
    panel = 'title';
    ui.setIdle();
    const m = view();
    if (!m || m.phase !== 'battle') { renderer.setMap(previewMap(session.lobby)); renderer.resetView(); }
    const others = ctx.players.length - 1;
    const nx = progress ? nextLevel(progress) : 0;
    ui.showTitle({ choices: [
      { icon: '📜', label: 'Campagne', primary: true,
        note: progress ? `Reprendre : bataille ${nx + 1} — ${LEVELS[nx].title}` : `Une histoire en ${LEVELS.length} batailles. Débloquez des troupes et améliorez votre armée.`,
        onClick: () => openCamp(progress ? campUI.hub : campUI.menu) },
      { icon: '⚔', label: 'Mode libre', note: 'Une bataille contre les bots : toutes les troupes, le terrain et la taille d’armée de votre choix.',
        onClick: () => { scene = 'free'; showLobby(); } },
      { icon: '🌐', label: 'En ligne',
        note: others ? `${others + 1} joueurs dans le salon · ${ctx.mode === 'duel' ? 'joueurs contre joueurs' : 'alliés contre bots'}.`
          : 'Jouez avec vos amis : invitez-les depuis Table ronde, ils apparaîtront ici.',
        onClick: () => { scene = 'online'; showLobby(); } },
    ] });
  }

  async function showLobby() {
    if (!ctx.isHost) { showClientWait(); return; }
    let canResume = false;
    try { const s = await ctx.load('partie'); canResume = !!(s && s.params && !s.params.camp); } catch {}
    if (destroyed) return;
    panel = 'lobby';
    ui.setIdle();
    const alone = scene === 'free' || solo;
    ui.showLobby(session.lobby, { solo: alone, mode: ctx.mode, players: alone ? null : lobbyPlayers(), canResume, onBack: showTitle,
      note: scene === 'online' && solo ? 'Vous êtes seul dans le salon : invitez des amis depuis Table ronde. En attendant, la partie se joue contre les bots.' : '' });
  }

  function showClientWait() {
    panel = 'wait';
    ui.setIdle();
    const synced = session.synced;
    const l = session.lobby;
    ui.showWaiting({
      title: synced ? 'En attente de l’hôte' : 'Connexion à l’hôte…',
      text: synced ? `${nameOf(ctx.players[0].fp)} prépare la partie${l ? ` (armées de ${l.budget === 'petit' ? 150 : l.budget === 'grand' ? 400 : 250} crédits)` : ''}.`
        : 'Récupération de la partie en cours.',
      players: lobbyPlayers(),
      buttons: [{ label: 'Quitter', onClick: () => ctx.leave() }],
    });
  }

  let lobbyKey = '';
  function refreshLobby() {
    // On ne reconstruit la fenêtre que si son contenu a changé.
    const key = JSON.stringify([session.lobby, session.synced, [...statusOf]]);
    if (key === lobbyKey) return;
    lobbyKey = key;
    if (panel === 'wait') showClientWait();
    else if (panel === 'lobby' && !solo && scene === 'online') showLobby();
  }

  function showResult() {
    const m = view();
    panel = 'result';
    const r = m.result;
    const me = m.players[myIndex()];
    const myTeam = me ? me.team : 0;
    if (m.params.camp && me && ctx.isHost && progress) {
      // Bataille de campagne : récompense (une seule fois par étoile gagnée), puis récit.
      const i = m.params.camp.level, retry = () => playLevel(i, true);
      panel = 'camp';
      if (r.winner === myTeam) {
        const res = recordWin(progress, i, starsFor(m.battle.units, myTeam));
        if (res.glory || res.gold) { try { Promise.resolve(ctx.save('campagne', progress)).catch(() => {}); } catch {} }
        campUI.win(i, res, retry);
      } else campUI.loss(i, retry);
      return;
    }
    const title = !me ? '⚔ Bataille terminée' : r.winner === -1 ? '🤝 Égalité' : r.winner === myTeam ? '🏆 Victoire !' : '💀 Défaite…';
    const camp = t => m.players.filter(p => p.team === t).map(p => p.name).join(' et ');
    const why = r.reason === 'anéantissement' ? (r.winner === -1 ? 'Les deux armées sont anéanties.'
        : me && r.winner !== myTeam ? 'Votre armée est anéantie.' : `L’armée de ${camp(1 - r.winner)} est anéantie.`)
      : r.reason === 'tours' ? 'Plus aucune troupe ne peut attaquer : le camp le plus solide l’emporte.'
      : 'Temps écoulé : le camp dont l’armée restante vaut le plus l’emporte.';
    const text = `${why} Survivants : ${r.alive[myTeam]} dans votre camp, ${r.alive[1 - myTeam]} en face.`;
    const buttons = ctx.isHost
      ? [{ label: 'Menu', onClick: () => { session.setLobby({ seed: randomSeed() }); showTitle(); } },
         { label: 'Nouvelle partie', onClick: () => { session.setLobby({ seed: randomSeed() }); renderer.setMap(previewMap(session.lobby)); showLobby(); } },
         { label: 'Revanche (même carte, mêmes armées)', primary: true, onClick: () => session.newMatch(true, { onlyMe: scene === 'free' }) }]
      : [{ label: 'Quitter', onClick: () => ctx.leave() }, { label: 'Voir la carte', onClick: closePanel }];
    ui.showResult({ title, text: ctx.isHost || solo ? text : text + ' L’hôte va relancer une partie.', buttons });
  }

  async function resumeSaved() {
    try {
      const s = await ctx.load('partie');
      if (!session.restore(s)) throw new Error('vide');
    } catch { ui.toast('Impossible de reprendre cette partie.'); }
  }

  // ---------- Barres du haut et du bas ----------

  function refresh() {
    const m = view();
    if (!m) return;
    const p = myIndex();
    if (m.phase === 'placement') {
      if (p < 0) {
        ui.setBattle({ seconds: BATTLE_MAX_TICKS / TICK_RATE, counts: [0, 0], speed, canControlSpeed: false });
        return;
      }
      const ready = session.ready;
      const humans = m.players.map((pl, i) => i).filter(i => !m.players[i].bot);
      const nReady = humans.filter(i => ready[i]).length;
      let waiting = null;
      if (humans.length > 1) waiting = ready[p] ? `Prêt ! En attente des autres (${nReady}/${humans.length})` : `Placez vos troupes — prêts : ${nReady}/${humans.length}`;
      if (!ctx.isHost && session.pendingCount) waiting = (waiting || 'Placez vos troupes') + ' ⏳';
      const pl = m.players[p];
      const su = selUnit ? m.units.find(u => u.id === selUnit) : null;
      if (selUnit && !su) { selUnit = 0; tracing = null; }
      ui.setPlacement({ spent: spent(m, p), budget: pl.budget, selType, selUnit, ready: ready[p], waiting,
        allowed: pl.allowed || null, count: countUnits(m, p), cap: pl.maxUnits || 0, up: pl.mod || null,
        order: su ? su.o || null : null, canHold: canOrder(pl, 'hold'), canPath: canOrder(pl, 'path'),
        mobile: su ? UNITS[su.type].speed > 0 : true, tracing: !!tracing, selName: su ? UNITS[su.type].name : '', brush });
    } else {
      const counts = [0, 0];
      const myTeam = p >= 0 ? m.players[p].team : 0;
      if (m.battle) for (const u of m.battle.units) if (u.alive) counts[u.team === myTeam ? 0 : 1]++;
      const ticks = m.battle ? m.battle.tick : 0;
      ui.setBattle({ seconds: (BATTLE_MAX_TICKS - ticks) / TICK_RATE, counts, speed, canControlSpeed: solo && m.phase === 'battle' });
    }
  }

  // ---------- Boutons ----------

  function submit(a, quiet) {
    const r = session.submit(a);
    if (!r.ok && !quiet) ui.toast(r.err);
    refresh();
    return r.ok;
  }
  function onRemove() { if (selUnit) { submit({ a: 'remove', id: selUnit }); selUnit = 0; tracing = null; refresh(); } }
  // Ordres : « tenir » s'applique tout de suite ; « tracer » attend que le joueur dessine la flèche sur la carte.
  function onOrder(o) {
    if (!selUnit) return;
    if (o && o.k === 'path') { tracing = tracing ? null : { id: selUnit, pts: [] }; refresh(); return; }
    tracing = null;
    if (submit({ a: 'order', id: selUnit, o })) ui.toast(o ? `Ordre : tenir la position ${o.s} s.` : 'Ordre annulé.');
  }
  // Réduit un tracé à MAX_PATH points au plus, régulièrement répartis (le dernier est toujours gardé).
  function simplifyPath(pts) {
    if (pts.length <= MAX_PATH) return pts;
    const out = [];
    for (let i = 0; i < MAX_PATH; i++) out.push(pts[Math.round(i * (pts.length - 1) / (MAX_PATH - 1))]);
    return out;
  }
  function onClear() { submit({ a: 'clear' }); selUnit = 0; refresh(); }
  function onReady() { const m = view(); if (m && myIndex() >= 0) submit({ a: 'ready', v: !session.ready[myIndex()] }); }
  function onSpeed() { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; refresh(); }
  function onSkip() { if (!solo) return; let n = 0; while (view() && view().phase === 'battle' && n++ < 5000) session.step(); refresh(); }
  function onMenu() {
    const prev = panel;
    panel = 'pause';
    const buttons = [{ label: 'Quitter le jeu', onClick: () => ctx.leave() }];
    if (ctx.isHost) buttons.push({ label: 'Menu principal', onClick: () => showTitle() });
    if (ctx.isHost && scene === 'camp' && progress) buttons.push({ label: 'Retour au camp', onClick: () => openCamp(campUI.hub) });
    buttons.push({ label: 'Continuer', primary: true, onClick: () => {
      closePanel();
      const m = view();
      if (prev === 'title') showTitle();
      else if (prev === 'camp') openCamp(progress ? campUI.hub : campUI.menu);
      else if (prev === 'wait' || prev === 'lobby' || !m) showLobby();
      else if (m.phase === 'result') showResult();
    } });
    ui.showResult({ title: 'Pause', text: solo ? 'La bataille est en pause.' : 'La partie continue pendant ce temps.', buttons });
  }

  // ---------- Souris, doigt et clavier (événements pointer, rien ne dépend du survol) ----------
  // Un doigt : toucher une case pose la troupe choisie ; glisser sur le vide déplace la carte ;
  // glisser une de ses troupes la déplace. Deux doigts : zoom et déplacement. Molette : zoom.

  const pointers = new Map();          // pointerId → { x, y } (coordonnées dans le canvas)
  let pinch = null;                    // { dist, mx, my }

  function local(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function localTile(e) {
    if (ui.isOverBottom(e.clientX, e.clientY)) return null;
    const p = local(e);
    return renderer.screenToTile(p.x, p.y);
  }
  const canEdit = () => { const m = view(); return m && m.phase === 'placement' && myIndex() >= 0 && !panel; };
  const canLook = () => !!view() && !panel;

  function onCardDown(type, e) {
    active = true;
    if (!canEdit()) return;
    selType = type; selUnit = 0;
    drag = { kind: 'card', type, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, armed: false };
    refresh();
  }

  function startPinch() {
    const [a, b] = [...pointers.values()];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    drag = null; ghost = null;
  }

  function onCanvasDown(e) {
    active = true;
    if (!canLook()) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 2) { startPinch(); return; }
    if (pointers.size > 2) return;
    const p = local(e);
    const m = view();
    const tile = canEdit() ? localTile(e) : null;
    if (tracing && canEdit()) {
      drag = { kind: 'trace', pointerId: e.pointerId };
      tracing.pts = [];
      if (tile) addTracePoint(tile);
      return;
    }
    const u = tile && unitAt(m, tile.x, tile.y);
    if (brush && tile && !selUnit && !(u && u.owner !== myIndex())) {
      drag = { kind: 'brush', pointerId: e.pointerId, last: tile };
      if (!u) submit({ a: 'place', type: selType, x: tile.x, y: tile.y });
      return;
    }
    if (u && u.owner === myIndex()) {
      drag = { kind: 'unit', id: u.id, type: u.type, start: tile, moved: false, pointerId: e.pointerId };
    } else {
      // Toucher simple (pose ou déplacement) ou glisser pour déplacer la carte : on décide au relâchement.
      drag = { kind: 'tap', tile, enemy: u && u.owner !== myIndex() ? u : null, pointerId: e.pointerId, x0: p.x, y0: p.y, lx: p.x, ly: p.y, panning: false };
    }
  }

  function onPointerMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, local(e));
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      renderer.panBy(mx - pinch.mx, my - pinch.my);
      renderer.zoomAt(dist / pinch.dist, mx, my);
      pinch = { dist, mx, my };
      return;
    }
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.kind === 'trace') { const t = localTile(e); if (t && tracing) addTracePoint(t); return; }
    if (drag.kind === 'brush') {
      const t = localTile(e);
      if (!t || !canEdit() || (t.x === drag.last.x && t.y === drag.last.y)) return;
      // Toutes les cases entre le point précédent et celui-ci (le doigt peut aller plus vite qu'une case par image).
      const n = Math.max(Math.abs(t.x - drag.last.x), Math.abs(t.y - drag.last.y));
      for (let i = 1; i <= n; i++) {
        const x = Math.round(drag.last.x + (t.x - drag.last.x) * i / n), y = Math.round(drag.last.y + (t.y - drag.last.y) * i / n);
        if (!unitAt(view(), x, y) && !session.check({ a: 'place', type: selType, x, y })) submit({ a: 'place', type: selType, x, y }, true);
      }
      drag.last = t;
      return;
    }
    if (drag.kind === 'tap') {
      const p = local(e);
      if (!drag.panning && Math.hypot(p.x - drag.x0, p.y - drag.y0) > 8) drag.panning = true;
      if (drag.panning) { renderer.panBy(p.x - drag.lx, p.y - drag.ly); drag.lx = p.x; drag.ly = p.y; }
      return;
    }
    if (!canEdit()) return;
    const tile = localTile(e);
    if (drag.kind === 'card') {
      if (!drag.armed && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.armed = true;
      ghost = tile && drag.armed ? { type: drag.type, x: tile.x, y: tile.y, ok: !session.check({ a: 'place', type: drag.type, x: tile.x, y: tile.y }) } : null;
    } else if (drag.kind === 'unit') {
      if (tile && (tile.x !== drag.start.x || tile.y !== drag.start.y)) drag.moved = true;
      if (drag.moved) ghost = tile ? { type: drag.type, x: tile.x, y: tile.y, ok: !session.check({ a: 'move', id: drag.id, x: tile.x, y: tile.y }) } : null;
    }
  }

  function onPointerUp(e) {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag; drag = null; ghost = null;
    if (d.kind === 'trace') {
      if (!tracing) return;
      const id = tracing.id, su = view().units.find(u => u.id === id);
      let pts = tracing.pts.filter(q => !su || q[0] !== su.x || q[1] !== su.y);
      tracing = null;
      if (!pts.length) { ui.toast('Chemin trop court : glissez le doigt plus loin.'); refresh(); return; }
      pts = simplifyPath(pts);
      if (submit({ a: 'order', id, o: { k: 'path', pts } })) ui.toast('Ordre : suivre le chemin tracé.');
      return;
    }
    if (d.kind === 'tap') {
      if (d.panning || !canEdit()) return;
      if (d.enemy) { ui.toast(`${view().players[d.enemy.owner].name} : ${UNITS[d.enemy.type].name}`); return; }
      if (!d.tile) { selUnit = 0; refresh(); return; }
      if (selUnit) { submit({ a: 'move', id: selUnit, x: d.tile.x, y: d.tile.y }); selUnit = 0; refresh(); }
      else submit({ a: 'place', type: selType, x: d.tile.x, y: d.tile.y });
      return;
    }
    if (!canEdit()) return;
    const tile = localTile(e);
    if (d.kind === 'card' && tile && d.armed) {
      submit({ a: 'place', type: d.type, x: tile.x, y: tile.y });
    } else if (d.kind === 'unit') {
      if (!d.moved) { selUnit = selUnit === d.id ? 0 : d.id; tracing = null; refresh(); }
      else if (ui.isOverBottom(e.clientX, e.clientY)) { submit({ a: 'remove', id: d.id }); selUnit = 0; refresh(); }
      else if (tile) { submit({ a: 'move', id: d.id, x: tile.x, y: tile.y }); selUnit = 0; refresh(); }
    }
  }

  function addTracePoint(t) {
    const last = tracing.pts[tracing.pts.length - 1];
    if (last && last[0] === t.x && last[1] === t.y) return;
    if (tracing.pts.length < 200) tracing.pts.push([t.x, t.y]);
  }

  function onPointerCancel(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && e.pointerId === drag.pointerId) { drag = null; ghost = null; }
  }
  function onWindowDown(e) { if (!root.contains(e.target)) active = false; }

  function onWheel(e) {
    if (!canLook()) return;
    e.preventDefault();
    const p = local(e);
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) renderer.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
    else renderer.panBy(-e.deltaX, 0);
  }

  function onKey(e) {
    if (!active || (e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) return;
    if (e.key === '+' || e.key === '=') { renderer.zoomAt(1.2, canvas.clientWidth / 2, canvas.clientHeight / 2); return; }
    if (e.key === '-') { renderer.zoomAt(1 / 1.2, canvas.clientWidth / 2, canvas.clientHeight / 2); return; }
    if (e.key === '0') { renderer.resetView(); return; }
    if (!canEdit()) return;
    const n = e.key === '0' ? 10 : Number(e.key);
    const pl = view().players[myIndex()], list = pl.allowed || UNIT_ORDER;
    if (n >= 1 && n <= list.length) { selType = list[n - 1]; selUnit = 0; refresh(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') onRemove();
    else if (e.key === 'Escape') { selUnit = 0; tracing = null; refresh(); }
    else if (e.key === 'Enter') onReady();
  }

  canvas.addEventListener('pointerdown', onCanvasDown);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('pointerdown', onWindowDown, true);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKey);
  root.addEventListener('contextmenu', e => e.preventDefault());
  // Safari (iPad) : empêche le zoom de la page entière quand on pince la carte.
  const noGesture = e => e.preventDefault();
  root.addEventListener('gesturestart', noGesture);

  // ---------- Taille de l'écran ----------

  function relayout() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    const ins = ui.insets();
    renderer.resize(w, h, ins.top, ins.bottom);
  }
  let relayoutPending = false;
  function relayoutSoon() { if (!relayoutPending) { relayoutPending = true; requestAnimationFrame(() => { relayoutPending = false; relayout(); }); } }
  const ro = new ResizeObserver(relayoutSoon);
  ro.observe(root);

  // ---------- Boucle d'animation (60 images/s ; la simulation avance à 20 étapes/s) ----------

  function frame(now) {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(250, now - last); last = now;
    session.update();
    const m = view();
    const paused = solo && panel === 'pause';
    if (m && m.phase === 'battle' && !paused) {
      acc += dt * speed;
      let n = 0;
      while (acc >= TICK_MS && n++ < 40) { session.step(); acc -= TICK_MS; if (view().phase !== 'battle') break; }
      if (now - hudTimer > 250) { hudTimer = now; refresh(); }
    } else acc = 0;
    if (m && m.phase === 'result' && !panel) { refresh(); showResult(); }
    const hide = m && m.phase === 'placement' && m.params.mode === 'duel';
    renderer.draw({ match: m, myIndex: myIndex(), now, alpha: Math.min(1, acc / TICK_MS), selUnit, tracing,
      ghost, drag: drag && drag.kind === 'unit' && drag.moved ? drag : null, hideEnemies: hide });
  }

  // ---------- Démarrage ----------

  if (ctx.isHost) {
    session.setLobby({ seed: randomSeed() });
    try { progress = loadProgress(await ctx.load('campagne')); } catch {}
    let resumed = false;
    if (ctx.resume) { try { resumed = session.restore(await ctx.load('partie')); } catch {} }
    if (resumed && view() && view().params.camp) scene = 'camp';
    else if (resumed) scene = solo ? 'free' : 'online';
    if (!resumed) { renderer.setMap(previewMap(session.lobby)); }
    relayout();
    if (!resumed) showTitle();
  } else {
    renderer.setMap(generateMap(0, 'vierge'));
    relayout();
    showClientWait();
  }
  raf = requestAnimationFrame(frame);

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (ctx.isHost) { try { session.end(); } catch {} }
      cancelAnimationFrame(raf);
      ro.disconnect();
      ui.destroy();
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      if (isFull()) exitFull();
      window.removeEventListener('pointerdown', onWindowDown, true);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('wheel', onWheel);
      root.remove();
    },
  };
}
