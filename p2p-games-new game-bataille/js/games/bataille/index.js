// index.js — Point d'entrée attendu par la plateforme « Table ronde ».
import { startGame } from './game.js';

export default {
  id: 'bataille',
  name: 'Champ de bataille',
  icon: '⚔',
  players: { min: 1, max: 4 },
  description: 'Achetez vos troupes avec vos crédits, placez-les sur la carte, puis regardez la bataille se jouer toute seule.',
  modes: [
    { id: 'duel', group: 'Mode', label: 'Joueurs contre joueurs' },
    { id: 'coop', group: 'Mode', label: 'Alliés contre bots' },
  ],
  async start(ctx) {
    return startGame(ctx);
  },
};
