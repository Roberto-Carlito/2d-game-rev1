export type UnitId = string;
export type CardId = string;
export type StatusId = string;
export type TileId = string;

export type Faction = 'party' | 'hostile';
export type D20Tier = 'nat1' | 'oops' | 'solid' | 'big' | 'nat20';
export type CardType = 'attack' | 'skill' | 'reaction' | 'ultimate' | 'flaw';
export type TargetRule =
  | 'enemy'
  | 'all_enemies'
  | 'self'
  | 'ally'
  | 'other_ally'
  | 'all_allies';

export type LiliSignatureMode = 'manic_panic' | 'crash_out_blast' | 'overdrive_finale';
export type SelectableLiliMode = 'manic_panic' | 'crash_out_blast';

export type RecipientScope =
  | 'self'
  | 'target'
  | 'target_and_self'
  | 'all_enemies'
  | 'all_allies'
  | 'other_allies';

export type CardOp =
  | {
      op: 'damage';
      amount: number;
      scope?: 'self' | 'target';
      isAttack?: boolean;
      applyMarkedBonus?: boolean;
      bonusIfTargetStatus?: { status: StatusId; amount: number };
      consumeHoned?: boolean;
    }
  | {
      op: 'damage_all';
      amount: number;
      isAttack?: boolean;
      applyMarkedBonus?: boolean;
    }
  | {
      op: 'block';
      amount: number;
      scope?: 'self' | 'target' | 'target_and_self';
    }
  | {
      op: 'heal';
      amount: number;
      scope?: 'self' | 'target' | 'target_and_self' | 'all_allies';
    }
  | {
      op: 'apply_status';
      status: StatusId;
      stacks: number;
      scope: RecipientScope;
    }
  | {
      op: 'inject_card';
      cardId: CardId;
      destination: 'hand' | 'draw_top' | 'discard';
      scope: 'self' | 'target';
    }
  | {
      op: 'splash_random_ally';
      amount: number;
    }
  | {
      op: 'draw';
      count: number;
    }
  | {
      op: 'gain_energy';
      amount: number;
      allowExceedCap?: boolean;
    }
  | {
      op: 'arm_reaction';
      trigger: 'ally_hit';
      absorbWithBlock: boolean;
    }
  | {
      op: 'cleanse_debuff';
      count: number;
      scope?: 'self' | 'target';
      flawOrDrowsyOnly?: boolean;
      grantTempoOnFlawOrDrowsy?: number;
    }
  | {
      op: 'steal_block';
      amount: number;
    }
  | {
      op: 'detonate_tags';
      perTagDamage: number;
    }
  | {
      op: 'grant_next_turn_energy';
      amount: number;
      scope: 'self' | 'target' | 'target_and_self';
    }
  | {
      op: 'apply_boss_sleep_or_stun';
      bossBonusDamage: number;
      bossIntentPenaltyStacks: number;
    }
  | {
      op: 'enter_comatose_overdrive';
    };

export interface CardResolutionDef {
  kind: 'fixed' | 'd20';
  fixedOps?: CardOp[];
  fixedCutscene?: string;
  tiers?: Record<D20Tier, CardOp[]>;
  cutsceneByTier?: Partial<Record<D20Tier, string>>;
}

export interface CardDef {
  id: CardId;
  name: string;
  ownerHint?: UnitId;
  cost: number;
  type: CardType;
  targetRule: TargetRule;
  unplayable?: boolean;
  exhaust?: boolean;
  retain?: boolean;
  suppressesDrowsy?: boolean;
  highNoonOnly?: { mod: number; rem: number };
  summary: string;
  tierSummaries?: Record<D20Tier, string>;
  resolution: CardResolutionDef;
}

export interface CardInstance {
  uid: string;
  defId: CardId;
}

export interface ArmedReaction {
  trigger: 'ally_hit';
  protectorId: UnitId;
  protectedAllyId: UnitId;
  absorbWithBlock: boolean;
}

export interface PinnedSignatureState {
  kind: 'single' | 'lili_alternating';
  cardId?: CardId;
  cooldown: number;
  initialCooldown: number;
  postCastCooldown: number;
  unlockedMode?: LiliSignatureMode;
  nextAlternatingMode?: SelectableLiliMode;
}

export interface EnemyIntentDef {
  id: string;
  name: string;
  kind: 'aoe' | 'attack' | 'buff';
  telegraph: {
    target: 'all_party' | 'lowest_hp_party' | 'random_party' | 'self';
    label: string;
    baseAmount?: number;
  };
  interruptIf?: StatusId[];
  ops: CardOp[];
}

