import { CardDef, CardId } from '../shared/contracts';

export const CARD_DEFS: Record<CardId, CardDef> = {
  // =========================================================================
  // MUMEI (The Watermelon Knight) — 10 Starter Cards + 1 Persona Flaw
  // =========================================================================
  'card.melon_bash': {
    id: 'card.melon_bash',
    name: 'Melon Bash',
    ownerHint: 'unit.mumei',
    cost: 1,
    type: 'attack',
    targetRule: 'enemy',
    summary: 'D20 Strike: 3-12 DMG + Marked on 7+. Nat1 injects Weak in the Knees (top deck).',
    tierSummaries: {
      nat1: 'Whiff! Inject Weak in the Knees on top of draw pile',
      oops: '3 DMG',
      solid: '6 DMG + 1 MRK',
      big: '9 DMG + 1 MRK',
      nat20: '12 DMG + 2 MRK',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [{ op: 'inject_card', cardId: 'card.weak_in_the_knees', destination: 'draw_top', scope: 'self' }],
        oops: [{ op: 'damage', amount: 3, isAttack: true }],
        solid: [
          { op: 'damage', amount: 6, isAttack: true },
          { op: 'apply_status', status: 'status.marked', stacks: 1, scope: 'target' },
        ],
        big: [
          { op: 'damage', amount: 9, isAttack: true },
          { op: 'apply_status', status: 'status.marked', stacks: 1, scope: 'target' },
        ],
        nat20: [
          { op: 'damage', amount: 12, isAttack: true },
          { op: 'apply_status', status: 'status.marked', stacks: 2, scope: 'target' },
        ],
      },
    },
  },

  'card.solar_cleave': {
    id: 'card.solar_cleave',
    name: 'Solar Cleave',
    ownerHint: 'unit.mumei',
    cost: 2,
    type: 'attack',
    targetRule: 'all_enemies',
    summary: 'D20 AoE: 3-10 DMG all + Scorched on 2+. Low rolls splash random ally.',
    tierSummaries: {
      nat1: '3 DMG all + 5 splash to random ally',
      oops: '5 DMG all + 1 SCR all + 3 splash to random ally',
      solid: '5 DMG all + 1 SCR all',
      big: '8 DMG all + 1 SCR all',
      nat20: '10 DMG all + 2 SCR all',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [
          { op: 'damage_all', amount: 3, isAttack: true },
          { op: 'splash_random_ally', amount: 5 },
        ],
        oops: [
          { op: 'damage_all', amount: 5, isAttack: true },
          { op: 'apply_status', status: 'status.scorched', stacks: 1, scope: 'all_enemies' },
          { op: 'splash_random_ally', amount: 3 },
        ],
        solid: [
          { op: 'damage_all', amount: 5, isAttack: true },
          { op: 'apply_status', status: 'status.scorched', stacks: 1, scope: 'all_enemies' },
        ],
        big: [
          { op: 'damage_all', amount: 8, isAttack: true },
          { op: 'apply_status', status: 'status.scorched', stacks: 1, scope: 'all_enemies' },
        ],
        nat20: [
          { op: 'damage_all', amount: 10, isAttack: true },
          { op: 'apply_status', status: 'status.scorched', stacks: 2, scope: 'all_enemies' },
        ],
      },
    },
  },

  'card.rind_guard': {
    id: 'card.rind_guard',
    name: 'Rind Guard',
    ownerHint: 'unit.mumei',
    cost: 1,
    type: 'skill',
    targetRule: 'self',
    summary: 'Gain +6 BLK.',
    resolution: {
      kind: 'fixed',
      fixedOps: [{ op: 'block', amount: 6, scope: 'self' }],
    },
  },

  'card.melon_bonk': {
    id: 'card.melon_bonk',
    name: 'Melon Bonk',
    ownerHint: 'unit.mumei',
    cost: 0,
    type: 'skill',
    targetRule: 'ally',
    summary: 'Tap an ally (or self) for 1 non-attack DMG. Clears 1 Flaw card or Drowsy.',
    resolution: {
      kind: 'fixed',
      fixedOps: [
        { op: 'damage', amount: 1, scope: 'target', isAttack: false, applyMarkedBonus: false },
        { op: 'cleanse_debuff', count: 1, scope: 'target', flawOrDrowsyOnly: true },
      ],
    },
  },

  'card.watermelon_intercept': {
    id: 'card.watermelon_intercept',
    name: 'Watermelon Intercept',
    ownerHint: 'unit.mumei',
    cost: 0,
    type: 'reaction',
    targetRule: 'other_ally',
    summary: "Intercept the next single-target hostile hit on another ally using Mumei's BLK.",
    resolution: {
      kind: 'fixed',
      fixedOps: [{ op: 'arm_reaction', trigger: 'ally_hit', absorbWithBlock: true }],
    },
  },

  'card.cruel_sun': {
    id: 'card.cruel_sun',
    name: 'CRUEL SUN',
    ownerHint: 'unit.mumei',
    cost: 2,
    type: 'ultimate',
    targetRule: 'all_enemies',
    retain: true,
    skyPhaseOnly: 'peak',
    summary: 'RETAIN. PEAK SKY ONLY. Massive D20 Solar AoE + Scorched.',
    tierSummaries: {
      nat1: 'FAIL! 8 splash to random ally + inject Weak in the Knees into hand',
      oops: 'FAIL! 6 DMG all + 4 splash to random ally',
      solid: '12 DMG all + 2 SCR all',
      big: '16 DMG all + 2 SCR all',
      nat20: '22 DMG all + 3 SCR all',
    },
    resolution: {
      kind: 'd20',
      cutsceneByTier: {
        nat1: 'cruel_sun_fail',
        oops: 'cruel_sun_fail',
        solid: 'cruel_sun_success',
        big: 'cruel_sun_success',
        nat20: 'cruel_sun_success',
      },
      tiers: {
        nat1: [
          { op: 'splash_random_ally', amount: 8 },
          { op: 'inject_card', cardId: 'card.weak_in_the_knees', destination: 'hand', scope: 'self' },
        ],
        oops: [
          { op: 'damage_all', amount: 6, isAttack: true },
          { op: 'splash_random_ally', amount: 4 },
        ],
        solid: [
          { op: 'damage_all', amount: 12, isAttack: true },
          { op: 'apply_status', status: 'status.scorched', stacks: 2, scope: 'all_enemies' },
        ],
        big: [
          { op: 'damage_all', amount: 16, isAttack: true },
          { op: 'apply_status', status: 'status.scorched', stacks: 2, scope: 'all_enemies' },
        ],
        nat20: [
          { op: 'damage_all', amount: 22, isAttack: true },
          { op: 'apply_status', status: 'status.scorched', stacks: 3, scope: 'all_enemies' },
        ],
      },
    },
  },

  'card.photosynthesis': {
    id: 'card.photosynthesis',
    name: 'Photosynthesis',
    ownerHint: 'unit.mumei',
    cost: 1,
    type: 'skill',
    targetRule: 'self',
    exhaust: true,
    summary: 'EXHAUST. Gain +2E (may exceed 4E up to 5E) and Draw 1.',
    resolution: {
      kind: 'fixed',
      fixedOps: [
        { op: 'gain_energy', amount: 2, allowExceedCap: true },
        { op: 'draw', count: 1 },
      ],
    },
  },

  'card.survey_stride': {
    id: 'card.survey_stride',
    name: 'Survey Stride',
    ownerHint: 'unit.mumei',
    cost: 1,
    type: 'skill',
    targetRule: 'self',
    summary: 'Gain +3 BLK and Draw 1.',
    resolution: {
      kind: 'fixed',
      fixedOps: [
        { op: 'block', amount: 3, scope: 'self' },
        { op: 'draw', count: 1 },
      ],
    },
  },

  'card.weak_in_the_knees': {
    id: 'card.weak_in_the_knees',
    name: 'Weak in the Knees',
    ownerHint: 'unit.mumei',
    cost: 0,
    type: 'flaw',
    targetRule: 'self',
    unplayable: true,
    exhaust: true,
    summary: 'UNPLAYABLE FLAW. Auto-fires at End Turn for 3 self-DMG and exhausts.',
    resolution: {
      kind: 'fixed',
      fixedOps: [{ op: 'damage', amount: 3, scope: 'self', isAttack: false, applyMarkedBonus: false }],
    },
  },

  // =========================================================================
  // GM (The Velvet Baron) — 10 Starter Cards + 1 Signature + 1 Persona Flaw
  // =========================================================================
  'card.mark_for_acquisition': {
    id: 'card.mark_for_acquisition',
    name: 'Mark for Acquisition',
    ownerHint: 'unit.gm',
    cost: 1,
    type: 'attack',
    targetRule: 'enemy',
    summary: 'D20 Cane Strike: 1/3/5/7/9 DMG + Marked on 7+ (2 MRK on Nat20).',
    tierSummaries: {
      nat1: '1 DMG',
      oops: '3 DMG',
      solid: '5 DMG + 1 MRK',
      big: '7 DMG + 1 MRK',
      nat20: '9 DMG + 2 MRK',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [{ op: 'damage', amount: 1, isAttack: true }],
        oops: [{ op: 'damage', amount: 3, isAttack: true }],
        solid: [
          { op: 'damage', amount: 5, isAttack: true },
          { op: 'apply_status', status: 'status.marked', stacks: 1, scope: 'target' },
        ],
        big: [
          { op: 'damage', amount: 7, isAttack: true },
          { op: 'apply_status', status: 'status.marked', stacks: 1, scope: 'target' },
        ],
        nat20: [
          { op: 'damage', amount: 9, isAttack: true },
          { op: 'apply_status', status: 'status.marked', stacks: 2, scope: 'target' },
        ],
      },
    },
  },

  'card.pimp_slap': {
    id: 'card.pimp_slap',
    name: 'Pimp Slap',
    ownerHint: 'unit.gm',
    cost: 1,
    type: 'skill',
    targetRule: 'ally',
    summary: 'D20 Discipline (1 non-attack DMG): Grants BLK, Honed, +1E next turn, or Cleanse.',
    tierSummaries: {
      nat1: '3 DMG to target + inject Wide Open into GM hand (blocked by SHD)',
      oops: '1 DMG to target + 4 BLK (target & GM)',
      solid: '1 DMG + Honed (target) + 4 BLK (GM)',
      big: '1 DMG + Honed + +1E next turn (target) + 4 BLK (GM)',
      nat20: '1 DMG + Cleanse (target) + Honed & +1E next turn (target & GM)',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [
          { op: 'damage', amount: 3, scope: 'target', isAttack: false, applyMarkedBonus: false },
          { op: 'inject_card', cardId: 'card.wide_open', destination: 'hand', scope: 'self' },
        ],
        oops: [
          { op: 'damage', amount: 1, scope: 'target', isAttack: false, applyMarkedBonus: false },
          { op: 'block', amount: 4, scope: 'target_and_self' },
        ],
        solid: [
          { op: 'damage', amount: 1, scope: 'target', isAttack: false, applyMarkedBonus: false },
          { op: 'apply_status', status: 'status.honed', stacks: 1, scope: 'target' },
          { op: 'block', amount: 4, scope: 'self' },
        ],
        big: [
          { op: 'damage', amount: 1, scope: 'target', isAttack: false, applyMarkedBonus: false },
          { op: 'apply_status', status: 'status.honed', stacks: 1, scope: 'target' },
          { op: 'grant_next_turn_energy', amount: 1, scope: 'target' },
          { op: 'block', amount: 4, scope: 'self' },
        ],
        nat20: [
          { op: 'damage', amount: 1, scope: 'target', isAttack: false, applyMarkedBonus: false },
          { op: 'cleanse_debuff', count: 1, scope: 'target' },
          { op: 'apply_status', status: 'status.honed', stacks: 1, scope: 'target_and_self' },
          { op: 'grant_next_turn_energy', amount: 1, scope: 'target_and_self' },
        ],
      },
    },
  },

  'card.management_fee': {
    id: 'card.management_fee',
    name: 'Management Fee',
    ownerHint: 'unit.gm',
    cost: 2,
    type: 'attack',
    targetRule: 'enemy',
    summary: 'D20 Heavy Audit: 4/6/9/12/15 DMG. Deals +3 extra DMG (+5 total) if target is Marked.',
    tierSummaries: {
      nat1: '4 DMG (+3 bonus if MRK)',
      oops: '6 DMG (+3 bonus if MRK)',
      solid: '9 DMG (+3 bonus if MRK)',
      big: '12 DMG (+3 bonus if MRK)',
      nat20: '15 DMG (+3 bonus if MRK)',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [
          {
            op: 'damage',
            amount: 4,
            isAttack: true,
            bonusIfTargetStatus: { status: 'status.marked', amount: 3 },
          },
        ],
        oops: [
          {
            op: 'damage',
            amount: 6,
            isAttack: true,
            bonusIfTargetStatus: { status: 'status.marked', amount: 3 },
          },
        ],
        solid: [
          {
            op: 'damage',
            amount: 9,
            isAttack: true,
            bonusIfTargetStatus: { status: 'status.marked', amount: 3 },
          },
        ],
        big: [
          {
            op: 'damage',
            amount: 12,
            isAttack: true,
            bonusIfTargetStatus: { status: 'status.marked', amount: 3 },
          },
        ],
        nat20: [
          {
            op: 'damage',
            amount: 15,
            isAttack: true,
            bonusIfTargetStatus: { status: 'status.marked', amount: 3 },
          },
        ],
      },
    },
  },

  'card.syndicate_shakedown': {
    id: 'card.syndicate_shakedown',
    name: 'Syndicate Shake-Down',
    ownerHint: 'unit.gm',
    cost: 2,
    type: 'attack',
    targetRule: 'enemy',
    summary: 'Steal up to 6 BLK from target FIRST, then deal D20 3/5/7/10/13 DMG.',
    tierSummaries: {
      nat1: 'Steal 6 BLK, then 3 DMG',
      oops: 'Steal 6 BLK, then 5 DMG',
      solid: 'Steal 6 BLK, then 7 DMG',
      big: 'Steal 6 BLK, then 10 DMG',
      nat20: 'Steal 6 BLK, then 13 DMG',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [
          { op: 'steal_block', amount: 6 },
          { op: 'damage', amount: 3, isAttack: true },
        ],
        oops: [
          { op: 'steal_block', amount: 6 },
          { op: 'damage', amount: 5, isAttack: true },
        ],
        solid: [
          { op: 'steal_block', amount: 6 },
          { op: 'damage', amount: 7, isAttack: true },
        ],
        big: [
          { op: 'steal_block', amount: 6 },
          { op: 'damage', amount: 10, isAttack: true },
        ],
        nat20: [
          { op: 'steal_block', amount: 6 },
          { op: 'damage', amount: 13, isAttack: true },
        ],
      },
    },
  },

  'card.designer_shades': {
    id: 'card.designer_shades',
    name: 'Designer Shades',
    ownerHint: 'unit.gm',
    cost: 1,
    type: 'skill',
    targetRule: 'self',
    summary: 'Gain +7 BLK and Shades Guard (blocks Wide Open flaw injection this turn).',
    resolution: {
      kind: 'fixed',
      fixedOps: [
        { op: 'block', amount: 7, scope: 'self' },
        { op: 'apply_status', status: 'status.shades_guard', stacks: 1, scope: 'self' },
      ],
    },
  },

  'card.velvet_bouncer': {
    id: 'card.velvet_bouncer',
    name: 'Velvet Bouncer',
    ownerHint: 'unit.gm',
    cost: 2,
    type: 'skill',
    targetRule: 'self',
    retain: true,
    returnOnSummonEnd: true,
    summary: 'Summon Velvet Bouncer in Vanguard (20 HP, 3T, Taunt). Counters hostile hits for 5 DMG (even blocked/lethal). Retain. Returns when KO\'d/expired.',
    resolution: {
      kind: 'fixed',
      fixedOps: [{ op: 'summon', summonId: 'summon.velvet_bouncer' }],
    },
  },

  'card.call_girl': {
    id: 'card.call_girl',
    name: 'Call Girl',
    ownerHint: 'unit.gm',
    cost: 2,
    type: 'skill',
    targetRule: 'self',
    retain: true,
    returnOnSummonEnd: true,
    summary: 'Summon Call Girl beside you (12 HP, 1 EVA, 3T) & gain 2 Evasion. Deals 3 DMG when you or she dodges. Retain. Returns when KO\'d/expired.',
    resolution: {
      kind: 'fixed',
      fixedOps: [{ op: 'summon', summonId: 'summon.call_girl' }],
    },
  },

  'card.nig_you_gon_get_jump': {
    id: 'card.nig_you_gon_get_jump',
    name: 'NIG YOU GON GET JUMP',
    ownerHint: 'unit.gm',
    cost: 3,
    type: 'ultimate',
    targetRule: 'enemy',
    summary: 'SIGNATURE (3E, 3T CD). 3 discrete gilded-cane hits (2/3/4/6/8 x3). Marked adds +2 per hit!',
    tierSummaries: {
      nat1: '2 DMG x 3 hits (6 base)',
      oops: '3 DMG x 3 hits (9 base)',
      solid: '4 DMG x 3 hits (12 base)',
      big: '6 DMG x 3 hits (18 base)',
      nat20: '8 DMG x 3 hits (24 base)',
    },
    resolution: {
      kind: 'd20',
      cutsceneByTier: {
        nat1: 'gm_jump',
        oops: 'gm_jump',
        solid: 'gm_jump',
        big: 'gm_jump',
        nat20: 'gm_jump',
      },
      tiers: {
        nat1: [
          { op: 'damage', amount: 2, isAttack: true },
          { op: 'damage', amount: 2, isAttack: true },
          { op: 'damage', amount: 2, isAttack: true },
        ],
        oops: [
          { op: 'damage', amount: 3, isAttack: true },
          { op: 'damage', amount: 3, isAttack: true },
          { op: 'damage', amount: 3, isAttack: true },
        ],
        solid: [
          { op: 'damage', amount: 4, isAttack: true },
          { op: 'damage', amount: 4, isAttack: true },
          { op: 'damage', amount: 4, isAttack: true },
        ],
        big: [
          { op: 'damage', amount: 6, isAttack: true },
          { op: 'damage', amount: 6, isAttack: true },
          { op: 'damage', amount: 6, isAttack: true },
        ],
        nat20: [
          { op: 'damage', amount: 8, isAttack: true },
          { op: 'damage', amount: 8, isAttack: true },
          { op: 'damage', amount: 8, isAttack: true },
        ],
      },
    },
  },

  'card.wide_open': {
    id: 'card.wide_open',
    name: 'Wide Open',
    ownerHint: 'unit.gm',
    cost: 0,
    type: 'flaw',
    targetRule: 'self',
    unplayable: true,
    exhaust: true,
    summary: 'UNPLAYABLE FLAW. Auto-fires at End Turn for 3 self-DMG and exhausts.',
    resolution: {
      kind: 'fixed',
      fixedOps: [{ op: 'damage', amount: 3, scope: 'self', isAttack: false, applyMarkedBonus: false }],
    },
  },

  // =========================================================================
  // LILI (The Narcoleptic Minstrel) — 10 Starter Cards + 3 Signature Modes
  // =========================================================================
  'card.dissonant_strum': {
    id: 'card.dissonant_strum',
    name: 'Dissonant Strum',
    ownerHint: 'unit.lili',
    cost: 1,
    type: 'attack',
    targetRule: 'enemy',
    summary: 'D20 Bat-Strum: 1/2/4/6/8 Sonic DMG + Rattled (2 rd, -3 intent DMG) + +1 Tempo.',
    tierSummaries: {
      nat1: '1 DMG + Rattled (2 rd) + 1 TMP',
      oops: '2 DMG + Rattled (2 rd) + 1 TMP',
      solid: '4 DMG + Rattled (2 rd) + 1 TMP',
      big: '6 DMG + Rattled (2 rd) + 1 TMP',
      nat20: '8 DMG + Rattled (2 rd) + 1 TMP',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [
          { op: 'damage', amount: 1, isAttack: true },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
        oops: [
          { op: 'damage', amount: 2, isAttack: true },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
        solid: [
          { op: 'damage', amount: 4, isAttack: true },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
        big: [
          { op: 'damage', amount: 6, isAttack: true },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
        nat20: [
          { op: 'damage', amount: 8, isAttack: true },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
      },
    },
  },

  'card.lullaby_velvet_rind': {
    id: 'card.lullaby_velvet_rind',
    name: 'Lullaby of Velvet Rind',
    ownerHint: 'unit.lili',
    cost: 2,
    type: 'attack',
    targetRule: 'enemy',
    summary: 'D20 Sonic Lullaby: 0/2/4/6/8 DMG. On 2+: Boss takes +5 DMG & -4 next intent + Rattled + 1 TMP.',
    tierSummaries: {
      nat1: '0 DMG TOTAL WHIFF (no Asleep, no Rattled, no Tempo)',
      oops: '2 DMG (+5 vs Boss, -4 intent SLP) + Rattled + 1 TMP',
      solid: '4 DMG (+5 vs Boss, -4 intent SLP) + Rattled + 1 TMP',
      big: '6 DMG (+5 vs Boss, -4 intent SLP) + Rattled + 1 TMP',
      nat20: '8 DMG (+5 vs Boss, -4 intent SLP) + Rattled + 1 TMP',
    },
    resolution: {
      kind: 'd20',
      tiers: {
        nat1: [],
        oops: [
          { op: 'damage', amount: 2, isAttack: true },
          { op: 'apply_boss_sleep_or_stun', bossBonusDamage: 5, bossIntentPenaltyStacks: 1 },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
        solid: [
          { op: 'damage', amount: 4, isAttack: true },
          { op: 'apply_boss_sleep_or_stun', bossBonusDamage: 5, bossIntentPenaltyStacks: 1 },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
        big: [
          { op: 'damage', amount: 6, isAttack: true },
          { op: 'apply_boss_sleep_or_stun', bossBonusDamage: 5, bossIntentPenaltyStacks: 1 },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
        nat20: [
          { op: 'damage', amount: 8, isAttack: true },
          { op: 'apply_boss_sleep_or_stun', bossBonusDamage: 5, bossIntentPenaltyStacks: 1 },
          { op: 'apply_status', status: 'status.rattled', stacks: 2, scope: 'target' },
          { op: 'apply_status', status: 'status.lullaby_tempo', stacks: 1, scope: 'self' },
        ],
      },
    },
  },

  'card.wake_up_chime': {
    id: 'card.wake_up_chime',
    name: 'Wake-Up Chime',
    ownerHint: 'unit.lili',
    cost: 1,
    type: 'skill',
    targetRule: 'ally',
    summary: '+5 BLK to ally + Cleanse 1 Flaw/Drowsy/Debuff (+1 Tempo if Flaw or Drowsy cleared).',
    resolution: {
      kind: 'fixed',
      fixedOps: [
        { op: 'block', amount: 5, scope: 'target' },
        { op: 'cleanse_debuff', count: 1, scope: 'target', grantTempoOnFlawOrDrowsy: 1 },
      ],
    },
  },

  'card.soothing_ballad': {
    id: 'card.soothing_ballad',
    name: 'Soothing Ballad',
    ownerHint: 'unit.lili',
    cost: 2,
    type: 'skill',
    targetRule: 'all_allies',
    summary: 'Heal +4 HP and grant 1 Regen (+2 HP EoR) to all living allies.',
    resolution: {
      kind: 'fixed',
      fixedOps: [
        { op: 'heal', amount: 4, scope: 'all_allies' },
        { op: 'apply_status', status: 'status.regen', stacks: 1, scope: 'all_allies' },
      ],
    },
  },

  'card.encore_cadence': {
    id: 'card.encore_cadence',
    name: 'Encore Cadence',
    ownerHint: 'unit.lili',
    cost: 1,
    type: 'skill',
    targetRule: 'ally',
    summary: 'Grant Honed (+3 DMG), +1E next turn, and clear 1 Flaw or Drowsy on target ally.',
    resolution: {
      kind: 'fixed',
      fixedOps: [
        { op: 'apply_status', status: 'status.honed', stacks: 1, scope: 'target' },
        { op: 'grant_next_turn_energy', amount: 1, scope: 'target' },
        { op: 'cleanse_debuff', count: 1, scope: 'target', flawOrDrowsyOnly: true },
      ],
    },
  },

  'card.manic_panic': {
    id: 'card.manic_panic',
    name: 'MANIC PANIC',
    ownerHint: 'unit.lili',
    cost: 3,
    type: 'ultimate',
    targetRule: 'all_enemies',
    suppressesDrowsy: true,
    summary: 'MODE A (3E): Detonate Combo Tags (+4/tag), +7 HP & Adrenaline (+6/+6 BLK) all allies, Terrify teammates next turn.',
    resolution: {
      kind: 'fixed',
      fixedCutscene: 'lili_manic_panic',
      fixedOps: [
        { op: 'detonate_tags', perTagDamage: 4 },
        { op: 'heal', amount: 7, scope: 'all_allies' },
        { op: 'apply_status', status: 'status.adrenaline', stacks: 1, scope: 'all_allies' },
        { op: 'apply_status', status: 'status.terrified', stacks: 1, scope: 'other_allies' },
      ],
    },
  },

  'card.crash_out_blast': {
    id: 'card.crash_out_blast',
    name: 'CRASH-OUT BLAST',
    ownerHint: 'unit.lili',
    cost: 3,
    type: 'ultimate',
    targetRule: 'all_enemies',
    suppressesDrowsy: true,
    summary: 'MODE B (3E): D20 6/9/12/15/18 AoE DMG + Detonate Combo Tags (+4/tag) + Weakened (2 rd, -25% DMG).',
    tierSummaries: {
      nat1: '6 AoE DMG + Detonate Tags (+4/tag) + Weakened (2 rd)',
      oops: '9 AoE DMG + Detonate Tags (+4/tag) + Weakened (2 rd)',
      solid: '12 AoE DMG + Detonate Tags (+4/tag) + Weakened (2 rd)',
      big: '15 AoE DMG + Detonate Tags (+4/tag) + Weakened (2 rd)',
      nat20: '18 AoE DMG + Detonate Tags (+4/tag) + Weakened (2 rd)',
    },
    resolution: {
      kind: 'd20',
      cutsceneByTier: {
        nat1: 'lili_crash_out',
        oops: 'lili_crash_out',
        solid: 'lili_crash_out',
        big: 'lili_crash_out',
        nat20: 'lili_crash_out',
      },
      tiers: {
        nat1: [
          { op: 'damage_all', amount: 6, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
        ],
        oops: [
          { op: 'damage_all', amount: 9, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
        ],
        solid: [
          { op: 'damage_all', amount: 12, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
        ],
        big: [
          { op: 'damage_all', amount: 15, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
        ],
        nat20: [
          { op: 'damage_all', amount: 18, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
        ],
      },
    },
  },

  'card.overdrive_finale': {
    id: 'card.overdrive_finale',
    name: 'OVERDRIVE FINALE',
    ownerHint: 'unit.lili',
    cost: 3,
    type: 'ultimate',
    targetRule: 'all_enemies',
    suppressesDrowsy: true,
    summary: 'CAST #3 MERGE (3E): 6-18 AoE + Detonate Tags once + Weakened + +7 HP & Adrenaline all + Comatose conk-out (+10 Retained BLK, 0E next turn).',
    tierSummaries: {
      nat1: '6 AoE + Detonate + WKN + Heal 7 & ADR + Comatose',
      oops: '9 AoE + Detonate + WKN + Heal 7 & ADR + Comatose',
      solid: '12 AoE + Detonate + WKN + Heal 7 & ADR + Comatose',
      big: '15 AoE + Detonate + WKN + Heal 7 & ADR + Comatose',
      nat20: '18 AoE + Detonate + WKN + Heal 7 & ADR + Comatose',
    },
    resolution: {
      kind: 'd20',
      cutsceneByTier: {
        nat1: 'lili_overdrive',
        oops: 'lili_overdrive',
        solid: 'lili_overdrive',
        big: 'lili_overdrive',
        nat20: 'lili_overdrive',
      },
      tiers: {
        nat1: [
          { op: 'damage_all', amount: 6, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
          { op: 'heal', amount: 7, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.adrenaline', stacks: 1, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.terrified', stacks: 1, scope: 'other_allies' },
          { op: 'enter_comatose_overdrive' },
        ],
        oops: [
          { op: 'damage_all', amount: 9, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
          { op: 'heal', amount: 7, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.adrenaline', stacks: 1, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.terrified', stacks: 1, scope: 'other_allies' },
          { op: 'enter_comatose_overdrive' },
        ],
        solid: [
          { op: 'damage_all', amount: 12, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
          { op: 'heal', amount: 7, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.adrenaline', stacks: 1, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.terrified', stacks: 1, scope: 'other_allies' },
          { op: 'enter_comatose_overdrive' },
        ],
        big: [
          { op: 'damage_all', amount: 15, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
          { op: 'heal', amount: 7, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.adrenaline', stacks: 1, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.terrified', stacks: 1, scope: 'other_allies' },
          { op: 'enter_comatose_overdrive' },
        ],
        nat20: [
          { op: 'damage_all', amount: 18, isAttack: true },
          { op: 'detonate_tags', perTagDamage: 4 },
          { op: 'apply_status', status: 'status.weakened', stacks: 2, scope: 'all_enemies' },
          { op: 'heal', amount: 7, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.adrenaline', stacks: 1, scope: 'all_allies' },
          { op: 'apply_status', status: 'status.terrified', stacks: 1, scope: 'other_allies' },
          { op: 'enter_comatose_overdrive' },
        ],
      },
    },
  },
};
