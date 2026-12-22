import { D20Tier } from '../shared/contracts';

export type RngFn = () => number;

export function rollD20(rng: RngFn): { roll: number; tier: D20Tier } {
  const raw = Math.floor(rng() * 20) + 1;
  const roll = Math.max(1, Math.min(20, raw));
  return { roll, tier: getD20Tier(roll) };
}

export function getD20Tier(roll: number): D20Tier {
  if (roll <= 1) return 'nat1';
  if (roll <= 6) return 'oops';
  if (roll <= 14) return 'solid';
  if (roll <= 19) return 'big';
  return 'nat20';
}

export function shuffleInPlace<T>(items: T[], rng: RngFn): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

export function createSeededRng(seed: number): RngFn {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
