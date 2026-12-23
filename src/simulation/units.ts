import {
  CardId,
  CardInstance,
  EnemyIntentDef,
  EnemyReactionDef,
  UnitId,
  UnitState,
} from '../shared/contracts';

export function buildStarterDeck(unitId: UnitId, entries: Array<[CardId, number]>): CardInstance[] {
  const deck: CardInstance[] = [];
  let idx = 0;
  for (const [defId, qty] of entries) {
    for (let i = 0; i < qty; i++) {
      deck.push({
        uid: `${unitId}::${defId}::${idx++}`,
        defId,
      });
    }
  }
  return deck;
}

export const FOREMAN_INTENTS: EnemyIntentDef[] = [
  {
    id: 'intent.haymaker',
    name: "Foreman's Haymaker",
    kind: 'aoe',
    slot: 'action',
    rowTarget: 'vanguard_only',
    telegraph: {
      target: 'all_party',
      label: 'Haymaker 12 Front AoE [INT: MRK+SCR]',
      baseAmount: 12,
    },
    interruptIf: ['status.marked', 'status.scorched'],
    ops: [{ op: 'damage_all', amount: 12, isAttack: true, applyMarkedBonus: false }],
  },
  {
    id: 'intent.rivet_slam',
    name: 'Rivet Slam',
    kind: 'attack',
    slot: 'action',
    rowTarget: 'lowest_hp',
    telegraph: {
      target: 'lowest_hp_party',
      label: 'Rivet Slam 14 ST [EXPOSED / LOW HP]',
      baseAmount: 14,
    },
    ops: [{ op: 'damage', amount: 14, scope: 'target', isAttack: true, applyMarkedBonus: false }],
  },
  {
    id: 'intent.hook_pull',
    name: 'Hook Pull',
    kind: 'attack',
    slot: 'action',
    rowTarget: 'rearguard_priority',
    telegraph: {
      target: 'lowest_hp_party',
      label: 'Hook Pull 8 [REAR -> PULL FRONT]',
      baseAmount: 8,
    },
    ops: [
      { op: 'damage', amount: 8, scope: 'target', isAttack: true, applyMarkedBonus: false },
      { op: 'pull_to_row', row: 'vanguard', scope: 'target' },
    ],
  },
];

export const FOREMAN_BONUS_INTENTS: EnemyIntentDef[] = [
  {
    id: 'intent.brace_rig',
    name: 'Brace the Rig',
    kind: 'buff',
    slot: 'bonus',
    telegraph: {
      target: 'self',
      label: 'Brace the Rig +6 BLK',
    },
    ops: [{ op: 'block', amount: 6, scope: 'self' }],
  },
  {
    id: 'intent.stoke_furnace',
    name: 'Stoke Furnace',
    kind: 'buff',
    slot: 'bonus',
    telegraph: {
      target: 'self',
      label: 'Stoke Furnace (+2 Next ATK)',
    },
    ops: [{ op: 'buff_next_attack', amount: 2 }],
  },
];

export const FOREMAN_REACTION: EnemyReactionDef = {
  id: 'reaction.quarry_counter',
  name: 'Quarry Counter',
  trigger: 'direct_attack_hits',
  hitThreshold: 3,
  label: 'Quarry Counter: 3rd hit -> 4 DMG + 4 BLK',
  ops: [
    { op: 'damage', amount: 4, scope: 'target', isAttack: false, applyMarkedBonus: false },
    { op: 'block', amount: 4, scope: 'self' },
  ],
};