export interface UnitState {
  id: UnitId;
  name: string;
  subtitle: string;
  faction: Faction;
  isBoss?: boolean;
  hp: number;
  maxHp: number;
  block: number;
  energy: number;
  maxEnergy: number;
  handSize: number;
  hand: CardInstance[];
  drawPile: CardInstance[];
  discardPile: CardInstance[];
  exhaustPile: CardInstance[];
  statuses: Record<StatusId, number>;
  ready: boolean;
  armedReactions: ArmedReaction[];
  intents?: EnemyIntentDef[];
  intentIndex?: number;
  // Schema-driven passive flags
  nodOffOnZeroAttacks?: boolean;
  onUnblockedHostileHpLossFlawId?: CardId;
  // Per-turn & cross-turn combat tracking
  attackPlayedThisTurn?: boolean;
  suppressDrowsyThisTurn?: boolean;
  wideOpenTriggeredThisTurn?: boolean;
  nextTurnBonusEnergy?: number;
  nextTurnZeroEnergy?: boolean;
  pendingAdrenalineBlock?: number;
  pendingTerrified?: boolean;
  comatoseStage?: 'skip_turn' | 'wake_check_pending';
  pinnedSignature?: PinnedSignatureState;
}

export type CombatOutcome = 'ongoing' | 'victory' | 'defeat';

export type SimEvent =
  | {
      type: 'CARD_RESOLVED';
      actorId: UnitId;
      cardId: CardId;
      cardName: string;
      targetId?: UnitId;
      roll?: number;
      tier?: D20Tier;
      cutsceneTag?: string;
      note?: string;
    }
  | {
      type: 'REACTION_TRIGGERED';
      protectorId: UnitId;
      protectedAllyId: UnitId;
      attackerId: UnitId;
      amount: number;
    }
  | {
      type: 'FLAW_AUTO_FIRED';
      unitId: UnitId;
      cardId: CardId;
      cardName: string;
      damage: number;
    }
  | {
      type: 'ENEMY_ACTION';
      enemyId: UnitId;
      intentId: string;
      intentName: string;
      targetIds: UnitId[];
      effectiveDamage?: number;
      blockGained?: number;
    }
  | {
      type: 'ENEMY_STAGGERED';
      enemyId: UnitId;
      intentId: string;
      intentName: string;
      reason: string;
    }
  | {
      type: 'TURN_STARTED';
      turn: number;
    }
  | {
      type: 'SIGNATURE_CHOICE_REQUIRED';
      unitId: UnitId;
      reason: 'tie' | 'natural_unlock';
    }
  | {
      type: 'SIGNATURE_UNLOCKED';
      unitId: UnitId;
      mode: LiliSignatureMode;
      reason: 'ally_low_hp' | 'self_low_hp' | 'cooldown' | 'choice';
    }
  | {
      type: 'SHAKE_AWAKE';
      actorId: UnitId;
      targetId: UnitId;
      energyRefunded: number;
    }
  | {
      type: 'COMATOSE_WAKE_CHECK';
      unitId: UnitId;
      roll: number;
      tier: D20Tier;
      wokeCleanly: boolean;
    };

export interface PendingSignatureChoice {
  unitId: UnitId;
  reason: 'tie' | 'natural_unlock';
}

export interface GameState {
  turn: number;
  outcome: CombatOutcome;
  units: UnitState[];
  nextCardSeq: number;
  ultimateCastCount: number;
  pendingSignatureChoice?: PendingSignatureChoice;
  recentEvents: SimEvent[];
}

export type PlayerIntent =
  | {
      type: 'PLAY_CARD';
      actorId: UnitId;
      cardUid: string;
      targetId?: UnitId;
    }
  | {
      type: 'PLAY_SIGNATURE';
      actorId: UnitId;
      targetId?: UnitId;
    }
  | {
      type: 'SHAKE_AWAKE';
      actorId: UnitId;
      targetId: UnitId;
    }
  | {
      type: 'RESOLVE_SIGNATURE_MODE';
      unitId: UnitId;
      mode: SelectableLiliMode;
    }
  | {
      type: 'SET_READY';
      unitId: UnitId;
      ready: boolean;
    }
  | {
      type: 'CAST_VOTE';
      unitId: UnitId;
      tileId: TileId;
    }
  | {
      type: 'LOCK_VOTE';
      unitId: UnitId;
    };
