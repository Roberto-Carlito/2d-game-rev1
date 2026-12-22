import {
  CardDef,
  CardId,
  CardInstance,
  CardOp,
  D20Tier,
  EnemyIntentDef,
  GameState,
  LiliSignatureMode,
  PlayerIntent,
  RecipientScope,
  SelectableLiliMode,
  StatusId,
  TargetRule,
  UnitId,
  UnitState,
} from '../shared/contracts';
import { CARD_DEFS } from './cards';
import { RngFn, rollD20, shuffleInPlace } from './rng';
import { COMBO_TAG_STATUS_IDS, STATUS_META } from './statusMeta';
import { cleanupHandForEndTurn, drawCards, MAX_HAND_SIZE } from './systems/deck';
import { createCoreTrioAndForeman } from './units';

export interface OpExecutionContext {
  state: GameState;
  actor: UnitState;
  target?: UnitState;
  rng: RngFn;
  reactiveTracker: ReactiveLowHpTracker;
  enemyDamageOverride?: number;
}

interface ReactiveLowHpTracker {
  allyHit40: boolean;
  selfHit40: boolean;
}

type OpHandler<T extends CardOp = CardOp> = (op: T, ctx: OpExecutionContext) => void;

const LILI_MODE_TO_CARD_ID: Record<LiliSignatureMode, CardId> = {
  manic_panic: 'card.manic_panic',
  crash_out_blast: 'card.crash_out_blast',
  overdrive_finale: 'card.overdrive_finale',
};

function cloneGameState(state: GameState): GameState {
  return structuredClone(state);
}

export function getUnit(state: GameState, id?: UnitId): UnitState | undefined {
  if (!id) return undefined;
  return state.units.find((u) => u.id === id);
}

export function hasBlocksFlawInjection(unit: UnitState): boolean {
  return Object.entries(unit.statuses).some(
    ([statusId, stacks]) => stacks > 0 && STATUS_META[statusId]?.blocksFlawInjection === true
  );
}

export function hasBlocksActionsAndCleanses(unit: UnitState): boolean {
  return Object.entries(unit.statuses).some(
    ([statusId, stacks]) => stacks > 0 && STATUS_META[statusId]?.blocksActionsAndCleanses === true
  );
}

export function isHighNoonTurn(turn: number, rule: { mod: number; rem: number }): boolean {
  return turn % rule.mod === rule.rem;
}

function allocateInjectedCard(state: GameState, cardId: CardId): CardInstance {
  const seq = state.nextCardSeq;
  state.nextCardSeq += 1;
  return {
    uid: `inj::${cardId}::${seq}`,
    defId: cardId,
  };
}

function injectCardIntoUnit(
  state: GameState,
  recipient: UnitState,
  cardId: CardId,
  destination: 'hand' | 'draw_top' | 'discard'
): boolean {
  const def = CARD_DEFS[cardId];
  if (!def) return false;
  if (def.type === 'flaw' && hasBlocksFlawInjection(recipient)) {
    return false;
  }
  const inst = allocateInjectedCard(state, cardId);
  if (destination === 'hand') {
    if (recipient.hand.length < MAX_HAND_SIZE) {
      recipient.hand.push(inst);
    } else {
      recipient.discardPile.push(inst);
    }
  } else if (destination === 'draw_top') {
    recipient.drawPile.unshift(inst);
  } else {
    recipient.discardPile.push(inst);
  }
  return true;
}

function resolveRecipients(
  scope: RecipientScope | undefined,
  actor: UnitState,
  target: UnitState | undefined,
  state: GameState,
  defaultScope: RecipientScope = 'self'
): UnitState[] {
  const effective = scope ?? defaultScope;
  switch (effective) {
    case 'self':
      return actor.hp > 0 ? [actor] : [];
    case 'target':
      return target && target.hp > 0 ? [target] : [];
    case 'target_and_self': {
      const out: UnitState[] = [];
      if (target && target.hp > 0) out.push(target);
      if (actor.hp > 0 && (!target || target.id !== actor.id)) {
        out.push(actor);
      }
      return out;
    }
    case 'all_enemies': {
      const enemyFaction = actor.faction === 'party' ? 'hostile' : 'party';
      return state.units.filter((u) => u.faction === enemyFaction && u.hp > 0);
    }
    case 'all_allies':
      return state.units.filter((u) => u.faction === actor.faction && u.hp > 0);
    case 'other_allies':
      return state.units.filter((u) => u.faction === actor.faction && u.hp > 0 && u.id !== actor.id);
  }
}

function applyStatusToUnit(recipient: UnitState, statusId: StatusId, stacks: number): void {
  if (recipient.hp <= 0 || stacks <= 0) return;
  const meta = STATUS_META[statusId];
  if (!meta) return;

  // Queued status: Terrified queues via pendingTerrified for next Player Phase
  if (statusId === 'status.terrified') {
    recipient.pendingTerrified = true;
    return;
  }

  if (meta.stackMode === 'stack') {
    const prev = recipient.statuses[statusId] ?? 0;
    const next = meta.maxStacks ? Math.min(meta.maxStacks, prev + stacks) : prev + stacks;
    recipient.statuses[statusId] = next;
  } else {
    // refresh
    const duration = stacks > 0 ? stacks : (meta.defaultDuration ?? 1);
    recipient.statuses[statusId] = Math.max(recipient.statuses[statusId] ?? 0, duration);
  }

  // Adrenaline immediate & post-reset Block effect
  if (statusId === 'status.adrenaline') {
    recipient.block += 6;
    recipient.pendingAdrenalineBlock = (recipient.pendingAdrenalineBlock ?? 0) + 6;
  }
}

interface ApplyDamageOptions {
  state: GameState;
  actor: UnitState;
  victim: UnitState;
  baseAmount: number;
  isAttack: boolean;
  allowIntercept: boolean;
  applyMarkedBonus: boolean;
  bonusIfTargetStatus?: { status: StatusId; amount: number };
  consumeHoned?: boolean;
  isHostileIntent?: boolean;
  reactiveTracker?: ReactiveLowHpTracker;
}

