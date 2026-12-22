import { describe, expect, it } from 'vitest';
import {
  applyPlayerIntent,
  canMoveRow,
  canSwapRow,
  canUseSnore,
  computeSkyClue,
  createInitialGameState,
  getUnit,
  getUnitRow,
  isUnitWideOpen,
  isVanguardEmpty,
  QUARRY_RIG_SKY_TRACK,
} from '../combat';
import { createSeededRng, RngFn } from '../rng';
import { GameState, UnitState } from '../../shared/contracts';

function fixedRollRng(rolls: number[]): RngFn {
  let idx = 0;
  return () => {
    const r = idx < rolls.length ? rolls[idx++] : 10;
    return (r - 0.5) / 20;
  };
}

function readyAllParty(state: GameState, rng: RngFn = fixedRollRng([10])): GameState {
  let next = state;
  for (const u of next.units) {
    if (u.faction === 'party' && u.hp > 0 && !u.ready) {
      next = applyPlayerIntent(next, { type: 'SET_READY', unitId: u.id, ready: true }, rng);
    }
  }
  return next;
}

describe('faced-dice-rpg v0.2 — Phase 1 (Combat & Pacing) & Phase 2 (Vanguard / Rearguard)', () => {
  // =========================================================================
  // PHASE 1 TESTS
  // =========================================================================

  it('Phase 1.1: Foreman keeps 140 HP and starts with D&D 3-slot Action/Bonus/Reaction economy', () => {
    const state = createInitialGameState(createSeededRng(101), { skipInitialShuffle: true });
    const foreman = getUnit(state, 'enemy.foreman')!;

    expect(foreman.hp).toBe(140);
    expect(foreman.maxHp).toBe(140);
    expect(foreman.actionIntentId).toBe('intent.haymaker');
    expect(foreman.bonusIntentId).toBe('intent.stoke_furnace');
    expect(foreman.reactionArmed).toBe(true);
    expect(foreman.reactionDef?.id).toBe('reaction.quarry_counter');
  });

  it('Phase 1.2: Foreman Bonus Action executes Stoke Furnace (+2 next ATK) by default and Brace the Rig (+6 BLK, non-consecutive) on <75% HP or >=20 DMG taken', () => {
    let state = createInitialGameState(createSeededRng(102), { skipInitialShuffle: true });

    // Turn 1: Foreman at 140/140 HP -> Action: Haymaker (12 to Vanguard Mumei), Bonus: Stoke Furnace (+2 next ATK)
    state = readyAllParty(state);
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(28); // 40 - 12
    expect(getUnit(state, 'enemy.foreman')!.nextAttackDamageBonus).toBe(2);
    expect(
      state.recentEvents.some(
        (e) => e.type === 'ENEMY_ACTION' && e.slot === 'bonus' && e.intentId === 'intent.stoke_furnace'
      )
    ).toBe(true);

    // Deal >=20 DMG to Foreman during Turn 2 (Mumei CRUEL SUN peak nat20 = 22 DMG!)
    const mumei = getUnit(state, 'unit.mumei')!;
    mumei.hand = [{ uid: 'sun::t2', defId: 'card.cruel_sun' }];
    mumei.energy = 3;
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'sun::t2' },
      fixedRollRng([20])
    );
    expect(getUnit(state, 'enemy.foreman')!.damageTakenLastPlayerPhase).toBe(22);

    // End Turn 2 -> Foreman's Turn 2 attack consumes +2 Stoke Furnace (Hook Pull: 8 + 2 = 10 DMG)
    // and selects Brace the Rig for Turn 3 because >=20 DMG was taken!
    state = readyAllParty(state);
    expect(
      state.recentEvents.some(
        (e) =>
          e.type === 'ENEMY_ACTION' &&
          e.slot === 'action' &&
          e.intentId === 'intent.hook_pull' &&
          e.effectiveDamage === 10
      )
    ).toBe(true);
    expect(getUnit(state, 'enemy.foreman')!.bonusIntentId).toBe('intent.brace_rig');

    // End Turn 3 -> Foreman executes Brace the Rig (+6 BLK, then 2 SCR ticks 4 DMG leaving 2 BLK),
    // and Turn 4 MUST NOT pick Brace the Rig 2x consecutively!
    state = readyAllParty(state);
    expect(
      state.recentEvents.some(
        (e) =>
          e.type === 'ENEMY_ACTION' &&
          e.slot === 'bonus' &&
          e.intentId === 'intent.brace_rig' &&
          e.blockGained === 6
      )
    ).toBe(true);
    expect(getUnit(state, 'enemy.foreman')!.block).toBe(2); // 6 BLK - 4 Scorched EoR tick
    expect(getUnit(state, 'enemy.foreman')!.bonusIntentId).toBe('intent.stoke_furnace');
  });

  it('Phase 1.3: Foreman Adaptive Action AI prioritizes Rivet Slam (exposed/low-HP/interrupted Haymaker) and Hook Pull (unprotected Rearguard setup)', () => {
    // 1) Haymaker interrupted with MRK + SCR -> next turn selects Rivet Slam
    let state = createInitialGameState(createSeededRng(103), { skipInitialShuffle: true });
    const foreman = getUnit(state, 'enemy.foreman')!;
    foreman.statuses['status.marked'] = 2;
    foreman.statuses['status.scorched'] = 2;
    state = readyAllParty(state);
    expect(state.recentEvents.some((e) => e.type === 'ENEMY_STAGGERED')).toBe(true);
    expect(getUnit(state, 'enemy.foreman')!.actionIntentId).toBe('intent.rivet_slam');

    // 2) Uninterrupted Haymaker with unprotected Rearguard -> Turn 2 selects Hook Pull
    let state2 = createInitialGameState(createSeededRng(104), { skipInitialShuffle: true });
    state2 = readyAllParty(state2);
    expect(getUnit(state2, 'enemy.foreman')!.actionIntentId).toBe('intent.hook_pull');

    // 3) Exposed / Wide Open (GM moved to Vanguard) -> next turn selects Rivet Slam
    let state3 = createInitialGameState(createSeededRng(105), { skipInitialShuffle: true });
    state3 = applyPlayerIntent(state3, { type: 'MOVE_ROW', unitId: 'unit.gm' });
    state3 = readyAllParty(state3);
    expect(getUnit(state3, 'enemy.foreman')!.actionIntentId).toBe('intent.rivet_slam');
  });

  it('Phase 1.4: Foreman Reaction Quarry Counter fires on 3rd direct attack hit (4 DMG + 4 BLK), fires 1/round, re-arms on Enemy Turn start, and skips if KO', () => {
    let state = createInitialGameState(createSeededRng(106), { skipInitialShuffle: true });
    const mumei = getUnit(state, 'unit.mumei')!;
    mumei.hand = [
      { uid: 'b1', defId: 'card.melon_bash' },
      { uid: 'b2', defId: 'card.melon_bash' },
      { uid: 'b3', defId: 'card.melon_bash' },
      { uid: 'b4', defId: 'card.melon_bash' },
    ];
    mumei.energy = 4;

    // Hit 1 & 2: reaction stays armed
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'b1', targetId: 'enemy.foreman' },
      fixedRollRng([10])
    );
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'b2', targetId: 'enemy.foreman' },
      fixedRollRng([10])
    );
    expect(getUnit(state, 'enemy.foreman')!.reactionArmed).toBe(true);
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(40);
    expect(getUnit(state, 'enemy.foreman')!.block).toBe(0);

    // Hit 3: Quarry Counter triggers! 4 DMG to Mumei (40 -> 36) + 4 BLK to Foreman
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'b3', targetId: 'enemy.foreman' },
      fixedRollRng([10])
    );
    expect(getUnit(state, 'enemy.foreman')!.reactionArmed).toBe(false);
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(36);
    expect(getUnit(state, 'enemy.foreman')!.block).toBe(4);
    expect(
      state.recentEvents.some(
        (e) =>
          e.type === 'ENEMY_REACTION_TRIGGERED' &&
          e.reactionId === 'reaction.quarry_counter' &&
          e.targetId === 'unit.mumei' &&
          e.damage === 4 &&
          e.blockGained === 4
      )
    ).toBe(true);

    // Hit 4 same turn: does NOT re-trigger
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'b4', targetId: 'enemy.foreman' },
      fixedRollRng([10])
    );
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(36);

    // End Turn -> Reaction re-arms for Turn 2
    state = readyAllParty(state);
    expect(getUnit(state, 'enemy.foreman')!.reactionArmed).toBe(true);
    expect(getUnit(state, 'enemy.foreman')!.directHitsTakenThisPlayerPhase).toBe(0);
  });

  it('Phase 1.5: Wonky Day/Night Cycle follows Quarry Rig 6-turn loop with decipherable history and clues; CRUEL SUN is Peak-only + Retain', () => {
    let state = createInitialGameState(createSeededRng(107), { skipInitialShuffle: true });
    expect(QUARRY_RIG_SKY_TRACK).toEqual(['dawn', 'peak', 'night', 'night', 'peak', 'dusk']);

    const expectedPhases = ['dawn', 'peak', 'night', 'night', 'peak', 'dusk', 'dawn', 'peak'];
    const expectedClues = [
      computeSkyClue('dawn', 'peak'), // brightening
      computeSkyClue('peak', 'night'), // anomalous
      computeSkyClue('night', 'night'), // anomalous
      computeSkyClue('night', 'peak'), // anomalous
      computeSkyClue('peak', 'dusk'), // dimming
      computeSkyClue('dusk', 'dawn'), // brightening
      computeSkyClue('dawn', 'peak'), // brightening
      computeSkyClue('peak', 'night'), // anomalous
    ];

    for (let i = 0; i < expectedPhases.length; i++) {
      expect(state.turn).toBe(i + 1);
      expect(state.skyCycle.currentPhase).toBe(expectedPhases[i]);
      expect(state.skyCycle.nextClue).toBe(expectedClues[i]);
      expect(state.skyCycle.nextClueText.length).toBeGreaterThan(0);
      expect(state.skyCycle.history).toHaveLength(i + 1);
      expect(state.skyCycle.history[i]).toEqual({ turn: i + 1, phase: expectedPhases[i] });

      // Keep party alive across 8 turns of observation
      for (const u of state.units) {
        if (u.faction === 'party') u.hp = u.maxHp;
      }
      if (i < expectedPhases.length - 1) {
        state = readyAllParty(state);
      }
    }
  });

  it('Phase 1.6: Bounded Comatose (Turn 1 EoR 11+ wakes clean, Turn 2 EoR auto-wakes clean) + 0E SNORE (4 enemy / 2 teammates-only friendly fire, 1/turn)', () => {
    let state = createInitialGameState(createSeededRng(108), {
      skipInitialShuffle: true,
      persistedUltimateCastCount: 2,
    });
    const lili = getUnit(state, 'unit.lili')!;
    lili.pinnedSignature!.cooldown = 0;
    lili.pinnedSignature!.unlockedMode = 'overdrive_finale';
    lili.energy = 3;

    // SNORE rejected when not Comatose
    expect(canUseSnore(state, 'unit.lili').ok).toBe(false);
    expect(applyPlayerIntent(state, { type: 'SNORE', actorId: 'unit.lili' })).toBe(state);

    // Cast OVERDRIVE FINALE -> enter Comatose
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_SIGNATURE', actorId: 'unit.lili' },
      fixedRollRng([10])
    );

    // Advance to Comatose Turn 1 (Turn 2)
    state = readyAllParty(state);
    expect(getUnit(state, 'unit.lili')!.statuses['status.comatose']).toBe(1);
    expect(getUnit(state, 'unit.lili')!.energy).toBe(0);

    // Give Mumei 1 BLK so we verify SNORE respects Block (2 - 1 = 1 HP loss)
    getUnit(state, 'unit.mumei')!.block = 1;
    const mumeiHpBefore = getUnit(state, 'unit.mumei')!.hp;
    const gmHpBefore = getUnit(state, 'unit.gm')!.hp;
    const gmBlkBefore = getUnit(state, 'unit.gm')!.block; // +6 Adrenaline BLK
    const liliBlkBefore = getUnit(state, 'unit.lili')!.block; // 16 BLK
    const foremanHpBefore = getUnit(state, 'enemy.foreman')!.hp;

    // Cast 0E SNORE while Comatose! Hits enemies (4) + teammates only (2), excluding Lili!
    expect(canUseSnore(state, 'unit.lili').ok).toBe(true);
    state = applyPlayerIntent(state, { type: 'SNORE', actorId: 'unit.lili' });
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(foremanHpBefore - 4);
    expect(getUnit(state, 'unit.mumei')!.block).toBe(0);
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(mumeiHpBefore - 1);
    expect(getUnit(state, 'unit.gm')!.block).toBe(gmBlkBefore - 2);
    expect(getUnit(state, 'unit.gm')!.hp).toBe(gmHpBefore);
    expect(getUnit(state, 'unit.lili')!.block).toBe(liliBlkBefore); // Lili excluded from friendly fire!
    expect(state.recentEvents.some((e) => e.type === 'SNORE_CAST')).toBe(true);

    // Second SNORE same turn is rejected (1/turn)
    expect(canUseSnore(state, 'unit.lili').ok).toBe(false);
    expect(applyPlayerIntent(state, { type: 'SNORE', actorId: 'unit.lili' })).toBe(state);

    // Turn 1 EoR roll 10 -> stays Comatose for Turn 2, where SNORE is usable again!
    state = readyAllParty(state, () => (10 - 0.5) / 20);
    expect(getUnit(state, 'unit.lili')!.statuses['status.comatose']).toBe(1);
    expect(canUseSnore(state, 'unit.lili').ok).toBe(true);

    // Turn 2 EoR -> guaranteed auto-wake with NO Drowsy!
    state = readyAllParty(state, () => (1 - 0.5) / 20);
    expect(getUnit(state, 'unit.lili')!.statuses['status.comatose']).toBeUndefined();
    expect(getUnit(state, 'unit.lili')!.statuses['status.drowsy']).toBeUndefined();
    expect(getUnit(state, 'unit.lili')!.energy).toBe(3);
    expect(
      state.recentEvents.some(
        (e) => e.type === 'COMATOSE_WAKE_CHECK' && e.wokeCleanly && e.autoWoke === true
      )
    ).toBe(true);
  });

  // =========================================================================
  // PHASE 2 TESTS — VANGUARD / REARGUARD ROW GRID
  // =========================================================================

  it('Phase 2.1: Starting formation assigns Mumei=Vanguard, GM & Lili=Rearguard with zero forced stat changes', () => {
    const state = createInitialGameState(createSeededRng(201), { skipInitialShuffle: true });
    expect(getUnitRow(getUnit(state, 'unit.mumei')!)).toBe('vanguard');
    expect(getUnitRow(getUnit(state, 'unit.gm')!)).toBe('rearguard');
    expect(getUnitRow(getUnit(state, 'unit.lili')!)).toBe('rearguard');
    expect(isVanguardEmpty(state)).toBe(false);
  });

  it('Phase 2.2: 0E MOVE_ROW and SWAP_ROW enforce 1/turn per living hero, opposite-row swap rule, and reset on Turn Start', () => {
    let state = createInitialGameState(createSeededRng(202), { skipInitialShuffle: true });

    // GM (Rearguard) cannot swap with Lili (also Rearguard)
    expect(canSwapRow(state, 'unit.gm', 'unit.lili').ok).toBe(false);
    expect(
      applyPlayerIntent(state, { type: 'SWAP_ROW', unitId: 'unit.gm', allyId: 'unit.lili' })
    ).toBe(state);

    // GM swaps with Mumei (Vanguard) at 0E -> GM becomes Vanguard, Mumei becomes Rearguard
    const gmEnergyBefore = getUnit(state, 'unit.gm')!.energy;
    state = applyPlayerIntent(state, {
      type: 'SWAP_ROW',
      unitId: 'unit.gm',
      allyId: 'unit.mumei',
    });
    expect(getUnit(state, 'unit.gm')!.energy).toBe(gmEnergyBefore);
    expect(getUnitRow(getUnit(state, 'unit.gm')!)).toBe('vanguard');
    expect(getUnitRow(getUnit(state, 'unit.mumei')!)).toBe('rearguard');
    expect(state.recentEvents.some((e) => e.type === 'ROW_SWAPPED')).toBe(true);

    // GM cannot move again this turn, but Mumei STILL has her own 0E row action!
    expect(canMoveRow(state, 'unit.gm').ok).toBe(false);
    expect(canMoveRow(state, 'unit.mumei').ok).toBe(true);
    state = applyPlayerIntent(state, { type: 'MOVE_ROW', unitId: 'unit.mumei' });
    expect(getUnitRow(getUnit(state, 'unit.mumei')!)).toBe('vanguard');
    expect(state.recentEvents.some((e) => e.type === 'ROW_MOVED')).toBe(true);

    // Next turn resets rowActionUsedThisTurn
    state = readyAllParty(state);
    expect(canMoveRow(state, 'unit.gm').ok).toBe(true);
    expect(canMoveRow(state, 'unit.mumei').ok).toBe(true);
  });

  it('Phase 2.3: Drowsy hero can self-move/swap; Comatose hero cannot self-move but CAN be swapped by a living teammate in opposite row', () => {
    let state = createInitialGameState(createSeededRng(203), { skipInitialShuffle: true });

    // Drowsy Lili can self-move to Vanguard
    getUnit(state, 'unit.lili')!.statuses['status.drowsy'] = 1;
    expect(canMoveRow(state, 'unit.lili').ok).toBe(true);
    state = applyPlayerIntent(state, { type: 'MOVE_ROW', unitId: 'unit.lili' });
    expect(getUnitRow(getUnit(state, 'unit.lili')!)).toBe('vanguard');

    // Comatose Lili cannot self-move or initiate swap
    getUnit(state, 'unit.lili')!.statuses['status.comatose'] = 1;
    getUnit(state, 'unit.lili')!.rowActionUsedThisTurn = false;
    expect(canMoveRow(state, 'unit.lili').ok).toBe(false);
    expect(canSwapRow(state, 'unit.lili', 'unit.gm').ok).toBe(false);

    // Living teammate GM (Rearguard) CAN swap Comatose Lili (Vanguard) back to Rearguard!
    expect(canSwapRow(state, 'unit.gm', 'unit.lili').ok).toBe(true);
    state = applyPlayerIntent(state, {
      type: 'SWAP_ROW',
      unitId: 'unit.gm',
      allyId: 'unit.lili',
    });
    expect(getUnitRow(getUnit(state, 'unit.lili')!)).toBe('rearguard');
    expect(getUnitRow(getUnit(state, 'unit.gm')!)).toBe('vanguard');
  });

  it('Phase 2.4: Empty Vanguard exposes Rearguard to Front AoE Haymaker; Hook Pull targets Rearguard and pulls to Vanguard (or is intercepted)', () => {
    // 1) Normal formation: Haymaker hits ONLY Vanguard (Mumei), Rearguard takes 0
    let state = createInitialGameState(createSeededRng(204), { skipInitialShuffle: true });
    state = readyAllParty(state);
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(28); // 40 - 12
    expect(getUnit(state, 'unit.gm')!.hp).toBe(36);
    expect(getUnit(state, 'unit.lili')!.hp).toBe(32);

    // 2) Turn 2 Hook Pull ruthlessly targets Wide-Open-vulnerable Rearguard (GM: 36 HP) -> deals 8+2 stoked = 10 DMG and yanks GM to Vanguard!
    expect(getUnit(state, 'enemy.foreman')!.actionIntentId).toBe('intent.hook_pull');
    state = readyAllParty(state);
    expect(getUnit(state, 'unit.gm')!.hp).toBe(26); // 36 - 10
    expect(getUnitRow(getUnit(state, 'unit.gm')!)).toBe('vanguard');
    expect(isUnitWideOpen(state, getUnit(state, 'unit.gm')!)).toBe(true);
    expect(getUnit(state, 'enemy.foreman')!.actionIntentId).toBe('intent.rivet_slam'); // Immediate ruthless follow-up!
    expect(
      state.recentEvents.some(
        (e) => e.type === 'UNIT_PULLED_TO_ROW' && e.targetId === 'unit.gm' && e.toRow === 'vanguard'
      )
    ).toBe(true);

    // 3) Empty Vanguard Rule: move Mumei to Rearguard -> all 3 in Rearguard -> Haymaker hits ALL 3!
    let emptyState = createInitialGameState(createSeededRng(205), { skipInitialShuffle: true });
    emptyState = applyPlayerIntent(emptyState, { type: 'MOVE_ROW', unitId: 'unit.mumei' });
    expect(isVanguardEmpty(emptyState)).toBe(true);
    emptyState = readyAllParty(emptyState);
    expect(getUnit(emptyState, 'unit.mumei')!.hp).toBe(28); // 40 - 12
    expect(getUnit(emptyState, 'unit.lili')!.hp).toBe(20); // 32 - 12
    expect(getUnit(emptyState, 'unit.gm')!.hp).toBe(18); // 36 - 18 (12 * 1.5 Wide Open!)
  });

  it('Phase 2.5: GM Wide Open (+50% DMG) is exclusive to GM, triggers when unshielded in front, and recognizes future Vanguard summons', () => {
    let state = createInitialGameState(createSeededRng(206), { skipInitialShuffle: true });
    const mumei = getUnit(state, 'unit.mumei')!;
    const gm = getUnit(state, 'unit.gm')!;
    const lili = getUnit(state, 'unit.lili')!;

    // Starting formation: Mumei in Vanguard shields GM in Rearguard
    expect(isUnitWideOpen(state, gm)).toBe(false);
    expect(isUnitWideOpen(state, mumei)).toBe(false);
    expect(isUnitWideOpen(state, lili)).toBe(false);

    // Move GM to Vanguard -> GM is Wide Open (+50% DMG taken)!
    state = applyPlayerIntent(state, { type: 'MOVE_ROW', unitId: 'unit.gm' });
    expect(isUnitWideOpen(state, getUnit(state, 'unit.gm')!)).toBe(true);

    // Rivet Slam (14 ST) on Wide Open GM deals floor(14 * 1.5) = 21 DMG!
    getUnit(state, 'enemy.foreman')!.actionIntentId = 'intent.rivet_slam';
    state = readyAllParty(state);
    expect(getUnit(state, 'unit.gm')!.hp).toBe(15); // 36 - 21

    // Summon-ready check: GM in Rearguard, Mumei in Rearguard, but a living Vanguard summon shields GM!
    const state2 = createInitialGameState(createSeededRng(207), { skipInitialShuffle: true });
    getUnit(state2, 'unit.mumei')!.row = 'rearguard';
    expect(isUnitWideOpen(state2, getUnit(state2, 'unit.gm')!)).toBe(true);

    const bouncerSummon: UnitState = {
      id: 'summon.velvet_bouncer',
      name: 'Velvet Bouncer',
      subtitle: 'Vanguard Summon',
      faction: 'party',
      isSummon: true,
      row: 'vanguard',
      hp: 20,
      maxHp: 20,
      block: 0,
      energy: 0,
      maxEnergy: 0,
      handSize: 0,
      hand: [],
      drawPile: [],
      discardPile: [],
      exhaustPile: [],
      statuses: {},
      ready: true,
      armedReactions: [],
    };
    state2.units.push(bouncerSummon);
    expect(isVanguardEmpty(state2)).toBe(false);
    expect(isUnitWideOpen(state2, getUnit(state2, 'unit.gm')!)).toBe(false);
  });
});
