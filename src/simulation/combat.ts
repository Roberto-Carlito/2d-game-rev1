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
  RowPosition,
  SelectableLiliMode,
  SkyClue,
  SkyCycleState,
  SkyPhase,
  StatusId,
  TargetRule,
  UnitId,
  UnitState,
} from '../shared/contracts';
import { CARD_DEFS } from './cards';
import { RngFn, rollD20, shuffleInPlace } from './rng';
import { COMBO_TAG_STATUS_IDS, STATUS_META } from './statusMeta';
import { cleanupHandForEndTurn, drawCards, MAX_HAND_SIZE } from './systems/deck';
import { SUMMON_DEFS } from './summons';
import { createCoreTrioAndForeman } from './units';

export const QUARRY_RIG_SKY_TRACK: SkyPhase[] = [
  'dawn',
  'peak',
  'night',
  'night',
  'peak',
  'dusk',
];

export interface OpExecutionContext {
  state: GameState;
  actor: UnitState;
  target?: UnitState;
  rng: RngFn;
  reactiveTracker: ReactiveLowHpTracker;
  enemyDamageOverride?: number;
  targetUnitsOverride?: UnitState[];
  lastActualVictim?: UnitState;
  lastHitDodged?: boolean;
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

export function computeSkyClue(current: SkyPhase, next: SkyPhase): SkyClue {
  if (next === current) {
    return 'anomalous';
  }
  if ((current === 'night' && next === 'peak') || (current === 'peak' && next === 'night')) {
    return 'anomalous';
  }
  if (
    next === 'peak' ||
    (current === 'night' && next === 'dawn') ||
    (current === 'dusk' && next === 'dawn')
  ) {
    return 'brightening';
  }
  return 'dimming';
}

export function getSkyClueText(clue: SkyClue): string {
  switch (clue) {
    case 'brightening':
      return "It's shining brighter...";
    case 'dimming':
      return "It's dimming...";
    case 'anomalous':
      return 'The sky shudders anomalously...';
  }
}

export function createSkyCycleState(
  dungeonId = 'dungeon.quarry_rig',
  track: SkyPhase[] = QUARRY_RIG_SKY_TRACK
): SkyCycleState {
  const safeTrack: SkyPhase[] = track.length > 0 ? [...track] : [...QUARRY_RIG_SKY_TRACK];
  const currentPhase = safeTrack[0];
  const nextPhase = safeTrack[1 % safeTrack.length];
  const nextClue = computeSkyClue(currentPhase, nextPhase);
  return {
    dungeonId,
    track: safeTrack,
    currentPhase,
    nextClue,
    nextClueText: getSkyClueText(nextClue),
    history: [{ turn: 1, phase: currentPhase }],
  };
}

export function advanceSkyCycle(skyCycle: SkyCycleState, turn: number): void {
  const len = skyCycle.track.length;
  if (len === 0) return;
  const idx = (turn - 1) % len;
  const nextIdx = turn % len;
  const currentPhase = skyCycle.track[idx];
  const nextPhase = skyCycle.track[nextIdx];
  const nextClue = computeSkyClue(currentPhase, nextPhase);
  skyCycle.currentPhase = currentPhase;
  skyCycle.nextClue = nextClue;
  skyCycle.nextClueText = getSkyClueText(nextClue);
  skyCycle.history.push({ turn, phase: currentPhase });
}

export function getUnitRow(unit: UnitState): RowPosition {
  return unit.row ?? 'vanguard';
}

export function isVanguardEmpty(state: GameState): boolean {
  return !state.units.some(
    (u) => u.faction === 'party' && u.hp > 0 && getUnitRow(u) === 'vanguard'
  );
}

export function getEffectiveFrontUnits(state: GameState): UnitState[] {
  const vanguard = state.units.filter(
    (u) => u.faction === 'party' && u.hp > 0 && getUnitRow(u) === 'vanguard'
  );
  if (vanguard.length > 0) return vanguard;
  return state.units.filter(
    (u) => u.faction === 'party' && u.hp > 0 && getUnitRow(u) === 'rearguard'
  );
}

export function getRearguardUnits(state: GameState): UnitState[] {
  return state.units.filter(
    (u) => u.faction === 'party' && u.hp > 0 && getUnitRow(u) === 'rearguard'
  );
}

export function isUnitWideOpen(state: GameState, unit: UnitState): boolean {
  if (!unit.wideOpenWhenUnshieldedInFront || unit.hp <= 0) {
    return false;
  }
  if (getUnitRow(unit) === 'vanguard') {
    return true;
  }
  return !state.units.some(
    (u) =>
      u.faction === unit.faction &&
      u.hp > 0 &&
      u.id !== unit.id &&
      getUnitRow(u) === 'vanguard'
  );
}

export function getActiveActionIntent(enemy: UnitState): EnemyIntentDef | undefined {
  const intents = enemy.intents ?? [];
  if (intents.length === 0) return undefined;
  if (enemy.actionIntentId) {
    const found = intents.find((i) => i.id === enemy.actionIntentId);
    if (found) return found;
  }
  const idx = (enemy.intentIndex ?? 0) % intents.length;
  return intents[idx];
}

export function getActiveBonusIntent(enemy: UnitState): EnemyIntentDef | undefined {
  const bonusIntents = enemy.bonusIntents ?? [];
  if (bonusIntents.length === 0) return undefined;
  if (enemy.bonusIntentId) {
    const found = bonusIntents.find((i) => i.id === enemy.bonusIntentId);
    if (found) return found;
  }
  return bonusIntents[0];
}

export function selectEnemyIntentsForTurn(state: GameState, enemy: UnitState): void {
  const intents = enemy.intents ?? [];
  if (intents.length > 0) {
    const findIntent = (id: string) => intents.find((i) => i.id === id);
    const livingParty = state.units.filter((u) => u.faction === 'party' && u.hp > 0);
    const vanguardUnits = livingParty.filter((u) => getUnitRow(u) === 'vanguard');
    const rearguardUnits = livingParty.filter((u) => getUnitRow(u) === 'rearguard');
    const vanguardEmpty = vanguardUnits.length === 0;
    const anyWideOpen = livingParty.some((u) => isUnitWideOpen(state, u));
    const rivetDamage = computeHostileIntentDamage(enemy, 14);
    const anyLowUnblockedOrLethal = vanguardUnits.some(
      (u) => (u.block === 0 && u.hp < u.maxHp * 0.5) || u.hp + u.block <= rivetDamage
    );
    const hookDamage = computeHostileIntentDamage(enemy, 8);
    const rearHasKillable = rearguardUnits.some((u) => u.hp + u.block <= hookDamage);
    const rearHasWideOpenTrap = rearguardUnits.some(
      (u) => u.wideOpenWhenUnshieldedInFront && u.block === 0
    );
    const rearHasUnprotected = rearguardUnits.some((u) => u.block === 0);
    // Ruthless Hook Pull:
    // - Killable Rearguard target (immediate lethal)
    // - Self-preservation when <75% HP or took >=20 DMG (avoid risking interruptible Haymaker)
    // - Disrupt lone Vanguard tank by yanking unprotected Rearguard (especially Wide Open target) into Front
    // - Never waste Hook Pull if 2+ heroes are already stacked in Vanguard for a massive Haymaker AoE (unless Rearguard is killable)
    const shouldHookPull =
      !vanguardEmpty &&
      rearguardUnits.length > 0 &&
      enemy.lastActionIntentId !== 'intent.hook_pull' &&
      (rearHasKillable ||
        (vanguardUnits.length === 1 &&
          enemy.lastActionIntentId === 'intent.haymaker' &&
          !enemy.lastActionInterrupted &&
          (rearHasWideOpenTrap || rearHasUnprotected)) ||
        (vanguardUnits.length === 1 &&
          (enemy.hp < enemy.maxHp * 0.75 || (enemy.damageTakenLastPlayerPhase ?? 0) >= 20) &&
          rearHasUnprotected));

    let chosen: EnemyIntentDef | undefined;
    // Priority 1: Exposed / Wide Open / (0 BLK & <50% HP) / Lethal -> Rivet Slam
    if ((vanguardEmpty || anyWideOpen || anyLowUnblockedOrLethal) && findIntent('intent.rivet_slam')) {
      chosen = findIntent('intent.rivet_slam');
    } else if (shouldHookPull && findIntent('intent.hook_pull')) {
      // Priority 2: Ruthless Hook Pull (lethal rear / self-preservation / yank Wide Open or unprotected rear into Front)
      chosen = findIntent('intent.hook_pull');
    } else if (
      // Priority 3: If Haymaker interrupted last turn -> Rivet Slam
      enemy.lastActionInterrupted &&
      enemy.lastActionIntentId === 'intent.haymaker' &&
      findIntent('intent.rivet_slam')
    ) {
      chosen = findIntent('intent.rivet_slam');
    } else {
      // Priority 4: Else Haymaker (12 Front AoE — ruthless cleave when 2+ heroes are in Vanguard)
      chosen = findIntent('intent.haymaker') ?? intents[0];
    }

    if (chosen) {
      enemy.actionIntentId = chosen.id;
      const idx = intents.findIndex((i) => i.id === chosen!.id);
      if (idx >= 0) {
        enemy.intentIndex = idx;
      }
    }
  }

  const bonusIntents = enemy.bonusIntents ?? [];
  if (bonusIntents.length > 0) {
    const findBonus = (id: string) => bonusIntents.find((i) => i.id === id);
    const lowHp = enemy.hp < enemy.maxHp * 0.75;
    const heavyBurstLastTurn = (enemy.damageTakenLastPlayerPhase ?? 0) >= 20;
    const canBrace = enemy.lastBonusIntentId !== 'intent.brace_rig';

    let chosenBonus: EnemyIntentDef | undefined;
    if ((lowHp || heavyBurstLastTurn) && canBrace && findBonus('intent.brace_rig')) {
      chosenBonus = findBonus('intent.brace_rig');
    } else {
      chosenBonus = findBonus('intent.stoke_furnace') ?? bonusIntents[0];
    }

    if (chosenBonus) {
      enemy.bonusIntentId = chosenBonus.id;
    }
  }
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
  rng?: RngFn;
}

function returnSummonCardToOwner(state: GameState, summon: UnitState): void {
  if (!summon.sourceCardId || !summon.ownerId) return;
  const cardId = summon.sourceCardId;
  summon.sourceCardId = undefined;
  const owner = getUnit(state, summon.ownerId);
  if (
    owner &&
    owner.hp > 0 &&
    owner.hand.length < MAX_HAND_SIZE &&
    !owner.hand.some((c) => c.defId === cardId)
  ) {
    owner.hand.push({
      uid: `ret::${owner.id}::${cardId}::${state.nextCardSeq++}`,
      defId: cardId,
    });
  }
}

function applyDamage(opts: ApplyDamageOptions): {
  actualVictim: UnitState;
  totalDamage: number;
  hpLoss: number;
  dodged?: boolean;
} {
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

  // Step 1b: Data-driven Evasion dodge against hostile hits (dodgesHostileHit: true)
  if (actor.faction === 'hostile' && baseAmount > 0) {
    const dodgeEntry = Object.entries(actualVictim.statuses).find(
      ([sid, stacks]) => stacks > 0 && STATUS_META[sid]?.dodgesHostileHit === true
    );
    if (dodgeEntry) {
      const [dodgeStatusId, stacks] = dodgeEntry;
      const remainingEvasion = stacks - 1;
      if (remainingEvasion <= 0) {
        delete actualVictim.statuses[dodgeStatusId];
      } else {
        actualVictim.statuses[dodgeStatusId] = remainingEvasion;
      }
      state.recentEvents.push({
        type: 'UNIT_DODGED',
        unitId: actualVictim.id,
        attackerId: actor.id,
        remainingEvasion,
      });

      const dodgeCounters: UnitState[] = [];
      const seenIds = new Set<UnitId>();
      if (
        actualVictim.isSummon &&
        actualVictim.hp > 0 &&
        (actualVictim.dodgeCounterDamage ?? 0) > 0
      ) {
        dodgeCounters.push(actualVictim);
        seenIds.add(actualVictim.id);
      }
      for (const u of state.units) {
        if (
          !seenIds.has(u.id) &&
          u.faction === actualVictim.faction &&
          u.isSummon &&
          u.ownerId === actualVictim.id &&
          u.hp > 0 &&
          (u.dodgeCounterDamage ?? 0) > 0
        ) {
          dodgeCounters.push(u);
          seenIds.add(u.id);
        }
      }
      for (const summon of dodgeCounters) {
        if (actor.hp <= 0) break;
        const counterRes = applyDamage({
          state,
          actor: summon,
          victim: actor,
          baseAmount: summon.dodgeCounterDamage!,
          isAttack: false,
          allowIntercept: false,
          applyMarkedBonus: false,
          reactiveTracker,
          rng: opts.rng,
        });
        state.recentEvents.push({
          type: 'SUMMON_COUNTER',
          summonUnitId: summon.id,
          attackerId: actor.id,
          damage: counterRes.totalDamage,
          trigger: 'on_owner_dodge',
        });
      }

      return { actualVictim, totalDamage: 0, hpLoss: 0, dodged: true };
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

  // GM Wide Open (+50% DMG taken when no living ally/summon is in Vanguard in front of him)
  if (actor.faction === 'hostile' && isUnitWideOpen(state, actualVictim)) {
    dmg = Math.floor(dmg * 1.5);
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

  // Step 3b: Summon on-hit counter against hostile attackers (fires on blocked hits and lethal blows if counterOnLethal)
  if (
    actor.faction === 'hostile' &&
    actor.hp > 0 &&
    actualVictim.isSummon &&
    (actualVictim.hp > 0 || actualVictim.counterOnLethal === true) &&
    (actualVictim.counterDamageOnHit ?? 0) > 0 &&
    dmg > 0
  ) {
    const counterRes = applyDamage({
      state,
      actor: actualVictim,
      victim: actor,
      baseAmount: actualVictim.counterDamageOnHit!,
      isAttack: false,
      allowIntercept: false,
      applyMarkedBonus: false,
      reactiveTracker,
      rng: opts.rng,
    });
    state.recentEvents.push({
      type: 'SUMMON_COUNTER',
      summonUnitId: actualVictim.id,
      attackerId: actor.id,
      damage: counterRes.totalDamage,
      trigger: 'on_hit',
    });
  }

  // Step 3c: Return summon card to owner's hand immediately on KO
  if (actualVictim.isSummon && actualVictim.hp <= 0) {
    returnSummonCardToOwner(state, actualVictim);
  }

  // Track Player Phase damage & direct attack hits on hostile units (for Bonus Action & Reaction)
  if (actor.faction === 'party' && actualVictim.faction === 'hostile') {
    if (dmg > 0) {
      actualVictim.damageTakenLastPlayerPhase =
        (actualVictim.damageTakenLastPlayerPhase ?? 0) + dmg;
    }
    if (isAttack) {
      actualVictim.directHitsTakenThisPlayerPhase =
        (actualVictim.directHitsTakenThisPlayerPhase ?? 0) + 1;
      if (
        actualVictim.hp > 0 &&
        actualVictim.reactionArmed &&
        actualVictim.reactionDef &&
        actualVictim.reactionDef.trigger === 'direct_attack_hits' &&
        actualVictim.directHitsTakenThisPlayerPhase >= actualVictim.reactionDef.hitThreshold
      ) {
        const reaction = actualVictim.reactionDef;
        actualVictim.reactionArmed = false;
        const attackerPoolBefore = actor.hp + actor.block;
        const enemyBlockBefore = actualVictim.block;
        executeOps(reaction.ops, {
          state,
          actor: actualVictim,
          target: actor,
          rng: opts.rng ?? (() => 0.5),
          reactiveTracker: reactiveTracker ?? { allyHit40: false, selfHit40: false },
        });
        const reactionDamage = Math.max(0, attackerPoolBefore - (actor.hp + actor.block));
        const reactionBlockGained = Math.max(0, actualVictim.block - enemyBlockBefore);
        state.recentEvents.push({
          type: 'ENEMY_REACTION_TRIGGERED',
          enemyId: actualVictim.id,
          reactionId: reaction.id,
          reactionName: reaction.name,
          targetId: actor.id,
          damage: reactionDamage,
          blockGained: reactionBlockGained,
        });
      }
    }
  }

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

  // Step 5: Reactive <= 40% HP tracker for alternating multi-mode signature (heroes only)
  if (reactiveTracker && actualVictim.faction === 'party' && !actualVictim.isSummon && dmg > 0) {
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
  let dmg = baseDamage + (enemy.nextAttackDamageBonus ?? 0);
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
    const result = applyDamage({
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
      rng: ctx.rng,
    });
    ctx.lastActualVictim = result.actualVictim;
    ctx.lastHitDodged = Boolean(result.dodged);
  },

  damage_all: (op, ctx) => {
    const enemyFaction = ctx.actor.faction === 'party' ? 'hostile' : 'party';
    const victims = ctx.targetUnitsOverride
      ? ctx.targetUnitsOverride.filter((u) => u.hp > 0)
      : ctx.state.units.filter((u) => u.faction === enemyFaction && u.hp > 0);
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
        rng: ctx.rng,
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
      rng: ctx.rng,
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
          rng: ctx.rng,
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
        rng: ctx.rng,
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

  buff_next_attack: (op, ctx) => {
    ctx.actor.nextAttackDamageBonus = (ctx.actor.nextAttackDamageBonus ?? 0) + op.amount;
  },

  pull_to_row: (op, ctx) => {
    if (ctx.lastHitDodged) return;
    const victim = ctx.lastActualVictim ?? ctx.target;
    if (!victim || victim.hp <= 0) return;
    const fromRow = getUnitRow(victim);
    if (fromRow === op.row) return;
    victim.row = op.row;
    ctx.state.recentEvents.push({
      type: 'UNIT_PULLED_TO_ROW',
      enemyId: ctx.actor.id,
      targetId: victim.id,
      fromRow,
      toRow: op.row,
    });
  },

  summon: (op, ctx) => {
    const def = SUMMON_DEFS[op.summonId];
    if (!def) return;

    // Replace any existing summon of the same definition owned by this actor (same card is already being cast)
    ctx.state.units = ctx.state.units.filter(
      (u) => !(u.isSummon && u.ownerId === ctx.actor.id && u.summonDefId === def.id)
    );

    // Enforce maxActiveSummons cap (dismiss oldest active summon & return its card for stance-swapping)
    const maxActive = ctx.actor.maxActiveSummons ?? 1;
    while (maxActive > 0) {
      const activeOwned = ctx.state.units.filter(
        (u) => u.isSummon && u.ownerId === ctx.actor.id && u.hp > 0
      );
      if (activeOwned.length < maxActive) break;
      const oldest = activeOwned[0];
      ctx.state.units = ctx.state.units.filter((u) => u.id !== oldest.id);
      ctx.state.recentEvents.push({
        type: 'SUMMON_EXPIRED',
        summonUnitId: oldest.id,
        summonName: oldest.name,
        ownerId: oldest.ownerId,
      });
      returnSummonCardToOwner(ctx.state, oldest);
    }

    const row: RowPosition = def.placement === 'front' ? 'vanguard' : getUnitRow(ctx.actor);
    const summonUnit: UnitState = {
      id: `summon::${def.id}::${ctx.state.nextCardSeq++}`,
      name: def.name,
      subtitle: def.subtitle,
      faction: ctx.actor.faction,
      isSummon: true,
      summonDefId: def.id,
      ownerId: ctx.actor.id,
      summonRemainingTurns: def.durationTurns,
      tauntFront: def.tauntFront,
      counterDamageOnHit: def.counterDamageOnHit,
      counterOnLethal: def.counterOnLethal,
      dodgeCounterDamage: def.dodgeCounterDamage,
      sourceCardId: def.sourceCardId,
      row,
      hp: def.maxHp,
      maxHp: def.maxHp,
      block: 0,
      energy: 0,
      maxEnergy: 0,
      handSize: 0,
      hand: [],
      drawPile: [],
      discardPile: [],
      exhaustPile: [],
      statuses: def.initialStatuses ? { ...def.initialStatuses } : {},
      ready: false,
      armedReactions: [],
    };
    ctx.state.units.push(summonUnit);

    if (def.onSummonOwnerStatus) {
      applyStatusToUnit(ctx.actor, def.onSummonOwnerStatus.status, def.onSummonOwnerStatus.stacks);
    }

    ctx.state.recentEvents.push({
      type: 'UNIT_SUMMONED',
      ownerId: ctx.actor.id,
      summonUnitId: summonUnit.id,
      summonName: def.name,
      row,
      maxHp: def.maxHp,
      durationTurns: def.durationTurns,
    });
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
  const anyPartyAlive = state.units.some((u) => u.faction === 'party' && !u.isSummon && u.hp > 0);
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
  if (!actor || actor.faction !== 'party' || actor.isSummon || actor.hp <= 0) {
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
  if (def.skyPhaseOnly && state.skyCycle.currentPhase !== def.skyPhaseOnly) {
    return { ok: false, reason: `Requires ${def.skyPhaseOnly.toUpperCase()} sky phase` };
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

export function canUseSnore(
  state: GameState,
  actorId: UnitId
): { ok: boolean; reason?: string } {
  if (state.outcome !== 'ongoing') return { ok: false, reason: 'Combat ended' };
  const actor = getUnit(state, actorId);
  if (!actor || actor.faction !== 'party' || actor.isSummon || actor.hp <= 0) {
    return { ok: false, reason: 'Invalid actor' };
  }
  if (actor.ready) return { ok: false, reason: 'Hero is marked READY' };
  if ((actor.statuses['status.comatose'] ?? 0) <= 0) {
    return { ok: false, reason: 'Requires Comatose' };
  }
  if (actor.snoreUsedThisTurn) {
    return { ok: false, reason: 'Already used SNORE this turn' };
  }
  return { ok: true };
}

export function canMoveRow(
  state: GameState,
  unitId: UnitId
): { ok: boolean; reason?: string } {
  if (state.outcome !== 'ongoing') return { ok: false, reason: 'Combat ended' };
  const unit = getUnit(state, unitId);
  if (!unit || unit.faction !== 'party' || unit.isSummon || unit.hp <= 0) {
    return { ok: false, reason: 'Invalid unit' };
  }
  if (unit.ready) return { ok: false, reason: 'Hero is marked READY' };
  if (hasBlocksActionsAndCleanses(unit)) {
    return { ok: false, reason: 'Comatose hero cannot self-move' };
  }
  if (unit.rowActionUsedThisTurn) {
    return { ok: false, reason: 'Row action already used this turn' };
  }
  return { ok: true };
}

export function canSwapRow(
  state: GameState,
  unitId: UnitId,
  allyId: UnitId
): { ok: boolean; reason?: string } {
  const base = canMoveRow(state, unitId);
  if (!base.ok) return base;
  const unit = getUnit(state, unitId)!;
  const ally = getUnit(state, allyId);
  if (!ally || ally.faction !== 'party' || ally.isSummon || ally.hp <= 0 || ally.id === unit.id) {
    return { ok: false, reason: 'Invalid ally' };
  }
  if (getUnitRow(ally) === getUnitRow(unit)) {
    return { ok: false, reason: 'Ally must be in the opposite row' };
  }
  return { ok: true };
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
  if (!actor || actor.faction !== 'party' || actor.isSummon || actor.hp <= 0) {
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
): { primaryTarget?: UnitState; targetUnits?: UnitState[]; targetIds: UnitId[] } {
  const livingParty = state.units.filter((u) => u.faction === 'party' && u.hp > 0);
  if (intent.telegraph.target === 'self') {
    return { primaryTarget: enemy, targetUnits: [enemy], targetIds: [enemy.id] };
  }
  if (livingParty.length === 0) {
    return { targetUnits: [], targetIds: [] };
  }

  if (intent.rowTarget) {
    switch (intent.rowTarget) {
      case 'vanguard_only': {
        const front = getEffectiveFrontUnits(state);
        if (intent.kind === 'aoe') {
          return { targetUnits: front, targetIds: front.map((u) => u.id) };
        }
        const taunters = front.filter((u) => u.tauntFront && u.hp > 0);
        const pool = taunters.length > 0 ? taunters : front;
        const sorted = [...pool].sort((a, b) => a.hp - b.hp);
        return { primaryTarget: sorted[0], targetUnits: [sorted[0]], targetIds: [sorted[0].id] };
      }
      case 'rearguard_priority': {
        const rear = getRearguardUnits(state);
        const pool = rear.length > 0 ? rear : getEffectiveFrontUnits(state);
        if (intent.kind === 'aoe') {
          return { targetUnits: pool, targetIds: pool.map((u) => u.id) };
        }
        // Ruthless priority: 1) Killable target, 2) Wide-Open-vulnerable Rearguard (yanks GM into Vanguard!), 3) Unprotected lowest-HP
        const hookDmg =
          intent.telegraph.baseAmount !== undefined
            ? computeHostileIntentDamage(enemy, intent.telegraph.baseAmount)
            : 0;
        const killable = pool.filter((u) => u.hp + u.block <= hookDmg);
        const wideOpenTraps = pool.filter((u) => u.wideOpenWhenUnshieldedInFront);
        const unprotected = pool.filter((u) => u.block === 0);
        const candidates =
          killable.length > 0
            ? killable
            : wideOpenTraps.length > 0
              ? wideOpenTraps
              : unprotected.length > 0
                ? unprotected
                : pool;
        const sorted = [...candidates].sort((a, b) => a.hp - b.hp);
        return { primaryTarget: sorted[0], targetUnits: [sorted[0]], targetIds: [sorted[0].id] };
      }
      case 'lowest_hp': {
        // Rivet Slam priority: Front Taunt -> Wide Open -> exposed / (0 BLK & <50% HP) -> lowest-HP Front
        const front = getEffectiveFrontUnits(state);
        const taunters = front.filter((u) => u.tauntFront && u.hp > 0);
        if (taunters.length > 0) {
          const sorted = [...taunters].sort((a, b) => a.hp - b.hp);
          return { primaryTarget: sorted[0], targetUnits: [sorted[0]], targetIds: [sorted[0].id] };
        }
        const wideOpenUnits = livingParty.filter((u) => isUnitWideOpen(state, u));
        if (wideOpenUnits.length > 0) {
          const sorted = [...wideOpenUnits].sort((a, b) => a.hp - b.hp);
          return { primaryTarget: sorted[0], targetUnits: [sorted[0]], targetIds: [sorted[0].id] };
        }
        const lowUnblockedFront = front.filter((u) => u.block === 0 && u.hp < u.maxHp * 0.5);
        const pool = lowUnblockedFront.length > 0 ? lowUnblockedFront : front;
        const sorted = [...pool].sort((a, b) => a.hp - b.hp);
        return { primaryTarget: sorted[0], targetUnits: [sorted[0]], targetIds: [sorted[0].id] };
      }
      case 'all_rows': {
        return { targetUnits: livingParty, targetIds: livingParty.map((u) => u.id) };
      }
    }
  }

  switch (intent.telegraph.target) {
    case 'all_party':
      return { targetUnits: livingParty, targetIds: livingParty.map((u) => u.id) };
    case 'lowest_hp_party': {
      const sorted = [...livingParty].sort((a, b) => a.hp - b.hp);
      return { primaryTarget: sorted[0], targetUnits: [sorted[0]], targetIds: [sorted[0].id] };
    }
    case 'random_party': {
      const idx = Math.floor(rng() * livingParty.length);
      const chosen = livingParty[Math.max(0, Math.min(livingParty.length - 1, idx))];
      return { primaryTarget: chosen, targetUnits: [chosen], targetIds: [chosen.id] };
    }
  }
}

function executeEnemyIntent(
  state: GameState,
  enemy: UnitState,
  intent: EnemyIntentDef,
  slot: 'action' | 'bonus',
  rng: RngFn
): void {
  const { primaryTarget, targetUnits, targetIds } = resolveEnemyTarget(state, enemy, intent, rng);
  const tracker: ReactiveLowHpTracker = { allyHit40: false, selfHit40: false };

  let effectiveDamage: number | undefined;
  if (intent.telegraph.baseAmount !== undefined) {
    effectiveDamage = computeHostileIntentDamage(enemy, intent.telegraph.baseAmount);
    // Consume Stoke Furnace (+nextAttackDamageBonus) on executing an attacking intent
    if ((enemy.nextAttackDamageBonus ?? 0) > 0) {
      enemy.nextAttackDamageBonus = 0;
    }
  }

  const blockBefore = enemy.block;
  executeOps(intent.ops, {
    state,
    actor: enemy,
    target: primaryTarget,
    rng,
    reactiveTracker: tracker,
    enemyDamageOverride: effectiveDamage,
    targetUnitsOverride: targetUnits,
  });
  finalizeReactiveLowHpUnlock(state, tracker);

  const blockGained = enemy.block > blockBefore ? enemy.block - blockBefore : undefined;
  state.recentEvents.push({
    type: 'ENEMY_ACTION',
    enemyId: enemy.id,
    intentId: intent.id,
    intentName: intent.name,
    slot,
    targetIds,
    effectiveDamage,
    blockGained,
  });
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

  // 2. Enemy Turn (Action + Bonus Action; Reaction resets at Enemy Turn start)
  for (const enemy of state.units) {
    if (enemy.faction !== 'hostile' || enemy.hp <= 0) continue;
    // Reset enemy block = 0 and re-arm Reaction at start of Enemy Turn
    enemy.block = 0;
    enemy.reactionArmed = Boolean(enemy.reactionDef);
    enemy.directHitsTakenThisPlayerPhase = 0;

    const actionIntent = getActiveActionIntent(enemy);
    const isAsleepMob = !enemy.isBoss && (enemy.statuses['status.asleep'] ?? 0) > 0;

    if (actionIntent) {
      const isInterrupted =
        actionIntent.interruptIf !== undefined &&
        actionIntent.interruptIf.length > 0 &&
        actionIntent.interruptIf.every((s) => (enemy.statuses[s] ?? 0) > 0);

      enemy.lastActionIntentId = actionIntent.id;
      enemy.lastActionInterrupted = isInterrupted;

      if (isInterrupted) {
        state.recentEvents.push({
          type: 'ENEMY_STAGGERED',
          enemyId: enemy.id,
          intentId: actionIntent.id,
          intentName: actionIntent.name,
          reason: actionIntent.interruptIf!.map((s) => STATUS_META[s]?.shortCode ?? s).join(' + '),
        });
      } else if (isAsleepMob) {
        state.recentEvents.push({
          type: 'ENEMY_STAGGERED',
          enemyId: enemy.id,
          intentId: actionIntent.id,
          intentName: actionIntent.name,
          reason: 'SLP',
        });
      } else {
        executeEnemyIntent(state, enemy, actionIntent, 'action', rng);
      }

      updateCombatOutcome(state);
      if (state.outcome !== 'ongoing') return;
    }

    // Bonus Action (fires unless mob is asleep)
    if (!isAsleepMob) {
      const bonusIntent = getActiveBonusIntent(enemy);
      if (bonusIntent) {
        enemy.lastBonusIntentId = bonusIntent.id;
        executeEnemyIntent(state, enemy, bonusIntent, 'bonus', rng);
        updateCombatOutcome(state);
        if (state.outcome !== 'ongoing') return;
      }
    }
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
        rng,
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

  // 3b. Summon Duration Tick & Cleanup
  const survivingUnits: UnitState[] = [];
  for (const unit of state.units) {
    if (!unit.isSummon) {
      survivingUnits.push(unit);
      continue;
    }
    if (unit.hp <= 0) {
      returnSummonCardToOwner(state, unit);
      continue;
    }
    if (unit.summonRemainingTurns !== undefined) {
      unit.summonRemainingTurns -= 1;
      if (unit.summonRemainingTurns <= 0) {
        state.recentEvents.push({
          type: 'SUMMON_EXPIRED',
          summonUnitId: unit.id,
          summonName: unit.name,
          ownerId: unit.ownerId,
        });
        returnSummonCardToOwner(state, unit);
        continue;
      }
    }
    survivingUnits.push(unit);
  }
  state.units = survivingUnits;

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

  // 4b. Bounded Comatose EoR Wake Check (Pokémon-fair: Turn 1 EoR 11+ wakes clean, Turn 2 EoR guaranteed auto-wake)
  for (const unit of state.units) {
    if (unit.faction !== 'party' || unit.hp <= 0) continue;
    if ((unit.statuses['status.comatose'] ?? 0) <= 0) continue;

    if (unit.comatoseStage === 'turn_1') {
      const { roll, tier } = rollD20(rng);
      if (roll >= 11) {
        delete unit.statuses['status.comatose'];
        unit.comatoseStage = undefined;
        state.recentEvents.push({
          type: 'COMATOSE_WAKE_CHECK',
          unitId: unit.id,
          roll,
          tier,
          wokeCleanly: true,
          autoWoke: false,
        });
      } else {
        unit.comatoseStage = 'turn_2';
        state.recentEvents.push({
          type: 'COMATOSE_WAKE_CHECK',
          unitId: unit.id,
          roll,
          tier,
          wokeCleanly: false,
          autoWoke: false,
        });
      }
    } else if (unit.comatoseStage === 'turn_2') {
      delete unit.statuses['status.comatose'];
      unit.comatoseStage = undefined;
      state.recentEvents.push({
        type: 'COMATOSE_WAKE_CHECK',
        unitId: unit.id,
        roll: 20,
        tier: 'nat20',
        wokeCleanly: true,
        autoWoke: true,
      });
    }
  }

  // 5. Next Turn Start (turn += 1)
  state.turn += 1;
  advanceSkyCycle(state.skyCycle, state.turn);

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

    if (unit.isSummon) {
      unit.block = 0;
      unit.armedReactions = [];
      continue;
    }

    // Reset block = 0
    unit.block = 0;

    // Post-reset Adrenaline Block
    if ((unit.pendingAdrenalineBlock ?? 0) > 0) {
      unit.block += unit.pendingAdrenalineBlock!;
      unit.pendingAdrenalineBlock = 0;
    }

    // Check status.comatose turn start (+10 BLK, 0E)
    if ((unit.statuses['status.comatose'] ?? 0) > 0) {
      if (unit.comatoseStage === 'skip_turn') {
        unit.block += 10;
        unit.nextTurnZeroEnergy = true;
        unit.comatoseStage = 'turn_1';
      } else if (unit.comatoseStage === 'turn_2') {
        unit.block += 10;
        unit.nextTurnZeroEnergy = true;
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
        (u) => u.faction === 'party' && !u.isSummon && u.hp > 0 && u.id !== unit.id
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
    unit.rowActionUsedThisTurn = false;
    unit.snoreUsedThisTurn = false;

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

  // Select telegraphed Action & Bonus Action for the upcoming Player Phase
  for (const hostile of state.units) {
    if (hostile.faction !== 'hostile' || hostile.hp <= 0) continue;
    selectEnemyIntentsForTurn(state, hostile);
    hostile.damageTakenLastPlayerPhase = 0;
  }

  state.recentEvents.push({
    type: 'TURN_STARTED',
    turn: state.turn,
    skyPhase: state.skyCycle.currentPhase,
    skyClue: state.skyCycle.nextClue,
  });
}

export interface CreateGameOptions {
  persistedUltimateCastCount?: number;
  persistedNextAlternatingMode?: SelectableLiliMode;
  skipInitialShuffle?: boolean;
  skyTrack?: SkyPhase[];
  dungeonId?: string;
}

export function createInitialGameState(
  rng: RngFn = Math.random,
  options?: CreateGameOptions
): GameState {
  const units = createCoreTrioAndForeman();
  let nextCardSeq = 1;

  for (const unit of units) {
    if (unit.faction === 'party') {
      if (!options?.skipInitialShuffle) {
        shuffleInPlace(unit.drawPile, rng);
      }
      drawCards(unit, unit.handSize, rng);
      if (unit.openingHandCardIds?.length) {
        for (const cardId of unit.openingHandCardIds) {
          if (unit.hand.length >= MAX_HAND_SIZE || !CARD_DEFS[cardId]) continue;
          unit.hand.push({
            uid: `start::${unit.id}::${cardId}::${nextCardSeq++}`,
            defId: cardId,
          });
        }
      }
      if (
        unit.pinnedSignature?.kind === 'lili_alternating' &&
        options?.persistedNextAlternatingMode
      ) {
        unit.pinnedSignature.nextAlternatingMode = options.persistedNextAlternatingMode;
      }
    }
  }

  const skyCycle = createSkyCycleState(
    options?.dungeonId ?? 'dungeon.quarry_rig',
    options?.skyTrack ?? QUARRY_RIG_SKY_TRACK
  );

  const state: GameState = {
    turn: 1,
    outcome: 'ongoing',
    units,
    skyCycle,
    nextCardSeq,
    ultimateCastCount: options?.persistedUltimateCastCount ?? 0,
    pendingSignatureChoice: undefined,
    recentEvents: [
      {
        type: 'TURN_STARTED',
        turn: 1,
        skyPhase: skyCycle.currentPhase,
        skyClue: skyCycle.nextClue,
      },
    ],
  };

  for (const hostile of state.units) {
    if (hostile.faction === 'hostile' && hostile.hp > 0) {
      selectEnemyIntentsForTurn(state, hostile);
    }
  }

  return state;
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
      // (returnOnSummonEnd cards stay off-hand while active and return to hand on death/expiry/swap)
      if (check.cardDef.returnOnSummonEnd) {
        // intentionally held outside discard/exhaust until summon leaves field
      } else if (check.cardDef.exhaust) {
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
        actor.isSummon ||
        target.isSummon ||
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

    case 'SNORE': {
      const check = canUseSnore(prevState, intent.actorId);
      if (!check.ok) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const actor = getUnit(state, intent.actorId)!;
      actor.snoreUsedThisTurn = true;

      const tracker: ReactiveLowHpTracker = { allyHit40: false, selfHit40: false };
      const livingEnemies = state.units.filter((u) => u.faction === 'hostile' && u.hp > 0);
      for (const enemy of livingEnemies) {
        applyDamage({
          state,
          actor,
          victim: enemy,
          baseAmount: 4,
          isAttack: false,
          allowIntercept: false,
          applyMarkedBonus: false,
          reactiveTracker: tracker,
          rng,
        });
      }

      const livingTeammates = state.units.filter(
        (u) => u.faction === 'party' && u.hp > 0 && u.id !== actor.id
      );
      for (const ally of livingTeammates) {
        applyDamage({
          state,
          actor,
          victim: ally,
          baseAmount: 2,
          isAttack: false,
          allowIntercept: false,
          applyMarkedBonus: false,
          reactiveTracker: tracker,
          rng,
        });
      }

      finalizeReactiveLowHpUnlock(state, tracker);
      state.recentEvents.push({
        type: 'SNORE_CAST',
        actorId: actor.id,
        enemyDamage: 4,
        allyDamage: 2,
      });
      updateCombatOutcome(state);
      return state;
    }

    case 'MOVE_ROW': {
      const check = canMoveRow(prevState, intent.unitId);
      if (!check.ok) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const unit = getUnit(state, intent.unitId)!;
      const fromRow = getUnitRow(unit);
      const toRow: RowPosition = fromRow === 'vanguard' ? 'rearguard' : 'vanguard';
      unit.row = toRow;
      unit.rowActionUsedThisTurn = true;

      state.recentEvents.push({
        type: 'ROW_MOVED',
        unitId: unit.id,
        fromRow,
        toRow,
      });
      return state;
    }

    case 'SWAP_ROW': {
      const check = canSwapRow(prevState, intent.unitId, intent.allyId);
      if (!check.ok) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const unit = getUnit(state, intent.unitId)!;
      const ally = getUnit(state, intent.allyId)!;
      const unitPrevRow = getUnitRow(unit);
      const allyPrevRow = getUnitRow(ally);
      unit.row = allyPrevRow;
      ally.row = unitPrevRow;
      unit.rowActionUsedThisTurn = true;

      state.recentEvents.push({
        type: 'ROW_SWAPPED',
        actorId: unit.id,
        allyId: ally.id,
        actorNewRow: unit.row,
        allyNewRow: ally.row,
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
      if (!unit || unit.faction !== 'party' || unit.isSummon || unit.hp <= 0) {
        return prevState;
      }
      if (unit.ready === intent.ready) {
        return prevState;
      }

      const state = cloneGameState(prevState);
      state.recentEvents = [];
      const nextUnit = getUnit(state, intent.unitId)!;
      nextUnit.ready = intent.ready;

      const livingParty = state.units.filter((u) => u.faction === 'party' && !u.isSummon && u.hp > 0);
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