function applyDamage(opts: ApplyDamageOptions): { actualVictim: UnitState; totalDamage: number; hpLoss: number } {
  const {
    state,
    actor,
    victim,
    baseAmount,
    isAttack,
    allowIntercept,
    applyMarkedBonus,
    bonusIfTargetStatus,
    consumeHoned = true,
    isHostileIntent = false,
    reactiveTracker,
  } = opts;

  if (victim.hp <= 0) {
    return { actualVictim: victim, totalDamage: 0, hpLoss: 0 };
  }

  // Step 1: Intercept redirection BEFORE victim-specific damage resolution
  let actualVictim = victim;
  if (allowIntercept && actor.faction === 'hostile' && victim.faction === 'party') {
    for (const ally of state.units) {
      if (ally.faction !== 'party' || ally.hp <= 0) continue;
      const reactionIdx = ally.armedReactions.findIndex((r) => r.protectedAllyId === victim.id);
      if (reactionIdx >= 0) {
        ally.armedReactions.splice(reactionIdx, 1);
        actualVictim = ally;
        break;
      }
    }
  }

  // Step 2: Outgoing damage calculation
  let dmg = baseAmount;
  if (bonusIfTargetStatus && (actualVictim.statuses[bonusIfTargetStatus.status] ?? 0) > 0) {
    dmg += bonusIfTargetStatus.amount;
  }

  if (actor.faction === 'party' && isAttack) {
    if (consumeHoned && (actor.statuses['status.honed'] ?? 0) > 0) {
      dmg += 3;
      delete actor.statuses['status.honed'];
    }
    if ((actor.statuses['status.terrified'] ?? 0) > 0) {
      dmg -= 2;
    }
    dmg = Math.max(0, dmg);
  } else if (isHostileIntent) {
    // Hostile intent damage already pre-modified or computed here
    dmg = Math.max(0, dmg);
  } else {
    dmg = Math.max(0, dmg);
  }

  // Marked flat bonus (+2 per hit when applyMarkedBonus !== false)
  if (applyMarkedBonus && (actualVictim.statuses['status.marked'] ?? 0) > 0) {
    dmg += 2;
  }

  if (actualVictim.id !== victim.id) {
    state.recentEvents.push({
      type: 'REACTION_TRIGGERED',
      protectorId: actualVictim.id,
      protectedAllyId: victim.id,
      attackerId: actor.id,
      amount: dmg,
    });
  }

  // Non-boss sleep breaks on direct attack hit
  if (isAttack && !actualVictim.isBoss && (actualVictim.statuses['status.asleep'] ?? 0) > 0) {
    delete actualVictim.statuses['status.asleep'];
  }

  // Step 3: Block absorption & HP loss
  const absorbed = Math.min(actualVictim.block, dmg);
  const hpLoss = dmg - absorbed;
  actualVictim.block -= absorbed;
  actualVictim.hp = Math.max(0, actualVictim.hp - hpLoss);

  // Step 4: Wide Open reactive flaw injection on unblocked hostile HP loss
  if (
    actor.faction === 'hostile' &&
    hpLoss > 0 &&
    !actualVictim.wideOpenTriggeredThisTurn &&
    actualVictim.onUnblockedHostileHpLossFlawId &&
    !hasBlocksFlawInjection(actualVictim)
  ) {
    const injected = injectCardIntoUnit(
      state,
      actualVictim,
      actualVictim.onUnblockedHostileHpLossFlawId,
      'hand'
    );
    if (injected) {
      actualVictim.wideOpenTriggeredThisTurn = true;
    }
  }

  // Step 5: Reactive <= 40% HP tracker for alternating multi-mode signature
  if (reactiveTracker && actualVictim.faction === 'party' && dmg > 0) {
    const threshold = Math.floor(actualVictim.maxHp * 0.4);
    if (actualVictim.hp <= threshold) {
      if (actualVictim.pinnedSignature?.kind === 'lili_alternating') {
        if (actualVictim.hp > 0) {
          reactiveTracker.selfHit40 = true;
        }
      } else {
        // Includes dropping straight to 0 HP!
        reactiveTracker.allyHit40 = true;
      }
    }
  }

  return { actualVictim, totalDamage: dmg, hpLoss };
}

export function computeHostileIntentDamage(enemy: UnitState, baseDamage: number): number {
  let dmg = baseDamage;
  if ((enemy.statuses['status.rattled'] ?? 0) > 0) {
    dmg -= 3;
  }
  if (enemy.isBoss && (enemy.statuses['status.asleep'] ?? 0) > 0) {
    dmg -= 4;
  }
  if ((enemy.statuses['status.weakened'] ?? 0) > 0) {
    dmg = Math.floor(dmg * 0.75);
  }
  return Math.max(0, dmg);
}

function finalizeReactiveLowHpUnlock(state: GameState, tracker: ReactiveLowHpTracker): void {
  if (!tracker.allyHit40 && !tracker.selfHit40) return;
  if (state.ultimateCastCount > 0 || state.pendingSignatureChoice) return;

  const sigOwner = state.units.find(
    (u) =>
      u.faction === 'party' &&
      u.hp > 0 &&
      u.pinnedSignature?.kind === 'lili_alternating' &&
      !u.pinnedSignature.unlockedMode
  );
  if (!sigOwner || !sigOwner.pinnedSignature) return;

  // Also check if Solo (no living or total teammates in party)
  const partyCount = state.units.filter((u) => u.faction === 'party').length;

  if (tracker.allyHit40 && tracker.selfHit40) {
    sigOwner.pinnedSignature.cooldown = 0;
    if (partyCount <= 1) {
      sigOwner.pinnedSignature.unlockedMode = 'crash_out_blast';
      sigOwner.pinnedSignature.nextAlternatingMode = 'manic_panic';
      state.recentEvents.push({
        type: 'SIGNATURE_UNLOCKED',
        unitId: sigOwner.id,
        mode: 'crash_out_blast',
        reason: 'self_low_hp',
      });
    } else {
      state.pendingSignatureChoice = { unitId: sigOwner.id, reason: 'tie' };
      state.recentEvents.push({
        type: 'SIGNATURE_CHOICE_REQUIRED',
        unitId: sigOwner.id,
        reason: 'tie',
      });
    }
  } else if (tracker.allyHit40) {
    sigOwner.pinnedSignature.cooldown = 0;
    sigOwner.pinnedSignature.unlockedMode = 'manic_panic';
    sigOwner.pinnedSignature.nextAlternatingMode = 'crash_out_blast';
    state.recentEvents.push({
      type: 'SIGNATURE_UNLOCKED',
      unitId: sigOwner.id,
      mode: 'manic_panic',
      reason: 'ally_low_hp',
    });
  } else if (tracker.selfHit40) {
    sigOwner.pinnedSignature.cooldown = 0;
    sigOwner.pinnedSignature.unlockedMode = 'crash_out_blast';
    sigOwner.pinnedSignature.nextAlternatingMode = 'manic_panic';
    state.recentEvents.push({
      type: 'SIGNATURE_UNLOCKED',
      unitId: sigOwner.id,
      mode: 'crash_out_blast',
      reason: 'self_low_hp',
    });
  }
}

