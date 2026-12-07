// Registre des jeux. Chaque jeu = un module indépendant + une liste de modes.
// Mode : {id, group, label, base (secondes, 0 = sans limite), inc (secondes ajoutées après chaque coup)}
export const GAMES = [
  { id: 'chess', name: 'Échecs', icon: '♞', players: '2 joueurs', available: true, invitable: true,
    description: 'Partie classique en direct, règles vérifiées chez les deux joueurs, historique des coups, abandon, revanche et pendules.',
    modes: [
      { id: 'untimed', group: 'Sans limite', label: 'Classique (sans limite)', base: 0, inc: 0 },
      { id: 'bullet1', group: 'Bullet', label: 'Bullet 1 min', base: 60, inc: 0 },
      { id: 'blitz3', group: 'Blitz', label: 'Blitz 3 min', base: 180, inc: 0 },
      { id: 'blitz32', group: 'Blitz', label: 'Blitz 3 min + 2 s', base: 180, inc: 2 },
      { id: 'blitz5', group: 'Blitz', label: 'Blitz 5 min', base: 300, inc: 0 },
      { id: 'rapid10', group: 'Rapide', label: 'Rapide 10 min', base: 600, inc: 0 },
      { id: 'rapid1510', group: 'Rapide', label: 'Rapide 15 min + 10 s', base: 900, inc: 10 },
      { id: 'long30', group: 'Longue durée', label: 'Longue durée 30 min', base: 1800, inc: 0 },
    ] },
  { id: 'bataille', name: 'Champ de bataille', icon: '⚔', players: '1 à 2 joueurs', available: true, invitable: true, solo: true,
    description: 'Achetez vos troupes, placez-les, puis regardez la bataille. Campagne en solo, mode libre contre des bots, ou en ligne avec un ami (contre lui ou à ses côtés).',
    modes: [
      { id: 'duel', group: 'Mode', label: 'Joueurs contre joueurs' },
      { id: 'coop', group: 'Mode', label: 'Alliés contre bots' },
    ] },
];
export const gameById = id => GAMES.find(g => g.id === id);
// Renvoie le mode demandé, sinon le premier (par défaut) ; avec strict=true : null si inconnu.
export const getMode = (gameId, modeId, strict = false) => { const ms = (gameById(gameId) || {}).modes || []; return ms.find(m => m.id === modeId) || (strict ? null : ms[0] || null); };
