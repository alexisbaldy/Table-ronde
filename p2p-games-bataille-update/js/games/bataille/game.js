// game.js — Chef d'orchestre côté navigateur : relie la session (solo/hôte/client), le dessin, l'interface et les commandes.
// Le solo est un hôte sans autre joueur : il passe par exactement le même code que le multijoueur.

import { UNITS, UNIT_ORDER, TICK_MS, TICK_RATE, BATTLE_MAX_TICKS, BUDGETS, DEFENSE, GIANT_MAPS, STRATEGIES, generateMap } from './rules.js';
// Nom de stratégie d'un bot → phrase pour le joueur (« ordre napoléonien : tireurs en longues rangées… »).
const stratText = name => { const st = STRATEGIES.find(x => x.name === name); return st ? `« ${name} » : ${st.desc}` : `« ${name} »`; };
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

const NO_WALLS = UNIT_ORDER.filter(t => !UNITS[t].wall);   // hors défense du royaume, pas de murs
const STATUS_TEXT = { online: 'en ligne', unstable: 'connexion instable', offline: 'déconnecté', left: 'parti' };

export async function startGame(ctx) {
  const root = document.createElement('div');
  root.className = 'bt-root';
  ctx.mount.appendChild(root);
  const canvas = document.createElement('canvas');
  root.appendChild(canvas);
  const renderer = createRenderer(canvas);
  if (typeof location !== 'undefined' && /[?&]debug\b/.test(location.search)) window.__bt = renderer;   // essais automatiques (dev.html?debug)

  const solo = ctx.players.length <= 1;
  const session = ctx.isHost ? createHost(ctx) : createClient(ctx);
  const nameOf = fp => (ctx.players.find(p => p.fp === fp) || { name: 'Joueur' }).name;
  const statusOf = new Map(ctx.players.map(p => [p.fp, 'online']));

  let speed = 1, acc = 0, last = performance.now(), raf = 0, destroyed = false, active = false;
  let selType = 'fantassin', selUnit = 0, drag = null, ghost = null, hudTimer = 0;
  let brush = false;       // pinceau : glisser pose une troupe par case
  let lasso = false;       // sélection multiple : glisser trace un rectangle, toucher ajoute ou retire une troupe
  const group = new Set(); // troupes sélectionnées ensemble (selUnit est la première, celle qui sert de repère)
  function clearSel() { selUnit = 0; group.clear(); tracing = null; }
  // Toutes les troupes sélectionnées (une seule hors sélection multiple).
  const selIds = () => (group.size ? [...group] : selUnit ? [selUnit] : []);
  const boxEl = document.createElement('div');
  boxEl.style.cssText = 'position:absolute;border:2px dashed #ffe14d;background:rgba(255,225,77,0.12);pointer-events:none;display:none;z-index:2;border-radius:4px';
  root.append(boxEl);
  let tracing = null;      // tracé d'un chemin en cours : { id, pts: [[x, y], …] }
  let panel = '';          // fenêtre affichée : '', 'title', 'camp', 'lobby', 'wait', 'result', 'pause', 'hostLeft'
  let scene = 'title';     // ce que l'hôte a choisi à l'écran titre : 'camp', 'free' ou 'online'
  let progress = null;     // progression de la campagne (sauvegardée sous la clé 'campagne')

  const ui = createUI(root, {
    onCardDown, onRemove, onClear, onReady, onSpeed, onSkip, onMenu,
    onLobby: (k, v) => { session.setLobby({ [k]: v }); if (k === 'mapType') { renderer.setMap(previewMap(session.lobby)); renderer.setAnchorLeft(scene === 'defense'); renderer.resetView(); } },
    onZoom: f => renderer.zoomAt(f, canvas.clientWidth / 2, canvas.clientHeight / 2),
    onResetView: () => renderer.resetView(),
    onStart: () => {
      if (scene === 'defense') { startDefense(); return; }
      session.newMatch(false, { onlyMe: scene === 'free' });
    },
    onCastle: () => { if (submit({ a: 'castle' })) { const m = view(); ui.toast(`🏰 Château renforcé (niveau ${m.def.lvl}) : plus de vie, réparation plus rapide.`); } },
    onNewMap: () => { session.setLobby({ seed: randomSeed() }); renderer.setMap(previewMap(session.lobby)); renderer.setAnchorLeft(scene === 'defense'); showLobby(); },
    onResume: resumeSaved,
    onLasso: () => {
      lasso = !lasso; if (lasso) brush = false;
      ui.toast(lasso ? '▭ Sélection : glissez pour entourer des troupes, ou touchez-les une à une.' : 'Sélection multiple rangée.');
      refresh();
    },
    onBrush: () => { brush = !brush; if (brush) { lasso = false; clearSel(); } ui.toast(brush ? '🖌 Pinceau : glissez dans votre zone pour poser des troupes.' : 'Pinceau rangé : glisser déplace la carte.'); refresh(); },
    onOrder, onDeselect: () => { clearSel(); tracing = null; refresh(); }, onBarResize: relayoutSoon,
    onFullscreen: () => (isFull() ? exitFull() : enterFull()),
  });

  // ---------- Plein écran ----------
  // Ordinateur et Android : vrai plein écran du navigateur, demandé au lancement (ou au premier toucher si refusé).
  // iPad et iPhone : « plein écran du jeu ». Le jeu occupe toute la fenêtre de Safari sans passer par le vrai
  // plein écran : Safari y affichait sans cesse « vous semblez taper du texte » et en faisait sortir.
  // Le bouton ⛶ en haut à droite permet d'entrer ou de sortir dans les deux cas.
  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const pseudoFs = apple;
  let pseudoOn = false;
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const fsAvail = pseudoFs || (!!(root.requestFullscreen || root.webkitRequestFullscreen) && (document.fullscreenEnabled !== false || document.webkitFullscreenEnabled));
  const isFull = () => (pseudoFs ? pseudoOn : fsEl() === root);
  function setPseudo(on) {
    pseudoOn = on;
    root.classList.toggle('bt-pseudofs', on);
    document.documentElement.classList.toggle('bt-noscroll', on);
    if (on) { try { window.scrollTo(0, 0); } catch {} }
    ui.setFullscreen(true, on);   // le ResizeObserver de la carte recadre la vue
  }
  let fsAuto = true;
  function enterFull() {
    if (!fsAvail || isFull()) return;
    if (pseudoFs) { setPseudo(true); return; }
    try {
      const r = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen();
      if (r && r.catch) r.catch(() => {});
    } catch {}
  }
  function exitFull() {
    if (pseudoFs) { setPseudo(false); return; }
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
  // Défense du royaume : seul ou à deux (les deux premiers joueurs du salon défendent ensemble).
  function startDefense() {
    const l = session.lobby;
    session.newMatch(false, { onlyMe: solo, params: { seed: l.seed, mode: 'defense', difficulty: l.difficulty, mapType: l.mapType } });
  }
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
    clearSel(); tracing = null; speed = 1; acc = 0; renderer.clearEffects();
    if (m) {
      renderer.setMap(m.map);
      renderer.setAnchorLeft(!!m.def);
      closePanel();
      const bot = m.botInfo.find(Boolean);
      const me = m.players[myIndex()];
      if (me && me.allowed && !me.allowed.includes(selType)) selType = me.allowed[0];
      if (!m.def && UNITS[selType].wall) selType = 'fantassin';
      if (m.params.camp) { scene = 'camp'; if (me) ui.toast(`Face à vous : ${bot}.`); }
      else if (m.def) { scene = 'defense'; ui.toast(`🏰 Vague 1 sur ${DEFENSE.waves} : l’ennemi arrive en ${stratText(bot)}.`); }
      else if (bot && myIndex() >= 0) ui.toast(`L'ennemi adopte la stratégie ${stratText(bot)}.`);
      if (myIndex() < 0) ui.toast('Vous regardez la partie.');
    }
    refresh(); relayoutSoon();
  });
  // Défense : vague repoussée, retour à la préparation.
  session.on('wave', () => {
    const m = view();
    if (!m || !m.def) return;
    clearSel(); drag = null; ghost = null; renderer.clearEffects();
    const L = m.def.last, bot = m.botInfo.find(Boolean);
    if (L && L.retry) ui.toast(`🔥 Le château est tombé à la vague ${L.w} ! On reprend ${L.to === L.w ? 'cette vague' : 'à la vague ' + L.to}, avec l’armée et les crédits de ce moment-là. ${stratText(bot)}.`);
    else if (L) ui.toast(`🏆 Vague ${L.w} repoussée ! Butin +${L.loot} 💰, prime +${L.bonus} 💰. Vague ${m.def.wave} : ${stratText(bot)}.`);
    refresh(); relayoutSoon();
  });
  session.on('start', () => { clearSel(); tracing = null; acc = 0; drag = null; ghost = null; refresh(); relayoutSoon(); });
  session.on('events', evs => {
    const m = view();
    if (!m || !m.battle) return;
    renderer.addEvents(evs, m.battle, performance.now());
    // Le roi : annonce du héros au début, puis sa rage quand le roi tombe. (Noms affichés par textContent.)
    for (const e of evs) {
      if (e.k === 'fusion') { ui.toast(e.owner === myIndex() ? '⚡ Fusion ! Vos trois soldats ne font plus qu’un : Son Goku entre dans la bataille !' : '⚡ Fusion ! Un guerrier légendaire entre dans la bataille !'); continue; }
      if (e.k !== 'hero' && e.k !== 'rage') continue;
      const pl = m.players[e.owner], h = m.battle.units.find(u => u.id === e.id);
      const who = e.owner === myIndex() ? 'Votre roi' : `Le roi de ${pl ? pl.name : 'l’ennemi'}`;
      if (e.k === 'hero') ui.toast(`👑 ${who} fait d’un ${h ? UNITS[h.type].name.toLowerCase() : 'soldat'} son héros !`);
      else ui.toast(`⚡ ${who} est tombé : le héros se déchaîne !`);
    }
  });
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
    if (!m || m.phase !== 'battle') { renderer.setMap(previewMap(session.lobby)); renderer.setAnchorLeft(scene === 'defense'); renderer.resetView(); }
    const others = ctx.players.length - 1;
    const nx = progress ? nextLevel(progress) : 0;
    ui.showTitle({ choices: [
      { icon: '📜', label: 'Campagne', primary: true,
        note: progress ? `Reprendre : bataille ${nx + 1} — ${LEVELS[nx].title}` : `Une histoire en ${LEVELS.length} batailles. Débloquez des troupes et améliorez votre armée.`,
        onClick: () => openCamp(progress ? campUI.hub : campUI.menu) },
      { icon: '⚔', label: 'Mode libre', note: 'Une bataille contre les bots : toutes les troupes, le terrain et la taille d’armée de votre choix.',
        onClick: () => { scene = 'free'; showLobby(); } },
      { icon: '🏰', label: 'Défense du royaume',
        note: `Protégez votre château contre ${DEFENSE.waves} vagues ennemies : murs, troupes, renforts.` + (others ? ' À deux, dans le même camp.' : ''),
        onClick: () => { scene = 'defense'; if (GIANT_MAPS.includes(session.lobby.mapType)) session.setLobby({ mapType: 'aleatoire' }); showLobby(); } },
      { icon: '🌐', label: 'En ligne',
        note: others ? `${others + 1} joueurs dans le salon · ${ctx.mode === 'duel' ? 'joueurs contre joueurs' : 'alliés contre bots'}.`
          : 'Jouez avec vos amis : invitez-les depuis Table ronde, ils apparaîtront ici.',
        onClick: () => { scene = 'online'; showLobby(); } },
    ] });
  }

  async function showLobby() {
    if (!ctx.isHost) { showClientWait(); return; }
    let canResume = false;
    try { const s = await ctx.load('partie'); canResume = !!(s && s.params && !s.params.camp && (s.params.mode === 'defense') === (scene === 'defense')); } catch {}
    if (destroyed) return;
    panel = 'lobby';
    ui.setIdle();
    const alone = scene === 'free' || solo;
    renderer.setMap(previewMap(session.lobby)); renderer.setAnchorLeft(scene === 'defense'); renderer.resetView();
    ui.showLobby(session.lobby, { solo: alone, mode: ctx.mode, players: alone ? null : lobbyPlayers(), canResume, onBack: showTitle, defense: scene === 'defense',
      note: scene === 'online' && solo ? 'Vous êtes seul dans le salon : invitez des amis depuis Table ronde. En attendant, la partie se joue contre les bots.' : '' });
  }

  function showClientWait() {
    panel = 'wait';
    ui.setIdle();
    const synced = session.synced;
    const l = session.lobby;
    ui.showWaiting({
      title: synced ? 'En attente de l’hôte' : 'Connexion à l’hôte…',
      text: synced ? `${nameOf(ctx.players[0].fp)} prépare la partie${l && BUDGETS[l.budget] ? ` (armées de ${BUDGETS[l.budget]} crédits)` : ''}.`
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
    else if (panel === 'lobby' && !solo && (scene === 'online' || scene === 'defense')) showLobby();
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
    if (m.def) {
      const won = r.winner === 0;
      const title = won ? '👑 Le royaume est sauvé !' : '🔥 Le château est tombé…';
      const text = won ? `Vous avez repoussé les ${DEFENSE.waves} vagues. Le château tient encore avec ${Math.max(0, m.def.hp).toLocaleString('fr-FR')} points de vie.`
        : `Le château est tombé pendant la vague ${r.wave} sur ${DEFENSE.waves}. Vous avez repoussé ${r.wave - 1} vague${r.wave > 2 ? 's' : ''}.` +
          (m.params.difficulty === 'difficile' ? ' Hardcore : retour à la case départ.' : '');
      const buttons = ctx.isHost
        ? [{ label: 'Menu', onClick: () => { session.setLobby({ seed: randomSeed() }); showTitle(); } },
           { label: 'Rejouer (nouvelle carte)', primary: true, onClick: () => { session.setLobby({ seed: randomSeed() }); scene = 'defense'; showLobby(); } }]
        : [{ label: 'Quitter', onClick: () => ctx.leave() }, { label: 'Voir la carte', onClick: closePanel }];
      ui.showResult({ title, text: ctx.isHost || solo ? text : text + ' L’hôte va relancer une partie.', buttons });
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
         { label: 'Nouvelle partie', onClick: () => { session.setLobby({ seed: randomSeed() }); renderer.setMap(previewMap(session.lobby)); renderer.setAnchorLeft(scene === 'defense'); showLobby(); } },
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
      if (m.def) waiting = `Vague ${m.def.wave}/${DEFENSE.waves} — placez troupes et murs` + (waiting ? ` · ${waiting.replace('Placez vos troupes — ', '')}` : '');
      if (!ctx.isHost && session.pendingCount) waiting = (waiting || 'Placez vos troupes') + ' ⏳';
      const pl = m.players[p];
      if (group.size) {
        const alive = new Set(m.units.filter(u => u.owner === p).map(u => u.id));
        for (const id of [...group]) if (!alive.has(id)) group.delete(id);
        if (!group.has(selUnit)) selUnit = group.size ? group.values().next().value : 0;
        if (group.size === 1) group.clear();
      }
      const su = selUnit ? m.units.find(u => u.id === selUnit) : null;
      if (selUnit && !su) { clearSel(); tracing = null; }
      const nSel = selIds().length;
      const anyMobile = selIds().some(id => { const v = m.units.find(w => w.id === id); return v && UNITS[v.type].speed > 0; });
      ui.setPlacement({ spent: spent(m, p), budget: pl.budget, selType, selUnit, ready: ready[p], waiting,
        allowed: pl.allowed || (m.def ? null : NO_WALLS), count: countUnits(m, p), cap: pl.maxUnits || 0, up: pl.mod || null,
        castle: m.def ? { hp: m.def.hp, max: DEFENSE.maxHp(m.def.lvl), lvl: m.def.lvl, cost: DEFENSE.upgradeCost(m.def.lvl), can: !session.check({ a: 'castle' }) } : null,
        order: su ? su.o || null : null, canHold: canOrder(pl, 'hold'), canPath: canOrder(pl, 'path'),
        totals: m.def ? null : (() => { const t = session.totals; if (!t) return null; const my = pl.team; return { mine: t[my], foe: t[1 - my] }; })(),
        mobile: su ? anyMobile : true, tracing: !!tracing, selName: su ? UNITS[su.type].name : '', brush, lasso, nSel });
    } else {
      const counts = [0, 0];
      const myTeam = p >= 0 ? m.players[p].team : 0;
      if (m.battle) for (const u of m.battle.units) if (u.alive) counts[u.team === myTeam ? 0 : 1]++;
      const ticks = m.battle ? m.battle.tick : 0;
      const c = m.def && m.battle && m.battle.castle;
      ui.setBattle({ seconds: (BATTLE_MAX_TICKS - ticks) / TICK_RATE, counts, speed, canControlSpeed: solo && m.phase === 'battle',
        castle: c ? { hp: Math.max(0, c.hp), max: c.maxHp } : null, wave: m.def ? m.def.wave : 0 });
    }
  }

  // ---------- Boutons ----------

  function submit(a, quiet) {
    const r = session.submit(a);
    if (!r.ok && !quiet) ui.toast(r.err);
    refresh();
    return r.ok;
  }
  function onRemove() {
    const ids = selIds();
    if (!ids.length) return;
    for (const id of ids) submit({ a: 'remove', id }, ids.length > 1);
    clearSel(); refresh();
  }
  // Ordres : « tenir » s'applique tout de suite ; « tracer » attend que le joueur dessine la flèche sur la carte.
  const holdText = s => (s === 60 ? '1 min' : s + ' s');
  function onOrder(o) {
    if (!selUnit) return;
    if (o && o.k === 'path') { tracing = tracing ? null : { id: selUnit, pts: [] }; refresh(); return; }
    tracing = null;
    const ids = selIds();
    if (ids.length === 1) {
      if (submit({ a: 'order', id: selUnit, o })) ui.toast(o ? `Ordre : tenir la position ${holdText(o.s)}.` : 'Ordre annulé.');
      return;
    }
    let ok = 0;
    for (const id of ids) if (!session.check({ a: 'order', id, o }) && submit({ a: 'order', id, o }, true)) ok++;
    ui.toast(o ? `Ordre donné à ${ok} troupe${ok > 1 ? 's' : ''} : tenir la position ${holdText(o.s)}.` : `Ordres annulés (${ok} troupe${ok > 1 ? 's' : ''}).`);
  }
  // Déplace tout le groupe : chaque troupe garde sa place par rapport à la troupe repère.
  // Les troupes de tête bougent d'abord, pour ne pas se gêner entre elles.
  function moveGroup(tile) {
    const m = view(), lead = m.units.find(u => u.id === selUnit);
    if (!lead) return;
    const dx = tile.x - lead.x, dy = tile.y - lead.y;
    const us = selIds().map(id => m.units.find(u => u.id === id)).filter(Boolean)
      .sort((a, b) => (b.x - a.x) * dx + (b.y - a.y) * dy);
    let ok = 0, todo = us;
    for (let pass = 0; pass < 3 && todo.length; pass++) {
      const left = [];
      for (const u of todo) {
        const a = { a: 'move', id: u.id, x: u.x + dx, y: u.y + dy };
        if (!session.check(a) && submit(a, true)) ok++; else left.push(u);
      }
      if (left.length === todo.length) break;
      todo = left;
    }
    ui.toast(todo.length ? `${ok} troupe${ok > 1 ? 's' : ''} déplacée${ok > 1 ? 's' : ''}, ${todo.length} bloquée${todo.length > 1 ? 's' : ''} (hors zone ou case prise).` : `${ok} troupes déplacées.`);
  }
  // Même tracé pour chaque troupe du groupe, décalé de sa place par rapport à la troupe repère.
  function pathGroup(lead, pts) {
    const m = view();
    let ok = 0;
    for (const id of selIds()) {
      const u = m.units.find(v => v.id === id);
      if (!u || !UNITS[u.type].speed) continue;
      const dx = u.x - lead.x, dy = u.y - lead.y;
      let q = pts.map(t => [Math.max(0, Math.min(m.map.w - 1, t[0] + dx)), Math.max(0, Math.min(m.map.h - 1, t[1] + dy))])
        .filter((t, i, arr) => !(t[0] === u.x && t[1] === u.y) && !(i && t[0] === arr[i - 1][0] && t[1] === arr[i - 1][1]));
      if (!q.length) continue;
      const a = { a: 'order', id, o: { k: 'path', pts: q } };
      if (!session.check(a) && submit(a, true)) ok++;
    }
    ui.toast(`Ordre donné à ${ok} troupe${ok > 1 ? 's' : ''} : suivre le chemin tracé.`);
  }
  // Réduit un tracé à MAX_PATH points au plus, régulièrement répartis (le dernier est toujours gardé).
  function simplifyPath(pts) {
    if (pts.length <= MAX_PATH) return pts;
    const out = [];
    for (let i = 0; i < MAX_PATH; i++) out.push(pts[Math.round(i * (pts.length - 1) / (MAX_PATH - 1))]);
    return out;
  }
  function onClear() { submit({ a: 'clear' }); clearSel(); refresh(); }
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
    selType = type; clearSel();
    drag = { kind: 'card', type, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, armed: false };
    refresh();
  }

  function startPinch() {
    const [a, b] = [...pointers.values()];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    drag = null; ghost = null; boxEl.style.display = 'none';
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
    if (lasso && canEdit()) {
      drag = { kind: 'box', pointerId: e.pointerId, x0: p.x, y0: p.y, x1: p.x, y1: p.y, big: false, tile, unit: u && u.owner === myIndex() ? u : null };
      return;
    }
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
    if (drag.kind === 'box') {
      const p = local(e);
      drag.x1 = p.x; drag.y1 = p.y;
      if (!drag.big && Math.hypot(p.x - drag.x0, p.y - drag.y0) > 10) drag.big = true;
      if (drag.big) {
        const r = canvas.getBoundingClientRect(), rr = root.getBoundingClientRect();
        Object.assign(boxEl.style, { display: 'block', left: (r.left - rr.left + Math.min(drag.x0, p.x)) + 'px', top: (r.top - rr.top + Math.min(drag.y0, p.y)) + 'px',
          width: Math.abs(p.x - drag.x0) + 'px', height: Math.abs(p.y - drag.y0) + 'px' });
      }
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
      if (group.size > 1 && su) { pathGroup(su, pts); return; }
      if (submit({ a: 'order', id, o: { k: 'path', pts } })) ui.toast('Ordre : suivre le chemin tracé.');
      return;
    }
    if (d.kind === 'box') { boxEl.style.display = 'none'; if (canEdit()) endBox(d); return; }
    if (d.kind === 'tap') {
      if (d.panning || !canEdit()) return;
      if (d.enemy) { ui.toast(`${view().players[d.enemy.owner].name} : ${UNITS[d.enemy.type].name}`); return; }
      if (!d.tile) { clearSel(); refresh(); return; }
      if (group.size > 1) { moveGroup(d.tile); clearSel(); refresh(); }
      else if (selUnit) { submit({ a: 'move', id: selUnit, x: d.tile.x, y: d.tile.y }); clearSel(); refresh(); }
      else submit({ a: 'place', type: selType, x: d.tile.x, y: d.tile.y });
      return;
    }
    if (!canEdit()) return;
    const tile = localTile(e);
    if (d.kind === 'card' && tile && d.armed) {
      submit({ a: 'place', type: d.type, x: tile.x, y: tile.y });
    } else if (d.kind === 'unit') {
      if (!d.moved) { group.clear(); selUnit = selUnit === d.id ? 0 : d.id; tracing = null; refresh(); }
      else if (ui.isOverBottom(e.clientX, e.clientY)) { submit({ a: 'remove', id: d.id }); clearSel(); refresh(); }
      else if (tile) { submit({ a: 'move', id: d.id, x: tile.x, y: tile.y }); clearSel(); refresh(); }
    }
  }

  // Fin d'un geste en mode sélection : rectangle → toutes ses troupes ; toucher une troupe → l'ajoute ou la retire ;
  // toucher une case vide avec un groupe → le groupe s'y déplace.
  function endBox(d) {
    const m = view(), me = myIndex();
    if (d.big) {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if (!group.size && selUnit) group.add(selUnit);
      for (const u of m.units) {
        if (u.owner !== me) continue;
        const q = renderer.tileToScreen(u.x, u.y);
        if (q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1) group.add(u.id);
      }
    } else if (d.unit) {
      if (!group.size && selUnit) group.add(selUnit);
      if (group.has(d.unit.id)) group.delete(d.unit.id); else group.add(d.unit.id);
    } else if (d.tile && (group.size || selUnit)) {
      if (group.size > 1) moveGroup(d.tile); else submit({ a: 'move', id: selUnit, x: d.tile.x, y: d.tile.y });
      clearSel(); refresh(); return;
    } else { clearSel(); refresh(); return; }
    if (!group.has(selUnit)) selUnit = group.size ? group.values().next().value : 0;
    if (group.size === 1) group.clear();
    tracing = null;
    const n = selIds().length;
    if (n > 1) ui.toast(`${n} troupes sélectionnées : donnez-leur un ordre, ou touchez une case pour les déplacer.`);
    refresh();
  }

  function addTracePoint(t) {
    const last = tracing.pts[tracing.pts.length - 1];
    if (last && last[0] === t.x && last[1] === t.y) return;
    if (tracing.pts.length < 200) tracing.pts.push([t.x, t.y]);
  }

  function onPointerCancel(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && e.pointerId === drag.pointerId) { drag = null; ghost = null; boxEl.style.display = 'none'; }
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
    const pl = view().players[myIndex()], list = pl.allowed || (view().def ? UNIT_ORDER : NO_WALLS);
    if (n >= 1 && n <= list.length) { selType = list[n - 1]; clearSel(); refresh(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') onRemove();
    else if (e.key === 'Escape') { clearSel(); tracing = null; refresh(); }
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
  // Sur iPad, un pincement ou un « glisser vers le bas » que la page laisse passer fait sortir du plein écran
  // (et affiche le bandeau « quitter le plein écran »). On garde donc tous les gestes pour le jeu :
  // pincements bloqués partout, et défilement permis seulement dans une fenêtre qui défile vraiment.
  const noGesture = e => e.preventDefault();
  for (const k of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(k, noGesture, { passive: false });
  let touchY = 0, touchX = 0;
  const onTouchStart = e => { if (e.touches[0]) { touchY = e.touches[0].clientY; touchX = e.touches[0].clientX; } if (e.touches.length > 1) e.preventDefault(); };
  const onTouchMove = e => {
    if (e.touches.length > 1) { e.preventDefault(); return; }
    const t0 = e.touches[0], dy = t0 ? t0.clientY - touchY : 0, dx = t0 ? t0.clientX - touchX : 0;
    let el = e.target;
    while (el && el !== root && el.nodeType === 1) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        // on défile dans la fenêtre, sauf si elle est déjà en butée (sinon la page entière bougerait)
        if ((dy > 0 && el.scrollTop <= 0) || (dy < 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1)) e.preventDefault();
        return;
      }
      if (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && Math.abs(dx) > Math.abs(dy)) return;
      el = el.parentNode;
    }
    e.preventDefault();
  };
  root.addEventListener('touchstart', onTouchStart, { passive: false });
  root.addEventListener('touchmove', onTouchMove, { passive: false });
  root.style.overscrollBehavior = 'none';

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
    renderer.draw({ match: m, myIndex: myIndex(), now, alpha: Math.min(1, acc / TICK_MS), selUnit, tracing, group: group.size ? group : null,
      ghost, drag: drag && drag.kind === 'unit' && drag.moved ? drag : null, hideEnemies: hide });
  }

  // ---------- Démarrage ----------

  if (ctx.isHost) {
    session.setLobby({ seed: randomSeed() });
    try { progress = loadProgress(await ctx.load('campagne')); } catch {}
    let resumed = false;
    if (ctx.resume) { try { resumed = session.restore(await ctx.load('partie')); } catch {} }
    if (resumed && view() && view().params.camp) scene = 'camp';
    else if (resumed && view() && view().def) scene = 'defense';
    else if (resumed) scene = solo ? 'free' : 'online';
    if (!resumed) { renderer.setMap(previewMap(session.lobby)); renderer.setAnchorLeft(scene === 'defense'); }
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
      for (const k of ['gesturestart', 'gesturechange', 'gestureend']) document.removeEventListener(k, noGesture);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      if (isFull()) exitFull();
      document.documentElement.classList.remove('bt-noscroll');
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