function cleanseOneDebuff(
  recipient: UnitState,
  flawOrDrowsyOnly: boolean
): 'flaw' | 'drowsy' | 'debuff' | null {
  if (recipient.hp <= 0 || hasBlocksActionsAndCleanses(recipient)) {
    return null;
  }

  // Priority 1: Oldest type === 'flaw' card in target's hand -> moves to exhaustPile
  const flawIdx = recipient.hand.findIndex((c) => CARD_DEFS[c.defId]?.type === 'flaw');
  if (flawIdx >= 0) {
    const [removed] = recipient.hand.splice(flawIdx, 1);
    recipient.exhaustPile.push(removed);
    return 'flaw';
  }

  // Priority 2: Standard status.drowsy
  if ((recipient.statuses['status.drowsy'] ?? 0) > 0) {
    delete recipient.statuses['status.drowsy'];
    return 'drowsy';
  }

  if (flawOrDrowsyOnly) {
    return null;
  }

  // Priority 3: First dispellable debuff (status.terrified, etc.)
  for (const statusId of Object.keys(recipient.statuses)) {
    if ((recipient.statuses[statusId] ?? 0) <= 0) continue;
    const meta = STATUS_META[statusId];
    if (meta?.dispellable) {
      delete recipient.statuses[statusId];
      return 'debuff';
    }
  }

  return null;
}

// ============================================================================
// EXPLICIT DATA-DRIVEN OP_HANDLERS REGISTRY
// ============================================================================
export const OP_HANDLERS: { [K in CardOp['op']]: OpHandler<Extract<CardOp, { op: K }>> } = {
  damage: (op, ctx) => {
    const victim = op.scope === 'self' ? ctx.actor : ctx.target;
    if (!victim || victim.hp <= 0) return;
    const isHostile = ctx.actor.faction === 'hostile';
    const isAttack = op.isAttack ?? false;
    const baseAmount =
      isHostile && ctx.enemyDamageOverride !== undefined ? ctx.enemyDamageOverride : op.amount;
    applyDamage({
      state: ctx.state,
      actor: ctx.actor,
      victim,
      baseAmount,
      isAttack,
      allowIntercept: isHostile && isAttack,
      applyMarkedBonus: isHostile ? false : (op.applyMarkedBonus ?? isAttack),
      bonusIfTargetStatus: op.bonusIfTargetStatus,
      consumeHoned: op.consumeHoned ?? true,
      isHostileIntent: isHostile,
      reactiveTracker: ctx.reactiveTracker,
    });
  },

  damage_all: (op, ctx) => {
    const enemyFaction = ctx.actor.faction === 'party' ? 'hostile' : 'party';
    const victims = ctx.state.units.filter((u) => u.faction === enemyFaction && u.hp > 0);
    if (victims.length === 0) return;

    const isHostile = ctx.actor.faction === 'hostile';
    const isAttack = op.isAttack ?? true;

    // For party AoE attack with Honed: Honed applies once across Hit #1 / AoE swing
    let actorHonedBonus = 0;
    if (ctx.actor.faction === 'party' && isAttack && (ctx.actor.statuses['status.honed'] ?? 0) > 0) {
      actorHonedBonus = 3;
      delete ctx.actor.statuses['status.honed'];
    }

    for (const victim of victims) {
      const baseAmount =
        isHostile && ctx.enemyDamageOverride !== undefined
          ? ctx.enemyDamageOverride
          : op.amount + actorHonedBonus;
      applyDamage({
        state: ctx.state,
        actor: ctx.actor,
        victim,
        baseAmount,
        isAttack,
        allowIntercept: false, // AoE never intercepted
        applyMarkedBonus: isHostile ? false : (op.applyMarkedBonus ?? isAttack),
        consumeHoned: false,
        isHostileIntent: isHostile,
        reactiveTracker: ctx.reactiveTracker,
      });
    }
  },

  block: (op, ctx) => {
    const recipients = resolveRecipients(op.scope, ctx.actor, ctx.target, ctx.state, 'self');
    for (const r of recipients) {
      r.block += op.amount;
    }
  },

  heal: (op, ctx) => {
    const recipients = resolveRecipients(op.scope, ctx.actor, ctx.target, ctx.state, 'self');
    for (const r of recipients) {
      r.hp = Math.min(r.maxHp, r.hp + op.amount);
    }
  },

  apply_status: (op, ctx) => {
    const recipients = resolveRecipients(op.scope, ctx.actor, ctx.target, ctx.state, 'target');
    for (const r of recipients) {
      applyStatusToUnit(r, op.status, op.stacks);
    }
  },

  inject_card: (op, ctx) => {
    const recipient = op.scope === 'self' ? ctx.actor : ctx.target;
    if (!recipient || recipient.hp <= 0) return;
    injectCardIntoUnit(ctx.state, recipient, op.cardId, op.destination);
  },

  splash_random_ally: (op, ctx) => {
    const livingAllies = ctx.state.units.filter(
      (u) => u.faction === ctx.actor.faction && u.hp > 0
    );
    if (livingAllies.length === 0) return;
    const pickIdx = Math.floor(ctx.rng() * livingAllies.length);
    const victim = livingAllies[Math.max(0, Math.min(livingAllies.length - 1, pickIdx))];
    applyDamage({
      state: ctx.state,
      actor: ctx.actor,
      victim,
      baseAmount: op.amount,
      isAttack: false,
      allowIntercept: false,
      applyMarkedBonus: false,
      reactiveTracker: ctx.reactiveTracker,
    });
  },

  draw: (op, ctx) => {
    drawCards(ctx.actor, op.count, ctx.rng);
  },

  gain_energy: (op, ctx) => {
    const cap = op.allowExceedCap ? 5 : 4;
    ctx.actor.energy = Math.min(cap, ctx.actor.energy + op.amount);
  },

  arm_reaction: (op, ctx) => {
    if (!ctx.target || ctx.target.hp <= 0 || ctx.target.id === ctx.actor.id) return;
    ctx.actor.armedReactions.push({
      trigger: op.trigger,
      protectorId: ctx.actor.id,
      protectedAllyId: ctx.target.id,
      absorbWithBlock: op.absorbWithBlock,
    });
  },

  cleanse_debuff: (op, ctx) => {
    const recipient = (op.scope ?? 'target') === 'self' ? ctx.actor : ctx.target;
    if (!recipient || recipient.hp <= 0) return;
    for (let i = 0; i < op.count; i++) {
      const cleared = cleanseOneDebuff(recipient, op.flawOrDrowsyOnly ?? false);
      if (
        (cleared === 'flaw' || cleared === 'drowsy') &&
        (op.grantTempoOnFlawOrDrowsy ?? 0) > 0
      ) {
        applyStatusToUnit(ctx.actor, 'status.lullaby_tempo', op.grantTempoOnFlawOrDrowsy!);
      }
    }
  },

  steal_block: (op, ctx) => {
    if (!ctx.target || ctx.target.hp <= 0) return;
    const stolen = Math.min(op.amount, ctx.target.block);
    ctx.target.block -= stolen;
    ctx.actor.block += stolen;
  },

  detonate_tags: (op, ctx) => {
    const enemies = ctx.state.units.filter((u) => u.faction !== ctx.actor.faction && u.hp > 0);
    for (const enemy of enemies) {
      let uniqueTags = 0;
      for (const tagId of COMBO_TAG_STATUS_IDS) {
        if ((enemy.statuses[tagId] ?? 0) > 0) {
          uniqueTags += 1;
        }
      }
      if (uniqueTags > 0) {
        applyDamage({
          state: ctx.state,
          actor: ctx.actor,
          victim: enemy,
          baseAmount: uniqueTags * op.perTagDamage,
          isAttack: false,
          allowIntercept: false,
          applyMarkedBonus: false,
          reactiveTracker: ctx.reactiveTracker,
        });
      }
    }
  },

  grant_next_turn_energy: (op, ctx) => {
    const recipients = resolveRecipients(op.scope, ctx.actor, ctx.target, ctx.state, 'target');
    for (const r of recipients) {
      r.nextTurnBonusEnergy = (r.nextTurnBonusEnergy ?? 0) + op.amount;
    }
  },

  apply_boss_sleep_or_stun: (op, ctx) => {
    if (!ctx.target || ctx.target.hp <= 0) return;
    if (ctx.target.isBoss) {
      applyDamage({
        state: ctx.state,
        actor: ctx.actor,
        victim: ctx.target,
        baseAmount: op.bossBonusDamage,
        isAttack: false,
        allowIntercept: false,
        applyMarkedBonus: false,
        reactiveTracker: ctx.reactiveTracker,
      });
      applyStatusToUnit(ctx.target, 'status.asleep', op.bossIntentPenaltyStacks);
    } else {
      applyStatusToUnit(ctx.target, 'status.asleep', 1);
    }
  },

  enter_comatose_overdrive: (_op, ctx) => {
    ctx.actor.nextTurnZeroEnergy = true;
    ctx.actor.statuses['status.comatose'] = 1;
    ctx.actor.comatoseStage = 'skip_turn';
  },
};

