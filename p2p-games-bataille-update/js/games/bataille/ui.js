// ui.js — Barres, boutons et fenêtres (HTML par-dessus le canvas).
// Règle de sécurité : tout texte venant d'un joueur passe par textContent, jamais innerHTML.

import { UNITS, UNIT_ORDER, BUDGET_LABELS, DIFFICULTY_LABELS, DEFENSE_MODES, DEFENSE_MODE_HINTS, MAP_TYPES, MAP_LABELS, MAP_HINTS, DEFENSE, GIANT_MAPS, dps } from './rules.js';
import { sprite } from './sprites.js';
import { paintBackdrop } from './backdrop.js';

const CSS = `
.bt-root{position:absolute;inset:0;overflow:hidden;background:#121820;color:#f4ead6;
  font:15px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;user-select:none;-webkit-user-select:none;
  -webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
.bt-root:fullscreen{width:100%;height:100%}
.bt-root.bt-pseudofs{position:fixed;left:0;top:0;right:auto;bottom:auto;width:100vw;height:100vh;height:100dvh;z-index:2147483000;margin:0;border-radius:0;max-width:none;max-height:none}
html.bt-noscroll,html.bt-noscroll body{overflow:hidden;overscroll-behavior:none}
.bt-root:-webkit-full-screen{width:100%;height:100%}
.bt-root canvas{position:absolute;left:0;top:0;touch-action:none}
.bt-root canvas.bt-bg{pointer-events:none}
.bt-serif,.bt-box h1,.bt-box h2,.bt-who,.bt-ch{font-family:Georgia,"Iowan Old Style","Palatino Linotype",Palatino,serif}
.bt-top{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:8px;padding:6px 10px;
  background:linear-gradient(rgba(14,10,6,.85),rgba(14,10,6,.45));min-height:44px;box-sizing:border-box;pointer-events:none}
.bt-top>*{pointer-events:auto}
.bt-top .bt-grow{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center}
.bt-hasbg .bt-top{z-index:3;background:none}
.bt-full .bt-top{display:none}
.bt-credits{font-weight:700;white-space:nowrap}
.bt-btn{appearance:none;border:1px solid rgba(232,192,104,.35);border-radius:10px;padding:8px 14px;min-height:40px;font:inherit;font-weight:600;
  color:#f4ead6;background:linear-gradient(#4b3d2d,#30271c);cursor:pointer;touch-action:manipulation;white-space:nowrap;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 2px 6px rgba(0,0,0,.35);transition:filter .12s,transform .08s}
.bt-btn:hover{filter:brightness(1.12)}
.bt-btn:active{transform:scale(.97)}
.bt-btn.bt-primary{background:linear-gradient(#f7d887,#d39a30);color:#2a1a06;border-color:#8a5c14;text-shadow:0 1px 0 rgba(255,255,255,.35)}
.bt-btn.bt-on{background:linear-gradient(#4677c9,#2a4f94);border-color:#9bb8ff}
.bt-btn.bt-danger{background:linear-gradient(#7a2c22,#511a14);border-color:#c0604a}
.bt-btn[disabled]{opacity:.4;filter:grayscale(.5)}
.bt-bottom{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(rgba(14,10,6,.7),rgba(14,10,6,.92));padding:4px 6px 5px;box-sizing:border-box;
  border-top:1px solid rgba(232,192,104,.25)}
.bt-info{position:absolute;left:50%;bottom:100%;transform:translateX(-50%);margin-bottom:6px;max-width:calc(100% - 120px);font-size:12px;
  padding:4px 10px;border-radius:8px;background:rgba(14,10,6,.78);pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bt-info:empty{display:none}
.bt-orders{display:flex;gap:5px;flex:1 1 auto;min-width:0;overflow-x:auto;scrollbar-width:none;align-items:stretch}
.bt-orders::-webkit-scrollbar{display:none}
.bt-orders .bt-btn{min-height:40px;padding:4px 10px;font-size:13px}
.bt-hold{display:flex;align-items:center;gap:6px;flex:0 0 auto}
.bt-hold input{width:150px;height:40px;accent-color:#e8c04a;touch-action:none;margin:0}
.bt-hold .bt-btn{min-width:112px}
.bt-olbl{align-self:center;font-size:12px;opacity:.8;white-space:nowrap;padding:0 4px}
.bt-row{display:flex;gap:6px;align-items:stretch;justify-content:center}
.bt-cards{display:flex;gap:5px;flex:1 1 auto;min-width:0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.bt-cards::-webkit-scrollbar{display:none}
.bt-card{flex:0 0 auto;width:54px;border-radius:10px;background:linear-gradient(rgba(64,52,38,.95),rgba(36,29,21,.95));padding:2px 2px 4px;text-align:center;
  cursor:pointer;touch-action:pan-x;border:2px solid rgba(232,192,104,.18);box-sizing:border-box}
.bt-card canvas{position:static;display:block;margin:0 auto;width:34px;height:34px;pointer-events:none}
.bt-card.bt-sel{border-color:#ffd866;background:linear-gradient(#6a5434,#3e3122);box-shadow:0 0 10px rgba(255,210,100,.45)}
.bt-card.bt-poor{opacity:.45}
.bt-card .bt-nm{display:none}
.bt-card .bt-cost{font-size:12px;font-weight:700;color:#ffd866}
.bt-actions{display:flex;gap:5px;flex:0 0 auto;align-items:stretch}
.bt-actions .bt-btn{min-height:40px;padding:4px 10px;font-size:14px}
.bt-panel{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(8,6,4,.55);padding:16px;box-sizing:border-box;z-index:2}
.bt-hasbg .bt-panel{background:rgba(8,6,4,.18);padding-top:52px}
.bt-box{position:relative;background:linear-gradient(180deg,rgba(44,34,24,.95),rgba(22,17,12,.96));border:1px solid rgba(232,192,104,.6);
  outline:1px solid rgba(232,192,104,.2);outline-offset:-7px;border-radius:16px;padding:20px;max-width:460px;width:100%;
  box-shadow:0 0 0 4px rgba(0,0,0,.25),0 20px 60px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.06);max-height:100%;overflow:auto;box-sizing:border-box}
.bt-box h2{margin:0 0 8px;font-size:24px;color:#f3d892;text-shadow:0 2px 0 rgba(0,0,0,.5);font-weight:700}
.bt-box h2::after{content:"";display:block;height:2px;margin-top:8px;background:linear-gradient(90deg,rgba(232,192,104,0),rgba(232,192,104,.8),rgba(232,192,104,0))}
.bt-box p{margin:6px 0 12px;opacity:.92}
.bt-box .bt-lbl{font-size:12px;opacity:.85;margin:14px 0 6px;text-transform:uppercase;letter-spacing:.8px;color:#e8c068}
.bt-choices{display:flex;gap:6px;flex-wrap:wrap}
.bt-choices .bt-btn{flex:1}
.bt-box .bt-end{display:flex;gap:8px;margin-top:16px;flex-wrap:wrap}
.bt-box .bt-end .bt-btn{flex:1}
.bt-legend{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:13px;margin-top:8px}
.bt-legend>span:nth-child(odd){color:#e8c068;font-weight:600}
.bt-toast{position:absolute;left:50%;top:56px;transform:translateX(-50%);background:rgba(20,14,8,.92);border:1px solid rgba(232,192,104,.5);padding:8px 14px;border-radius:10px;
  pointer-events:none;transition:opacity .3s;max-width:90%;text-align:center;z-index:5}
.bt-hidden{display:none!important}
.bt-zoom{position:absolute;right:10px;display:flex;flex-direction:column;gap:6px}
.bt-hasbg .bt-zoom{display:none}
.bt-zoom .bt-btn{width:44px;min-height:44px;padding:0;font-size:20px}
.bt-maps .bt-btn{flex:0 0 auto}
.bt-hint{font-size:13px;opacity:.85;margin-top:6px;min-height:18px}
.bt-box.bt-wide{max-width:800px}
.bt-title{text-align:center;max-width:500px;background:linear-gradient(180deg,rgba(30,22,14,.72),rgba(16,12,8,.86))}
.bt-title h1{margin:2px 0 0;font-size:40px;letter-spacing:1px;line-height:1.1;color:#f7dc8e;
  background:linear-gradient(#fff2c0,#e3a93a);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;
  filter:drop-shadow(0 3px 0 rgba(0,0,0,.6))}
.bt-title .bt-sub{opacity:.85;margin:4px 0 14px;font-style:italic;font-family:Georgia,Palatino,serif}
.bt-panel.bt-ptitle{align-items:flex-start}
.bt-orn{color:#e8c068;letter-spacing:6px;font-size:13px;opacity:.85}
.bt-figs{display:flex;justify-content:center;gap:2px;margin:4px 0 8px}
.bt-figs canvas{position:static;width:54px;height:54px}
.bt-big{display:flex;flex-direction:column;gap:10px;margin-top:10px}
.bt-big .bt-btn{display:flex;align-items:center;gap:14px;text-align:left;padding:12px 16px;white-space:normal;border-radius:12px}
.bt-big .bt-btn .bt-bi{font-size:30px;flex:0 0 auto;width:44px;height:44px;display:flex;align-items:center;justify-content:center;
  border-radius:50%;background:rgba(0,0,0,.25);border:1px solid rgba(232,192,104,.4)}
.bt-big .bt-btn b{display:block;font-size:18px;font-family:Georgia,Palatino,serif}
.bt-big .bt-btn small{display:block;font-weight:400;opacity:.85;font-size:13px}
.bt-stats{display:flex;gap:14px;flex-wrap:wrap;font-weight:700;margin:6px 0;color:#f3e2b8}
.bt-ch{font-size:13px;color:#e8c068;margin:14px 0 4px;text-transform:uppercase;letter-spacing:1px}
.bt-cap{font-weight:700;white-space:nowrap;margin-left:8px}
.bt-tally{white-space:nowrap;font-size:14px;font-weight:600;background:rgba(0,0,0,.35);border:1px solid rgba(212,175,90,.45);border-radius:8px;padding:3px 8px;margin-left:6px}
.bt-tally b{font-weight:800}
.bt-top .bt-castle{min-height:36px;padding:4px 10px;font-weight:700;white-space:nowrap;background:linear-gradient(#6b4a1f,#4a3012);border-color:#d4af5a}
.bt-top .bt-castle:disabled{opacity:.55}
.bt-castlehp{position:relative;min-width:120px;height:22px;border-radius:11px;background:rgba(0,0,0,.45);border:1px solid rgba(212,175,90,.6);overflow:hidden;font-size:12px;font-weight:700;white-space:nowrap}
.bt-castlehp i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(#64d36b,#2f9a3c)}
.bt-castlehp span{position:relative;display:block;text-align:center;line-height:20px;text-shadow:0 1px 2px #000}
@media (max-width:700px){.bt-castlehp{min-width:80px;font-size:11px}.bt-top .bt-castle{padding:3px 6px}}
@media (max-width:700px){.bt-tally{font-size:12px;padding:2px 5px}}
.bt-panel.bt-pdlg{align-items:flex-end;background:linear-gradient(rgba(8,6,4,0),rgba(8,6,4,.5))}
.bt-box.bt-dlg{max-width:760px;cursor:pointer;background:linear-gradient(#f3e7c9,#dfc99a);color:#2b1d0e;border:2px solid #8a6a32;
  outline-color:rgba(138,106,50,.45)}
.bt-dlg .bt-ch{color:#7a5520}
.bt-dlg .bt-btn{color:#f4ead6}
.bt-dlg .bt-btn.bt-primary{color:#2a1a06}
.bt-dlg-row{display:flex;gap:16px;align-items:flex-start}
.bt-portrait{position:static!important;flex:0 0 auto;width:150px;height:183px;border-radius:3px;filter:drop-shadow(0 4px 6px rgba(0,0,0,.4))}
.bt-dlg-txt{flex:1;min-width:0}
.bt-who{font-weight:800;font-size:20px}
.bt-dlg .bt-who{color:#6a2410}
.bt-role{font-size:13px;opacity:.75;margin-bottom:4px;font-style:italic}
.bt-say{font-size:17px;line-height:1.5;margin:6px 0 0;font-family:Georgia,Palatino,serif}
.bt-dots{text-align:center;font-size:10px;opacity:.6;letter-spacing:3px;margin-top:6px}
.bt-lvgrid{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:6px}
.bt-lvt{display:flex!important;flex-direction:column;align-items:center;gap:2px;padding:6px 2px!important;min-height:50px!important}
.bt-lvt .bt-n{font-weight:800}
.bt-lvt .bt-st{font-size:10px;color:#ffd866;letter-spacing:0}
.bt-lvt.bt-boss{background:linear-gradient(#7a4a1c,#4a2a10);border-color:#e8c068}
.bt-lvt.bt-next{outline:2px solid #ffd866;box-shadow:0 0 12px rgba(255,210,100,.6)}
.bt-bigstars{font-size:30px;color:#ffd866;letter-spacing:6px;justify-content:center;text-shadow:0 0 12px rgba(255,200,80,.6)}
.bt-panel.bt-pfull{padding:0;background:none}
.bt-box.bt-full{max-width:none;width:100%;height:100%;max-height:none;border-radius:0;border:0;outline:0;box-shadow:none;padding:0;
  background:none;display:flex;flex-direction:column;overflow:hidden}
.bt-thead{display:flex;align-items:center;gap:10px;padding:8px 60px 8px 12px;background:linear-gradient(rgba(10,8,6,.9),rgba(10,8,6,.55));
  border-bottom:1px solid rgba(232,192,104,.3);flex:0 0 auto;flex-wrap:wrap}
.bt-thead h2{margin:0;font-size:21px;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bt-thead h2::after{display:none}
.bt-thead .bt-stats{margin:0}
.bt-treewrap{position:relative;flex:1 1 auto;min-height:0}
.bt-treewrap canvas{position:absolute!important;inset:0;display:block;touch-action:none}
.bt-treezoom{position:absolute;right:10px;top:10px;display:flex;flex-direction:column;gap:6px}
.bt-treezoom .bt-btn{width:42px;min-height:42px;padding:0;font-size:20px}
.bt-thint{position:absolute;left:0;right:0;bottom:12px;text-align:center;font-size:13px;opacity:.85;pointer-events:none;
  text-shadow:0 1px 3px #000;padding:0 60px}
.bt-sheet{position:absolute;left:50%;bottom:0;width:min(640px,100%);transform:translate(-50%,105%);transition:transform .22s ease-out;
  background:linear-gradient(180deg,rgba(48,37,26,.97),rgba(24,18,12,.98));border:1px solid rgba(232,192,104,.6);border-bottom:0;
  border-radius:18px 18px 0 0;padding:16px 18px 18px;box-sizing:border-box;box-shadow:0 -10px 40px rgba(0,0,0,.6)}
.bt-sheet.bt-open{transform:translate(-50%,0)}
.bt-sheet .bt-shead{display:flex;gap:12px;align-items:center}
.bt-sheet .bt-sico{flex:0 0 auto;width:54px;height:54px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:28px;
  background:radial-gradient(#4a3a24,#221a10);border:2px solid #e8c068}
.bt-sheet .bt-sico canvas{position:static;width:48px;height:48px}
.bt-sheet p{margin:10px 0 4px;font-size:16px;line-height:1.45}
.bt-sheet .bt-sstate{font-size:13px;font-weight:700;color:#ffd866}
.bt-sheet .bt-end{display:flex;gap:8px;margin-top:14px}
.bt-sheet .bt-end .bt-btn{flex:1;min-height:46px;font-size:16px}
.bt-fs{position:absolute;right:10px;top:6px;z-index:4;width:40px;min-height:36px!important;padding:0!important;font-size:18px;opacity:.85}
.bt-top .bt-btn{min-height:36px;padding:6px 12px}
.bt-top .bt-menu{margin-right:46px}
@media (max-width:700px){.bt-lvgrid{grid-template-columns:repeat(5,minmax(0,1fr))}.bt-portrait{width:84px;height:103px}.bt-say{font-size:15px}
  .bt-title h1{font-size:30px}.bt-box{padding:16px}}
@media (max-width:560px){.bt-thead h2{display:none}.bt-thead{gap:8px}}
@media (max-width:700px){.bt-card{width:46px}.bt-btn{padding:8px 10px}.bt-actions .bt-btn{font-size:12px;padding:4px 8px}.bt-info{max-width:calc(100% - 20px)}}
`;

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function btn(text, cls, onClick) {
  const b = el('button', 'bt-btn' + (cls ? ' ' + cls : ''), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function createUI(root, h) {
  const style = el('style'); style.textContent = CSS; root.appendChild(style);

  // Barre du haut
  const top = el('div', 'bt-top');
  const credits = el('span', 'bt-credits');
  const capEl = el('span', 'bt-cap bt-hidden');
  // Compteur des deux camps pendant le placement : troupes posées et crédits dépensés (jamais les positions adverses).
  const tally = el('span', 'bt-tally bt-hidden');
  const status = el('span', 'bt-grow');
  const speedBtn = btn('×1', '', () => h.onSpeed());
  const skipBtn = btn('⏭ Fin', '', () => h.onSkip());
  const menuBtn = btn('☰', 'bt-menu', () => h.onMenu());
  menuBtn.title = 'Menu';
  // Défense du royaume : vie du château et bouton de renfort (en haut à gauche).
  const castleBtn = btn('🏰', 'bt-castle bt-hidden', () => h.onCastle && h.onCastle());
  castleBtn.title = 'Renforcer le château : plus de vie, réparation plus rapide';
  const castleHp = el('span', 'bt-castlehp bt-hidden');
  top.append(castleBtn, castleHp, credits, capEl, tally, status, speedBtn, skipBtn, menuBtn);

  // Barre du bas (placement)
  const bottom = el('div', 'bt-bottom');
  const info = el('div', 'bt-info');
  const row = el('div', 'bt-row');
  const cards = el('div', 'bt-cards');
  const cardEls = {};
  for (const type of UNIT_ORDER) {
    const d = UNITS[type];
    const c = el('div', 'bt-card');
    const ic = document.createElement('canvas'); ic.width = ic.height = 92;
    const spr = sprite(type, '#2f6fdf'), sc = 92 / Math.max(spr.width, spr.height);
    ic.getContext('2d').drawImage(spr, (92 - spr.width * sc) / 2, 92 - spr.height * sc, spr.width * sc, spr.height * sc);
    c.append(ic, el('div', 'bt-nm', d.name), el('div', 'bt-cost', String(d.cost)));
    c.addEventListener('pointerdown', ev => h.onCardDown(type, ev));
    cards.appendChild(c); cardEls[type] = c;
  }
  // Ordres de la troupe sélectionnée (à la place des cartes tant qu'une troupe est sélectionnée).
  const orders = el('div', 'bt-orders bt-hidden');
  const oLbl = el('span', 'bt-olbl', 'Ordre :');
  // « Tenir la position » : un curseur règle l'attente, de 1 s à 1 min ; l'ordre est donné en lâchant le curseur.
  const oHold = el('div', 'bt-hold');
  const holdRange = document.createElement('input');
  Object.assign(holdRange, { type: 'range', min: '1', max: '60', step: '1', value: '10' });
  holdRange.setAttribute('aria-label', 'Durée d’attente');
  const holdLabel = () => { const v = +holdRange.value; return '⏸ Tenir ' + (v === 60 ? '1 min' : v + ' s'); };
  const oHoldBtn = btn(holdLabel(), '', () => h.onOrder({ k: 'hold', s: +holdRange.value }));
  holdRange.addEventListener('input', () => { oHoldBtn.textContent = holdLabel(); });
  holdRange.addEventListener('change', () => h.onOrder({ k: 'hold', s: +holdRange.value }));
  oHold.append(oHoldBtn, holdRange);
  const oPath = btn('➶ Tracer un chemin', '', () => h.onOrder({ k: 'path' }));
  const oNone = btn('✕ Aucun', '', () => h.onOrder(null));
  const oBack = btn('← Troupes', '', () => h.onDeselect());
  orders.append(oBack, oLbl, oHold, oPath, oNone);
  const actions = el('div', 'bt-actions');
  const removeBtn = btn('Retirer', '', () => h.onRemove());
  const clearBtn = btn('Tout effacer', '', () => h.onClear());
  const readyBtn = btn('⚔ Combat !', 'bt-primary', () => h.onReady());
  actions.append(removeBtn, clearBtn, readyBtn);
  row.append(cards, orders, actions);
  bottom.append(info, row);
  // La carte se recadre quand la barre change de hauteur.
  const barRO = new ResizeObserver(() => h.onBarResize && h.onBarResize());
  barRO.observe(bottom);

  const zoom = el('div', 'bt-zoom');
  const zIn = btn('+', '', () => h.onZoom(1.25)), zOut = btn('−', '', () => h.onZoom(0.8)), zFit = btn('⤢', '', () => h.onResetView());
  zIn.title = 'Zoomer'; zOut.title = 'Dézoomer'; zFit.title = 'Voir toute la carte';
  // Pinceau : glisser le doigt sur la carte pose une troupe sur chaque case traversée (grandes armées).
  const zBrush = btn('🖌', 'bt-hidden', () => h.onBrush && h.onBrush());
  zBrush.title = 'Pinceau : glissez pour poser plusieurs troupes';
  // Sélection multiple : rectangle ou touchers successifs, puis un même ordre pour tout le groupe.
  const zLasso = btn('▭', 'bt-hidden', () => h.onLasso && h.onLasso());
  zLasso.title = 'Sélection multiple : entourez plusieurs troupes';
  zoom.append(zLasso, zBrush, zIn, zOut, zFit);
  const panel = el('div', 'bt-panel bt-hidden');
  const toastEl = el('div', 'bt-toast'); toastEl.style.opacity = '0';
  // Fond peint des menus (sous les fenêtres, au-dessus de la carte) et bouton plein écran.
  const bg = document.createElement('canvas'); bg.className = 'bt-bg bt-hidden';
  const fsBtn = btn('⛶', 'bt-fs', () => h.onFullscreen && h.onFullscreen());
  fsBtn.title = 'Plein écran';
  root.append(bg, top, bottom, zoom, panel, toastEl, fsBtn);

  let bgVariant = null, bgKey = '';
  function paintBg() {
    if (!bgVariant) return;
    const w = root.clientWidth, hh = root.clientHeight;
    if (!w || !hh) return;
    const key = bgVariant + w + 'x' + hh;
    if (key === bgKey) return;
    bgKey = key;
    paintBackdrop(bg, w, hh, bgVariant);
  }
  function setBackdrop(variant) {
    bgVariant = variant || null;
    bg.classList.toggle('bt-hidden', !bgVariant);
    root.classList.toggle('bt-hasbg', !!bgVariant);
    if (bgVariant) paintBg();
  }
  let bgPending = false;
  const bgRO = new ResizeObserver(() => {
    if (bgPending || !bgVariant) return;
    bgPending = true;
    requestAnimationFrame(() => { bgPending = false; paintBg(); });
  });
  bgRO.observe(root);
  function setFullscreen(available, on) {
    fsBtn.classList.toggle('bt-hidden', !available);
    fsBtn.textContent = on ? '🗗' : '⛶';
    fsBtn.title = on ? 'Quitter le plein écran' : 'Plein écran';
  }

  let toastTimer = 0;
  function toast(text) {
    toastEl.textContent = text; toastEl.style.opacity = '1';
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, Math.max(2200, Math.min(7000, text.length * 55)));
  }

  // order : ordre actuel de la troupe sélectionnée ; canHold / canPath : ordres permis ; mobile : la troupe peut bouger ;
  // tracing : tracé de chemin en cours.
  function setPlacement({ spent, budget, selType, selUnit, ready, waiting, allowed = null, count = 0, cap = 0, up = null,
    order = null, canHold = true, canPath = true, mobile = true, tracing = false, selName = '', brush = false, lasso = false, nSel = 0, totals = null, castle = null }) {
    setCastle(castle, true);
    bottom.classList.remove('bt-hidden'); bottom.style.visibility = '';
    zBrush.classList.remove('bt-hidden'); zBrush.classList.toggle('bt-on', brush);
    zLasso.classList.remove('bt-hidden'); zLasso.classList.toggle('bt-on', lasso);
    removeBtn.textContent = nSel > 1 ? `Retirer (${nSel})` : 'Retirer';
    credits.textContent = budget >= 1e8 ? '💰 illimité' : `💰 ${budget - spent} / ${budget}`;
    capEl.classList.toggle('bt-hidden', !cap);
    capEl.textContent = cap ? `👥 ${count} / ${cap}` : '';
    tally.classList.toggle('bt-hidden', !totals);
    if (totals) {
      const fmt = v => v.toLocaleString('fr-FR');
      tally.textContent = `🔵 ${fmt(totals.mine[0])} troupes · 💰 ${fmt(totals.mine[1])}  │  🔴 ${fmt(totals.foe[0])} troupes · 💰 ${fmt(totals.foe[1])}`;
      tally.title = 'Votre camp (bleu) et le camp adverse (rouge) : troupes posées et crédits dépensés';
    }
    for (const t of UNIT_ORDER) {
      cardEls[t].classList.toggle('bt-hidden', !!allowed && !allowed.includes(t));
      cardEls[t].classList.toggle('bt-sel', !selUnit && selType === t);
      cardEls[t].classList.toggle('bt-poor', UNITS[t].cost > budget - spent);
    }
    removeBtn.disabled = !selUnit;
    cards.classList.toggle('bt-hidden', !!selUnit);
    orders.classList.toggle('bt-hidden', !selUnit);
    const showOrders = !!selUnit && mobile;
    for (const b of [oLbl, oHold, oPath, oNone]) b.classList.toggle('bt-hidden', !showOrders);
    oHold.classList.toggle('bt-hidden', !showOrders || !canHold);
    oPath.classList.toggle('bt-hidden', !showOrders || !canPath);
    oNone.classList.toggle('bt-hidden', !showOrders || !(canHold || canPath));
    oLbl.textContent = canHold || canPath ? 'Ordre :' : 'Ordres à débloquer dans l’arbre de compétences.';
    const holdOn = !!order && order.k === 'hold';
    oHoldBtn.classList.toggle('bt-on', holdOn);
    if (holdOn && document.activeElement !== holdRange && +holdRange.value !== order.s) { holdRange.value = String(order.s); oHoldBtn.textContent = holdLabel(); }
    oPath.classList.toggle('bt-on', tracing || (!!order && order.k === 'path'));
    oNone.classList.toggle('bt-on', !order && !tracing);
    readyBtn.textContent = ready ? '✓ Prêt (annuler)' : '⚔ Combat !';
    readyBtn.classList.toggle('bt-on', !!ready);
    readyBtn.classList.toggle('bt-primary', !ready);
    const d = UNITS[selType];
    const b = up && up[selType];
    const bonus = b ? [b.hp && `+${b.hp} % ❤`, b.dmg && `+${b.dmg} % ${d.heal ? 'soin' : '⚔'}`, b.rng && `+${b.rng / 1000} 🎯`].filter(Boolean).join(', ') : '';
    // Petite bulle au-dessus de la barre (elle ne prend pas de place sur la carte et ne bloque pas les touchers).
    info.textContent = brush && !selUnit && !tracing ? `🖌 Pinceau : glissez le doigt dans votre zone pour poser des ${UNITS[selType].name.toLowerCase()}s à la suite (deux doigts pour déplacer la carte).`
      : tracing ? '➶ Glissez le doigt sur la carte pour tracer le chemin, puis relâchez.'
      : nSel > 1 ? `${nSel} troupes sélectionnées : touchez une case pour déplacer le groupe, ou donnez-leur un ordre commun.`
      : lasso && !selUnit ? '▭ Sélection : glissez pour entourer vos troupes, ou touchez-les une à une (deux doigts pour déplacer la carte).'
      : selUnit ? `${selName} sélectionné : touchez une case pour le déplacer, ou donnez-lui un ordre.`
      : `${d.name} · 💰 ${d.cost} · ❤ ${d.hp} · ${d.heal ? '✚ ' + dps(d).toFixed(0) + ' soin/s' : '⚔ ' + dps(d).toFixed(0) + '/s'}` +
        ` · 🎯 ${(d.range / 1000).toLocaleString('fr-FR')} · ${d.speed ? '👟 ' + speedWord(d.speed) : 'immobile'}` +
        (bonus ? ` · améliorée : ${bonus}` : '') + ` — ${d.desc}`;
    placeZoom();
    status.textContent = waiting || 'Placez vos troupes dans la zone bleue';
    speedBtn.classList.add('bt-hidden'); skipBtn.classList.add('bt-hidden');
  }

  // castle : { hp, max, lvl, cost, can } ou null (hors défense). buy : bouton de renfort affiché (préparation).
  function setCastle(c, buy) {
    castleHp.classList.toggle('bt-hidden', !c); castleBtn.classList.toggle('bt-hidden', !c || !buy);
    if (!c) return;
    const bar = el('i'); bar.style.width = Math.max(0, Math.min(100, c.hp * 100 / c.max)) + '%';
    bar.style.background = c.hp * 4 < c.max ? 'linear-gradient(#ef6b5b,#b5321f)' : c.hp * 2 < c.max ? 'linear-gradient(#f3d34a,#c69a12)' : '';
    castleHp.replaceChildren(bar, el('span', null, `🏰 ${c.hp.toLocaleString('fr-FR')} / ${c.max.toLocaleString('fr-FR')}`));
    if (buy) castleBtn.textContent = `🏰 Renforcer · 💰 ${c.cost}`;
    castleBtn.disabled = !buy || !c.can;
  }

  function setBattle({ seconds, counts, speed, canControlSpeed, castle = null, wave = 0 }) {
    setCastle(castle, false);
    bottom.classList.add('bt-hidden'); placeZoom(); capEl.classList.add('bt-hidden'); tally.classList.add('bt-hidden'); zBrush.classList.add('bt-hidden'); zLasso.classList.add('bt-hidden');
    credits.textContent = `🔵 ${counts[0]}  🔴 ${counts[1]}`;
    const s = Math.max(0, seconds);
    status.textContent = (wave ? `Vague ${wave} — ` : 'Bataille — ') + `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    speedBtn.classList.toggle('bt-hidden', !canControlSpeed);
    skipBtn.classList.toggle('bt-hidden', !canControlSpeed);
    speedBtn.textContent = '×' + speed;
  }

  function speedWord(v) { return v >= 90 ? 'très rapide' : v >= 60 ? 'rapide' : v >= 40 ? 'normal' : v >= 25 ? 'lent' : 'très lent'; }
  function placeZoom() {
    zoom.style.bottom = ((bottom.classList.contains('bt-hidden') || bottom.style.visibility === 'hidden' ? 0 : bottom.offsetHeight) + 10) + 'px';
  }

  function hidePanel() { panel.classList.add('bt-hidden'); panel.replaceChildren(); root.classList.remove('bt-full'); setBackdrop(null); }

  // mode : '' (fenêtre centrée), 'dialog' (en bas, pour les dialogues), 'full' (tout l'écran, pour l'arbre).
  function showPanel(build, wide = false, mode = '') {
    panel.replaceChildren();
    panel.classList.toggle('bt-pdlg', mode === 'dialog');
    panel.classList.toggle('bt-pfull', mode === 'full');
    panel.classList.toggle('bt-ptitle', mode === 'title');
    root.classList.toggle('bt-full', mode === 'full');
    const box = el('div', 'bt-box' + (wide ? ' bt-wide' : '') + (mode === 'full' ? ' bt-full' : ''));
    build(box);
    panel.appendChild(box);
    panel.classList.remove('bt-hidden');
  }

  function playerList(box, players) {
    if (!players || !players.length) return;
    box.append(el('div', 'bt-lbl', 'Joueurs'));
    const ul = el('div', 'bt-legend');
    for (const p of players) ul.append(el('span', null, p.icon || '👤'), el('span', null, p.name + (p.note ? ' — ' + p.note : '')));
    box.append(ul);
  }

  // Menu de l'hôte (et du solo) : taille d'armée, difficulté, carte.
  // Écran titre : campagne, mode libre, en ligne.
  function showTitle({ choices }) {
    setBackdrop('title');
    showPanel(box => {
      box.classList.add('bt-title');
      box.append(el('div', 'bt-orn', '✦ ✦ ✦'), el('h1', null, 'Champ de bataille'));
      box.append(el('p', 'bt-sub', 'Achetez vos troupes, placez-les, puis regardez la bataille se jouer.'));
      const big = el('div', 'bt-big');
      for (const c of choices) {
        const b = btn('', c.primary ? 'bt-primary' : '', c.onClick);
        const txt = el('span');
        txt.append(el('b', null, c.label), el('small', null, c.note));
        b.append(el('span', 'bt-bi', c.icon), txt);
        big.append(b);
      }
      box.append(big);
    }, false, 'title');
  }

  function showLobby(opts, { solo, mode, players, canResume, onBack, note, defense = false }) {
    setBackdrop(defense ? 'night' : 'dawn');
    showPanel(box => {
      box.append(el('h2', null, defense ? '🏰 Défense du royaume' : '⚔ Champ de bataille'));
      box.append(el('p', null, defense
        ? `Votre château se dresse à gauche, avec trois archers sur ses remparts. ${DEFENSE.waves} vagues ennemies arrivent de la droite. Entre deux vagues, placez troupes et murs (barricades, bois, pierre) devant ou derrière le château, et renforcez-le avec le bouton 🏰 en haut à gauche. Chaque ennemi tué rapporte des pièces. Pas de limite de troupes.` + (solo ? '' : ' À deux : les deux premiers joueurs défendent le même royaume.')
        : solo
        ? 'Achetez vos troupes avec vos crédits, placez-les dans votre zone (à gauche), puis lancez le combat : il se joue tout seul.'
        : mode === 'duel' ? 'Duel : chaque camp place ses troupes en secret dans sa zone, puis la bataille se joue toute seule.'
          : 'Alliés contre bots : placez vos troupes ensemble face à l’armée ennemie.'));
      const choice = (label, labels, key, hints = null) => {
        box.append(el('div', 'bt-lbl', label));
        const wrap = el('div', 'bt-choices');
        const hint = hints ? el('div', 'bt-hint', hints[opts[key]] || '') : null;
        for (const v of Object.keys(labels)) {
          const b = btn(labels[v], opts[key] === v ? 'bt-on' : '', () => {
            h.onLobby(key, v);
            for (const o of wrap.children) o.classList.remove('bt-on');
            b.classList.add('bt-on');
            if (hint) hint.textContent = hints[v] || '';
          });
          wrap.append(b);
        }
        box.append(wrap);
        if (hint) box.append(hint);
      };
      if (!defense) choice('Taille des armées (crédits)', BUDGET_LABELS, 'budget');
      if (defense) choice('Mode', DEFENSE_MODES, 'difficulty', DEFENSE_MODE_HINTS);
      else if (solo || mode !== 'duel') choice('Difficulté des bots', DIFFICULTY_LABELS, 'difficulty');
      box.append(el('div', 'bt-lbl', 'Terrain (carte n° ' + opts.seed + ')'));
      const maps = el('div', 'bt-choices bt-maps');
      const hint = el('div', 'bt-hint', MAP_HINTS[opts.mapType] || 'Un terrain tiré au hasard parmi les cinq.');
      for (const v of MAP_TYPES) {
        if (defense && GIANT_MAPS.includes(v)) continue;     // défense : cartes de taille normale
        const b = btn(MAP_LABELS[v], opts.mapType === v ? 'bt-on' : '', () => {
          h.onLobby('mapType', v);
          for (const o of maps.children) o.classList.remove('bt-on');
          b.classList.add('bt-on');
          hint.textContent = MAP_HINTS[v] || 'Un terrain tiré au hasard parmi les cinq.';
        });
        maps.append(b);
      }
      box.append(maps, hint);
      playerList(box, players);
      if (note) box.append(el('p', 'bt-hint', note));
      const end = el('div', 'bt-end');
      if (onBack) end.append(btn('← Menu', '', onBack));
      end.append(btn('🗺 Autre carte', '', () => h.onNewMap()));
      if (canResume) end.append(btn('Reprendre', '', () => h.onResume()));
      end.append(btn(defense ? '🏰 Défendre le royaume' : solo ? 'Commencer' : 'Lancer la partie', 'bt-primary', () => h.onStart()));
      box.append(end);
      const legend = el('div', 'bt-legend');
      for (const t of UNIT_ORDER) { const d = UNITS[t]; if (d.wall && !defense) continue; legend.append(el('span', null, `${d.name} (${d.cost})`), el('span', null, d.desc)); }
      box.append(legend);
    });
  }

  function showWaiting({ title, text, players, buttons = [] }) {
    setBackdrop('camp');
    showPanel(box => {
      box.append(el('h2', null, title), el('p', null, text));
      playerList(box, players);
      if (buttons.length) {
        const end = el('div', 'bt-end');
        for (const b of buttons) end.append(btn(b.label, b.primary ? 'bt-primary' : '', b.onClick));
        box.append(end);
      }
    });
  }

  function showResult({ title, text, buttons }) {
    showPanel(box => {
      box.append(el('h2', null, title), el('p', null, text));
      const end = el('div', 'bt-end');
      for (const b of buttons) end.append(btn(b.label, b.primary ? 'bt-primary' : '', b.onClick));
      box.append(end);
    });
  }

  // La carte garde la même taille pendant la bataille : on réserve la place de la barre du bas.
  let lastBottom = 0;
  function insets() {
    if (!bottom.classList.contains('bt-hidden')) lastBottom = bottom.offsetHeight;
    return { top: top.offsetHeight, bottom: lastBottom };
  }

  function setIdle() {
    credits.textContent = ''; status.textContent = ''; capEl.classList.add('bt-hidden'); tally.classList.add('bt-hidden'); setCastle(null);
    speedBtn.classList.add('bt-hidden'); skipBtn.classList.add('bt-hidden');
    bottom.style.visibility = 'hidden'; placeZoom();
  }

  function isOverBottom(cx, cy) {
    if (bottom.classList.contains('bt-hidden')) return false;
    const r = bottom.getBoundingClientRect();
    return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
  }

  function destroy() { bgRO.disconnect(); barRO.disconnect(); }

  return { toast, setIdle, setBackdrop, setFullscreen, destroy, setPlacement, setBattle, showLobby, showTitle, showPanel, showWaiting, showResult, hidePanel, insets, isOverBottom,
    get panelOpen() { return !panel.classList.contains('bt-hidden'); } };
}
