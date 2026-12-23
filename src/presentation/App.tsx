import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CardDef,
  D20Tier,
  EnemyRowTarget,
  GameState,
  PlayerIntent,
  SelectableLiliMode,
  SimEvent,
  SkyClue,
  SkyPhase,
  UnitId,
  UnitState,
} from '../shared/contracts';
import { CARD_DEFS } from '../simulation/cards';
import {
  advanceSkyCycle,
  applyPlayerIntent,
  canMoveRow,
  canPlayCard,
  canPlaySignature,
  canSwapRow,
  canUseSnore,
  computeHostileIntentDamage,
  createInitialGameState,
  getActiveActionIntent,
  getActiveBonusIntent,
  getActiveSignatureCardDef,
  getEffectiveFrontUnits,
  getUnit,
  getUnitRow,
  hasBlocksActionsAndCleanses,
  isUnitWideOpen,
  isValidTargetForRule,
  isVanguardEmpty,
  selectEnemyIntentsForTurn,
  startNextFight,
} from '../simulation/combat';
import { RngFn } from '../simulation/rng';
import { COMBO_TAG_STATUS_IDS, STATUS_META } from '../simulation/statusMeta';
import { COMIC_ASSETS } from './assets';
import {
  ActionDiamondIconSvg,
  BonusActionIconSvg,
  CardArtMedallion,
  D20DieSvg,
  EnergyPipSvg,
  HalfCrescentSkyArc,
  PeakSealIconSvg,
  ReactionHexIconSvg,
  ShatteredShieldIconSvg,
  ShieldIconSvg,
  SummonIconSvg,
} from './ComicIcons';
import { sfx } from './sfx';

type SelectedPendingAction =
  | { kind: 'card'; actorId: UnitId; cardUid: string; def: CardDef }
  | { kind: 'signature'; actorId: UnitId; def: CardDef }
  | { kind: 'swap'; actorId: UnitId };

interface FloatingPopup {
  id: number;
  unitId: UnitId;
  text: string;
  tone: 'dmg' | 'block' | 'heal' | 'stagger' | 'pull' | 'rxn';
}

interface ImpactVfx {
  id: number;
  unitId: UnitId;
  kind: 'slash' | 'shield' | 'hook' | 'heal' | 'hexshield';
}

interface ChainStreakState {
  id: number;
  x0: number;
  y0: number;
  len: number;
  angleDeg: number;
}

interface CardDragState {
  actorId: UnitId;
  cardUid: string;
  def: CardDef;
  isTargeted: boolean;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  cardCenterX: number;
  cardCenterY: number;
  isDragging: boolean;
  hoveredUnitId: UnitId | null;
  overArena: boolean;
}

interface CutsceneState {
  tag: string;
  kicker: string;
  headline: string;
  portrait: string;
  accent: string;
  isFail?: boolean;
}

interface DiceDisplayState {
  roll: number;
  previewRoll: number;
  tier: D20Tier;
  label: string;
  phase: 'rolling' | 'landed';
  seq: number;
}

interface CastGhostState {
  id: number;
  name: string;
  cost: number;
  accent: string;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
}

interface TurnBannerState {
  text: string;
  sub?: string;
  tone: 'enemy' | 'player' | 'peak';
}

interface RoleTheme {
  className: string;
  primary: string;
  secondary: string;
}

const ROLE_THEMES: Record<string, RoleTheme> = {
  'unit.mumei': {
    className: 'role-mumei',
    primary: '#2ecc71',
    secondary: '#ffb703',
  },
  'unit.gm': {
    className: 'role-gm',
    primary: '#9b2358',
    secondary: '#e9c46a',
  },
  'unit.lili': {
    className: 'role-lili',
    primary: '#8e7cc3',
    secondary: '#56cfe1',
  },
  'enemy.foreman': {
    className: 'role-foreman',
    primary: '#f95738',
    secondary: '#ffb703',
  },
};

const TIER_BRACKET_LABEL: Record<D20Tier, string> = {
  nat1: '1 · NAT 1',
  oops: '2-6 · OOPS',
  solid: '7-14 · SOLID',
  big: '15-19 · BIG',
  nat20: '20 · NAT 20',
};

const SPRITE_BY_UNIT: Record<string, string> = {
  'unit.mumei': COMIC_ASSETS.mumei,
  'unit.gm': COMIC_ASSETS.gm,
  'unit.lili': COMIC_ASSETS.lili,
  'enemy.foreman': COMIC_ASSETS.foreman,
};

const FORCED_TIER_TO_ROLL: Record<D20Tier, number> = {
  nat1: 1,
  oops: 4,
  solid: 10,
  big: 17,
  nat20: 20,
};

const SKY_PHASE_LABEL: Record<SkyPhase, string> = {
  dawn: 'DAWN',
  peak: 'PEAK',
  dusk: 'DUSK',
  night: 'NIGHT',
};

const SKY_CLUE_LABEL: Record<SkyClue, string> = {
  brightening: 'Brightening',
  dimming: 'Dimming',
  anomalous: 'Anomalous',
};

function getRowTargetPill(rowTarget?: EnemyRowTarget): { label: string; tone: string } {
  switch (rowTarget) {
    case 'vanguard_only':
      return { label: 'FRONT AoE', tone: 'front' };
    case 'rearguard_priority':
      return { label: 'HOOK REAR → FRONT', tone: 'hook' };
    case 'lowest_hp':
      return { label: 'EXPOSED ST', tone: 'exposed' };
    case 'all_rows':
      return { label: 'ALL ROWS', tone: 'all' };
    default:
      return { label: 'STRIKE', tone: 'front' };
  }
}

function getBonusShortLabel(intentId: string, fallbackName: string): string {
  if (intentId === 'intent.brace_rig') return 'BRACE +6 BLK';
  if (intentId === 'intent.stoke_furnace') return 'STOKE +2 DMG';
  return fallbackName.toUpperCase();
}

function describeCutscene(tag: string): CutsceneState {
  switch (tag) {
    case 'cruel_sun_success':
      return {
        tag,
        kicker: 'MUMEI // PEAK ZENITH ULTIMATE',
        headline: 'CRUEL SUN — SOLAR ZENITH!',
        portrait: COMIC_ASSETS.mumei,
        accent: '#ffb703',
      };
    case 'cruel_sun_fail':
      return {
        tag,
        kicker: 'MUMEI // SOLAR BACKFIRE',
        headline: 'BLINDED BY THE RIND!',
        portrait: COMIC_ASSETS.mumei,
        accent: '#e63946',
        isFail: true,
      };
    case 'gm_jump':
      return {
        tag,
        kicker: 'GM // VELVET SYNDICATE AUDIT',
        headline: 'NIG YOU GON GET JUMP!',
        portrait: COMIC_ASSETS.gm,
        accent: '#e9c46a',
      };
    case 'lili_manic_panic':
      return {
        tag,
        kicker: "LILI // MODE A: DON'T LEAVE ME ALONE!",
        headline: 'MANIC PANIC HYSTERIA!',
        portrait: COMIC_ASSETS.lili,
        accent: '#56cfe1',
      };
    case 'lili_crash_out':
      return {
        tag,
        kicker: 'LILI // MODE B: BRO WHAT THE F—!!',
        headline: 'CRASH-OUT SONIC BLAST!',
        portrait: COMIC_ASSETS.lili,
        accent: '#8e7cc3',
      };
    case 'lili_overdrive':
    default:
      return {
        tag,
        kicker: 'LILI // CAST #3 MERGED LIMIT BREAK',
        headline: 'OVERDRIVE FINALE... ZZZ!',
        portrait: COMIC_ASSETS.lili,
        accent: '#56cfe1',
      };
  }
}

function formatSimEventLog(ev: SimEvent, state: GameState): string {
  const nameOf = (id?: string) => state.units.find((u) => u.id === id)?.name ?? id ?? '';
  switch (ev.type) {
    case 'CARD_RESOLVED': {
      const rollStr =
        ev.roll !== undefined && ev.tier
          ? ` [D20: ${ev.roll} ${ev.tier.toUpperCase()}]`
          : '';
      const tgt = ev.targetId ? ` -> ${nameOf(ev.targetId)}` : '';
      return `${nameOf(ev.actorId)} played ${ev.cardName}${tgt}${rollStr}`;
    }
    case 'REACTION_TRIGGERED':
      return `INTERCEPT! ${nameOf(ev.protectorId)} shielded ${nameOf(ev.protectedAllyId)} (${ev.amount} DMG)!`;
    case 'ENEMY_REACTION_TRIGGERED':
      return `COUNTER! ${nameOf(ev.enemyId)}'s ${ev.reactionName} struck ${nameOf(ev.targetId)} for ${ev.damage} DMG (+${ev.blockGained} BLK)!`;
    case 'FLAW_AUTO_FIRED':
      return `FLAW! ${nameOf(ev.unitId)}'s ${ev.cardName} auto-fired for ${ev.damage} DMG!`;
    case 'ENEMY_STAGGERED':
      return `STAGGERED! ${nameOf(ev.enemyId)}'s ${ev.intentName} interrupted (${ev.reason})!`;
    case 'ENEMY_ACTION': {
      const slotTag = ev.slot === 'bonus' ? '[BONUS] ' : '';
      if (ev.blockGained !== undefined) {
        return `${slotTag}${nameOf(ev.enemyId)} used ${ev.intentName} (+${ev.blockGained} BLK).`;
      }
      if (ev.effectiveDamage !== undefined) {
        return `${slotTag}${nameOf(ev.enemyId)} used ${ev.intentName} (${ev.effectiveDamage} DMG).`;
      }
      return `${slotTag}${nameOf(ev.enemyId)} used ${ev.intentName}.`;
    }
    case 'SHAKE_AWAKE':
      return `${nameOf(ev.actorId)} shook ${nameOf(ev.targetId)} awake (+${ev.energyRefunded}E)!`;
    case 'SNORE_CAST':
      return `${nameOf(ev.actorId)} cast 0E SNORE (${ev.enemyDamage} DMG enemies / ${ev.allyDamage} DMG teammates)!`;
    case 'ROW_MOVED':
      return `${nameOf(ev.unitId)} shifted ${ev.fromRow.toUpperCase()} -> ${ev.toRow.toUpperCase()} (0E).`;
    case 'ROW_SWAPPED':
      return `${nameOf(ev.actorId)} swapped rows with ${nameOf(ev.allyId)} (0E).`;
    case 'UNIT_PULLED_TO_ROW':
      return `HOOK PULL! ${nameOf(ev.enemyId)} yanked ${nameOf(ev.targetId)} into ${ev.toRow.toUpperCase()}!`;
    case 'SIGNATURE_UNLOCKED':
      return `${nameOf(ev.unitId)} unlocked ${ev.mode.replace(/_/g, ' ').toUpperCase()}!`;
    case 'SIGNATURE_CHOICE_REQUIRED':
      return `${nameOf(ev.unitId)} signature unlocked (${ev.reason}) — choose a mode!`;
    case 'COMATOSE_WAKE_CHECK':
      if (ev.autoWoke) {
        return `${nameOf(ev.unitId)} auto-woke cleanly from Comatose (Turn 2 cap)!`;
      }
      return `${nameOf(ev.unitId)} Comatose Wake Roll: ${ev.roll} (${ev.tier.toUpperCase()}) -> ${
        ev.wokeCleanly ? 'WOKE CLEANLY!' : 'STILL ASLEEP'
      }`;
    case 'TURN_STARTED': {
      const phaseTag = ev.skyPhase ? ` [${ev.skyPhase.toUpperCase()}]` : '';
      return `--- TURN ${ev.turn} START${phaseTag} ---`;
    }
    case 'UNIT_SUMMONED':
      return `${nameOf(ev.ownerId)} summoned ${ev.summonName} in ${ev.row.toUpperCase()} (${ev.maxHp} HP, ${ev.durationTurns}T)!`;
    case 'SUMMON_COUNTER':
      return ev.trigger === 'on_owner_dodge'
        ? `DODGE COUNTER! ${nameOf(ev.summonUnitId)} struck ${nameOf(ev.attackerId)} for ${ev.damage} DMG!`
        : `BOUNCER COUNTER! ${nameOf(ev.summonUnitId)} hit ${nameOf(ev.attackerId)} back for ${ev.damage} DMG!`;
    case 'UNIT_DODGED':
      return `DODGED! ${nameOf(ev.unitId)} evaded ${nameOf(ev.attackerId)}'s attack (${ev.remainingEvasion} EVA left)!`;
    case 'SUMMON_EXPIRED':
      return `${ev.summonName} expired and stepped off the field.`;
  }
}

type FormationSlotId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6';

interface FormationSlotEntry {
  slotId: FormationSlotId;
  row: 'vanguard' | 'rearguard';
  unit: UnitState | null;
}