export function executeOps(ops: CardOp[], ctx: OpExecutionContext): void {
  for (const op of ops) {
    const handler = OP_HANDLERS[op.op] as OpHandler;
    handler(op, ctx);
    updateCombatOutcome(ctx.state);
  }
}

export function updateCombatOutcome(state: GameState): void {
  const anyEnemyAlive = state.units.some((u) => u.faction === 'hostile' && u.hp > 0);
  const anyPartyAlive = state.units.some((u) => u.faction === 'party' && u.hp > 0);
  if (!anyPartyAlive) {
    state.outcome = 'defeat';
    state.ultimateCastCount = 0;
  } else if (!anyEnemyAlive) {
    state.outcome = 'victory';
  } else {
    state.outcome = 'ongoing';
  }
}

export function isValidTargetForRule(
  state: GameState,
  actor: UnitState,
  rule: TargetRule,
  targetId?: UnitId
): { valid: boolean; target?: UnitState } {
  switch (rule) {
    case 'self': {
      if (targetId !== undefined && targetId !== actor.id) {
        return { valid: false };
      }
      return { valid: actor.hp > 0, target: actor };
    }
    case 'all_enemies': {
      const hasEnemy = state.units.some((u) => u.faction === 'hostile' && u.hp > 0);
      return { valid: hasEnemy };
    }
    case 'all_allies': {
      const hasAlly = state.units.some((u) => u.faction === 'party' && u.hp > 0);
      return { valid: hasAlly };
    }
    case 'enemy': {
      const target = getUnit(state, targetId);
      if (!target || target.faction !== 'hostile' || target.hp <= 0) {
        return { valid: false };
      }
      return { valid: true, target };
    }
    case 'ally': {
      const target = getUnit(state, targetId);
      if (!target || target.faction !== 'party' || target.hp <= 0) {
        return { valid: false };
      }
      return { valid: true, target };
    }
    case 'other_ally': {
      const target = getUnit(state, targetId);
      if (!target || target.faction !== 'party' || target.hp <= 0 || target.id === actor.id) {
        return { valid: false };
      }
      return { valid: true, target };
    }
  }
}