export function createCoreTrioAndForeman(): UnitState[] {
  const mumei: UnitState = {
    id: 'unit.mumei',
    name: 'Mumei',
    subtitle: 'The Watermelon Knight',
    faction: 'party',
    row: 'vanguard',
    hp: 40,
    maxHp: 40,
    block: 0,
    energy: 3,
    maxEnergy: 3,
    handSize: 5,
    hand: [],
    drawPile: buildStarterDeck('unit.mumei', [
      ['card.melon_bash', 2],
      ['card.solar_cleave', 1],
      ['card.rind_guard', 2],
      ['card.melon_bonk', 1],
      ['card.watermelon_intercept', 1],
      ['card.cruel_sun', 1],
      ['card.photosynthesis', 1],
      ['card.survey_stride', 1],
    ]),
    discardPile: [],
    exhaustPile: [],
    statuses: {},
    ready: false,
    armedReactions: [],
    rowActionUsedThisTurn: false,
    snoreUsedThisTurn: false,
  };

  const gm: UnitState = {
    id: 'unit.gm',
    name: 'GM',
    subtitle: 'The Velvet Baron',
    faction: 'party',
    row: 'rearguard',
    hp: 36,
    maxHp: 36,
    block: 0,
    energy: 3,
    maxEnergy: 3,
    handSize: 5,
    hand: [],
    drawPile: buildStarterDeck('unit.gm', [
      ['card.mark_for_acquisition', 3],
      ['card.pimp_slap', 2],
      ['card.management_fee', 2],
      ['card.syndicate_shakedown', 1],
      ['card.designer_shades', 2],
    ]),
    discardPile: [],
    exhaustPile: [],
    statuses: {},
    ready: false,
    armedReactions: [],
    onUnblockedHostileHpLossFlawId: 'card.wide_open',
    wideOpenWhenUnshieldedInFront: true,
    openingHandCardIds: ['card.velvet_bouncer', 'card.call_girl'],
    maxActiveSummons: 1,
    rowActionUsedThisTurn: false,
    snoreUsedThisTurn: false,
    pinnedSignature: {
      kind: 'single',
      cardId: 'card.nig_you_gon_get_jump',
      cooldown: 2,
      initialCooldown: 2,
      postCastCooldown: 3,
    },
  };

  const lili: UnitState = {
    id: 'unit.lili',
    name: 'Lili',
    subtitle: 'The Narcoleptic Minstrel',
    faction: 'party',
    row: 'rearguard',
    hp: 32,
    maxHp: 32,
    block: 0,
    energy: 3,
    maxEnergy: 3,
    handSize: 5,
    hand: [],
    drawPile: buildStarterDeck('unit.lili', [
      ['card.dissonant_strum', 3],
      ['card.lullaby_velvet_rind', 2],
      ['card.wake_up_chime', 2],
      ['card.soothing_ballad', 1],
      ['card.encore_cadence', 2],
    ]),
    discardPile: [],
    exhaustPile: [],
    statuses: {},
    ready: false,
    armedReactions: [],
    nodOffOnZeroAttacks: true,
    rowActionUsedThisTurn: false,
    snoreUsedThisTurn: false,
    pinnedSignature: {
      kind: 'lili_alternating',
      cooldown: 2,
      initialCooldown: 2,
      postCastCooldown: 3,
    },
  };

  const foreman: UnitState = {
    id: 'enemy.foreman',
    name: 'The Foreman',
    subtitle: 'Quarry Rig Boss [140 HP]',
    faction: 'hostile',
    isBoss: true,
    hp: 140,
    maxHp: 140,
    block: 0,
    energy: 0,
    maxEnergy: 0,
    handSize: 0,
    hand: [],
    drawPile: [],
    discardPile: [],
    exhaustPile: [],
    statuses: {},
    ready: false,
    armedReactions: [],
    intents: FOREMAN_INTENTS,
    intentIndex: 0,
    bonusIntents: FOREMAN_BONUS_INTENTS,
    actionIntentId: 'intent.haymaker',
    bonusIntentId: 'intent.stoke_furnace',
    reactionDef: FOREMAN_REACTION,
    reactionArmed: true,
    directHitsTakenThisPlayerPhase: 0,
    damageTakenLastPlayerPhase: 0,
    nextAttackDamageBonus: 0,
  };

  return [mumei, gm, lili, foreman];
}