/**
 * Maps party units into the 5-slot staggered 2.5D formation (summon-ready):
 * - Vanguard (Front): P1 (top), P2 (mid), P3 (bottom), scale 1.0x
 * - Rearguard (Back): P4 (between P1/P2), P5 (between P2/P3), scale ~0.85x
 * - Graceful P6 fallback only if 3+ units all stack in Rearguard
 */
function buildStaggeredPartySlots(partyUnits: UnitState[]): FormationSlotEntry[] {
  const vanguard = partyUnits.filter((u) => getUnitRow(u) === 'vanguard');
  const rearguard = partyUnits.filter((u) => getUnitRow(u) === 'rearguard');

  const slotMap: Record<FormationSlotId, UnitState | null> = {
    P1: null,
    P2: null,
    P3: null,
    P4: null,
    P5: null,
    P6: null,
  };

  if (vanguard.length === 1) {
    slotMap.P2 = vanguard[0];
  } else if (vanguard.length === 2) {
    slotMap.P1 = vanguard[0];
    slotMap.P3 = vanguard[1];
  } else if (vanguard.length >= 3) {
    slotMap.P1 = vanguard[0];
    slotMap.P2 = vanguard[1];
    slotMap.P3 = vanguard[2];
  }

  if (rearguard.length >= 1) slotMap.P4 = rearguard[0];
  if (rearguard.length >= 2) slotMap.P5 = rearguard[1];
  if (rearguard.length >= 3) slotMap.P6 = rearguard[2];

  const entries: FormationSlotEntry[] = [
    { slotId: 'P1', row: 'vanguard', unit: slotMap.P1 },
    { slotId: 'P4', row: 'rearguard', unit: slotMap.P4 },
    { slotId: 'P2', row: 'vanguard', unit: slotMap.P2 },
    { slotId: 'P5', row: 'rearguard', unit: slotMap.P5 },
    { slotId: 'P3', row: 'vanguard', unit: slotMap.P3 },
  ];

  if (slotMap.P6) {
    entries.push({ slotId: 'P6', row: 'rearguard', unit: slotMap.P6 });
  }

  return entries;
}