export function canPlayCard(
  state: GameState,
  actorId: UnitId,
  cardUid: string,
  targetId?: UnitId
): { ok: boolean; reason?: string; cardDef?: CardDef; target?: UnitState } {
  if (state.outcome !== 'ongoing') return { ok: false, reason: 'Combat ended' };
  const actor = getUnit(state, actorId);
  if (!actor || actor.faction !== 'party' || actor.hp <= 0) {
    return { ok: false, reason: 'Invalid actor' };
  }
  if (actor.ready) {
    return { ok: false, reason: 'Hero is marked READY' };
  }
  if (hasBlocksActionsAndCleanses(actor)) {
    return { ok: false, reason: 'Hero is Comatose' };
  }

  const inst = actor.hand.find((c) => c.uid === cardUid);
  if (!inst) return { ok: false, reason: 'Card not in hand' };

  const def = CARD_DEFS[inst.defId];
  if (!def) return { ok: false, reason: 'Unknown card definition' };
  if (def.type === 'flaw' || def.unplayable) {
    return { ok: false, reason: 'Flaw cards cannot be played' };
  }
  if (def.highNoonOnly && !isHighNoonTurn(state.turn, def.highNoonOnly)) {
    return { ok: false, reason: 'HIGH NOON ONLY (Turns 3, 8, 13...)' };
  }
  if (actor.energy < def.cost) {
    return { ok: false, reason: `Requires ${def.cost}E` };
  }

  if (targetId !== undefined || def.targetRule === 'self' || def.targetRule === 'all_enemies' || def.targetRule === 'all_allies') {
    const check = isValidTargetForRule(state, actor, def.targetRule, targetId);
    if (!check.valid) return { ok: false, reason: 'Invalid target' };
    return { ok: true, cardDef: def, target: check.target };
  }

  return { ok: true, cardDef: def };
}

export function getActiveSignatureCardDef(actor: UnitState): CardDef | undefined {
  const sig = actor.pinnedSignature;
  if (!sig) return undefined;
  if (sig.kind === 'single' && sig.cardId) {
    return CARD_DEFS[sig.cardId];
  }
  if (sig.kind === 'lili_alternating' && sig.unlockedMode) {
    return CARD_DEFS[LILI_MODE_TO_CARD_ID[sig.unlockedMode]];
  }
  return undefined;
}

export function canPlaySignature(
  state: GameState,
  actorId: UnitId,
  targetId?: UnitId
): { ok: boolean; reason?: string; cardDef?: CardDef; target?: UnitState } {
  if (state.outcome !== 'ongoing') return { ok: false, reason: 'Combat ended' };
  const actor = getUnit(state, actorId);
  if (!actor || actor.faction !== 'party' || actor.hp <= 0) {
    return { ok: false, reason: 'Invalid actor' };
  }
  if (actor.ready) return { ok: false, reason: 'Hero is marked READY' };
  if (hasBlocksActionsAndCleanses(actor)) return { ok: false, reason: 'Hero is Comatose' };

  const sig = actor.pinnedSignature;
  if (!sig) return { ok: false, reason: 'No pinned signature' };
  if (state.pendingSignatureChoice?.unitId === actor.id) {
    return { ok: false, reason: 'Choose signature mode first' };
  }
  if (sig.cooldown > 0) {
    return { ok: false, reason: `On cooldown (${sig.cooldown}T)` };
  }
  if (sig.kind === 'lili_alternating' && !sig.unlockedMode) {
    return { ok: false, reason: 'Signature mode not unlocked' };
  }

  const def = getActiveSignatureCardDef(actor);
  if (!def) return { ok: false, reason: 'No active signature card' };
  if (actor.energy < def.cost) {
    return { ok: false, reason: `Requires full ${def.cost}E` };
  }

  if (targetId !== undefined || def.targetRule === 'self' || def.targetRule === 'all_enemies' || def.targetRule === 'all_allies') {
    const check = isValidTargetForRule(state, actor, def.targetRule, targetId);
    if (!check.valid) return { ok: false, reason: 'Invalid target' };
    return { ok: true, cardDef: def, target: check.target };
  }

  return { ok: true, cardDef: def };
}

function resolveCardExecution(
  state: GameState,
  actor: UnitState,
  def: CardDef,
  target: UnitState | undefined,
  rng: RngFn
): { roll?: number; tier?: D20Tier; cutsceneTag?: string } {
  const tracker: ReactiveLowHpTracker = { allyHit40: false, selfHit40: false };

  let roll: number | undefined;
  let tier: D20Tier | undefined;
  let ops: CardOp[] = [];
  let cutsceneTag: string | undefined;

  if (def.resolution.kind === 'd20') {
    const r = rollD20(rng);
    roll = r.roll;
    tier = r.tier;
    ops = def.resolution.tiers?.[tier] ?? [];
    cutsceneTag = def.resolution.cutsceneByTier?.[tier];
  } else {
    ops = def.resolution.fixedOps ?? [];
    cutsceneTag = def.resolution.fixedCutscene;
  }

  if (def.type === 'attack') {
    actor.attackPlayedThisTurn = true;
  }
  if (def.suppressesDrowsy) {
    actor.suppressDrowsyThisTurn = true;
  }

  executeOps(ops, {
    state,
    actor,
    target,
    rng,
    reactiveTracker: tracker,
  });

  finalizeReactiveLowHpUnlock(state, tracker);

  return { roll, tier, cutsceneTag };
}

function resolveEnemyTarget(
  state: GameState,
  enemy: UnitState,
  intent: EnemyIntentDef,
  rng: RngFn
): { primaryTarget?: UnitState; targetIds: UnitId[] } {
  const livingParty = state.units.filter((u) => u.faction === 'party' && u.hp > 0);
  switch (intent.telegraph.target) {
    case 'self':
      return { primaryTarget: enemy, targetIds: [enemy.id] };
    case 'all_party':
      return { targetIds: livingParty.map((u) => u.id) };
    case 'lowest_hp_party': {
      if (livingParty.length === 0) return { targetIds: [] };
      const sorted = [...livingParty].sort((a, b) => a.hp - b.hp);
      return { primaryTarget: sorted[0], targetIds: [sorted[0].id] };
    }
    case 'random_party': {
      if (livingParty.length === 0) return { targetIds: [] };
      const idx = Math.floor(rng() * livingParty.length);
      const chosen = livingParty[Math.max(0, Math.min(livingParty.length - 1, idx))];
      return { primaryTarget: chosen, targetIds: [chosen.id] };
    }
  }
}

