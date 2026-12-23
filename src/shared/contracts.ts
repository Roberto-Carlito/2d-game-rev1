export type UnitId = string;
export type CardId = string;
export type StatusId = string;
export type TileId = string;
export type SummonId = string;

export interface SummonDef {
  id: SummonId;
  name: string;
  subtitle: string;
  maxHp: number;
  durationTurns: number;
  placement: 'front' | 'beside';
  tauntFront?: boolean;
  counterDamageOnHit?: number;
  counterOnLethal?: boolean;
  initialStatuses?: Record<StatusId, number>;
  onSummonOwnerStatus?: { status: StatusId; stacks: number };
  dodgeCounterDamage?: number;
  sourceCardId?: CardId;
}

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

export type RowPosition = 'vanguard' | 'rearguard';
export type EnemyRowTarget = 'vanguard_only' | 'rearguard_priority' | 'lowest_hp' | 'all_rows';
export type SkyPhase = 'dawn' | 'peak' | 'dusk' | 'night';
export type SkyClue = 'brightening' | 'dimming' | 'anomalous';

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
    }
  | {
      op: 'buff_next_attack';
      amount: number;
    }
  | {
      op: 'pull_to_row';
      row: RowPosition;
      scope?: 'target';
    }
  | {
      op: 'summon';
      summonId: SummonId;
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
  returnOnSummonEnd?: boolean;
  suppressesDrowsy?: boolean;
  highNoonOnly?: { mod: number; rem: number };
  skyPhaseOnly?: SkyPhase;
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
  slot?: 'action' | 'bonus';
  rowTarget?: EnemyRowTarget;
  telegraph: {
    target: 'all_party' | 'lowest_hp_party' | 'random_party' | 'self';
    label: string;
    baseAmount?: number;
  };
  interruptIf?: StatusId[];
  ops: CardOp[];
}

export interface EnemyReactionDef {
  id: string;
  name: string;
  trigger: 'direct_attack_hits';
  hitThreshold: number;
  label: string;
  ops: CardOp[];
}

export interface SkyCycleHistoryEntry {
  turn: number;
  phase: SkyPhase;
}

export interface SkyCycleState {
  dungeonId: string;
  track: SkyPhase[];
  currentPhase: SkyPhase;
  nextClue: SkyClue;
  nextClueText: string;
  history: SkyCycleHistoryEntry[];
}

export interface UnitState {
  id: UnitId;
  name: string;
  subtitle: string;
  faction: Faction;
  isBoss?: boolean;
  isSummon?: boolean;
  summonDefId?: SummonId;
  ownerId?: UnitId;
  summonRemainingTurns?: number;
  maxActiveSummons?: number;
  tauntFront?: boolean;
  counterDamageOnHit?: number;
  counterOnLethal?: boolean;
  dodgeCounterDamage?: number;
  sourceCardId?: CardId;
  openingHandCardIds?: CardId[];
  row?: RowPosition;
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
  bonusIntents?: EnemyIntentDef[];
  actionIntentId?: string;
  bonusIntentId?: string;
  reactionDef?: EnemyReactionDef;
  reactionArmed?: boolean;
  directHitsTakenThisPlayerPhase?: number;
  damageTakenLastPlayerPhase?: number;
  lastActionIntentId?: string;
  lastActionInterrupted?: boolean;
  lastBonusIntentId?: string;
  nextAttackDamageBonus?: number;
  // Schema-driven passive flags
  nodOffOnZeroAttacks?: boolean;
  onUnblockedHostileHpLossFlawId?: CardId;
  wideOpenWhenUnshieldedInFront?: boolean;
  // Per-turn & cross-turn combat tracking
  attackPlayedThisTurn?: boolean;
  suppressDrowsyThisTurn?: boolean;
  wideOpenTriggeredThisTurn?: boolean;
  rowActionUsedThisTurn?: boolean;
  snoreUsedThisTurn?: boolean;
  nextTurnBonusEnergy?: number;
  nextTurnZeroEnergy?: boolean;
  pendingAdrenalineBlock?: number;
  pendingTerrified?: boolean;
  comatoseStage?: 'skip_turn' | 'wake_check_pending' | 'turn_1' | 'turn_2';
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
      type: 'ENEMY_REACTION_TRIGGERED';
      enemyId: UnitId;
      reactionId: string;
      reactionName: string;
      targetId: UnitId;
      damage: number;
      blockGained: number;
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
      slot?: 'action' | 'bonus';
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
      skyPhase?: SkyPhase;
      skyClue?: SkyClue;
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
      type: 'SNORE_CAST';
      actorId: UnitId;
      enemyDamage: number;
      allyDamage: number;
    }
  | {
      type: 'ROW_MOVED';
      unitId: UnitId;
      fromRow: RowPosition;
      toRow: RowPosition;
    }
  | {
      type: 'ROW_SWAPPED';
      actorId: UnitId;
      allyId: UnitId;
      actorNewRow: RowPosition;
      allyNewRow: RowPosition;
    }
  | {
      type: 'UNIT_PULLED_TO_ROW';
      enemyId: UnitId;
      targetId: UnitId;
      fromRow: RowPosition;
      toRow: RowPosition;
    }
  | {
      type: 'COMATOSE_WAKE_CHECK';
      unitId: UnitId;
      roll: number;
      tier: D20Tier;
      wokeCleanly: boolean;
      autoWoke?: boolean;
    }
  | {
      type: 'UNIT_SUMMONED';
      ownerId: UnitId;
      summonUnitId: UnitId;
      summonName: string;
      row: RowPosition;
      maxHp: number;
      durationTurns: number;
    }
  | {
      type: 'SUMMON_COUNTER';
      summonUnitId: UnitId;
      attackerId: UnitId;
      damage: number;
      trigger: 'on_hit' | 'on_owner_dodge';
    }
  | {
      type: 'UNIT_DODGED';
      unitId: UnitId;
      attackerId: UnitId;
      remainingEvasion: number;
    }
  | {
      type: 'SUMMON_EXPIRED';
      summonUnitId: UnitId;
      summonName: string;
      ownerId?: UnitId;
    };

export interface PendingSignatureChoice {
  unitId: UnitId;
  reason: 'tie' | 'natural_unlock';
}

export interface GameState {
  turn: number;
  outcome: CombatOutcome;
  units: UnitState[];
  skyCycle: SkyCycleState;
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
      type: 'SNORE';
      actorId: UnitId;
    }
  | {
      type: 'MOVE_ROW';
      unitId: UnitId;
    }
  | {
      type: 'SWAP_ROW';
      unitId: UnitId;
      allyId: UnitId;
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
