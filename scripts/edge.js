// Locates the installed Microsoft Edge binary used by the Playwright checks.
import { existsSync } from 'node:fs';

const EDGE_CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];

export function findEdge() {
  const found = EDGE_CANDIDATES.find(candidate => existsSync(candidate));
  if (found) return found;
  throw new Error('Microsoft Edge non trovato: installalo o esegui su un host con Edge');
}