function runEndOfTurnSequence(state: GameState, rng: RngFn): void {
  // 1. Flaw Auto-Fire
  for (const unit of state.units) {
    if (unit.faction !== 'party' || unit.hp <= 0) continue;
    const flawsInHand = unit.hand.filter((c) => CARD_DEFS[c.defId]?.type === 'flaw');
    if (flawsInHand.length === 0) continue;

    unit.hand = unit.hand.filter((c) => CARD_DEFS[c.defId]?.type !== 'flaw');
    for (const flawInst of flawsInHand) {
      if (unit.hp <= 0) break;
      const flawDef = CARD_DEFS[flawInst.defId];
      const tracker: ReactiveLowHpTracker = { allyHit40: false, selfHit40: false };
      const hpBefore = unit.hp + unit.block;
      executeOps(flawDef.resolution.fixedOps ?? [], {
        state,
        actor: unit,
        target: unit,
        rng,
        reactiveTracker: tracker,
      });
      finalizeReactiveLowHpUnlock(state, tracker);
      if (flawDef.exhaust) {
        unit.exhaustPile.push(flawInst);
      } else {
        unit.discardPile.push(flawInst);
      }
      const lost = Math.max(0, hpBefore - (unit.hp + unit.block));
      state.recentEvents.push({
        type: 'FLAW_AUTO_FIRED',
        unitId: unit.id,
        cardId: flawDef.id,
        cardName: flawDef.name,
        damage: lost,
      });
      updateCombatOutcome(state);
      if (state.outcome !== 'ongoing') return;
    }
  }

  // 2. Enemy Turn
  for (const enemy of state.units) {
    if (enemy.faction !== 'hostile' || enemy.hp <= 0) continue;
    // Reset enemy block = 0 at start of its Enemy Turn
    enemy.block = 0;

    const intents = enemy.intents ?? [];
    if (intents.length === 0) continue;
    const idx = (enemy.intentIndex ?? 0) % intents.length;
    const intent = intents[idx];

    const isInterrupted =
      intent.interruptIf !== undefined &&
      intent.interruptIf.length > 0 &&
      intent.interruptIf.every((s) => (enemy.statuses[s] ?? 0) > 0);

    const isAsleepMob = !enemy.isBoss && (enemy.statuses['status.asleep'] ?? 0) > 0;

    if (isInterrupted) {
      state.recentEvents.push({
        type: 'ENEMY_STAGGERED',
        enemyId: enemy.id,
        intentId: intent.id,
        intentName: intent.name,
        reason: intent.interruptIf!.map((s) => STATUS_META[s]?.shortCode ?? s).join(' + '),
      });
    } else if (isAsleepMob) {
      state.recentEvents.push({
        type: 'ENEMY_STAGGERED',
        enemyId: enemy.id,
        intentId: intent.id,
        intentName: intent.name,
        reason: 'SLP',
      });
    } else {
      const { primaryTarget, targetIds } = resolveEnemyTarget(state, enemy, intent, rng);
      const tracker: ReactiveLowHpTracker = { allyHit40: false, selfHit40: false };

      let effectiveDamage: number | undefined;
      if (intent.telegraph.baseAmount !== undefined) {
        effectiveDamage = computeHostileIntentDamage(enemy, intent.telegraph.baseAmount);
      }

      const blockBefore = enemy.block;
      executeOps(intent.ops, {
        state,
        actor: enemy,
        target: primaryTarget,
        rng,
        reactiveTracker: tracker,
        enemyDamageOverride: effectiveDamage,
      });
      finalizeReactiveLowHpUnlock(state, tracker);

      const blockGained = enemy.block > blockBefore ? enemy.block - blockBefore : undefined;
      state.recentEvents.push({
        type: 'ENEMY_ACTION',
        enemyId: enemy.id,
        intentId: intent.id,
        intentName: intent.name,
        targetIds,
        effectiveDamage,
        blockGained,
      });
    }

    enemy.intentIndex = (idx + 1) % intents.length;
    updateCombatOutcome(state);
    if (state.outcome !== 'ongoing') return;
  }

  // 3. End-of-Round Ticks & Decay
  const eorTracker: ReactiveLowHpTracker = { allyHit40: false, selfHit40: false };
  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const scorched = unit.statuses['status.scorched'] ?? 0;
    if (scorched > 0) {
      applyDamage({
        state,
        actor: unit,
        victim: unit,
        baseAmount: 2 * scorched,
        isAttack: false,
        allowIntercept: false,
        applyMarkedBonus: false,
        reactiveTracker: eorTracker,
      });
    }
    if (unit.hp > 0) {
      const regen = unit.statuses['status.regen'] ?? 0;
      if (regen > 0) {
        unit.hp = Math.min(unit.maxHp, unit.hp + 2 * regen);
      }
    }
  }
  finalizeReactiveLowHpUnlock(state, eorTracker);
  updateCombatOutcome(state);
  if (state.outcome !== 'ongoing') return;

  // Decrement eor_minus_1 & clear after_next_player_turn statuses BEFORE Step 4 fresh EoR Drowsy
  for (const unit of state.units) {
    for (const statusId of Object.keys(unit.statuses)) {
      const meta = STATUS_META[statusId];
      if (!meta) continue;
      if (meta.decay === 'eor_minus_1') {
        unit.statuses[statusId] -= 1;
        if (unit.statuses[statusId] <= 0) {
          delete unit.statuses[statusId];
        }
      } else if (meta.decay === 'after_next_player_turn') {
        delete unit.statuses[statusId];
      }
    }
    if (unit.pinnedSignature && unit.pinnedSignature.cooldown > 0) {
      unit.pinnedSignature.cooldown = Math.max(0, unit.pinnedSignature.cooldown - 1);
    }
  }

  // 4. EoR Drowsy Check (nodOffOnZeroAttacks: true)
  for (const unit of state.units) {
    if (unit.faction !== 'party' || unit.hp <= 0) continue;
    if (
      unit.nodOffOnZeroAttacks &&
      !unit.attackPlayedThisTurn &&
      !unit.suppressDrowsyThisTurn &&
      !(unit.statuses['status.comatose'] > 0)
    ) {
      unit.statuses['status.drowsy'] = 1;
    }
  }

  // 5. Next Turn Start (turn += 1)
  state.turn += 1;

  // Clear clear_next_turn statuses on hostiles too (e.g., boss status.asleep 1-rd window)
  for (const hostile of state.units) {
    if (hostile.faction !== 'hostile') continue;
    for (const statusId of Object.keys(hostile.statuses)) {
      if (STATUS_META[statusId]?.decay === 'clear_next_turn') {
        delete hostile.statuses[statusId];
      }
    }
  }

  for (const unit of state.units) {
    if (unit.faction !== 'party' || unit.hp <= 0) continue;

    // Reset block = 0
    unit.block = 0;

    // Post-reset Adrenaline Block
    if ((unit.pendingAdrenalineBlock ?? 0) > 0) {
      unit.block += unit.pendingAdrenalineBlock!;
      unit.pendingAdrenalineBlock = 0;
    }

    // Check status.comatose stages
    if ((unit.statuses['status.comatose'] ?? 0) > 0) {
      if (unit.comatoseStage === 'skip_turn') {
        unit.block += 10;
        unit.nextTurnZeroEnergy = true;
        unit.comatoseStage = 'wake_check_pending';
      } else if (unit.comatoseStage === 'wake_check_pending') {
        const { roll, tier } = rollD20(rng);
        delete unit.statuses['status.comatose'];
        unit.comatoseStage = undefined;
        if (roll >= 7) {
          state.recentEvents.push({
            type: 'COMATOSE_WAKE_CHECK',
            unitId: unit.id,
            roll,
            tier,
            wokeCleanly: true,
          });
        } else {
          unit.statuses['status.drowsy'] = 1;
          state.recentEvents.push({
            type: 'COMATOSE_WAKE_CHECK',
            unitId: unit.id,
            roll,
            tier,
            wokeCleanly: false,
          });
        }
      }
    }

    // Clear clear_next_turn statuses on hero (shades_guard, adrenaline)
    for (const statusId of Object.keys(unit.statuses)) {
      if (STATUS_META[statusId]?.decay === 'clear_next_turn') {
        delete unit.statuses[statusId];
      }
    }

    // Check status.lullaby_tempo >= 3
    let consumeTempo = false;
    if ((unit.statuses['status.lullaby_tempo'] ?? 0) >= 3) {
      unit.statuses['status.lullaby_tempo'] -= 3;
      if (unit.statuses['status.lullaby_tempo'] <= 0) {
        delete unit.statuses['status.lullaby_tempo'];
      }
      consumeTempo = true;
      unit.block += 4;

      const otherLivingAllies = state.units.filter(
        (u) => u.faction === 'party' && u.hp > 0 && u.id !== unit.id
      );
      if (otherLivingAllies.length > 0) {
        // Stable sort preserves party array order tie-break: unit.mumei -> unit.gm
        const lowestAlly = [...otherLivingAllies].sort((a, b) => a.hp - b.hp)[0];
        lowestAlly.block += 4;
      }
    }

    // Promote pendingTerrified -> status.terrified = 1
    if (unit.pendingTerrified === true) {
      unit.statuses['status.terrified'] = 1;
      unit.pendingTerrified = false;
    }

    // Turn-Start Energy Formula (G10-A)
    if (unit.nextTurnZeroEnergy === true) {
      unit.energy = 0;
      unit.nextTurnBonusEnergy = 0;
      unit.nextTurnZeroEnergy = false;
    } else {
      const tempoBonus = consumeTempo ? 1 : 0;
      const nextTurnBonusEnergy = unit.nextTurnBonusEnergy ?? 0;
      const hasDrowsy = (unit.statuses['status.drowsy'] ?? 0) > 0;
      unit.energy = Math.max(
        0,
        Math.min(4, unit.maxEnergy + tempoBonus) + nextTurnBonusEnergy - (hasDrowsy ? 1 : 0)
      );
      unit.nextTurnBonusEnergy = 0;
    }

    // Reset per-turn flags
    unit.ready = false;
    unit.armedReactions = [];
    unit.attackPlayedThisTurn = false;
    unit.suppressDrowsyThisTurn = false;
    unit.wideOpenTriggeredThisTurn = false;

    // Natural Signature unlock check
    if (
      unit.pinnedSignature &&
      unit.pinnedSignature.kind === 'lili_alternating' &&
      unit.pinnedSignature.cooldown === 0 &&
      !unit.pinnedSignature.unlockedMode &&
      !state.pendingSignatureChoice
    ) {
      if (state.ultimateCastCount === 0) {
        state.pendingSignatureChoice = { unitId: unit.id, reason: 'natural_unlock' };
        state.recentEvents.push({
          type: 'SIGNATURE_CHOICE_REQUIRED',
          unitId: unit.id,
          reason: 'natural_unlock',
        });
      } else if (state.ultimateCastCount === 1) {
        const nextMode = unit.pinnedSignature.nextAlternatingMode ?? 'crash_out_blast';
        unit.pinnedSignature.unlockedMode = nextMode;
        state.recentEvents.push({
          type: 'SIGNATURE_UNLOCKED',
          unitId: unit.id,
          mode: nextMode,
          reason: 'cooldown',
        });
      } else {
        unit.pinnedSignature.unlockedMode = 'overdrive_finale';
        state.recentEvents.push({
          type: 'SIGNATURE_UNLOCKED',
          unitId: unit.id,
          mode: 'overdrive_finale',
          reason: 'cooldown',
        });
      }
    }

    // Hand cleanup (retain stays) + Blind Draw 5
    cleanupHandForEndTurn(unit);
    drawCards(unit, unit.handSize, rng);
  }

  state.recentEvents.push({ type: 'TURN_STARTED', turn: state.turn });
}

