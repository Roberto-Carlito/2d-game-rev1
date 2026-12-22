import { CARD_DEFS } from '../cards';
import { RngFn, shuffleInPlace } from '../rng';
import { UnitState } from '../../shared/contracts';

export const MAX_HAND_SIZE = 10;

export function drawCards(unit: UnitState, count: number, rng: RngFn): number {
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (unit.hand.length >= MAX_HAND_SIZE) {
      break;
    }
    if (unit.drawPile.length === 0) {
      if (unit.discardPile.length === 0) {
        break;
      }
      // Fisher-Yates reshuffle ONLY when drawPile is empty
      unit.drawPile = unit.discardPile.splice(0, unit.discardPile.length);
      shuffleInPlace(unit.drawPile, rng);
    }
    const nextCard = unit.drawPile.shift();
    if (!nextCard) break;
    unit.hand.push(nextCard);
    drawn++;
  }
  return drawn;
}

export function cleanupHandForEndTurn(unit: UnitState): void {
  const retained = [];
  for (const cardInst of unit.hand) {
    const def = CARD_DEFS[cardInst.defId];
    if (def?.retain) {
      retained.push(cardInst);
    } else {
      unit.discardPile.push(cardInst);
    }
  }
  unit.hand = retained;
}
