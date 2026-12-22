// Shared game profile registration used by the browser entry point and tests.
import { registerGameProfile } from '../vendor/videogames-kit/src/index.js';

export const GAME_ID = 'scoper-panzer';

export function registerScoperProfile(): void {
  registerGameProfile({
    gameId: GAME_ID,
    difficulties: ['ricognizione', 'standard', 'assalto'],
    difficulty: 'standard',
    channels: ['effects', 'music'],
    defaults: { language: 'it', theme: 'system' },
    messages: {
      it: { ricognizione: 'Ricognizione', standard: 'Standard', assalto: 'Assalto' },
      en: { ricognizione: 'Recon', standard: 'Standard', assalto: 'Assault' },
    },
    legacy: [
      {
        key: 'scoper_panzer_settings',
        fields: [
          { from: 'language', to: 'language' },
          { from: 'sound', to: 'effects' },
          { from: 'music', to: 'music' },
          { from: 'difficulty', to: 'difficulty' },
          { from: 'theme', to: 'theme' },
        ],
      },
    ],
  });
}