export interface CreateGameOptions {
  persistedUltimateCastCount?: number;
  persistedNextAlternatingMode?: SelectableLiliMode;
  skipInitialShuffle?: boolean;
}

export function createInitialGameState(
  rng: RngFn = Math.random,
  options?: CreateGameOptions
): GameState {
  const units = createCoreTrioAndForeman();

  for (const unit of units) {
    if (unit.faction === 'party') {
      if (!options?.skipInitialShuffle) {
        shuffleInPlace(unit.drawPile, rng);
      }
      drawCards(unit, unit.handSize, rng);
      if (
        unit.pinnedSignature?.kind === 'lili_alternating' &&
        options?.persistedNextAlternatingMode
      ) {
        unit.pinnedSignature.nextAlternatingMode = options.persistedNextAlternatingMode;
      }
    }
  }

  return {
    turn: 1,
    outcome: 'ongoing',
    units,
    nextCardSeq: 1,
    ultimateCastCount: options?.persistedUltimateCastCount ?? 0,
    pendingSignatureChoice: undefined,
    recentEvents: [{ type: 'TURN_STARTED', turn: 1 }],
  };
}

export function startNextFight(prevState: GameState, rng: RngFn = Math.random): GameState {
  const lili = prevState.units.find((u) => u.pinnedSignature?.kind === 'lili_alternating');
  const persistedCount = prevState.outcome === 'defeat' ? 0 : prevState.ultimateCastCount;
  return createInitialGameState(rng, {
    persistedUltimateCastCount: persistedCount,
    persistedNextAlternatingMode:
      persistedCount > 0 ? lili?.pinnedSignature?.nextAlternatingMode : undefined,
  });
}