export const App: React.FC = () => {
  const [gameState, setGameState] = useState<GameState>(() => createInitialGameState());
  const [selectedHeroId, setSelectedHeroId] = useState<UnitId>('unit.mumei');
  const [pendingAction, setPendingAction] = useState<SelectedPendingAction | null>(null);
  const [inspectedCard, setInspectedCard] = useState<CardDef | null>(null);
  const [combatLog, setCombatLog] = useState<string[]>([
    '--- TURN 1 START [DAWN] --- Track the Sky Cycle to unleash CRUEL SUN at Peak!',
  ]);
  const [showLog, setShowLog] = useState<boolean>(false);
  const [showDebug, setShowDebug] = useState<boolean>(false);
  const [forcedTier, setForcedTier] = useState<D20Tier | 'random'>('random');
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(true);
  const [lock16x9, setLock16x9] = useState<boolean>(true);

  // Visual presentation animations (all timers canceled cleanly on Reset/Rematch)
  const [diceWidget, setDiceWidget] = useState<DiceDisplayState | null>(null);
  const [cutscene, setCutscene] = useState<CutsceneState | null>(null);
  const [floaters, setFloaters] = useState<FloatingPopup[]>([]);
  const [impactVfx, setImpactVfx] = useState<ImpactVfx[]>([]);
  const [chainStreak, setChainStreak] = useState<ChainStreakState | null>(null);
  const [dragState, setDragState] = useState<CardDragState | null>(null);
  const [castGhost, setCastGhost] = useState<CastGhostState | null>(null);
  const [turnBanner, setTurnBanner] = useState<TurnBannerState | null>(null);
  const [isResolvingTurn, setIsResolvingTurn] = useState<boolean>(false);
  const [dealSeq, setDealSeq] = useState<number>(1);
  const [entityAnim, setEntityAnim] = useState<Record<UnitId, string>>({});
  const [stageShake, setStageShake] = useState<'none' | 'light' | 'heavy'>('none');
  const [cameraPunch, setCameraPunch] = useState<'none' | 'hit' | 'ult'>('none');
  const [hitstopActive, setHitstopActive] = useState<boolean>(false);
  const [bossBark, setBossBark] = useState<string>('"NO BREAKS IN MY QUARRY!"');

  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;
  const dragStateRef = useRef<CardDragState | null>(null);
  dragStateRef.current = dragState;
  const suppressClickRef = useRef<boolean>(false);

  const timersRef = useRef<Set<number>>(new Set());
  const diceTimerRef = useRef<number | null>(null);
  const diceIntervalRef = useRef<number | null>(null);
  const popupSeqRef = useRef<number>(1);
  const diceSeqRef = useRef<number>(1);
  const cutsceneSeqRef = useRef<number>(1);

  const clearDiceTimers = useCallback(() => {
    if (diceTimerRef.current !== null) {
      window.clearTimeout(diceTimerRef.current);
      diceTimerRef.current = null;
    }
    if (diceIntervalRef.current !== null) {
      window.clearInterval(diceIntervalRef.current);
      diceIntervalRef.current = null;
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current.clear();
    clearDiceTimers();
  }, [clearDiceTimers]);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
  }, []);

  const triggerCameraPunch = useCallback(
    (mode: 'hit' | 'ult') => {
      setCameraPunch(mode);
      scheduleTimer(() => setCameraPunch('none'), mode === 'ult' ? 620 : 280);
    },
    [scheduleTimer]
  );

  const launchCardGhost = useCallback(
    (actorId: UnitId, cardUid: string, def: CardDef, targetId?: UnitId) => {
      const cardEl = document.getElementById(`card-${cardUid}`);
      const arenaEl = document.querySelector('.fdr-arena');
      const targetEl = targetId
        ? document.querySelector(`[data-unit-id="${targetId}"]`)
        : arenaEl;
      if (!cardEl || !targetEl) return;

      const cRect = cardEl.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();
      const startX = cRect.left + cRect.width / 2;
      const startY = cRect.top + cRect.height / 2;
      const endX = tRect.left + tRect.width / 2;
      const endY = tRect.top + tRect.height * 0.42;
      const accent =
        def.skyPhaseOnly === 'peak'
          ? '#ffb703'
          : (ROLE_THEMES[actorId]?.primary ?? '#ffb703');

      sfx.cardWhoosh();
      const id = popupSeqRef.current++;
      setCastGhost({
        id,
        name: def.name,
        cost: def.cost,
        accent,
        startX,
        startY,
        dx: endX - startX,
        dy: endY - startY,
      });
      scheduleTimer(() => {
        setCastGhost((cur) => (cur?.id === id ? null : cur));
      }, 300);
    },
    [scheduleTimer]
  );

  /** Dramatic D20 roll-up: tumbles center-stage for 340ms, then SLAMS onto result */
  const showDiceBanner = useCallback(
    (roll: number, tier: D20Tier, label: string) => {
      clearDiceTimers();
      const seq = diceSeqRef.current++;
      const isHigh = tier === 'big' || tier === 'nat20';
      const isFail = tier === 'nat1';

      sfx.diceTumble();
      setDiceWidget({
        roll,
        previewRoll: ((roll + 7) % 20) + 1,
        tier,
        label,
        phase: 'rolling',
        seq,
      });

      let tick = 0;
      diceIntervalRef.current = window.setInterval(() => {
        tick += 1;
        setDiceWidget((cur) =>
          cur && cur.seq === seq && cur.phase === 'rolling'
            ? { ...cur, previewRoll: ((cur.previewRoll + 5 + tick) % 20) + 1 }
            : cur
        );
      }, 48);

      diceTimerRef.current = window.setTimeout(() => {
        if (diceIntervalRef.current !== null) {
          window.clearInterval(diceIntervalRef.current);
          diceIntervalRef.current = null;
        }
        sfx.diceLand(isHigh, isFail);
        if (isHigh) {
          triggerCameraPunch(tier === 'nat20' ? 'ult' : 'hit');
        }
        setDiceWidget((cur) =>
          cur && cur.seq === seq ? { ...cur, previewRoll: roll, phase: 'landed' } : cur
        );
        diceTimerRef.current = window.setTimeout(() => {
          diceTimerRef.current = null;
          setDiceWidget((cur) => (cur?.seq === seq ? null : cur));
        }, 1750);
      }, 340);
    },
    [clearDiceTimers, triggerCameraPunch]
  );

  const clearDiceBanner = useCallback(() => {
    clearDiceTimers();
    setDiceWidget(null);
  }, [clearDiceTimers]);

  useEffect(() => {
    return () => clearAllTimers();
  }, [clearAllTimers]);

  const getActiveRng = useCallback((): RngFn => {
    if (forcedTier === 'random') {
      return Math.random;
    }
    const targetRoll = FORCED_TIER_TO_ROLL[forcedTier];
    return () => (targetRoll - 0.5) / 20;
  }, [forcedTier]);

  const triggerHitstopAndShake = useCallback(
    (intensity: 'light' | 'heavy') => {
      setHitstopActive(true);
      scheduleTimer(() => setHitstopActive(false), intensity === 'heavy' ? 105 : 65);
      setStageShake(intensity);
      scheduleTimer(() => setStageShake('none'), intensity === 'heavy' ? 380 : 240);
      if (intensity === 'heavy') {
        triggerCameraPunch('hit');
      }
    },
    [scheduleTimer, triggerCameraPunch]
  );

  const triggerPresentationForTransition = useCallback(
    (prev: GameState, next: GameState) => {
      if (next === prev) return;

      if (next.recentEvents.length > 0) {
        const lines = next.recentEvents.map((e) => formatSimEventLog(e, next));
        setCombatLog((old) => [...lines.reverse(), ...old].slice(0, 50));
      }

      const newFloaters: FloatingPopup[] = [];
      const newVfx: ImpactVfx[] = [];
      const nextAnims: Record<UnitId, string> = {};
      let maxDamageDealt = 0;
      let showedNewDice = false;

      for (const nextU of next.units) {
        const prevU = prev.units.find((u) => u.id === nextU.id);
        if (!prevU) continue;
        const hpDelta = nextU.hp - prevU.hp;
        const blkDelta = nextU.block - prevU.block;

        if (hpDelta < 0) {
          const dmg = Math.abs(hpDelta);
          maxDamageDealt = Math.max(maxDamageDealt, dmg);
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            text: `-${dmg}`,
            tone: 'dmg',
          });
          newVfx.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            kind: 'slash',
          });
          nextAnims[nextU.id] = 'anim-hit-flash';
        } else if (hpDelta > 0) {
          sfx.healChime();
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            text: `+${hpDelta} HP`,
            tone: 'heal',
          });
          newVfx.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            kind: 'heal',
          });
        } else if (blkDelta > 0 && next.turn === prev.turn) {
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            text: `+${blkDelta} BLK`,
            tone: 'block',
          });
          newVfx.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            kind: 'hexshield',
          });
        }
      }

      let triggerShake: 'none' | 'light' | 'heavy' =
        maxDamageDealt >= 12 ? 'heavy' : maxDamageDealt >= 6 ? 'light' : 'none';

      for (const ev of next.recentEvents) {
        if (ev.type === 'CARD_RESOLVED') {
          nextAnims[ev.actorId] = 'anim-lunge-right';
          if (ev.roll !== undefined && ev.tier) {
            if (ev.tier === 'nat20') triggerShake = 'heavy';
            showedNewDice = true;
            showDiceBanner(ev.roll, ev.tier, ev.cardName);
          } else {
            sfx.cardSnap();
          }
          if (ev.cutsceneTag) {
            const cSeq = ++cutsceneSeqRef.current;
            sfx.cutInStinger();
            triggerShake = 'heavy';
            triggerCameraPunch('ult');
            setCutscene(describeCutscene(ev.cutsceneTag));
            scheduleTimer(() => {
              if (cutsceneSeqRef.current === cSeq) {
                setCutscene(null);
              }
            }, 1100);
          }
        } else if (ev.type === 'ROW_MOVED') {
          sfx.rowSlide();
          nextAnims[ev.unitId] = 'anim-row-dash';
        } else if (ev.type === 'ROW_SWAPPED') {
          sfx.rowSlide();
          nextAnims[ev.actorId] = 'anim-row-dash';
          nextAnims[ev.allyId] = 'anim-row-dash';
        } else if (ev.type === 'UNIT_PULLED_TO_ROW') {
          sfx.hookPull();
          triggerShake = 'heavy';
          nextAnims[ev.targetId] = 'anim-hook-yank';
          const srcEl = document.querySelector(`[data-unit-id="${ev.enemyId}"]`);
          const dstEl = document.querySelector(`[data-unit-id="${ev.targetId}"]`);
          if (srcEl && dstEl) {
            const sRect = srcEl.getBoundingClientRect();
            const dRect = dstEl.getBoundingClientRect();
            const x0 = sRect.left + sRect.width * 0.45;
            const y0 = sRect.top + sRect.height * 0.42;
            const x1 = dRect.left + dRect.width * 0.5;
            const y1 = dRect.top + dRect.height * 0.42;
            const len = Math.hypot(x1 - x0, y1 - y0);
            const angleDeg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
            const streakId = popupSeqRef.current++;
            setChainStreak({ id: streakId, x0, y0, len, angleDeg });
            scheduleTimer(() => {
              setChainStreak((cur) => (cur?.id === streakId ? null : cur));
            }, 380);
          }
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.targetId,
            text: 'HOOKED FRONT!',
            tone: 'pull',
          });
          setBossBark('"GET BACK UP FRONT!"');
        } else if (ev.type === 'SNORE_CAST') {
          sfx.snoreWave();
          triggerShake = 'light';
          nextAnims[ev.actorId] = 'anim-row-shift';
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.actorId,
            text: 'ZZZ SHOCKWAVE!',
            tone: 'stagger',
          });
        } else if (ev.type === 'ENEMY_REACTION_TRIGGERED') {
          sfx.reactionCounter();
          triggerShake = 'heavy';
          nextAnims[ev.enemyId] = 'anim-lunge-left';
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.enemyId,
            text: 'COUNTER!',
            tone: 'rxn',
          });
          setBossBark('"THREE HITS? MY TURN!"');
        } else if (ev.type === 'COMATOSE_WAKE_CHECK') {
          if (!ev.autoWoke) {
            showedNewDice = true;
            showDiceBanner(ev.roll, ev.tier, 'WAKE CHECK');
          }
        } else if (ev.type === 'ENEMY_STAGGERED') {
          sfx.shieldClang();
          triggerShake = 'heavy';
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.enemyId,
            text: 'STAGGERED!',
            tone: 'stagger',
          });
          nextAnims[ev.enemyId] = 'anim-hit-shake';
          setBossBark('"ARGH— MY RIG JAMMED?!"');
        } else if (ev.type === 'ENEMY_ACTION') {
          if (ev.slot === 'bonus') {
            sfx.shieldClang();
            if (ev.intentId === 'intent.brace_rig') {
              setBossBark('"IRON PLATES LOCKED!"');
            } else {
              setBossBark('"STOKING THE FURNACE!"');
            }
          } else {
            sfx.heavySlam();
            triggerShake = 'heavy';
            nextAnims[ev.enemyId] = 'anim-lunge-left';
            if (ev.intentId === 'intent.hook_pull') {
              setBossBark('"GET OVER HERE!"');
            } else if (ev.intentId === 'intent.rivet_slam') {
              setBossBark('"WIDE OPEN! RIVET SLAM!"');
            } else {
              setBossBark('"EAT QUARRY STEEL!"');
            }
          }
        } else if (ev.type === 'REACTION_TRIGGERED') {
          sfx.shieldClang();
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.protectorId,
            text: 'INTERCEPT!',
            tone: 'block',
          });
        } else if (ev.type === 'TURN_STARTED') {
          if (ev.skyPhase === 'peak') {
            setBossBark('"SKY HIT PEAK?! WATCH THAT KNIGHT..."');
          } else if (ev.skyPhase === 'night') {
            setBossBark('"DARKNESS FALLS OVER THE RIG."');
          }
        } else if (ev.type === 'UNIT_SUMMONED') {
          sfx.cardSnap();
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.ownerId,
            text: `+${ev.summonName.toUpperCase()}`,
            tone: 'block',
          });
        } else if (ev.type === 'UNIT_DODGED') {
          sfx.rowSlide();
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.unitId,
            text: 'DODGED!',
            tone: 'stagger',
          });
        } else if (ev.type === 'SUMMON_COUNTER') {
          sfx.reactionCounter();
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.summonUnitId,
            text: `-${ev.damage} CTR`,
            tone: 'rxn',
          });
        } else if (ev.type === 'SUMMON_EXPIRED') {
          sfx.cardSnap();
          if (ev.ownerId) {
            newFloaters.push({
              id: popupSeqRef.current++,
              unitId: ev.ownerId,
              text: `${ev.summonName.toUpperCase()} OUT`,
              tone: 'pull',
            });
          }
        }
      }

      if (next.turn !== prev.turn && !showedNewDice) {
        clearDiceBanner();
      }

      if (triggerShake !== 'none') {
        triggerHitstopAndShake(triggerShake);
      }

      if (newFloaters.length > 0) {
        setFloaters((old) => [...old, ...newFloaters]);
        const idsToRemove = new Set(newFloaters.map((f) => f.id));
        scheduleTimer(() => {
          setFloaters((old) => old.filter((f) => !idsToRemove.has(f.id)));
        }, 950);
      }

      if (newVfx.length > 0) {
        setImpactVfx((old) => [...old, ...newVfx]);
        const vfxIds = new Set(newVfx.map((v) => v.id));
        scheduleTimer(() => {
          setImpactVfx((old) => old.filter((v) => !vfxIds.has(v.id)));
        }, 440);
      }

      if (Object.keys(nextAnims).length > 0) {
        setEntityAnim(nextAnims);
        scheduleTimer(() => setEntityAnim({}), 480);
      }
    },
    [
      clearDiceBanner,
      scheduleTimer,
      showDiceBanner,
      triggerCameraPunch,
      triggerHitstopAndShake,
    ]
  );

  const dispatchIntent = useCallback(
    (intent: PlayerIntent) => {
      if (isResolvingTurn) return;
      const prev = gameStateRef.current;
      if (intent.type === 'PLAY_CARD') {
        const actor = getUnit(prev, intent.actorId);
        const inst = actor?.hand.find((c) => c.uid === intent.cardUid);
        const def = inst ? CARD_DEFS[inst.defId] : undefined;
        if (def) {
          launchCardGhost(intent.actorId, intent.cardUid, def, intent.targetId);
        }
      }
      const next = applyPlayerIntent(prev, intent, getActiveRng());
      if (next !== prev) {
        gameStateRef.current = next;
        setGameState(next);
        triggerPresentationForTransition(prev, next);
      }
      setPendingAction(null);
    },
    [getActiveRng, isResolvingTurn, launchCardGhost, triggerPresentationForTransition]
  );

  const handleFullRematch = useCallback(() => {
    clearAllTimers();
    setPendingAction(null);
    setDiceWidget(null);
    setCutscene(null);
    setFloaters([]);
    setImpactVfx([]);
    setChainStreak(null);
    setCastGhost(null);
    setTurnBanner(null);
    setIsResolvingTurn(false);
    setEntityAnim({});
    setStageShake('none');
    setCameraPunch('none');
    setHitstopActive(false);
    setInspectedCard(null);
    const fresh = createInitialGameState();
    fresh.recentEvents = [];
    gameStateRef.current = fresh;
    setGameState(fresh);
    setDealSeq((s) => s + 1);
    setSelectedHeroId('unit.mumei');
    setBossBark('"ROUND ONE! BACK TO THE PIT!"');
    setCombatLog(['--- FULL REMATCH (v0.2 Quarry Rig) ---']);
  }, [clearAllTimers]);

  const handleNextFightKeepCasts = useCallback(() => {
    clearAllTimers();
    setPendingAction(null);
    setDiceWidget(null);
    setCutscene(null);
    setFloaters([]);
    setImpactVfx([]);
    setChainStreak(null);
    setCastGhost(null);
    setTurnBanner(null);
    setIsResolvingTurn(false);
    setEntityAnim({});
    setStageShake('none');
    setCameraPunch('none');
    setHitstopActive(false);
    setInspectedCard(null);
    const next = startNextFight(gameStateRef.current);
    next.recentEvents = [];
    gameStateRef.current = next;
    setGameState(next);
    setDealSeq((s) => s + 1);
    setCombatLog([
      `--- NEXT FIGHT IN RUN (persisted ultimateCastCount = ${next.ultimateCastCount}) ---`,
    ]);
    setSelectedHeroId('unit.mumei');
    setBossBark('"ANOTHER SHIFT?! BRING IT!"');
  }, [clearAllTimers]);

  /** Step-by-step Enemy Turn Choreography: Windup -> Action Impact -> Bonus -> Sky Sweep + Card Deal */
  const handleEndPartyTurn = useCallback(() => {
    if (isResolvingTurn) return;
    setPendingAction(null);
    const prev = gameStateRef.current;
    let cur = prev;
    const rng = getActiveRng();
    for (const u of cur.units) {
      if (u.faction === 'party' && !u.isSummon && u.hp > 0 && !u.ready) {
        cur = applyPlayerIntent(cur, { type: 'SET_READY', unitId: u.id, ready: true }, rng);
      }
    }
    if (cur === prev) return;

    const turnAdvanced = cur.turn !== prev.turn || cur.outcome !== 'ongoing';
    if (!turnAdvanced) {
      gameStateRef.current = cur;
      setGameState(cur);
      triggerPresentationForTransition(prev, cur);
      return;
    }

    const finalState = cur;
    const bonusEvent = finalState.recentEvents.find(
      (e) => e.type === 'ENEMY_ACTION' && e.slot === 'bonus'
    );

    // Beat 0 (0ms): Lock inputs, show ENEMY TURN banner, Foreman winds up
    setIsResolvingTurn(true);
    clearDiceBanner();
    sfx.turnBannerWhoosh(true);
    setTurnBanner({ text: 'ENEMY TURN', sub: 'THE FOREMAN ACTS', tone: 'enemy' });
    setEntityAnim({ 'enemy.foreman': 'anim-boss-windup' });

    // Beat 1 (280ms): Foreman Action lands -> commit state, lunge, slash/hook VFX, shake, floaters
    scheduleTimer(() => {
      setTurnBanner(null);
      gameStateRef.current = finalState;
      setGameState(finalState);
      triggerPresentationForTransition(prev, finalState);
    }, 280);

    // Beat 2 (680ms): Bonus Action highlight (Brace +6 BLK / Stoke +2 DMG)
    scheduleTimer(() => {
      if (bonusEvent && bonusEvent.type === 'ENEMY_ACTION') {
        sfx.shieldClang();
        const isBrace = bonusEvent.intentId === 'intent.brace_rig';
        const vfxId = popupSeqRef.current++;
        const flId = popupSeqRef.current++;
        setImpactVfx((old) => [
          ...old,
          { id: vfxId, unitId: bonusEvent.enemyId, kind: isBrace ? 'hexshield' : 'shield' },
        ]);
        setFloaters((old) => [
          ...old,
          {
            id: flId,
            unitId: bonusEvent.enemyId,
            text: isBrace ? '+6 BLK' : 'STOKED +2',
            tone: isBrace ? 'block' : 'rxn',
          },
        ]);
        scheduleTimer(() => {
          setImpactVfx((old) => old.filter((v) => v.id !== vfxId));
          setFloaters((old) => old.filter((f) => f.id !== flId));
        }, 620);
      }
    }, 680);

    // Beat 3 (1020ms): Player Turn Sky Sweep banner + Staggered Card Deal Cascade + Unlock
    scheduleTimer(() => {
      setIsResolvingTurn(false);
      setDealSeq((s) => s + 1);
      if (finalState.outcome === 'ongoing') {
        const phase = finalState.skyCycle.currentPhase;
        sfx.turnBannerWhoosh(false);
        setTurnBanner({
          text: `TURN ${finalState.turn} · ${SKY_PHASE_LABEL[phase]}`,
          sub: finalState.skyCycle.nextClueText,
          tone: phase === 'peak' ? 'peak' : 'player',
        });
        scheduleTimer(() => setTurnBanner(null), 920);
      }
    }, 1020);
  }, [
    clearDiceBanner,
    getActiveRng,
    isResolvingTurn,
    scheduleTimer,
    triggerPresentationForTransition,
  ]);

  const partyUnits = useMemo(
    () => gameState.units.filter((u) => u.faction === 'party' && !u.isSummon),
    [gameState.units]
  );

  const summonUnits = useMemo(
    () => gameState.units.filter((u) => u.faction === 'party' && u.isSummon && u.hp > 0),
    [gameState.units]
  );

  const activeHero = useMemo(() => {
    const current = getUnit(gameState, selectedHeroId);
    if (current && current.faction === 'party') return current;
    return partyUnits[0];
  }, [gameState, partyUnits, selectedHeroId]);

  const boss = useMemo(
    () => gameState.units.find((u) => u.faction === 'hostile')!,
    [gameState.units]
  );

  const formationSlots = useMemo(() => buildStaggeredPartySlots(partyUnits), [partyUnits]);
  const vanguardEmpty = useMemo(() => isVanguardEmpty(gameState), [gameState]);
  const sky = gameState.skyCycle;
  const isPeakSky = sky.currentPhase === 'peak';

  const liliUnit = getUnit(gameState, 'unit.lili')!;
  const liliIsStandardDrowsy =
    liliUnit.hp > 0 &&
    (liliUnit.statuses['status.drowsy'] ?? 0) > 0 &&
    !hasBlocksActionsAndCleanses(liliUnit);

  // Swap button handler: 1-tap immediate swap if exactly 1 opposite-row living ally; else target mode
  const handleSwapTrigger = (unit: UnitState, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (pendingAction?.kind === 'swap' && pendingAction.actorId === unit.id) {
      setPendingAction(null);
      return;
    }
    const oppositeAllies = partyUnits.filter((ally) => canSwapRow(gameState, unit.id, ally.id).ok);
    if (oppositeAllies.length === 1) {
      dispatchIntent({ type: 'SWAP_ROW', unitId: unit.id, allyId: oppositeAllies[0].id });
    } else if (oppositeAllies.length > 1) {
      sfx.cardSnap();
      setPendingAction({ kind: 'swap', actorId: unit.id });
    }
  };

  const handleCardPointerDown = (
    e: React.PointerEvent<HTMLElement>,
    actor: UnitState,
    cardUid: string,
    def: CardDef
  ) => {
    if (e.button !== 0) return;
    const check = canPlayCard(gameStateRef.current, actor.id, cardUid);
    if (!check.ok) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const isTargeted =
      def.targetRule === 'enemy' ||
      def.targetRule === 'ally' ||
      def.targetRule === 'other_ally';

    setDragState({
      actorId: actor.id,
      cardUid,
      def,
      isTargeted,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      cardCenterX: rect.left + rect.width / 2,
      cardCenterY: rect.top + rect.height * 0.35,
      isDragging: false,
      hoveredUnitId: null,
      overArena: false,
    });
  };

  const isDragActive = dragState !== null;

  useEffect(() => {
    if (!isDragActive) return;

    const handlePointerMove = (e: PointerEvent) => {
      const cur = dragStateRef.current;
      if (!cur) return;

      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const becameDragging = !cur.isDragging && dist > 10;
      const isDragging = cur.isDragging || becameDragging;

      if (becameDragging) {
        sfx.cardSnap();
        setPendingAction(null);
        setInspectedCard(cur.def);
      }

      if (!isDragging) return;

      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      let hoveredUnitId: UnitId | null = null;
      let overArena = false;

      const state = gameStateRef.current;
      const actor = getUnit(state, cur.actorId);

      for (const el of elements) {
        if (cur.isTargeted && !hoveredUnitId) {
          const unitEl = (el as HTMLElement).closest?.('[data-unit-id]') as HTMLElement | null;
          const candId = unitEl?.dataset.unitId;
          if (
            candId &&
            actor &&
            isValidTargetForRule(state, actor, cur.def.targetRule, candId).valid
          ) {
            hoveredUnitId = candId;
          }
        }
        if ((el as HTMLElement).classList?.contains('fdr-arena')) {
          overArena = true;
        }
      }

      if (hoveredUnitId && hoveredUnitId !== cur.hoveredUnitId) {
        sfx.targetLock();
      }

      setDragState({
        ...cur,
        curX: e.clientX,
        curY: e.clientY,
        isDragging: true,
        hoveredUnitId,
        overArena,
      });
    };

    const handlePointerUp = () => {
      const cur = dragStateRef.current;
      setDragState(null);
      if (!cur || !cur.isDragging) return;

      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 90);

      if (cur.isTargeted && cur.hoveredUnitId) {
        dispatchIntent({
          type: 'PLAY_CARD',
          actorId: cur.actorId,
          cardUid: cur.cardUid,
          targetId: cur.hoveredUnitId,
        });
      } else if (!cur.isTargeted && cur.overArena) {
        dispatchIntent({
          type: 'PLAY_CARD',
          actorId: cur.actorId,
          cardUid: cur.cardUid,
        });
      }
    };

    const handleCancel = (e: Event) => {
      if (dragStateRef.current?.isDragging) {
        e.preventDefault();
      }
      setDragState(null);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('contextmenu', handleCancel);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('contextmenu', handleCancel);
    };
  }, [isDragActive, dispatchIntent]);

  const handleCardClick = (actor: UnitState, cardUid: string, def: CardDef) => {
    if (suppressClickRef.current) return;
    setInspectedCard(def);
    if (pendingAction?.kind === 'card' && pendingAction.cardUid === cardUid) {
      setPendingAction(null);
      return;
    }

    const check = canPlayCard(gameState, actor.id, cardUid);
    if (!check.ok) return;

    if (
      def.targetRule === 'self' ||
      def.targetRule === 'all_enemies' ||
      def.targetRule === 'all_allies'
    ) {
      dispatchIntent({
        type: 'PLAY_CARD',
        actorId: actor.id,
        cardUid,
      });
    } else {
      sfx.cardSnap();
      setPendingAction({
        kind: 'card',
        actorId: actor.id,
        cardUid,
        def,
      });
    }
  };

  const handleSignatureClick = (actor: UnitState, e: React.MouseEvent) => {
    e.stopPropagation();
    const def = getActiveSignatureCardDef(actor);
    if (def) setInspectedCard(def);

    if (pendingAction?.kind === 'signature' && pendingAction.actorId === actor.id) {
      setPendingAction(null);
      return;
    }

    const check = canPlaySignature(gameState, actor.id);
    if (!check.ok || !check.cardDef) return;

    if (
      check.cardDef.targetRule === 'self' ||
      check.cardDef.targetRule === 'all_enemies' ||
      check.cardDef.targetRule === 'all_allies'
    ) {
      dispatchIntent({
        type: 'PLAY_SIGNATURE',
        actorId: actor.id,
      });
    } else {
      sfx.cardSnap();
      setPendingAction({
        kind: 'signature',
        actorId: actor.id,
        def: check.cardDef,
      });
    }
  };

  const isUnitValidPendingTarget = useCallback(
    (candidateId: UnitId): boolean => {
      if (dragState?.isDragging && dragState.isTargeted) {
        const actor = getUnit(gameState, dragState.actorId);
        if (!actor) return false;
        return isValidTargetForRule(gameState, actor, dragState.def.targetRule, candidateId).valid;
      }
      if (!pendingAction) return false;
      if (pendingAction.kind === 'swap') {
        return canSwapRow(gameState, pendingAction.actorId, candidateId).ok;
      }
      const actor = getUnit(gameState, pendingAction.actorId);
      if (!actor) return false;
      return isValidTargetForRule(gameState, actor, pendingAction.def.targetRule, candidateId)
        .valid;
    },
    [dragState, gameState, pendingAction]
  );

  const handleUnitClicked = (unit: UnitState) => {
    if (pendingAction && isUnitValidPendingTarget(unit.id)) {
      if (pendingAction.kind === 'swap') {
        dispatchIntent({
          type: 'SWAP_ROW',
          unitId: pendingAction.actorId,
          allyId: unit.id,
        });
      } else if (pendingAction.kind === 'card') {
        dispatchIntent({
          type: 'PLAY_CARD',
          actorId: pendingAction.actorId,
          cardUid: pendingAction.cardUid,
          targetId: unit.id,
        });
      } else {
        dispatchIntent({
          type: 'PLAY_SIGNATURE',
          actorId: pendingAction.actorId,
          targetId: unit.id,
        });
      }
      return;
    }

    if (unit.faction === 'party' && !unit.isSummon) {
      setPendingAction(null);
      setSelectedHeroId(unit.id);
    }
  };

  // =========================================================================
  // PLAYTEST / DEBUG SHORTCUTS (v0.2)
  // =========================================================================
  const debugAdvanceSkyPhase = () => {
    setPendingAction(null);
    setGameState((prev) => {
      const next = structuredClone(prev);
      next.turn += 1;
      advanceSkyCycle(next.skyCycle, next.turn);
      return next;
    });
  };

  const debugJumpToPeakCruelSun = () => {
    setPendingAction(null);
    setGameState((prev) => {
      const next = structuredClone(prev);
      // Advance until currentPhase === 'peak'
      let safety = 0;
      while (next.skyCycle.currentPhase !== 'peak' && safety < 6) {
        next.turn += 1;
        advanceSkyCycle(next.skyCycle, next.turn);
        safety++;
      }
      const mumei = getUnit(next, 'unit.mumei')!;
      if (!mumei.hand.some((c) => c.defId === 'card.cruel_sun')) {
        const fromDraw = mumei.drawPile.findIndex((c) => c.defId === 'card.cruel_sun');
        if (fromDraw >= 0) {
          mumei.hand.push(mumei.drawPile.splice(fromDraw, 1)[0]);
        } else {
          mumei.hand.push({
            uid: `debug::cruel_sun::${next.nextCardSeq++}`,
            defId: 'card.cruel_sun',
          });
        }
      }
      for (const u of next.units) {
        if (u.faction === 'party' && u.hp > 0) {
          u.energy = 3;
          u.ready = false;
        }
      }
      return next;
    });
  };

  const debugToggleLiliComatose = () => {
    setPendingAction(null);
    setGameState((prev) => {
      const next = structuredClone(prev);
      const lili = getUnit(next, 'unit.lili')!;
      if ((lili.statuses['status.comatose'] ?? 0) > 0) {
        delete lili.statuses['status.comatose'];
        lili.comatoseStage = undefined;
      } else {
        lili.statuses['status.comatose'] = 1;
        lili.comatoseStage = 'turn_1';
        lili.block = Math.max(lili.block, 10);
        lili.snoreUsedThisTurn = false;
      }
      const foreman = getUnit(next, 'enemy.foreman')!;
      selectEnemyIntentsForTurn(next, foreman);
      return next;
    });
  };

  const debugDropLowHp = (mode: 'ally' | 'lili' | 'tie') => {
    setPendingAction(null);
    setGameState((prev) => {
      const next = structuredClone(prev);
      const gm = getUnit(next, 'unit.gm')!;
      const lili = getUnit(next, 'unit.lili')!;
      if (mode === 'ally' || mode === 'tie') gm.hp = 10;
      if (mode === 'lili' || mode === 'tie') lili.hp = 10;

      if (
        next.ultimateCastCount === 0 &&
        lili.pinnedSignature &&
        !lili.pinnedSignature.unlockedMode
      ) {
        lili.pinnedSignature.cooldown = 0;
        if (mode === 'tie') {
          next.pendingSignatureChoice = { unitId: 'unit.lili', reason: 'tie' };
        } else if (mode === 'ally') {
          lili.pinnedSignature.unlockedMode = 'manic_panic';
          lili.pinnedSignature.nextAlternatingMode = 'crash_out_blast';
        } else {
          lili.pinnedSignature.unlockedMode = 'crash_out_blast';
          lili.pinnedSignature.nextAlternatingMode = 'manic_panic';
        }
      }
      return next;
    });
  };

  // =========================================================================
  // FOREMAN D&D TELEGRAPH COMPUTATION (Action + Bonus + Reaction)
  // =========================================================================
  const bossTelegraph = useMemo(() => {
    const action = getActiveActionIntent(boss);
    const bonus = getActiveBonusIntent(boss);
    const reaction = boss.reactionDef;

    const effDmg =
      action?.telegraph.baseAmount !== undefined
        ? computeHostileIntentDamage(boss, action.telegraph.baseAmount)
        : undefined;

    const hasMrk = (boss.statuses['status.marked'] ?? 0) > 0;
    const hasScr = (boss.statuses['status.scorched'] ?? 0) > 0;
    const willStagger =
      action?.interruptIf !== undefined &&
      action.interruptIf.every((s) => (boss.statuses[s] ?? 0) > 0);

    const effectiveFront = getEffectiveFrontUnits(gameState);
    const frontTaunters = effectiveFront.filter((u) => u.tauntFront && u.hp > 0);
    const lowestTaunter =
      frontTaunters.length > 0
        ? [...frontTaunters].sort((a, b) => a.hp - b.hp)[0]
        : undefined;
    const lowestFront =
      effectiveFront.length > 0
        ? [...effectiveFront].sort((a, b) => a.hp - b.hp)[0]
        : undefined;
    const wideOpenTarget = partyUnits.find((u) => isUnitWideOpen(gameState, u));
    const singleTargetPreview =
      action?.id === 'intent.rivet_slam'
        ? lowestTaunter ?? wideOpenTarget ?? lowestFront
        : undefined;

    return {
      action,
      bonus,
      reaction,
      effDmg,
      hasMrk,
      hasScr,
      willStagger,
      singleTargetPreview,
      reactionArmed: Boolean(boss.reactionArmed),
      reactionHits: boss.directHitsTakenThisPlayerPhase ?? 0,
      reactionThreshold: reaction?.hitThreshold ?? 3,
      stokedBonus: boss.nextAttackDamageBonus ?? 0,
    };
  }, [boss, gameState, partyUnits]);

  const activeBossComboTags = COMBO_TAG_STATUS_IDS.filter((s) => (boss.statuses[s] ?? 0) > 0);
  const activeHeroTheme = ROLE_THEMES[activeHero.id] ?? ROLE_THEMES['unit.mumei'];
  const activeHeroRow = getUnitRow(activeHero);
  const activeHeroIsComatose = hasBlocksActionsAndCleanses(activeHero);
  const activeMoveCheck = canMoveRow(gameState, activeHero.id);
  const activeOppositeAllies = partyUnits.filter(
    (ally) => canSwapRow(gameState, activeHero.id, ally.id).ok
  );
  const activeSnoreCheck = canUseSnore(gameState, activeHero.id);
  const activeSig = activeHero.pinnedSignature;
  const activeSigCardDef = getActiveSignatureCardDef(activeHero);
  const activeSigPlayCheck = canPlaySignature(gameState, activeHero.id);
  const activeCanShakeLili =
    liliIsStandardDrowsy &&
    activeHero.id !== liliUnit.id &&
    activeHero.hp > 0 &&
    !activeHero.ready &&
    !activeHeroIsComatose;

  // Build 6-dot Sky History strip (recent up to 6 turns)
  const skyHistoryDots = useMemo(() => {
    const recent = sky.history.slice(-6);
    const dots: Array<{ turn?: number; phase?: SkyPhase; isCurrent: boolean }> = recent.map(
      (entry, idx) => ({
        turn: entry.turn,
        phase: entry.phase,
        isCurrent: idx === recent.length - 1,
      })
    );
    while (dots.length < 6) {
      dots.push({ isCurrent: false });
    }
    return dots;
  }, [sky.history]);

  return (
    <div className="fdr-shell">
      <main
        className={`fdr-board ${lock16x9 ? 'mode-16x9' : ''} ${
          hitstopActive ? 'is-hitstop' : ''
        }`}
      >
        {/* TOP OBSIDIAN-GLASS HUD BAR */}
        <header className="fdr-topbar">
          <div className="fdr-brand">
            <div className="fdr-title-badge">
              <span className="fdr-title-main">FACED DICE RPG</span>
              <span className="fdr-version-pill">v0.2</span>
            </div>
            <span className="hud-meta-pill">TURN {gameState.turn}</span>
            <span
              className="hud-meta-pill"
              title="Lili's Ultimate Cast Count in this Run (Cast #3 merges into Overdrive Finale)"
            >
              LILI ULTS {gameState.ultimateCastCount}/2
            </span>
          </div>

          <div className="fdr-top-actions">
            <button
              id="btn-toggle-sfx"
              type="button"
              className="glass-btn"
              onClick={() => {
                const next = !sfxEnabled;
                sfx.enabled = next;
                setSfxEnabled(next);
              }}
            >
              SFX {sfxEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              id="btn-toggle-aspect"
              type="button"
              className="glass-btn"
              onClick={() => setLock16x9((v) => !v)}
            >
              {lock16x9 ? '16:9' : 'FIT'}
            </button>
            <button
              id="btn-toggle-log"
              type="button"
              className={`glass-btn ${showLog ? 'is-active' : ''}`}
              onClick={() => setShowLog((v) => !v)}
            >
              LOG ({combatLog.length})
            </button>
            <button
              id="btn-toggle-debug"
              type="button"
              className={`glass-btn ${showDebug ? 'is-gold' : ''}`}
              onClick={() => setShowDebug((v) => !v)}
            >
              DEBUG
            </button>
            <button
              id="btn-rematch"
              type="button"
              className="glass-btn is-crimson"
              onClick={handleFullRematch}
            >
              REMATCH
            </button>
          </div>
        </header>

        {/* OPTIONAL PLAYTEST / DEBUG BAR */}
        {showDebug && (
          <section className="fdr-debug-bar" aria-label="Playtest Debug Controls">
            <span className="debug-label">D20:</span>
            {(['random', 'nat1', 'oops', 'solid', 'big', 'nat20'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`glass-btn btn-xs ${forcedTier === t ? 'is-gold' : ''}`}
                onClick={() => setForcedTier(t)}
              >
                {t.toUpperCase()}
              </button>
            ))}
            <span className="debug-sep">|</span>
            <button
              type="button"
              className="glass-btn btn-xs is-gold"
              onClick={debugAdvanceSkyPhase}
            >
              STEP SKY
            </button>
            <button
              type="button"
              className="glass-btn btn-xs is-gold"
              onClick={debugJumpToPeakCruelSun}
            >
              PEAK + CRUEL SUN
            </button>
            <button
              type="button"
              className="glass-btn btn-xs"
              onClick={debugToggleLiliComatose}
            >
              TOGGLE COMATOSE
            </button>
            <button
              type="button"
              className="glass-btn btn-xs"
              onClick={() => debugDropLowHp('ally')}
            >
              ALLY &le;40%
            </button>
            <button
              type="button"
              className="glass-btn btn-xs"
              onClick={() => debugDropLowHp('tie')}
            >
              TIE MODAL
            </button>
            <button
              type="button"
              className="glass-btn btn-xs is-emerald"
              onClick={handleNextFightKeepCasts}
            >
              NEXT FIGHT
            </button>
          </section>
        )}

        {/* 16:9 2.5D QUARRY RIG COMBAT STAGE */}
        <section
          className={`fdr-arena sky-${sky.currentPhase} ${
            cameraPunch !== 'none' ? `camera-punch-${cameraPunch}` : ''
          } ${
            stageShake === 'heavy'
              ? 'anim-stage-shake-heavy'
              : stageShake === 'light'
                ? 'anim-stage-shake-light'
                : ''
          }`}
          style={{ backgroundImage: `url(${COMIC_ASSETS.backdrop})` }}
        >
          {/* DYNAMIC SKY / LIGHTING ATMOSPHERE OVERLAY */}
          <div className={`sky-atmosphere-overlay sky-${sky.currentPhase}`} aria-hidden="true" />
          <div className="stage-ground-vignette" aria-hidden="true" />

          {/* AMBIENT STAGE PARTICLES (Quarry Furnace Embers + Sky Mood Motes) */}
          <div className={`stage-particles sky-${sky.currentPhase}`} aria-hidden="true">
            {Array.from({ length: 10 }).map((_, i) => (
              <span
                key={i}
                className={`stage-mote ${i >= 6 ? 'is-furnace-ember' : 'is-sky-mote'} mote-${i}`}
              />
            ))}
          </div>

          {/* TOP-CENTER HALF-CRESCENT SKY FORECAST WIDGET */}
          <div
            className={`sky-forecast-widget phase-${sky.currentPhase}`}
            aria-label="Wonky Day/Night Sky Forecast"
          >
            <div className="sky-arc-wrap">
              <HalfCrescentSkyArc phase={sky.currentPhase} />
              <div className="sky-phase-readout">
                <span className={`sky-phase-pill phase-${sky.currentPhase}`}>
                  {SKY_PHASE_LABEL[sky.currentPhase]}
                </span>
                <span className={`sky-clue-pill clue-${sky.nextClue}`}>
                  NEXT: {SKY_CLUE_LABEL[sky.nextClue]}
                </span>
              </div>
            </div>
            <div className="sky-history-row" title="6-turn Quarry Rig Sky Phase history">
              {skyHistoryDots.map((dot, idx) => (
                <span
                  key={idx}
                  className={`sky-dot ${dot.phase ? `phase-${dot.phase}` : 'is-empty'} ${
                    dot.isCurrent ? 'is-current' : ''
                  }`}
                  title={
                    dot.phase && dot.turn
                      ? `Turn ${dot.turn}: ${SKY_PHASE_LABEL[dot.phase]}`
                      : 'Uncharted turn'
                  }
                />
              ))}
            </div>
            <div className="sky-flavor-line">{sky.nextClueText}</div>
          </div>

          {/* PULSING EXPOSED WARNING WHEN VANGUARD IS EMPTY */}
          {vanguardEmpty && (
            <div className="vanguard-exposed-banner" role="alert">
              <ShatteredShieldIconSvg size={14} />
              <span className="exposed-label-full">
                EXPOSED — VANGUARD EMPTY! REARGUARD TAKES FRONT HITS
              </span>
              <span className="exposed-label-short">VANGUARD EMPTY — EXPOSED</span>
            </div>
          )}

          {/* CHOREOGRAPHED TURN / PHASE TRANSITION BANNER */}
          {turnBanner && (
            <div className={`turn-banner-overlay tone-${turnBanner.tone}`} aria-live="polite">
              <span className="turn-banner-main">{turnBanner.text}</span>
              {turnBanner.sub && <span className="turn-banner-sub">{turnBanner.sub}</span>}
            </div>
          )}

          {/* DRAMATIC D20 ROLL-UP & SLAM WIDGET */}
          {diceWidget && (
            <div
              className={`d20-widget phase-${diceWidget.phase} tier-${diceWidget.tier}`}
              key={diceWidget.seq}
            >
              <D20DieSvg
                roll={diceWidget.previewRoll}
                tier={diceWidget.phase === 'rolling' ? 'solid' : diceWidget.tier}
                size={58}
                spinning={diceWidget.phase === 'rolling'}
              />
              <div className="d20-meta">
                <span className="d20-card-name">{diceWidget.label}</span>
                <span className={`d20-tier-stamp tier-${diceWidget.tier}`}>
                  {diceWidget.phase === 'rolling'
                    ? 'ROLLING...'
                    : TIER_BRACKET_LABEL[diceWidget.tier]}
                </span>
              </div>
            </div>
          )}

          {/* HSR-STYLE BIG-CARD ULTIMATE CUT-IN (tap to skip) */}
          {cutscene && (
            <div
              className={`hsr-cutin ${cutscene.isFail ? 'is-fail' : ''}`}
              style={{ ['--cutscene-accent' as string]: cutscene.accent }}
              role="status"
              aria-live="assertive"
              onClick={() => setCutscene(null)}
            >
              <div className="hsr-cutin-dim" aria-hidden="true" />
              <div className="hsr-cutin-speedlines" aria-hidden="true" />
              <div className="hsr-cutin-flash" aria-hidden="true" />
              <div className="hsr-cutin-slash">
                <div className="hsr-cutin-portrait-wrap">
                  <img src={cutscene.portrait} alt="" className="hsr-cutin-portrait" />
                </div>
                <div className="hsr-cutin-text">
                  <span className="hsr-cutin-kicker">{cutscene.kicker}</span>
                  <span className="hsr-cutin-headline">{cutscene.headline}</span>
                </div>
              </div>
              <span className="hsr-cutin-skip">TAP TO SKIP</span>
            </div>
          )}

          {/* MAIN 2.5D LEFT (PARTY) vs RIGHT (BOSS) COMBAT FIELD */}
          <div className="stage-battlefield">
            {/* LEFT SIDE: STAGGERED 5-SLOT PARTY FORMATION (FACING RIGHT) */}
            <div className="party-formation-side">
              <div className="row-lane-labels" aria-hidden="true">
                <span className="row-lane-tag tag-rearguard">REARGUARD</span>
                <span className={`row-lane-tag tag-vanguard ${vanguardEmpty ? 'is-empty-warn' : ''}`}>
                  VANGUARD {vanguardEmpty ? '· EXPOSED' : ''}
                </span>
              </div>

              <div className="staggered-grid">
                {formationSlots.map(({ slotId, row, unit }) => {
                  if (!unit) {
                    return (
                      <div
                        key={slotId}
                        className={`formation-slot slot-${slotId} row-${row} is-empty-slot`}
                        aria-hidden="true"
                      >
                        <div className="empty-slot-ring">
                          <span>{slotId}</span>
                        </div>
                      </div>
                    );
                  }

                  const theme = ROLE_THEMES[unit.id] ?? ROLE_THEMES['unit.mumei'];
                  const isSelected = activeHero.id === unit.id;
                  const isTargetable = isUnitValidPendingTarget(unit.id);
                  const isComatose = hasBlocksActionsAndCleanses(unit);
                  const isWideOpen = isUnitWideOpen(gameState, unit);
                  const isDead = unit.hp <= 0;
                  const tempoStacks = unit.statuses['status.lullaby_tempo'] ?? 0;

                  const isDragLocked =
                    dragState?.isDragging && dragState.hoveredUnitId === unit.id;

                  return (
                    <div
                      key={slotId}
                      id={`entity-${unit.id}`}
                      data-unit-id={unit.id}
                      className={`formation-slot slot-${slotId} row-${row} ${theme.className} ${
                        isSelected ? 'is-selected' : ''
                      } ${isTargetable ? 'is-targetable' : ''} ${
                        isDragLocked ? 'is-drag-locked' : ''
                      } ${isWideOpen ? 'is-wide-open' : ''} ${
                        isComatose ? 'is-comatose' : ''
                      } ${isDead ? 'is-dead' : ''} ${entityAnim[unit.id] ?? ''}`}
                      style={{
                        ['--role-primary' as string]: theme.primary,
                        ['--role-secondary' as string]: theme.secondary,
                      }}
                      onClick={() => handleUnitClicked(unit)}
                    >
                      {/* IMPACT SLASH / SHIELD VFX BURSTS */}
                      {impactVfx
                        .filter((v) => v.unitId === unit.id)
                        .map((v) => (
                          <div
                            key={v.id}
                            className={`impact-vfx vfx-${v.kind}`}
                            aria-hidden="true"
                          />
                        ))}

                      {/* FLOATING COMBAT NUMBERS */}
                      {floaters
                        .filter((f) => f.unitId === unit.id)
                        .map((f) => (
                          <div key={f.id} className={`combat-floater floater-${f.tone}`}>
                            {f.text}
                          </div>
                        ))}

                      {/* GM WIDE OPEN (+50% DMG) WARNING BADGE */}
                      {isWideOpen && (
                        <div
                          className="wide-open-badge"
                          title="No living ally in Vanguard in front of GM: takes +50% DMG"
                        >
                          <ShatteredShieldIconSvg size={13} />
                          <span>WIDE OPEN +50%</span>
                        </div>
                      )}

                      {/* COMATOSE TRANSLUCENT SLEEP BUBBLE (+10 BLK) */}
                      {isComatose && !isDead && (
                        <div className="comatose-sleep-bubble" aria-label="Comatose Sleep Shield">
                          <span className="sleep-zzz">Zzz</span>
                          <span className="sleep-blk">+10 BLK</span>
                        </div>
                      )}

                      {/* STANDEE ANCHORED AT FEET */}
                      <div className="standee-stage">
                        <div className="standee-ground-ring" />
                        <img
                          src={SPRITE_BY_UNIT[unit.id]}
                          alt={unit.name}
                          className="hero-standee-img"
                        />
                      </div>

                      {/* COMPACT DARK-GLASS HERO PLATE */}
                      <div className="hero-glass-plate">
                        <div className="plate-header">
                          <div className="plate-name-row">
                            <span className="plate-name">{unit.name}</span>
                            <span className={`row-chip row-${row}`}>
                              {row === 'vanguard' ? 'FRONT' : 'REAR'}
                            </span>
                          </div>
                          <div className="energy-pips" title={`${unit.energy} Energy`}>
                            {Array.from({ length: Math.max(unit.maxEnergy, unit.energy) }).map(
                              (_, idx) => (
                                <EnergyPipSvg
                                  key={idx}
                                  filled={idx < unit.energy}
                                  overcharged={idx >= 3}
                                  accentColor={theme.primary}
                                  size={12}
                                />
                              )
                            )}
                          </div>
                        </div>

                        {/* HP BAR */}
                        <div className="hp-track">
                          <div
                            className="hp-ghost"
                            style={{ width: `${Math.max(0, (unit.hp / unit.maxHp) * 100)}%` }}
                            aria-hidden="true"
                          />
                          <div
                            className={`hp-fill ${
                              unit.hp <= Math.floor(unit.maxHp * 0.4) ? 'is-low' : ''
                            }`}
                            style={{
                              width: `${Math.max(0, (unit.hp / unit.maxHp) * 100)}%`,
                              backgroundColor:
                                unit.hp <= Math.floor(unit.maxHp * 0.4)
                                  ? 'var(--accent-crimson)'
                                  : theme.primary,
                            }}
                          />
                          <div className="hp-text">
                            <span>
                              {unit.hp}/{unit.maxHp}
                            </span>
                            {unit.block > 0 && (
                              <span className="hp-blk-inline">
                                <ShieldIconSvg size={10} /> {unit.block}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* COMPACT STATUS CHIPS */}
                        <div className="status-chip-row">
                          {unit.id === 'unit.lili' && (
                            <span
                              className={`status-chip ${tempoStacks >= 2 ? 'is-gold' : ''}`}
                              title="Lullaby Tempo (3/3 triggers +1E & +4 BLK)"
                            >
                              TMP {tempoStacks}/3
                            </span>
                          )}
                          {unit.armedReactions.map((r, i) => {
                            const guarded = getUnit(gameState, r.protectedAllyId);
                            return (
                              <span key={i} className="status-chip is-block">
                                GUARD:{guarded?.name.toUpperCase()}
                              </span>
                            );
                          })}
                          {Object.entries(unit.statuses)
                            .filter(([sid, v]) => v > 0 && sid !== 'status.lullaby_tempo')
                            .map(([sid, stacks]) => {
                              const meta = STATUS_META[sid];
                              return (
                                <span
                                  key={sid}
                                  className={`status-chip ${
                                    meta?.isDebuff ? 'is-debuff' : 'is-buff'
                                  }`}
                                  title={meta ? `${meta.name}: ${meta.description}` : sid}
                                >
                                  {meta?.shortCode ?? sid}
                                  {stacks > 1 ? ` ${stacks}` : ''}
                                </span>
                              );
                            })}
                        </div>
                      </div>

                      {/* COMPANION SUMMONS (in front/beside summoner — never takes a hero slot) */}
                      {(() => {
                        const ownedSummons = summonUnits.filter((s) => s.ownerId === unit.id);
                        if (ownedSummons.length === 0) return null;
                        return (
                          <div className="summon-companion-tray" aria-label={`${unit.name}'s Summons`}>
                            {ownedSummons.map((s) => {
                              const sRow = getUnitRow(s);
                              const sTargetable = isUnitValidPendingTarget(s.id);
                              const sDragLocked =
                                dragState?.isDragging && dragState.hoveredUnitId === s.id;
                              const sKind =
                                s.summonDefId === 'summon.call_girl' ? 'assassin' : 'bouncer';
                              return (
                                <div
                                  key={s.id}
                                  id={`entity-${s.id}`}
                                  data-unit-id={s.id}
                                  className={`summon-companion-card kind-${sKind} ${
                                    sTargetable ? 'is-targetable' : ''
                                  } ${sDragLocked ? 'is-drag-locked' : ''} ${
                                    entityAnim[s.id] ?? ''
                                  }`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleUnitClicked(s);
                                  }}
                                  title={`${s.name} (${s.subtitle}) · ${s.summonRemainingTurns ?? 0}T left`}
                                >
                                  {impactVfx
                                    .filter((v) => v.unitId === s.id)
                                    .map((v) => (
                                      <div
                                        key={v.id}
                                        className={`impact-vfx vfx-${v.kind}`}
                                        aria-hidden="true"
                                      />
                                    ))}
                                  {floaters
                                    .filter((f) => f.unitId === s.id)
                                    .map((f) => (
                                      <div
                                        key={f.id}
                                        className={`combat-floater floater-${f.tone}`}
                                      >
                                        {f.text}
                                      </div>
                                    ))}
                                  <div className="summon-card-head">
                                    <SummonIconSvg summonDefId={s.summonDefId} size={15} />
                                    <span className="summon-card-name">{s.name}</span>
                                    <span className="summon-turn-pill">
                                      {s.summonRemainingTurns ?? 0}T
                                    </span>
                                  </div>
                                  <div className="summon-hp-track">
                                    <div
                                      className="summon-hp-fill"
                                      style={{
                                        width: `${Math.max(0, (s.hp / s.maxHp) * 100)}%`,
                                      }}
                                    />
                                    <span className="summon-hp-text">
                                      {s.hp}/{s.maxHp}
                                      {s.block > 0 ? ` +${s.block}` : ''}
                                    </span>
                                  </div>
                                  <div className="summon-meta-row">
                                    <span className={`summon-row-pill row-${sRow}`}>
                                      {sRow === 'vanguard' ? 'FRONT' : 'BESIDE'}
                                    </span>
                                    {s.tauntFront && (
                                      <span className="summon-passive-pill is-taunt">TAUNT</span>
                                    )}
                                    {(s.statuses['status.evasion'] ?? 0) > 0 && (
                                      <span className="summon-passive-pill is-eva">
                                        EVA {s.statuses['status.evasion']}
                                      </span>
                                    )}
                                    {s.counterDamageOnHit ? (
                                      <span className="summon-passive-pill is-counter">
                                        CTR {s.counterDamageOnHit}
                                      </span>
                                    ) : s.dodgeCounterDamage ? (
                                      <span className="summon-passive-pill is-dodge">
                                        DODGE {s.dodgeCounterDamage}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT SIDE: TOWERING FOREMAN BOSS + D&D 3-SLOT TELEGRAPH BAR */}
            <div className="boss-stage-side">
              {/* FOREMAN D&D 3-SLOT TELEGRAPH BAR (ABOVE BOSS) */}
              <div className="boss-hud-panel">
                <div className="boss-title-row">
                  <span className="boss-name">{boss.name}</span>
                  <span className="boss-subtitle">{boss.subtitle}</span>
                </div>

                {/* BOSS HP BAR */}
                <div className="hp-track boss-hp-track">
                  <div
                    className="hp-ghost"
                    style={{ width: `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%` }}
                    aria-hidden="true"
                  />
                  <div
                    className="hp-fill boss-hp-fill"
                    style={{ width: `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%` }}
                  />
                  <div className="hp-text">
                    <span>
                      {boss.hp} / {boss.maxHp} HP
                    </span>
                    {boss.block > 0 && (
                      <span className="hp-blk-inline">
                        <ShieldIconSvg size={11} /> +{boss.block} BLK
                      </span>
                    )}
                  </div>
                </div>

                {/* BOSS STATUSES & COMBO TAGS */}
                <div className="status-chip-row">
                  {bossTelegraph.stokedBonus > 0 && (
                    <span className="status-chip is-furnace">
                      STOKED +{bossTelegraph.stokedBonus} DMG
                    </span>
                  )}
                  {Object.entries(boss.statuses)
                    .filter(([, v]) => v > 0)
                    .map(([sid, stacks]) => {
                      const meta = STATUS_META[sid];
                      return (
                        <span
                          key={sid}
                          className={`status-chip ${meta?.comboTag ? 'is-gold' : 'is-debuff'}`}
                          title={meta ? `${meta.name}: ${meta.description}` : sid}
                        >
                          {meta?.shortCode ?? sid} {stacks}
                        </span>
                      );
                    })}
                  {activeBossComboTags.length > 0 && (
                    <span
                      className="status-chip is-cyan"
                      title="Active unique Combo Tags for Lili's +4/tag Detonation"
                    >
                      TAGS {activeBossComboTags.length}/4 (+{activeBossComboTags.length * 4})
                    </span>
                  )}
                </div>

                {/* 3-SLOT D&D ECONOMY TELEGRAPH BAR: ACTION | BONUS | REACTION */}
                <div className="dnd-telegraph-grid">
                  {/* SLOT 1: ACTION */}
                  {bossTelegraph.action && (
                    <div
                      className={`dnd-slot slot-action ${
                        bossTelegraph.willStagger ? 'is-staggered-ready' : ''
                      }`}
                    >
                      <div className="dnd-slot-head">
                        <span className="dnd-slot-label">
                          <ActionDiamondIconSvg size={14} /> ACTION
                        </span>
                        <span
                          className={`row-target-pill tone-${
                            getRowTargetPill(bossTelegraph.action.rowTarget).tone
                          }`}
                        >
                          {getRowTargetPill(bossTelegraph.action.rowTarget).label}
                        </span>
                      </div>
                      <div className="dnd-slot-main">
                        <span className="intent-name">{bossTelegraph.action.name}</span>
                        {bossTelegraph.willStagger ? (
                          <span className="stagger-alert">STAGGER! 0 DMG</span>
                        ) : bossTelegraph.effDmg !== undefined ? (
                          <span className="intent-dmg">
                            {bossTelegraph.effDmg !== bossTelegraph.action.telegraph.baseAmount
                              ? `${bossTelegraph.action.telegraph.baseAmount}→${bossTelegraph.effDmg}`
                              : bossTelegraph.effDmg}{' '}
                            DMG
                          </span>
                        ) : null}
                      </div>
                      {bossTelegraph.action.interruptIf && (
                        <div className="dnd-slot-sub">
                          <span className={bossTelegraph.hasMrk ? 'tag-lit' : ''}>
                            MRK {bossTelegraph.hasMrk ? '✓' : '○'}
                          </span>
                          <span className={bossTelegraph.hasScr ? 'tag-lit' : ''}>
                            SCR {bossTelegraph.hasScr ? '✓' : '○'}
                          </span>
                        </div>
                      )}
                      {bossTelegraph.singleTargetPreview && (
                        <div className="dnd-slot-sub">
                          <span>
                            LOCKED ON: {bossTelegraph.singleTargetPreview.name.toUpperCase()}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* SLOT 2: BONUS ACTION */}
                  {bossTelegraph.bonus && (
                    <div className="dnd-slot slot-bonus">
                      <div className="dnd-slot-head">
                        <span className="dnd-slot-label">
                          <BonusActionIconSvg size={13} /> BONUS
                        </span>
                      </div>
                      <div className="dnd-slot-main">
                        <span className="bonus-pill">
                          {getBonusShortLabel(bossTelegraph.bonus.id, bossTelegraph.bonus.name)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* SLOT 3: REACTION ([RXN READY] + 0/3 HIT PIPS) */}
                  {bossTelegraph.reaction && (
                    <div
                      className={`dnd-slot slot-reaction ${
                        bossTelegraph.reactionArmed ? 'is-armed' : 'is-spent'
                      }`}
                      title={bossTelegraph.reaction.label}
                    >
                      <div className="dnd-slot-head">
                        <span className="dnd-slot-label">
                          <ReactionHexIconSvg armed={bossTelegraph.reactionArmed} size={15} />
                          {bossTelegraph.reactionArmed ? '[RXN READY]' : '[RXN SPENT]'}
                        </span>
                      </div>
                      <div className="rxn-pip-row">
                        <div className="rxn-pips">
                          {Array.from({ length: bossTelegraph.reactionThreshold }).map((_, i) => (
                            <span
                              key={i}
                              className={`rxn-pip ${
                                i < bossTelegraph.reactionHits ? 'is-filled' : ''
                              }`}
                            />
                          ))}
                        </div>
                        <span className="rxn-counter">
                          {bossTelegraph.reactionHits}/{bossTelegraph.reactionThreshold} HITS
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* TOWERING FOREMAN STANDEE (FACING LEFT) */}
              <div
                id="entity-foreman"
                data-unit-id={boss.id}
                className={`boss-standee-wrap ${
                  isUnitValidPendingTarget(boss.id) ? 'is-targetable' : ''
                } ${
                  dragState?.isDragging && dragState.hoveredUnitId === boss.id
                    ? 'is-drag-locked'
                    : ''
                } ${boss.hp <= 0 ? 'is-dead' : ''} ${entityAnim[boss.id] ?? ''}`}
                onClick={() => handleUnitClicked(boss)}
              >
                <div className="boss-bark-pill">{bossBark}</div>

                {/* IMPACT SLASH / SHIELD VFX BURSTS */}
                {impactVfx
                  .filter((v) => v.unitId === boss.id)
                  .map((v) => (
                    <div
                      key={v.id}
                      className={`impact-vfx vfx-${v.kind}`}
                      aria-hidden="true"
                    />
                  ))}

                {floaters
                  .filter((f) => f.unitId === boss.id)
                  .map((f) => (
                    <div key={f.id} className={`combat-floater floater-${f.tone}`}>
                      {f.text}
                    </div>
                  ))}

                <div className="boss-ground-ring" />
                <img
                  src={SPRITE_BY_UNIT[boss.id]}
                  alt={boss.name}
                  className="boss-standee-img"
                />
              </div>
            </div>
          </div>
        </section>

        {/* BOTTOM HOYOVERSE DARK-GLASS HAND DOCK */}
        <section
          className={`fdr-hand-dock ${activeHeroTheme.className}`}
          style={{
            ['--active-accent' as string]: activeHeroTheme.primary,
            ['--active-secondary' as string]: activeHeroTheme.secondary,
          }}
          aria-label="Active Hero Hand Tray"
        >
          <div className="hand-dock-header">
            {/* HERO BUST TABS (Reusing standees cropped to upper torso/face) */}
            <div className="hero-tabs">
              {partyUnits.map((u) => {
                const t = ROLE_THEMES[u.id] ?? ROLE_THEMES['unit.mumei'];
                const uRow = getUnitRow(u);
                const uWideOpen = isUnitWideOpen(gameState, u);
                return (
                  <button
                    key={u.id}
                    id={`tab-${u.id}`}
                    type="button"
                    className={`hero-tab ${activeHero.id === u.id ? 'is-active' : ''} ${
                      u.ready ? 'is-ready' : ''
                    } ${uWideOpen ? 'is-wide-open' : ''}`}
                    style={{
                      ['--tab-accent' as string]: t.primary,
                      ['--tab-secondary' as string]: t.secondary,
                    }}
                    onClick={() => {
                      setPendingAction(null);
                      setSelectedHeroId(u.id);
                    }}
                  >
                    <span className="hero-tab-bust">
                      <img src={SPRITE_BY_UNIT[u.id]} alt="" />
                    </span>
                    <span className="hero-tab-meta">
                      <span className="hero-tab-name">
                        {u.name}
                        <span className={`tab-row-dot row-${uRow}`}>
                          {uRow === 'vanguard' ? 'F' : 'R'}
                        </span>
                      </span>
                      <span className="hero-tab-stats">
                        {u.hp <= 0 ? 'KO' : `${u.energy}E · ${u.hand.length}C`}
                        {u.ready ? ' · RDY' : ''}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* SELECTED HERO TOUCH-FRIENDLY ACTION BAR + END TURN */}
            <div className="hand-dock-controls">
              <span className="pile-counts">
                DRAW {activeHero.drawPile.length} · DISC {activeHero.discardPile.length} · EXH{' '}
                {activeHero.exhaustPile.length}
              </span>

              {activeHero.hp > 0 && (
                <>
                  {/* 0E MOVE ROW */}
                  <button
                    id="btn-hero-move-row"
                    type="button"
                    className="glass-btn hero-ctrl-btn"
                    disabled={!activeMoveCheck.ok}
                    title={
                      activeMoveCheck.ok
                        ? `0E Move ${activeHero.name} to ${
                            activeHeroRow === 'vanguard' ? 'Rearguard' : 'Vanguard'
                          }`
                        : activeMoveCheck.reason
                    }
                    onClick={() =>
                      dispatchIntent({ type: 'MOVE_ROW', unitId: activeHero.id })
                    }
                  >
                    0E {activeHeroRow === 'vanguard' ? '← REAR' : 'FRONT →'}
                  </button>

                  {/* 0E SWAP ROW */}
                  {activeOppositeAllies.length > 0 && (
                    <button
                      id="btn-hero-swap-row"
                      type="button"
                      className={`glass-btn hero-ctrl-btn ${
                        pendingAction?.kind === 'swap' &&
                        pendingAction.actorId === activeHero.id
                          ? 'is-gold'
                          : ''
                      }`}
                      title={
                        activeOppositeAllies.length === 1
                          ? `0E Swap rows with ${activeOppositeAllies[0].name}`
                          : '0E Swap rows with an opposite-row ally'
                      }
                      onClick={(e) => handleSwapTrigger(activeHero, e)}
                    >
                      0E ⇄ {activeOppositeAllies.length === 1 ? activeOppositeAllies[0].name : 'SWAP'}
                    </button>
                  )}

                  {/* 0E SHAKE AWAKE LILI */}
                  {activeCanShakeLili && (
                    <button
                      id="btn-tray-shake-awake"
                      type="button"
                      className="glass-btn hero-ctrl-btn is-gold"
                      onClick={() =>
                        dispatchIntent({
                          type: 'SHAKE_AWAKE',
                          actorId: activeHero.id,
                          targetId: liliUnit.id,
                        })
                      }
                    >
                      0E SHAKE LILI
                    </button>
                  )}

                  {/* 0E SNORE (COMATOSE LILI) */}
                  {activeHeroIsComatose && (
                    <button
                      id="btn-tray-snore"
                      type="button"
                      className="glass-btn hero-ctrl-btn is-violet"
                      disabled={!activeSnoreCheck.ok}
                      title={
                        activeSnoreCheck.ok
                          ? '0E SNORE: 4 DMG enemies / 2 DMG teammates (1/turn)'
                          : activeSnoreCheck.reason
                      }
                      onClick={() =>
                        dispatchIntent({ type: 'SNORE', actorId: activeHero.id })
                      }
                    >
                      0E SNORE
                    </button>
                  )}

                  {/* SELECTED HERO SIGNATURE */}
                  {activeSig && (
                    <button
                      id="btn-hero-signature"
                      type="button"
                      className={`glass-btn hero-ctrl-btn ${
                        activeSigPlayCheck.ok ? 'is-gold' : ''
                      } ${
                        pendingAction?.kind === 'signature' &&
                        pendingAction.actorId === activeHero.id
                          ? 'is-active'
                          : ''
                      }`}
                      disabled={!activeSigPlayCheck.ok}
                      title={
                        activeSigCardDef
                          ? `${activeSigCardDef.name} (${activeSigCardDef.cost}E): ${activeSigCardDef.summary}`
                          : activeSigPlayCheck.reason
                      }
                      onClick={(e) => handleSignatureClick(activeHero, e)}
                    >
                      {activeSig.cooldown > 0
                        ? `SIG ${activeSig.cooldown}T`
                        : activeSigCardDef
                          ? `★ ${activeSigCardDef.name} [${activeSigCardDef.cost}E]`
                          : 'SIG LOCKED'}
                    </button>
                  )}

                  {/* READY TOGGLE */}
                  <button
                    id="btn-active-ready"
                    type="button"
                    className={`glass-btn hero-ctrl-btn ${activeHero.ready ? 'is-emerald' : ''}`}
                    onClick={() =>
                      dispatchIntent({
                        type: 'SET_READY',
                        unitId: activeHero.id,
                        ready: !activeHero.ready,
                      })
                    }
                  >
                    {activeHero.ready ? 'READY ✓' : 'READY'}
                  </button>
                </>
              )}

              <button
                id="btn-end-party-turn"
                type="button"
                className="glass-btn hero-ctrl-btn is-crimson end-turn-btn"
                disabled={gameState.outcome !== 'ongoing'}
                onClick={handleEndPartyTurn}
              >
                END TURN
              </button>
            </div>
          </div>

          {/* TARGETING / SWAP OVERLAY BANNER (does not shift hand card height) */}
          {pendingAction && (
            <div className="targeting-banner">
              <span>
                {pendingAction.kind === 'swap'
                  ? `SELECT OPPOSITE-ROW ALLY TO SWAP WITH ${getUnit(gameState, pendingAction.actorId)?.name.toUpperCase()} (0E):`
                  : `SELECT TARGET FOR ${pendingAction.def.name.toUpperCase()} (${pendingAction.def.cost}E):`}
              </span>
              <div className="targeting-buttons">
                {gameState.units
                  .filter((u) => isUnitValidPendingTarget(u.id))
                  .map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className="glass-btn btn-xs is-gold"
                      onClick={() => handleUnitClicked(u)}
                    >
                      {pendingAction.kind === 'swap' ? `⇄ ${u.name}` : `TARGET ${u.name}`}
                    </button>
                  ))}
                <button
                  type="button"
                  className="glass-btn btn-xs"
                  onClick={() => setPendingAction(null)}
                >
                  CANCEL
                </button>
              </div>
            </div>
          )}

          {/* STABLE-HEIGHT D20 TIER INSPECTOR STRIP (hidden on short screens until card tapped) */}
          <div className={`d20-inspector-strip ${inspectedCard ? 'has-card' : ''}`}>
            {inspectedCard && inspectedCard.tierSummaries ? (
              <>
                <strong className="inspector-card-title">
                  {inspectedCard.name.toUpperCase()} · D20
                </strong>
                <span className="tier-chip t-nat1">[1] {inspectedCard.tierSummaries.nat1}</span>
                <span className="tier-chip t-oops">[2-6] {inspectedCard.tierSummaries.oops}</span>
                <span className="tier-chip t-solid">[7-14] {inspectedCard.tierSummaries.solid}</span>
                <span className="tier-chip t-big">[15-19] {inspectedCard.tierSummaries.big}</span>
                <span className="tier-chip t-nat20">[20] {inspectedCard.tierSummaries.nat20}</span>
              </>
            ) : inspectedCard ? (
              <>
                <strong className="inspector-card-title">
                  {inspectedCard.name.toUpperCase()} · FIXED
                </strong>
                <span className="tier-chip">{inspectedCard.summary}</span>
              </>
            ) : (
              <span className="inspector-placeholder">
                HOVER OR TAP ANY CARD TO INSPECT EXACT D20 TIERS (1 · 2-6 · 7-14 · 15-19 · 20)
              </span>
            )}
          </div>

          {/* HOYOVERSE DARK-GLASS CARDS RAIL */}
          <div className="fdr-cards-rail">
            {activeHero.hand.length === 0 ? (
              <div className="empty-hand-msg">
                {activeHero.hp <= 0
                  ? `${activeHero.name} is knocked out.`
                  : hasBlocksActionsAndCleanses(activeHero)
                    ? `${activeHero.name} is Comatose (+10 BLK) — cast 0E SNORE or end turn.`
                    : 'No cards left in hand — switch hero or press END TURN.'}
              </div>
            ) : (
              activeHero.hand.map((inst, cardIdx) => {
                const def = CARD_DEFS[inst.defId];
                if (!def) return null;
                const playCheck = canPlayCard(gameState, activeHero.id, inst.uid);
                const isSelected =
                  pendingAction?.kind === 'card' && pendingAction.cardUid === inst.uid;
                const isBeingDragged =
                  dragState?.isDragging && dragState.cardUid === inst.uid;
                const isFlaw = def.type === 'flaw';
                const isPeakCard = def.skyPhaseOnly === 'peak';
                const peakUnlocked = isPeakCard && isPeakSky;
                const midIdx = (activeHero.hand.length - 1) / 2;
                const fanTilt = (cardIdx - midIdx) * 1.4;

                const shortType =
                  def.type === 'attack'
                    ? 'ATK'
                    : def.type === 'skill'
                      ? 'SKL'
                      : def.type === 'reaction'
                        ? 'RXN'
                        : def.type === 'ultimate'
                          ? 'ULT'
                          : 'FLW';

                return (
                  <article
                    key={`${inst.uid}-${dealSeq}`}
                    id={`card-${inst.uid}`}
                    onPointerDown={(e) => handleCardPointerDown(e, activeHero, inst.uid, def)}
                    onMouseEnter={() => setInspectedCard(def)}
                    onClick={() => handleCardClick(activeHero, inst.uid, def)}
                    className={`hoyo-card anim-card-deal ${isFlaw ? 'is-flaw' : ''} ${
                      isPeakCard ? (peakUnlocked ? 'is-peak-unlocked' : 'is-peak-locked') : ''
                    } ${!playCheck.ok || isResolvingTurn ? 'is-disabled' : ''} ${
                      isSelected ? 'is-selected' : ''
                    } ${isBeingDragged ? 'is-being-dragged' : ''}`}
                    style={{
                      ['--card-accent' as string]: isPeakCard
                        ? '#ffb703'
                        : activeHeroTheme.primary,
                      ['--card-tilt' as string]: `${fanTilt}deg`,
                      ['--card-idx' as string]: cardIdx,
                    }}
                  >
                    <div className="card-top-bar">
                      <span
                        className={`card-energy-gem ${
                          activeHero.energy < def.cost ? 'is-unaffordable' : ''
                        }`}
                      >
                        {isFlaw ? '!' : `${def.cost}E`}
                      </span>
                      <span className="card-title" title={def.name}>
                        {def.name}
                      </span>
                      <span className={`card-type-tag type-${def.type}`}>{shortType}</span>
                    </div>

                    <CardArtMedallion
                      cardId={def.id}
                      type={def.type}
                      accentColor={isPeakCard ? '#ffb703' : activeHeroTheme.primary}
                    />

                    {/* MOLTEN-GOLD PEAK / RETAIN SEAL ON CRUEL SUN */}
                    {isPeakCard && (
                      <div
                        className={`peak-lock-seal ${
                          peakUnlocked ? 'is-unlocked' : 'is-locked'
                        }`}
                      >
                        <PeakSealIconSvg unlocked={peakUnlocked} size={13} />
                        <span>
                          {peakUnlocked ? 'PEAK UNLOCKED · RETAIN' : 'PEAK ONLY · RETAIN'}
                        </span>
                      </div>
                    )}

                    {isFlaw && <div className="flaw-warning-strip">AUTO-FIRES 3 DMG EOT</div>}

                    <div className="card-summary">{def.summary}</div>

                    <div className="card-footer-strip">
                      <span>
                        {def.resolution.kind === 'd20' ? 'D20' : 'FIXED'} ·{' '}
                        {def.targetRule.replace(/_/g, ' ').toUpperCase()}
                      </span>
                      <span className="card-keywords">
                        {def.retain && !isPeakCard ? 'RETAIN ' : ''}
                        {def.exhaust ? 'EXH' : ''}
                      </span>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* OPTIONAL COMBAT LOG DRAWER */}
        {showLog && (
          <aside className="fdr-log-drawer" aria-label="Combat Log">
            <div className="log-drawer-head">
              <span>COMBAT LOG</span>
              <button
                type="button"
                className="glass-btn btn-xs"
                onClick={() => setShowLog(false)}
              >
                CLOSE
              </button>
            </div>
            <div className="log-drawer-body">
              {combatLog.map((line, idx) => (
                <div key={idx} className="log-line">
                  {line}
                </div>
              ))}
            </div>
          </aside>
        )}

        {/* LILI RESOLVE_SIGNATURE_MODE MODAL */}
        {gameState.pendingSignatureChoice && (
          <div className="fdr-modal-backdrop" role="dialog" aria-modal="true">
            <div className="fdr-modal-box">
              <div className="modal-header-row">
                <img src={COMIC_ASSETS.lili} alt="Lili" className="modal-bust" />
                <div>
                  <div className="modal-kicker">
                    {gameState.pendingSignatureChoice.reason === 'tie'
                      ? 'SIMULTANEOUS ≤40% HP TIE'
                      : 'TURN 3 NATURAL SIGNATURE UNLOCK'}
                  </div>
                  <h2 className="modal-title">Choose Lili&apos;s First Signature Mode</h2>
                </div>
              </div>

              <p className="modal-desc">
                After casting, her Signature goes on a 3T cooldown and automatically switches to
                the opposite mode next time (merging into <strong>OVERDRIVE FINALE</strong> on
                Cast #3).
              </p>

              <div className="modal-mode-grid">
                {(
                  [
                    {
                      mode: 'manic_panic' as SelectableLiliMode,
                      title: 'MODE A: MANIC PANIC',
                      quote: '"Don\'t leave me alone in the pit!!"',
                      desc: '3E Fixed: Detonate all Combo Tags (+4 DMG/tag), Heal +7 HP & Adrenaline (+6 BLK now + +6 BLK next turn) to all allies, queue Terrified on teammates next turn.',
                      btnClass: 'is-emerald',
                    },
                    {
                      mode: 'crash_out_blast' as SelectableLiliMode,
                      title: 'MODE B: CRASH-OUT BLAST',
                      quote: '"BRO WHAT THE F—!!"',
                      desc: '3E D20: 6/9/12/15/18 AoE Sonic DMG + Detonate all Combo Tags (+4 DMG/tag) + apply Weakened (2 rd, -25% enemy intent DMG).',
                      btnClass: 'is-crimson',
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.mode}
                    id={`btn-choose-${opt.mode}`}
                    type="button"
                    className="mode-choice-card"
                    onClick={() =>
                      dispatchIntent({
                        type: 'RESOLVE_SIGNATURE_MODE',
                        unitId: gameState.pendingSignatureChoice!.unitId,
                        mode: opt.mode,
                      })
                    }
                  >
                    <div>
                      <div className="mode-card-title">{opt.title}</div>
                      <div className="mode-card-quote">{opt.quote}</div>
                      <div className="mode-card-desc">{opt.desc}</div>
                    </div>
                    <span className={`glass-btn ${opt.btnClass}`}>
                      UNLOCK {opt.title.replace('MODE A: ', '').replace('MODE B: ', '')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* VICTORY / DEFEAT OVERLAY */}
        {gameState.outcome !== 'ongoing' && (
          <div className="fdr-modal-backdrop" role="dialog" aria-modal="true">
            <div className="fdr-modal-box is-centered">
              <div
                className={`outcome-banner ${
                  gameState.outcome === 'victory' ? 'is-victory' : 'is-defeat'
                }`}
              >
                {gameState.outcome === 'victory'
                  ? 'QUARRY CLEARED — VICTORY'
                  : 'PARTY WIPED — DEFEAT'}
              </div>
              <p className="modal-desc">
                {gameState.outcome === 'victory'
                  ? `The Foreman collapsed on Turn ${gameState.turn}. Lili Ultimate Casts this run: ${gameState.ultimateCastCount}.`
                  : `The Foreman held the pit on Turn ${gameState.turn}. Wipe resets Lili's Ultimate Cast Count to 0.`}
              </p>
              <div className="outcome-actions">
                {gameState.outcome === 'victory' && (
                  <button
                    type="button"
                    className="glass-btn is-emerald"
                    onClick={handleNextFightKeepCasts}
                  >
                    NEXT FIGHT (KEEP CASTS = {gameState.ultimateCastCount})
                  </button>
                )}
                <button
                  type="button"
                  className="glass-btn is-crimson"
                  onClick={handleFullRematch}
                >
                  FULL REMATCH (RESET)
                </button>
              </div>
            </div>
          </div>
        )}
        {/* SLAY THE SPIRE CURVED DRAG-TO-TARGET ARROW & AOE DROP OVERLAY */}
        {dragState?.isDragging && (
          <div className="sts-drag-layer" aria-hidden="true">
            {dragState.isTargeted ? (
              (() => {
                const x0 = dragState.cardCenterX;
                const y0 = dragState.cardCenterY;
                const x1 = dragState.curX;
                const y1 = dragState.curY;
                const cx = (x0 + x1) / 2;
                const cy = Math.min(y0, y1) - Math.max(72, Math.abs(x1 - x0) * 0.24);
                const locked = dragState.hoveredUnitId !== null;
                const strokeColor = locked ? '#ff4d5a' : '#ffb703';
                const glowColor = locked
                  ? 'rgba(255, 77, 90, 0.85)'
                  : 'rgba(255, 183, 3, 0.75)';
                const tipAngle = (Math.atan2(y1 - cy, x1 - cx) * 180) / Math.PI;
                const segments = Array.from({ length: 12 }, (_, idx) => {
                  const t = 0.08 + idx * 0.072;
                  const mt = 1 - t;
                  const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
                  const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
                  const dx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
                  const dy = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
                  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
                  const scale = 0.55 + t * 0.65;
                  return { px, py, deg, scale, key: idx };
                });

                return (
                  <svg className="sts-arrow-svg">
                    <defs>
                      <filter id="stsArrowGlow" x="-30%" y="-30%" width="160%" height="160%">
                        <feDropShadow
                          dx="0"
                          dy="0"
                          stdDeviation="4"
                          floodColor={glowColor}
                        />
                      </filter>
                    </defs>
                    {/* Glowing Bézier guide spline */}
                    <path
                      d={`M ${x0} ${y0} Q ${cx} ${cy} ${x1} ${y1}`}
                      fill="none"
                      stroke={strokeColor}
                      strokeOpacity="0.45"
                      strokeWidth={locked ? '4.5' : '3.5'}
                      strokeDasharray="8 8"
                      filter="url(#stsArrowGlow)"
                    />
                    {/* Segmented Slay the Spire energy chevrons */}
                    {segments.map((s) => (
                      <polygon
                        key={s.key}
                        points="-6,-5 6,0 -6,5 -3,0"
                        fill={strokeColor}
                        transform={`translate(${s.px} ${s.py}) rotate(${s.deg}) scale(${s.scale})`}
                        filter="url(#stsArrowGlow)"
                      />
                    ))}
                    {/* Pulsing target-lock reticle when hovering a valid target */}
                    {locked && (
                      <g transform={`translate(${x1} ${y1})`} className="sts-lock-reticle">
                        <circle
                          r="24"
                          fill="rgba(255, 77, 90, 0.14)"
                          stroke="#ff4d5a"
                          strokeWidth="2.5"
                          strokeDasharray="10 6"
                        />
                        <circle r="14" fill="none" stroke="#ffd166" strokeWidth="1.5" />
                      </g>
                    )}
                    {/* Sharp arrowhead */}
                    <polygon
                      points="-14,-10 10,0 -14,10 -8,0"
                      fill={locked ? '#ff4d5a' : '#ffd166'}
                      stroke="#fff6d6"
                      strokeWidth="1.5"
                      transform={`translate(${x1} ${y1}) rotate(${tipAngle})`}
                      filter="url(#stsArrowGlow)"
                    />
                  </svg>
                );
              })()
            ) : (
              <div
                className={`sts-aoe-pill ${dragState.overArena ? 'is-ready' : ''}`}
                style={{
                  left: `${dragState.curX}px`,
                  top: `${dragState.curY - 26}px`,
                }}
              >
                <span className="sts-aoe-name">{dragState.def.name}</span>
                <span className="sts-aoe-hint">
                  {dragState.overArena ? 'RELEASE TO CAST' : 'DRAG INTO ARENA'}
                </span>
              </div>
            )}
          </div>
        )}
        {/* HOOK PULL CHAIN STREAK */}
        {chainStreak && (
          <div
            key={chainStreak.id}
            className="chain-streak"
            style={{
              left: `${chainStreak.x0}px`,
              top: `${chainStreak.y0}px`,
              width: `${chainStreak.len}px`,
              transform: `rotate(${chainStreak.angleDeg}deg)`,
            }}
            aria-hidden="true"
          />
        )}
        {/* CARD-CAST FLY-OUT WHOOSH TRAIL */}
        {castGhost && (
          <div
            key={castGhost.id}
            className="card-cast-ghost"
            style={{
              left: `${castGhost.startX}px`,
              top: `${castGhost.startY}px`,
              ['--ghost-dx' as string]: `${castGhost.dx}px`,
              ['--ghost-dy' as string]: `${castGhost.dy}px`,
              ['--ghost-accent' as string]: castGhost.accent,
            }}
            aria-hidden="true"
          >
            <span className="ghost-cost">{castGhost.cost}E</span>
            <span className="ghost-name">{castGhost.name}</span>
          </div>
        )}
      </main>
    </div>
  );
};
