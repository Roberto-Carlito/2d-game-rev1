import { describe, expect, it } from 'vitest';
import {
  applyPlayerIntent,
  computeHostileIntentDamage,
  createInitialGameState,
  executeOps,
  getUnit,
  startNextFight,
} from '../combat';
import { createSeededRng, RngFn } from '../rng';
import { CardDef, GameState } from '../../shared/contracts';

/** Returns an RNG that produces specific 1..20 D20 rolls in sequence, then falls back to 10 (solid). */
function fixedRollRng(rolls: number[]): RngFn {
  let idx = 0;
  return () => {
    const r = idx < rolls.length ? rolls[idx++] : 10;
    // rollD20 computes Math.floor(rng() * 20) + 1 => (r - 0.5) / 20 yields exact r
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

describe('faced-dice-rpg v0.1 — All 17 Playtest #1 Verification Scenarios', () => {
  it('Scenario 1: Blind Draw 5 + Fisher-Yates reshuffle only when drawPile empties + no self-reshuffle (Survey Stride)', () => {
    const rng = createSeededRng(42);
    let state = createInitialGameState(rng);
    const mumei = getUnit(state, 'unit.mumei')!;
    expect(mumei.hand).toHaveLength(5);
    expect(mumei.drawPile).toHaveLength(5);
    expect(mumei.discardPile).toHaveLength(0);

    // Put only Survey Stride in hand, empty drawPile AND discardPile -> Survey Stride draw 1 must NOT redraw itself!
    mumei.hand = [{ uid: 'test::stride', defId: 'card.survey_stride' }];
    mumei.drawPile = [];
    mumei.discardPile = [];
    mumei.energy = 3;

    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'test::stride',
    });
    const mumeiAfter = getUnit(state, 'unit.mumei')!;
    expect(mumeiAfter.block).toBe(3);
    expect(mumeiAfter.hand).toHaveLength(0);
    expect(mumeiAfter.discardPile.map((c) => c.uid)).toEqual(['test::stride']);

    // Verify drawPile does NOT reshuffle discardPile while drawPile still has cards
    mumeiAfter.drawPile = [{ uid: 'top::1', defId: 'card.rind_guard' }];
    mumeiAfter.discardPile = [{ uid: 'disc::1', defId: 'card.melon_bash' }];
    mumeiAfter.hand = [{ uid: 'test::stride2', defId: 'card.survey_stride' }];
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'test::stride2' },
      rng
    );
    const mumeiAfter2 = getUnit(state, 'unit.mumei')!;
    expect(mumeiAfter2.hand.map((c) => c.uid)).toEqual(['top::1']);
    expect(mumeiAfter2.discardPile.map((c) => c.uid)).toContain('disc::1');
  });

  it('Scenario 2: Rejects 2E at 1E, rejects flaw play, rejects Watermelon Intercept on self, allows Melon Bonk on self, duplicate UIDs independent', () => {
    let state = createInitialGameState(createSeededRng(7), { skipInitialShuffle: true });
    const mumei = getUnit(state, 'unit.mumei')!;
    mumei.hand = [
      { uid: 'bash::0', defId: 'card.melon_bash' },
      { uid: 'bash::1', defId: 'card.melon_bash' },
      { uid: 'cleave::0', defId: 'card.solar_cleave' },
      { uid: 'intercept::0', defId: 'card.watermelon_intercept' },
      { uid: 'bonk::0', defId: 'card.melon_bonk' },
      { uid: 'flaw::0', defId: 'card.weak_in_the_knees' },
    ];
    mumei.energy = 1;

    // Reject 2E card at 1E
    expect(
      applyPlayerIntent(state, { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'cleave::0' })
    ).toBe(state);

    // Reject flaw card
    expect(
      applyPlayerIntent(state, { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'flaw::0' })
    ).toBe(state);

    // Reject Watermelon Intercept on self
    expect(
      applyPlayerIntent(state, {
        type: 'PLAY_CARD',
        actorId: 'unit.mumei',
        cardUid: 'intercept::0',
        targetId: 'unit.mumei',
      })
    ).toBe(state);

    // Allow Melon Bonk on self (clears flaw::0!)
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'bonk::0',
      targetId: 'unit.mumei',
    });
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(39);
    expect(getUnit(state, 'unit.mumei')!.exhaustPile.map((c) => c.uid)).toContain('flaw::0');

    // Play bash::0, bash::1 stays in hand independently
    state = applyPlayerIntent(
      state,
      {
        type: 'PLAY_CARD',
        actorId: 'unit.mumei',
        cardUid: 'bash::0',
        targetId: 'enemy.foreman',
      },
      fixedRollRng([10])
    );
    expect(getUnit(state, 'unit.mumei')!.hand.map((c) => c.uid)).toContain('bash::1');
    expect(getUnit(state, 'unit.mumei')!.hand.map((c) => c.uid)).not.toContain('bash::0');
  });

  it('Scenario 3: Marked +2 per hit; Marked + Scorched Turn 1 staggers Haymaker; Scorched ticks 2*stacks EoR and decays -1', () => {
    let state = createInitialGameState(createSeededRng(1), { skipInitialShuffle: true });
    const mumei = getUnit(state, 'unit.mumei')!;
    mumei.hand = [
      { uid: 'bash::0', defId: 'card.melon_bash' },
      { uid: 'cleave::0', defId: 'card.solar_cleave' },
    ];
    mumei.energy = 3;

    // Melon Bash solid (roll 10) -> 6 DMG + 1 Marked (Foreman 140 -> 134, MRK=1)
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'bash::0', targetId: 'enemy.foreman' },
      fixedRollRng([10])
    );
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(134);
    expect(getUnit(state, 'enemy.foreman')!.statuses['status.marked']).toBe(1);

    // Solar Cleave nat20 (roll 20) -> 10 base + 2 Marked = 12 DMG + 2 Scorched (Foreman 134 -> 122, SCR=2)
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'cleave::0' },
      fixedRollRng([20])
    );
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(122);
    expect(getUnit(state, 'enemy.foreman')!.statuses['status.scorched']).toBe(2);

    // End Turn 1 -> Foreman Haymaker STAGGERED (0 party DMG), Scorched ticks 2*2=4 DMG (122 -> 118), decays 2 -> 1
    state = readyAllParty(state);
    expect(state.recentEvents.some((e) => e.type === 'ENEMY_STAGGERED')).toBe(true);
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(40);
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(118);
    expect(getUnit(state, 'enemy.foreman')!.statuses['status.scorched']).toBe(1);
    expect(getUnit(state, 'enemy.foreman')!.statuses['status.marked']).toBeUndefined();
  });

  it('Scenario 4: Watermelon Intercept blocks single-target Rivet Slam (Lili takes 0, Mumei absorbs) and ignores AoE Haymaker', () => {
    let state = createInitialGameState(createSeededRng(2), { skipInitialShuffle: true });
    // Move Lili into Vanguard so AoE Haymaker hits both Mumei and Lili
    state = applyPlayerIntent(state, { type: 'MOVE_ROW', unitId: 'unit.lili' });
    const mumei = getUnit(state, 'unit.mumei')!;
    mumei.hand = [
      { uid: 'guard::0', defId: 'card.rind_guard' },
      { uid: 'int::0', defId: 'card.watermelon_intercept' },
    ];
    // Turn 1 is AoE Haymaker (12 Front AoE). Arm intercept on Lili -> Haymaker must NOT trigger intercept!
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'guard::0',
    });
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'int::0',
      targetId: 'unit.lili',
    });
    state = readyAllParty(state);
    expect(state.recentEvents.some((e) => e.type === 'REACTION_TRIGGERED')).toBe(false);
    expect(getUnit(state, 'unit.lili')!.hp).toBe(20); // 32 - 12 Front AoE

    // Force Rivet Slam (14 ST + 2 Stoke Furnace = 16) on Turn 2 targeting lowest-HP Front = Lili (20 HP)
    const foremanT2 = getUnit(state, 'enemy.foreman')!;
    foremanT2.actionIntentId = 'intent.rivet_slam';
    const mumeiT2 = getUnit(state, 'unit.mumei')!;
    mumeiT2.hand = [
      { uid: 'guard::1', defId: 'card.rind_guard' },
      { uid: 'int::1', defId: 'card.watermelon_intercept' },
    ];
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'guard::1',
    });
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'int::1',
      targetId: 'unit.lili',
    });
    const mumeiHpBefore = getUnit(state, 'unit.mumei')!.hp; // 34 (40 - (12 - 6))
    state = readyAllParty(state);
    expect(state.recentEvents.some((e) => e.type === 'REACTION_TRIGGERED')).toBe(true);
    expect(getUnit(state, 'unit.lili')!.hp).toBe(20); // Took 0!
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(mumeiHpBefore - 10); // (14 + 2 stoked) - 6 BLK = 10 HP loss on Mumei
  });

  it('Scenario 5: Melon Bonk clears Flaw or Drowsy; uncleaned Flaw auto-fires at End Turn for 3 DMG and exhausts', () => {
    let state = createInitialGameState(createSeededRng(3), { skipInitialShuffle: true });
    const mumei = getUnit(state, 'unit.mumei')!;
    const lili = getUnit(state, 'unit.lili')!;
    lili.statuses['status.drowsy'] = 1;
    mumei.hand = [
      { uid: 'bonk::0', defId: 'card.melon_bonk' },
      { uid: 'flaw::uncleaned', defId: 'card.weak_in_the_knees' },
    ];

    // Bonk clears Lili's Drowsy for 1 non-attack DMG
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'bonk::0',
      targetId: 'unit.lili',
    });
    expect(getUnit(state, 'unit.lili')!.statuses['status.drowsy']).toBeUndefined();
    expect(getUnit(state, 'unit.lili')!.hp).toBe(31);

    // Uncleaned flaw on Mumei auto-fires at End Turn for 3 DMG and exhausts (plus 12 Haymaker = 15 total loss)
    state = readyAllParty(state);
    expect(
      state.recentEvents.some((e) => e.type === 'FLAW_AUTO_FIRED' && e.unitId === 'unit.mumei' && e.damage === 3)
    ).toBe(true);
    expect(getUnit(state, 'unit.mumei')!.exhaustPile.map((c) => c.uid)).toContain('flaw::uncleaned');
    expect(getUnit(state, 'unit.mumei')!.hp).toBe(25);
  });

  it('Scenario 6 & 9: CRUEL SUN retains across turns, rejects non-Peak (Dawn/Night/Dusk), allows Peak (Turns 2 & 5), nat1 emits cruel_sun_fail + splash + flaw; Photosynthesis allows 5E', () => {
    let state = createInitialGameState(createSeededRng(4), { skipInitialShuffle: true });
    const mumei = getUnit(state, 'unit.mumei')!;
    mumei.hand = [{ uid: 'sun::0', defId: 'card.cruel_sun' }];

    // Turn 1 (Dawn) rejects CRUEL SUN
    expect(state.skyCycle.currentPhase).toBe('dawn');
    expect(applyPlayerIntent(state, { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'sun::0' })).toBe(state);

    // Advance to Turn 2 (Peak!): Cruel Sun retained in hand and now castable!
    state = readyAllParty(state);
    expect(state.turn).toBe(2);
    expect(state.skyCycle.currentPhase).toBe('peak');
    expect(getUnit(state, 'unit.mumei')!.hand.some((c) => c.uid === 'sun::0')).toBe(true);

    // Test Photosynthesis mid-turn 5E cap exception (start at 4E via bonus -> play 1E Photosynthesis -> 5E!)
    const mumeiT2 = getUnit(state, 'unit.mumei')!;
    mumeiT2.energy = 4;
    mumeiT2.hand.push({ uid: 'photo::0', defId: 'card.photosynthesis' });
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'photo::0',
    });
    expect(getUnit(state, 'unit.mumei')!.energy).toBe(5);

    // Play CRUEL SUN on Turn 2 (Peak) with nat1 (roll 1) -> cruel_sun_fail, 8 splash to ally, inject Weak in the Knees to hand
    const totalPartyHpBefore = state.units
      .filter((u) => u.faction === 'party')
      .reduce((acc, u) => acc + u.hp, 0);
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'sun::0' },
      fixedRollRng([1])
    );
    const resolvedEv = state.recentEvents.find((e) => e.type === 'CARD_RESOLVED');
    expect(resolvedEv && resolvedEv.type === 'CARD_RESOLVED' && resolvedEv.cutsceneTag).toBe(
      'cruel_sun_fail'
    );
    const totalPartyHpAfter = state.units
      .filter((u) => u.faction === 'party')
      .reduce((acc, u) => acc + u.hp, 0);
    expect(totalPartyHpBefore - totalPartyHpAfter).toBe(8);
    expect(
      getUnit(state, 'unit.mumei')!.hand.some((c) => c.defId === 'card.weak_in_the_knees')
    ).toBe(true);

    // Verify Turn 3 (Night) & Turn 4 (Night) reject, Turn 5 (Peak) allows
    const sun2 = { uid: 'sun::2', defId: 'card.cruel_sun' };
    getUnit(state, 'unit.mumei')!.hand.push(sun2);
    state = readyAllParty(state); // Turn 3: Night
    expect(state.skyCycle.currentPhase).toBe('night');
    expect(applyPlayerIntent(state, { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'sun::2' })).toBe(state);
    state = readyAllParty(state); // Turn 4: Night
    expect(state.skyCycle.currentPhase).toBe('night');
    expect(applyPlayerIntent(state, { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'sun::2' })).toBe(state);
    state = readyAllParty(state); // Turn 5: Peak!
    expect(state.skyCycle.currentPhase).toBe('peak');
    getUnit(state, 'unit.mumei')!.energy = 3;
    const turn5Next = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'sun::2' },
      fixedRollRng([10])
    );
    expect(turn5Next).not.toBe(state);
  });

  it('Scenario 7: Hybrid card targeting enemy applies damage to enemy and Block to actor (never enemy)', () => {
    const state = createInitialGameState(createSeededRng(5), { skipInitialShuffle: true });
    const mumei = getUnit(state, 'unit.mumei')!;
    const foreman = getUnit(state, 'enemy.foreman')!;
    const hybridOps: CardDef['resolution']['fixedOps'] = [
      { op: 'damage', amount: 5, scope: 'target', isAttack: true },
      { op: 'block', amount: 4 }, // default scope 'self'
    ];
    executeOps(hybridOps, {
      state,
      actor: mumei,
      target: foreman,
      rng: fixedRollRng([10]),
      reactiveTracker: { allyHit40: false, selfHit40: false },
    });
    expect(foreman.hp).toBe(135);
    expect(foreman.block).toBe(0);
    expect(mumei.block).toBe(4);
  });

  it('Scenario 8: nextCardSeq++ yields distinct UIDs for repeated inject_card calls in the same turn', () => {
    let state = createInitialGameState(createSeededRng(8), { skipInitialShuffle: true });
    const seq0 = state.nextCardSeq;
    const mumei = getUnit(state, 'unit.mumei')!;
    mumei.hand = [
      { uid: 'b1', defId: 'card.melon_bash' },
      { uid: 'b2', defId: 'card.melon_bash' },
    ];
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'b1', targetId: 'enemy.foreman' },
      fixedRollRng([1])
    );
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'b2', targetId: 'enemy.foreman' },
      fixedRollRng([1])
    );
    const topTwo = getUnit(state, 'unit.mumei')!.drawPile.slice(0, 2);
    expect(topTwo[0].uid).toBe(`inj::card.weak_in_the_knees::${seq0 + 1}`);
    expect(topTwo[1].uid).toBe(`inj::card.weak_in_the_knees::${seq0}`);
    expect(topTwo[0].uid).not.toBe(topTwo[1].uid);
  });

  it('Scenario 10: Syndicate Shake-Down steals up to 6 Block from Foreman Brace the Rig (+6 BLK) BEFORE damage; leftover Block resets start of next Enemy Turn', () => {
    let state = createInitialGameState(createSeededRng(10), { skipInitialShuffle: true });
    // Trigger Foreman conditional Bonus Action Brace the Rig (+6 BLK) by dropping him <75% HP (100/140)
    const foreman = getUnit(state, 'enemy.foreman')!;
    foreman.hp = 100;
    foreman.bonusIntentId = 'intent.brace_rig';
    state = readyAllParty(state); // End T1 -> Foreman executes Brace the Rig (+6 BLK) -> T2

    expect(state.turn).toBe(2);
    expect(getUnit(state, 'enemy.foreman')!.block).toBe(6);

    const gm = getUnit(state, 'unit.gm')!;
    gm.hand = [{ uid: 'shake::0', defId: 'card.syndicate_shakedown' }];
    gm.energy = 3;

    // Roll nat1 (3 DMG): steals 6 BLK FIRST (Foreman 6 -> 0 BLK, GM 0 -> 6 BLK), THEN 3 DMG hits Foreman HP (100 -> 97)
    state = applyPlayerIntent(
      state,
      {
        type: 'PLAY_CARD',
        actorId: 'unit.gm',
        cardUid: 'shake::0',
        targetId: 'enemy.foreman',
      },
      fixedRollRng([1])
    );
    expect(getUnit(state, 'unit.gm')!.block).toBe(6);
    expect(getUnit(state, 'enemy.foreman')!.block).toBe(0);
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(97);

    // Verify leftover Block resets at start of next Enemy Turn (and Brace the Rig cannot fire 2x consecutively)
    getUnit(state, 'enemy.foreman')!.block = 3;
    state = readyAllParty(state);
    expect(getUnit(state, 'enemy.foreman')!.block).toBe(0);
  });

  it('Scenario 11: Pimp Slap self-cast (oops/nat20) deduplicates target_and_self; Honed/Terrified ignore Pimp Slap and Melon Bonk', () => {
    let state = createInitialGameState(createSeededRng(11), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;
    gm.statuses['status.honed'] = 1;
    gm.statuses['status.terrified'] = 1;
    gm.hand = [
      { uid: 'slap::1', defId: 'card.pimp_slap' },
      { uid: 'slap::2', defId: 'card.pimp_slap' },
    ];
    gm.energy = 3;

    // Self-cast oops (roll 3): 1 DMG (ignores Honed +3 & Terrified -2!) + +4 BLK ONCE (not +8!)
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.gm', cardUid: 'slap::1', targetId: 'unit.gm' },
      fixedRollRng([3])
    );
    expect(getUnit(state, 'unit.gm')!.hp).toBe(35);
    expect(getUnit(state, 'unit.gm')!.block).toBe(4);
    expect(getUnit(state, 'unit.gm')!.statuses['status.honed']).toBe(1); // Not consumed!

    // Self-cast nat20 (roll 20): 1 DMG (absorbed by 4 BLK -> 3 BLK) + cleanse Terrified + Honed + +1E next turn ONCE (not +2E!)
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.gm', cardUid: 'slap::2', targetId: 'unit.gm' },
      fixedRollRng([20])
    );
    expect(getUnit(state, 'unit.gm')!.block).toBe(3);
    expect(getUnit(state, 'unit.gm')!.statuses['status.terrified']).toBeUndefined();
    expect(getUnit(state, 'unit.gm')!.nextTurnBonusEnergy).toBe(1);
  });

  it('Scenario 12: card.wide_open injects on unblocked hostile HP loss, blocked by status.shades_guard (incl. Pimp Slap nat1), ignores intercepts and friendly splashes', () => {
    let state = createInitialGameState(createSeededRng(12), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;
    gm.hand = [
      { uid: 'shades::0', defId: 'card.designer_shades' },
      { uid: 'slap::0', defId: 'card.pimp_slap' },
    ];
    gm.energy = 3;

    // Designer Shades (+7 BLK + shades_guard) blocks Pimp Slap nat1 Wide Open injection AND hostile Haymaker injection!
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.gm',
      cardUid: 'shades::0',
    });
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.gm', cardUid: 'slap::0', targetId: 'unit.mumei' },
      fixedRollRng([1])
    );
    expect(getUnit(state, 'unit.gm')!.hand.some((c) => c.defId === 'card.wide_open')).toBe(false);

    // Friendly splash on GM without shades_guard must NOT inject Wide Open
    const state2 = createInitialGameState(createSeededRng(13), { skipInitialShuffle: true });
    const mumei2 = getUnit(state2, 'unit.mumei')!;
    mumei2.hand = [{ uid: 'cleave::0', defId: 'card.solar_cleave' }];
    // Roll nat1 on Solar Cleave, force rng to pick GM (index 1 of 3 living allies => 0.4)
    let call = 0;
    const splashGmRng: RngFn = () => (call++ === 0 ? 0.01 : 0.4);
    const afterSplash = applyPlayerIntent(
      state2,
      { type: 'PLAY_CARD', actorId: 'unit.mumei', cardUid: 'cleave::0' },
      splashGmRng
    );
    expect(getUnit(afterSplash, 'unit.gm')!.hp).toBe(31);
    expect(getUnit(afterSplash, 'unit.gm')!.hand.some((c) => c.defId === 'card.wide_open')).toBe(false);

    // Unblocked hostile Haymaker without shades_guard DOES inject Wide Open (and discards at end of turn or stays? Wait: Enemy Turn runs BEFORE step 5 cleanupHandForEndTurn, let's check!)
    // Wait: during Turn 1 Enemy Turn, Haymaker hits GM for 10 unblocked HP loss -> injects Wide Open into GM's hand (and sets wideOpenTriggeredThisTurn = true)!
    expect(getUnit(state, 'unit.gm')!.statuses['status.shades_guard']).toBe(1);
    const afterProtectedTurn = readyAllParty(state);
    // Because GM had shades_guard (and took 3 unblocked HP loss: 10 - 7 = 3), Wide Open was blocked (neither in hand nor discardPile)!
    const gmProtected = getUnit(afterProtectedTurn, 'unit.gm')!;
    expect(
      [...gmProtected.hand, ...gmProtected.discardPile, ...gmProtected.drawPile].some(
        (c) => c.defId === 'card.wide_open'
      )
    ).toBe(false);

    // Now on Turn 2 without shades_guard, make GM lowest HP so Rivet Slam hits GM unblocked -> Wide Open injected!
    gmProtected.hp = 15;
    const afterUnprotected = readyAllParty(afterProtectedTurn);
    const gmUnprotected = getUnit(afterUnprotected, 'unit.gm')!;
    expect(
      [...gmUnprotected.hand, ...gmUnprotected.discardPile, ...gmUnprotected.drawPile].some(
        (c) => c.defId === 'card.wide_open'
      )
    ).toBe(true);
  });

  it('Scenario 13: NIG YOU GON GET JUMP deals 3 discrete hits (+2 Marked/hit = +6), consumes Honed on Hit #1 only, no-ops early KO, no tag detonation', () => {
    let state = createInitialGameState(createSeededRng(14), { skipInitialShuffle: true });
    const gm = getUnit(state, 'unit.gm')!;
    const foreman = getUnit(state, 'enemy.foreman')!;
    gm.pinnedSignature!.cooldown = 0;
    gm.energy = 3;
    gm.statuses['status.honed'] = 1;
    foreman.statuses['status.marked'] = 2;
    foreman.statuses['status.scorched'] = 2;

    // Solid roll (10): 4 base x 3 = 12 + Honed (+3 on Hit #1 only) + Marked (+2 x 3 = +6) = 21 total DMG! (No +8 tag detonation!)
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_SIGNATURE', actorId: 'unit.gm', targetId: 'enemy.foreman' },
      fixedRollRng([10])
    );
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(140 - 21);
    expect(getUnit(state, 'unit.gm')!.statuses['status.honed']).toBeUndefined();

    // Early KO test (Foreman at 5 HP -> dies on Hit #1, Hits #2 and #3 cleanly no-op)
    getUnit(state, 'enemy.foreman')!.hp = 5;
    getUnit(state, 'unit.gm')!.pinnedSignature!.cooldown = 0;
    getUnit(state, 'unit.gm')!.energy = 3;
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_SIGNATURE', actorId: 'unit.gm', targetId: 'enemy.foreman' },
      fixedRollRng([20])
    );
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(0);
    expect(state.outcome).toBe('victory');
  });

  it('Scenario 14: Lullaby nat1 whiffs Boss +5/Asleep/Rattled/Tempo; non-nat1 deals +5 Boss bonus + -4 intent + Rattled (-3) + Weakened (-25% floor) -> Haymaker 10 -> 2', () => {
    let state = createInitialGameState(createSeededRng(15), { skipInitialShuffle: true });
    const lili = getUnit(state, 'unit.lili')!;
    lili.hand = [
      { uid: 'lul::1', defId: 'card.lullaby_velvet_rind' },
      { uid: 'lul::2', defId: 'card.lullaby_velvet_rind' },
    ];
    lili.energy = 4;

    // Nat1 whiffs completely!
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.lili', cardUid: 'lul::1', targetId: 'enemy.foreman' },
      fixedRollRng([1])
    );
    expect(getUnit(state, 'enemy.foreman')!.hp).toBe(140);
    expect(getUnit(state, 'enemy.foreman')!.statuses['status.asleep']).toBeUndefined();
    expect(getUnit(state, 'enemy.foreman')!.statuses['status.rattled']).toBeUndefined();
    expect(getUnit(state, 'unit.lili')!.statuses['status.lullaby_tempo']).toBeUndefined();

    // Solid (roll 10): 4 Sonic DMG + 5 Boss bonus = 9 DMG + Asleep (-4) + Rattled (-3) + 1 Tempo
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_CARD', actorId: 'unit.lili', cardUid: 'lul::2', targetId: 'enemy.foreman' },
      fixedRollRng([10])
    );
    const foreman = getUnit(state, 'enemy.foreman')!;
    expect(foreman.hp).toBe(131);
    expect(foreman.statuses['status.asleep']).toBe(1);
    expect(foreman.statuses['status.rattled']).toBe(2);
    expect(getUnit(state, 'unit.lili')!.statuses['status.lullaby_tempo']).toBe(1);

    // Add Weakened -> Haymaker 10 => floor((10 - 3 - 4) * 0.75) = 2 DMG!
    foreman.statuses['status.weakened'] = 2;
    expect(computeHostileIntentDamage(foreman, 10)).toBe(2);
  });

  it('Scenario 15: MANIC PANIC queues pendingTerrified (teammates only) & +6 post-reset Adrenaline Block; detonate_tags preserves tags; <=40% tie opens modal; 0 HP ally drop triggers manic_panic', () => {
    // 1) Simultaneous <=40% tie on Haymaker (both Mumei and Lili in Vanguard) opens choice modal
    let tieState = createInitialGameState(createSeededRng(16), { skipInitialShuffle: true });
    tieState = applyPlayerIntent(tieState, { type: 'MOVE_ROW', unitId: 'unit.lili' });
    getUnit(tieState, 'unit.mumei')!.hp = 20; // 20 - 12 = 8 <= 16 (40%)
    getUnit(tieState, 'unit.lili')!.hp = 20; // 20 - 12 = 8 <= 12 (40%)
    tieState = readyAllParty(tieState);
    expect(tieState.pendingSignatureChoice).toEqual({ unitId: 'unit.lili', reason: 'tie' });

    // 2) 0 HP ally drop triggers manic_panic immediately (move GM to Vanguard so Haymaker hits him)
    let koAllyState = createInitialGameState(createSeededRng(17), { skipInitialShuffle: true });
    koAllyState = applyPlayerIntent(koAllyState, { type: 'MOVE_ROW', unitId: 'unit.gm' });
    getUnit(koAllyState, 'unit.gm')!.hp = 8; // 8 - 18 (Wide Open) = 0 HP!
    koAllyState = readyAllParty(koAllyState);
    expect(getUnit(koAllyState, 'unit.lili')!.pinnedSignature!.unlockedMode).toBe('manic_panic');

    // Cast MANIC PANIC with 2 Combo Tags active on Foreman (Marked + Rattled -> +8 DMG, preserved!)
    const foreman = getUnit(koAllyState, 'enemy.foreman')!;
    foreman.statuses['status.marked'] = 2;
    foreman.statuses['status.rattled'] = 2;
    getUnit(koAllyState, 'unit.lili')!.energy = 3;

    koAllyState = applyPlayerIntent(koAllyState, {
      type: 'PLAY_SIGNATURE',
      actorId: 'unit.lili',
    });
    expect(getUnit(koAllyState, 'enemy.foreman')!.hp).toBe(132); // 140 - 8
    expect(getUnit(koAllyState, 'enemy.foreman')!.statuses['status.marked']).toBe(2); // Non-consuming!
    expect(getUnit(koAllyState, 'unit.mumei')!.block).toBe(6);
    expect(getUnit(koAllyState, 'unit.mumei')!.pendingTerrified).toBe(true);
    expect(getUnit(koAllyState, 'unit.lili')!.pendingTerrified).toBeFalsy(); // Never Lili!

    // Advance turn -> Mumei gets +6 post-reset Adrenaline Block and Terrified = 1; Lili did NOT get EoR Drowsy!
    koAllyState = readyAllParty(koAllyState);
    expect(getUnit(koAllyState, 'unit.mumei')!.block).toBe(6);
    expect(getUnit(koAllyState, 'unit.mumei')!.statuses['status.terrified']).toBe(1);
    expect(getUnit(koAllyState, 'unit.lili')!.statuses['status.drowsy']).toBeUndefined();
  });

  it('Scenario 16: OVERDRIVE FINALE requires 3E, forces 0E + +10 Retained Block, blocks SHAKE_AWAKE/cleanse during Comatose, Turn 1 EoR 11+ wakes clean, Turn 2 EoR auto-wakes clean; 0E SHAKE_AWAKE refunds +1E on standard Drowsy', () => {
    let state = createInitialGameState(createSeededRng(18), {
      skipInitialShuffle: true,
      persistedUltimateCastCount: 2,
    });
    const lili = getUnit(state, 'unit.lili')!;
    lili.pinnedSignature!.cooldown = 0;
    lili.pinnedSignature!.unlockedMode = 'overdrive_finale';

    // Rejects at 2E (requires full 3E!)
    lili.energy = 2;
    expect(applyPlayerIntent(state, { type: 'PLAY_SIGNATURE', actorId: 'unit.lili' })).toBe(state);

    // Cast at 3E
    lili.energy = 3;
    state = applyPlayerIntent(
      state,
      { type: 'PLAY_SIGNATURE', actorId: 'unit.lili' },
      fixedRollRng([10])
    );
    expect(getUnit(state, 'unit.lili')!.statuses['status.comatose']).toBe(1);

    // End Turn 1 -> Turn 2 (Comatose Turn 1: 0E forced, +10 Retained Block + +6 Adrenaline Block = 16 Block)
    state = readyAllParty(state);
    const liliT2 = getUnit(state, 'unit.lili')!;
    expect(liliT2.energy).toBe(0);
    expect(liliT2.block).toBe(16); // +6 post-reset Adrenaline + +10 Comatose Retained Block

    // Blocks SHAKE_AWAKE & card play & cleanse during Comatose
    expect(
      applyPlayerIntent(state, {
        type: 'SHAKE_AWAKE',
        actorId: 'unit.mumei',
        targetId: 'unit.lili',
      })
    ).toBe(state);
    getUnit(state, 'unit.mumei')!.hand = [{ uid: 'bonk::c', defId: 'card.melon_bonk' }];
    state = applyPlayerIntent(state, {
      type: 'PLAY_CARD',
      actorId: 'unit.mumei',
      cardUid: 'bonk::c',
      targetId: 'unit.lili',
    });
    expect(getUnit(state, 'unit.lili')!.statuses['status.comatose']).toBe(1); // Undispellable!

    // End Turn 2 (Comatose Turn 1 EoR Wake Check):
    // Roll 11+ (12) wakes cleanly with full 3E and NO Drowsy:
    const cleanWakeState = readyAllParty(state, () => (12 - 0.5) / 20);
    expect(getUnit(cleanWakeState, 'unit.lili')!.statuses['status.comatose']).toBeUndefined();
    expect(getUnit(cleanWakeState, 'unit.lili')!.statuses['status.drowsy']).toBeUndefined();
    expect(getUnit(cleanWakeState, 'unit.lili')!.energy).toBe(3);

    // Roll 1-10 (4) stays Comatose for Turn 2 (0E, +10 BLK), then Turn 2 EoR guaranteed auto-wakes clean (no Drowsy!):
    state = readyAllParty(state, () => (4 - 0.5) / 20);
    const liliT3 = getUnit(state, 'unit.lili')!;
    expect(liliT3.statuses['status.comatose']).toBe(1);
    expect(liliT3.energy).toBe(0);
    expect(liliT3.block).toBe(10);

    state = readyAllParty(state, () => (1 - 0.5) / 20); // Even a nat1 cannot prevent Turn 2 EoR auto-wake!
    const liliT4 = getUnit(state, 'unit.lili')!;
    expect(liliT4.statuses['status.comatose']).toBeUndefined();
    expect(liliT4.statuses['status.drowsy']).toBeUndefined();
    expect(liliT4.energy).toBe(3);

    // Verify 0E SHAKE_AWAKE clears standard Drowsy and refunds +1E (2 -> 3E)
    liliT4.statuses['status.drowsy'] = 1;
    liliT4.energy = 2;
    state = applyPlayerIntent(state, {
      type: 'SHAKE_AWAKE',
      actorId: 'unit.mumei',
      targetId: 'unit.lili',
    });
    expect(getUnit(state, 'unit.lili')!.statuses['status.drowsy']).toBeUndefined();
    expect(getUnit(state, 'unit.lili')!.energy).toBe(3);
  });

  it('Scenario 17: ultimateCastCount persists across a new fight (resetting per-fight comatose/drowsy/cooldowns) and resets to 0 on wipe/rematch', () => {
    let state = createInitialGameState(createSeededRng(19), { skipInitialShuffle: true });
    const lili = getUnit(state, 'unit.lili')!;
    lili.pinnedSignature!.cooldown = 0;
    lili.pinnedSignature!.unlockedMode = 'manic_panic';
    state = applyPlayerIntent(state, { type: 'PLAY_SIGNATURE', actorId: 'unit.lili' });
    expect(state.ultimateCastCount).toBe(1);
    getUnit(state, 'unit.lili')!.statuses['status.drowsy'] = 1;

    // Start Next Fight in same run -> keeps ultimateCastCount = 1, resets drowsy/comatose/cooldowns
    const nextFight = startNextFight(state, createSeededRng(20));
    expect(nextFight.ultimateCastCount).toBe(1);
    expect(getUnit(nextFight, 'unit.lili')!.statuses['status.drowsy']).toBeUndefined();
    expect(getUnit(nextFight, 'unit.lili')!.pinnedSignature!.cooldown).toBe(2);

    // Full Rematch resets ultimateCastCount to 0
    const rematch = createInitialGameState(createSeededRng(21));
    expect(rematch.ultimateCastCount).toBe(0);
  });
});