export function applyPlayerIntent(
  prevState: GameState,
  intent: PlayerIntent,
  rng: RngFn = Math.random
): GameState {
  if (prevState.outcome !== 'ongoing') {
    return prevState;
  }

  switch (intent.type) {
    case 'PLAY_CARD': {
      const check = canPlayCard(prevState, intent.actorId, intent.cardUid, intent.targetId);
      if (!check.ok || !check.cardDef) {
        return prevState;
      }
      // Require target when targetRule requires an explicit targetId
      const rule = check.cardDef.targetRule;
      if (
        (rule === 'enemy' || rule === 'ally' || rule === 'other_ally') &&
        !check.target
      ) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const actor = getUnit(state, intent.actorId)!;
      const target = check.target ? getUnit(state, check.target.id) : undefined;

      // Remove played card from hand BEFORE executeOps to prevent self-reshuffle loop!
      const cardIdx = actor.hand.findIndex((c) => c.uid === intent.cardUid);
      if (cardIdx < 0) return prevState;
      const [playedInst] = actor.hand.splice(cardIdx, 1);

      actor.energy -= check.cardDef.cost;
      const { roll, tier, cutsceneTag } = resolveCardExecution(
        state,
        actor,
        check.cardDef,
        target,
        rng
      );

      // Move card to exhaustPile or discardPile AFTER executeOps finishes
      if (check.cardDef.exhaust) {
        actor.exhaustPile.push(playedInst);
      } else {
        actor.discardPile.push(playedInst);
      }

      state.recentEvents.unshift({
        type: 'CARD_RESOLVED',
        actorId: actor.id,
        cardId: check.cardDef.id,
        cardName: check.cardDef.name,
        targetId: target?.id,
        roll,
        tier,
        cutsceneTag,
      });

      updateCombatOutcome(state);
      return state;
    }

    case 'PLAY_SIGNATURE': {
      const check = canPlaySignature(prevState, intent.actorId, intent.targetId);
      if (!check.ok || !check.cardDef) {
        return prevState;
      }
      const rule = check.cardDef.targetRule;
      if (
        (rule === 'enemy' || rule === 'ally' || rule === 'other_ally') &&
        !check.target
      ) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const actor = getUnit(state, intent.actorId)!;
      const sig = actor.pinnedSignature!;
      const target = check.target ? getUnit(state, check.target.id) : undefined;

      actor.energy -= check.cardDef.cost;

      // Update cooldown and alternating mode state
      if (sig.kind === 'lili_alternating') {
        const castMode = sig.unlockedMode!;
        state.ultimateCastCount += 1;
        sig.cooldown = sig.postCastCooldown;
        sig.unlockedMode = undefined;
        if (castMode === 'manic_panic') {
          sig.nextAlternatingMode = 'crash_out_blast';
        } else if (castMode === 'crash_out_blast') {
          sig.nextAlternatingMode = 'manic_panic';
        }
      } else {
        sig.cooldown = sig.postCastCooldown;
      }

      const { roll, tier, cutsceneTag } = resolveCardExecution(
        state,
        actor,
        check.cardDef,
        target,
        rng
      );

      state.recentEvents.unshift({
        type: 'CARD_RESOLVED',
        actorId: actor.id,
        cardId: check.cardDef.id,
        cardName: check.cardDef.name,
        targetId: target?.id,
        roll,
        tier,
        cutsceneTag,
      });

      updateCombatOutcome(state);
      return state;
    }

    case 'SHAKE_AWAKE': {
      const actor = getUnit(prevState, intent.actorId);
      const target = getUnit(prevState, intent.targetId);
      if (
        !actor ||
        !target ||
        actor.id === target.id ||
        actor.faction !== 'party' ||
        target.faction !== 'party' ||
        actor.hp <= 0 ||
        target.hp <= 0 ||
        actor.ready ||
        hasBlocksActionsAndCleanses(actor) ||
        hasBlocksActionsAndCleanses(target) ||
        (target.statuses['status.drowsy'] ?? 0) <= 0
      ) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const nextTarget = getUnit(state, intent.targetId)!;
      delete nextTarget.statuses['status.drowsy'];
      nextTarget.energy += 1;

      state.recentEvents.push({
        type: 'SHAKE_AWAKE',
        actorId: intent.actorId,
        targetId: intent.targetId,
        energyRefunded: 1,
      });
      return state;
    }

    case 'RESOLVE_SIGNATURE_MODE': {
      if (
        !prevState.pendingSignatureChoice ||
        prevState.pendingSignatureChoice.unitId !== intent.unitId ||
        (intent.mode !== 'manic_panic' && intent.mode !== 'crash_out_blast')
      ) {
        return prevState;
      }
      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const unit = getUnit(state, intent.unitId);
      if (!unit || !unit.pinnedSignature || unit.pinnedSignature.kind !== 'lili_alternating') {
        return prevState;
      }

      unit.pinnedSignature.cooldown = 0;
      unit.pinnedSignature.unlockedMode = intent.mode;
      unit.pinnedSignature.nextAlternatingMode =
        intent.mode === 'manic_panic' ? 'crash_out_blast' : 'manic_panic';
      state.pendingSignatureChoice = undefined;

      state.recentEvents.push({
        type: 'SIGNATURE_UNLOCKED',
        unitId: unit.id,
        mode: intent.mode,
        reason: 'choice',
      });
      return state;
    }

    case 'SET_READY': {
      const unit = getUnit(prevState, intent.unitId);
      if (!unit || unit.faction !== 'party' || unit.hp <= 0) {
        return prevState;
      }
      if (unit.ready === intent.ready) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const nextUnit = getUnit(state, intent.unitId)!;
      nextUnit.ready = intent.ready;

      const livingParty = state.units.filter((u) => u.faction === 'party' && u.hp > 0);
      if (livingParty.length > 0 && livingParty.every((u) => u.ready)) {
        runEndOfTurnSequence(state, rng);
      }

      return state;
    }

    case 'CAST_VOTE':
    case 'LOCK_VOTE':
      return prevState;
  }
}
