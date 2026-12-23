import { describe, expect, it } from 'vitest';
import {
  applyPlayerIntent,
  canMoveRow,
  canPlayCard,
  canSwapRow,
  createInitialGameState,
  getUnit,
  getUnitRow,
  isUnitWideOpen,
} from '../combat';
import { createSeededRng, RngFn } from '../rng';
import { GameState } from '../../shared/contracts';

function fixedRollRng(rolls: number[]): RngFn {
  let idx = 0;
  return () => {
    const r = idx < rolls.length ? rolls[idx++] : 10;
    return (r - 0.5) / 20;
  };
}

function readyAllHeroes(state: GameState, rng: RngFn = fixedRollRng([10])): GameState {
  let next = state;
  for (const u of next.units) {
    if (u.faction === 'party' && !u.isSummon && u.hp > 0 && !u.ready) {
      next = applyPlayerIntent(next, { type: 'SET_READY', unitId: u.id, ready: true }, rng);
    }
  }
  return next;
}

describe('GM Summons — Velvet Bouncer & Call Girl (Refined)', () => {
  it('1. Opening hand Retain, card leaves hand off-discard/exhaust on cast, and returns on expiry', () => {
    const state = createInitialGameState(createSeededRng(202), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;

    expect(gm.hand).toHaveLength(7);
    expect(gm.drawPile).toHaveLength(5);
    expect(gm.hand.some((c) => c.defId === 'card.velvet_bouncer')).toBe(true);
    expect(gm.hand.some((c) => c.defId === 'card.call_girl')).toBe(true);
    expect(gm.drawPile.some((c) => c.defId === 'card.velvet_bouncer')).toBe(false);
    expect(gm.drawPile.some((c) => c.defId === 'card.call_girl')).toBe(false);

    // Unplayed summon cards retain across end-of-turn
    const afterTurn1 = readyAllHeroes(state);
    const gmAfter = getUnit(afterTurn1, 'unit.gm')!;
    expect(gmAfter.hand.some((c) => c.defId === 'card.velvet_bouncer')).toBe(true);
    expect(gmAfter.hand.some((c) => c.defId === 'card.call_girl')).toBe(true);

    // Playing Velvet Bouncer holds it off-hand (NOT in discard or exhaust)
    const bouncerCard = gmAfter.hand.find((c) => c.defId === 'card.velvet_bouncer')!;
    let s = applyPlayerIntent(afterTurn1, {
      type: 'PLAY_CARD',
      actorId: 'unit.gm',
      cardUid: bouncerCard.uid,
    });
    const gmAfterPlay = getUnit(s, 'unit.gm')!;
    expect(gmAfterPlay.hand.some((c) => c.defId === 'card.velvet_bouncer')).toBe(false);
    expect(gmAfterPlay.discardPile.some((c) => c.defId === 'card.velvet_bouncer')).toBe(false);
    expect(gmAfterPlay.exhaustPile.some((c) => c.defId === 'card.velvet_bouncer')).toBe(false);

    const bouncer = s.units.find((u) => u.isSummon && u.summonDefId === 'summon.velvet_bouncer')!;
    for (let t = 0; t < 3; t++) {
      const b = getUnit(s, bouncer.id);
      if (b) b.block = 100;
      s = readyAllHeroes(s);
    }

    // Expired after 3 turns -> card returns to GM's hand!
    expect(getUnit(s, bouncer.id)).toBeUndefined();
    expect(getUnit(s, 'unit.gm')!.hand.some((c) => c.defId === 'card.velvet_bouncer')).toBe(true);
  });

  it('2. Max 1 active summon & stance-swap: casting Call Girl dismisses Bouncer and returns Bouncer card', () => {
    let state = createInitialGameState(createSeededRng(208), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;
    gm.energy = 4;

    const bouncerCard = gm.hand.find((c) => c.defId === 'card.velvet_bouncer')!;
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.gm',
      cardUid: bouncerCard.uid,
    });
    expect(state.units.filter((u) => u.isSummon)).toHaveLength(1);
    expect(getUnit(state, 'unit.gm')!.hand.some((c) => c.defId === 'card.velvet_bouncer')).toBe(false);

    // Stance-swap to Call Girl (2E)
    const callGirlCard = getUnit(state, 'unit.gm')!.hand.find((c) => c.defId === 'card.call_girl')!;
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.gm',
      cardUid: callGirlCard.uid,
    });

    const activeSummons = state.units.filter((u) => u.isSummon);
    expect(activeSummons).toHaveLength(1);
    expect(activeSummons[0].summonDefId).toBe('summon.call_girl');
    expect(getUnit(state, 'unit.gm')!.hand.some((c) => c.defId === 'card.velvet_bouncer')).toBe(true);
    expect(getUnit(state, 'unit.gm')!.hand.some((c) => c.defId === 'card.call_girl')).toBe(false);
  });

  it('3. Velvet Bouncer has Front Taunt (draws Rivet Slam), counters on blocked hit, and counters on lethal blow + returns card', () => {
    let state = createInitialGameState(createSeededRng(203), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;
    const bouncerCard = gm.hand.find((c) => c.defId === 'card.velvet_bouncer')!;

    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.gm',
      cardUid: bouncerCard.uid,
    });

    const bouncer = state.units.find((u) => u.isSummon && u.summonDefId === 'summon.velvet_bouncer')!;
    expect(bouncer.hp).toBe(20);
    expect(bouncer.tauntFront).toBe(true);
    expect(getUnitRow(bouncer)).toBe('vanguard');

    // Move Mumei to Rearguard — Bouncer STILL shields GM from Wide Open
    state = applyPlayerIntent(state, { type: 'MOVE_ROW', unitId: 'unit.mumei' });
    expect(isUnitWideOpen(state, getUnit(state, 'unit.gm')!)).toBe(false);

    // Fully blocked Haymaker STILL triggers 5 DMG counter!
    getUnit(state, bouncer.id)!.block = 20;
    const foremanBefore = getUnit(state, 'enemy.foreman')!.hp;
    state = readyAllHeroes(state);
    expect(getUnit(state, bouncer.id)!.hp).toBe(20);
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(foremanBefore - 5);

    // Front Taunt: Rivet Slam hits 20 HP Bouncer over lower-HP (10 HP) Mumei in Vanguard!
    state = applyPlayerIntent(state, { type: 'MOVE_ROW', unitId: 'unit.mumei' });
    getUnit(state, 'unit.mumei')!.hp = 10;
    getUnit(state, bouncer.id)!.hp = 5; // lethal blow test!
    getUnit(state, 'enemy.foreman')!.actionIntentId = 'intent.rivet_slam';
    const foremanBeforeLethal = getUnit(state, 'enemy.foreman')!.hp;

    state = readyAllHeroes(state);

    // Mumei untouched, Bouncer took lethal blow, countered for 5 DMG, and returned card to GM!
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(10);
    expect(getUnit(state, bouncer.id)).toBeUndefined();
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(foremanBeforeLethal - 5);
    expect(getUnit(state, 'unit.gm')!.hand.some((c) => c.defId === 'card.velvet_bouncer')).toBe(true);
    expect(
      state.recentEvents.some(
        (e) =>
          e.type === 'SUMMON_COUNTER' &&
          e.summonUnitId === bouncer.id &&
          e.damage === 5 &&
          e.trigger === 'on_hit'
      )
    ).toBe(true);
  });

  it('4. Call Girl (12 HP, 1 EVA): self-dodge triggers 3 DMG counter, GM dodge triggers 3 DMG counter, and GM keeps leftover EVA', () => {
    let state = createInitialGameState(createSeededRng(204), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;
    const callGirlCard = gm.hand.find((c) => c.defId === 'card.call_girl')!;

    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.gm',
      cardUid: callGirlCard.uid,
    });

    const callGirl = state.units.find((u) => u.isSummon && u.summonDefId === 'summon.call_girl')!;
    expect(callGirl.hp).toBe(12);
    expect(callGirl.statuses['status.evasion']).toBe(1);
    expect(getUnitRow(callGirl)).toBe('rearguard');
    expect(getUnit(state, 'unit.gm')!.statuses['status.evasion']).toBe(2);

    // End Turn 1: Foreman selects Hook Pull (10 DMG after Stoke) targeting Rearguard
    state = readyAllHeroes(state);
    expect(getUnit(state, 'enemy.foreman')!.actionIntentId).toBe('intent.hook_pull');

    // First verify Call Girl's self-dodge (force lowest HP so Hook Pull targets Call Girl)
    getUnit(state, callGirl.id)!.hp = 8; // 8 <= 10 Hook Pull DMG -> Foreman targets Call Girl!
    const foremanBeforeSelfDodge = getUnit(state, 'enemy.foreman')!.hp;
    state = readyAllHeroes(state);

    expect(getUnit(state, callGirl.id)!.hp).toBe(8); // Dodged!
    expect(getUnit(state, callGirl.id)!.statuses['status.evasion']).toBeUndefined();
    expect(getUnitRow(getUnit(state, callGirl.id)!)).toBe('rearguard'); // pull canceled
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(foremanBeforeSelfDodge - 3);

    // Next test GM dodge triggering Call Girl's 3 DMG counter (give Call Girl block so Hook Pull targets GM)
    getUnit(state, callGirl.id)!.block = 10;
    getUnit(state, 'enemy.foreman')!.actionIntentId = 'intent.hook_pull';
    const foremanBeforeGmDodge = getUnit(state, 'enemy.foreman')!.hp;
    const gmHpBefore = getUnit(state, 'unit.gm')!.hp;
    state = readyAllHeroes(state);

    expect(getUnit(state, 'unit.gm')!.hp).toBe(gmHpBefore);
    expect(getUnit(state, 'unit.gm')!.statuses['status.evasion']).toBe(1);
    expect(getUnitRow(getUnit(state, 'unit.gm')!)).toBe('rearguard');
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(foremanBeforeGmDodge - 3);

    // Call Girl expires on this EoR -> GM keeps leftover 1 Evasion stack!
    expect(getUnit(state, callGirl.id)).toBeUndefined();
    expect(getUnit(state, 'unit.gm')!.statuses['status.evasion']).toBe(1);
  });

  it('5. Summons obey non-hero rules and do not prevent party defeat', () => {
    let state = createInitialGameState(createSeededRng(205), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;
    const bouncerCard = gm.hand.find((c) => c.defId === 'card.velvet_bouncer')!;

    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.gm',
      cardUid: bouncerCard.uid,
    });
    const bouncer = state.units.find((u) => u.isSummon && u.summonDefId === 'summon.velvet_bouncer')!;

    expect(canMoveRow(state, bouncer.id).ok).toBe(false);
    expect(canSwapRow(state, 'unit.gm', bouncer.id).ok).toBe(false);
    expect(canPlayCard(state, bouncer.id, 'any').ok).toBe(false);
    expect(
      applyPlayerIntent(state, { type: 'SET_READY', unitId: bouncer.id, ready: true })
    ).toBe(state);

    getUnit(state, 'unit.mumei')!.hp = 1;
    getUnit(state, 'unit.gm')!.hp = 0;
    getUnit(state, 'unit.lili')!.hp = 0;

    state = readyAllHeroes(state);
    expect(state.outcome).toBe('defeat');
  });
});
