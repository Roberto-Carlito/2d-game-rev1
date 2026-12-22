import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CardDef,
  D20Tier,
  GameState,
  PlayerIntent,
  SelectableLiliMode,
  SimEvent,
  UnitId,
  UnitState,
} from '../shared/contracts';
import { CARD_DEFS } from '../simulation/cards';
import {
  applyPlayerIntent,
  canPlayCard,
  canPlaySignature,
  computeHostileIntentDamage,
  createInitialGameState,
  getActiveSignatureCardDef,
  getUnit,
  hasBlocksActionsAndCleanses,
  isHighNoonTurn,
  isValidTargetForRule,
  startNextFight,
} from '../simulation/combat';
import { RngFn } from '../simulation/rng';
import { COMBO_TAG_STATUS_IDS, STATUS_META } from '../simulation/statusMeta';
import { COMIC_ASSETS } from './assets';
import { CardArtMedallion, D20DieSvg, EnergyPipSvg, ShieldIconSvg } from './ComicIcons';
import { sfx } from './sfx';

type SelectedPendingAction =
  | { kind: 'card'; actorId: UnitId; cardUid: string; def: CardDef }
  | { kind: 'signature'; actorId: UnitId; def: CardDef };

interface FloatingPopup {
  id: number;
  unitId: UnitId;
  text: string;
  tone: 'dmg' | 'block' | 'heal' | 'stagger';
}

interface CutsceneState {
  tag: string;
  kicker: string;
  headline: string;
  portrait: string;
  isFail?: boolean;
}

interface DiceDisplayState {
  roll: number;
  tier: D20Tier;
  label: string;
  seq: number;
}

const TIER_BRACKET_LABEL: Record<D20Tier, string> = {
  nat1: '1 = NAT1',
  oops: '2-6 = OOPS',
  solid: '7-14 = SOLID',
  big: '15-19 = BIG',
  nat20: '20 = NAT20',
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

function describeCutscene(tag: string): CutsceneState {
  switch (tag) {
    case 'cruel_sun_success':
      return {
        tag,
        kicker: 'MUMEI // HIGH NOON ULTIMATE',
        headline: 'CRUEL SUN — SOLAR ZENITH!',
        portrait: COMIC_ASSETS.mumei,
      };
    case 'cruel_sun_fail':
      return {
        tag,
        kicker: 'MUMEI // SOLAR BACKFIRE',
        headline: 'BLINDED BY THE RIND!',
        portrait: COMIC_ASSETS.mumei,
        isFail: true,
      };
    case 'gm_jump':
      return {
        tag,
        kicker: 'GM // VELVET SYNDICATE AUDIT',
        headline: 'NIG YOU GON GET JUMP!',
        portrait: COMIC_ASSETS.gm,
      };
    case 'lili_manic_panic':
      return {
        tag,
        kicker: "LILI // MODE A: DON'T LEAVE ME ALONE!",
        headline: 'MANIC PANIC HYSTERIA!',
        portrait: COMIC_ASSETS.lili,
      };
    case 'lili_crash_out':
      return {
        tag,
        kicker: 'LILI // MODE B: BRO WHAT THE F—!!',
        headline: 'CRASH-OUT SONIC BLAST!',
        portrait: COMIC_ASSETS.lili,
      };
    case 'lili_overdrive':
    default:
      return {
        tag,
        kicker: 'LILI // CAST #3 MERGED LIMIT BREAK',
        headline: 'OVERDRIVE FINALE... ZZZ!',
        portrait: COMIC_ASSETS.lili,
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
    case 'FLAW_AUTO_FIRED':
      return `FLAW! ${nameOf(ev.unitId)}'s ${ev.cardName} auto-fired for ${ev.damage} DMG!`;
    case 'ENEMY_STAGGERED':
      return `STAGGERED! ${nameOf(ev.enemyId)}'s ${ev.intentName} interrupted (${ev.reason})!`;
    case 'ENEMY_ACTION': {
      if (ev.blockGained !== undefined) {
        return `${nameOf(ev.enemyId)} used ${ev.intentName} (+${ev.blockGained} BLK).`;
      }
      return `${nameOf(ev.enemyId)} used ${ev.intentName} (${ev.effectiveDamage ?? 0} DMG).`;
    }
    case 'SHAKE_AWAKE':
      return `${nameOf(ev.actorId)} shook ${nameOf(ev.targetId)} awake (+${ev.energyRefunded}E)!`;
    case 'SIGNATURE_UNLOCKED':
      return `${nameOf(ev.unitId)} unlocked ${ev.mode.replace(/_/g, ' ').toUpperCase()}!`;
    case 'SIGNATURE_CHOICE_REQUIRED':
      return `${nameOf(ev.unitId)} signature unlocked (${ev.reason}) — choose a mode!`;
    case 'COMATOSE_WAKE_CHECK':
      return `${nameOf(ev.unitId)} Comatose Wake Roll: ${ev.roll} (${ev.tier.toUpperCase()}) -> ${
        ev.wokeCleanly ? 'WOKE CLEANLY!' : 'DROWSY (-1E)'
      }`;
    case 'TURN_STARTED':
      return `--- TURN ${ev.turn} START${ev.turn % 5 === 3 ? ' [HIGH NOON]' : ''} ---`;
  }
}

export const App: React.FC = () => {
  const [gameState, setGameState] = useState<GameState>(() => createInitialGameState());
  const [selectedHeroId, setSelectedHeroId] = useState<UnitId>('unit.mumei');
  const [pendingAction, setPendingAction] = useState<SelectedPendingAction | null>(null);
  const [inspectedCard, setInspectedCard] = useState<CardDef | null>(null);
  const [combatLog, setCombatLog] = useState<string[]>([
    '--- TURN 1 START --- Stagger Haymaker with Marked + Scorched!',
  ]);
  const [showLog, setShowLog] = useState<boolean>(false);
  const [showDebug, setShowDebug] = useState<boolean>(false);
  const [forcedTier, setForcedTier] = useState<D20Tier | 'random'>('random');
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(true);
  const [lock16x9, setLock16x9] = useState<boolean>(true);

  // Visual presentation animations (all timers canceled cleanly on Reset/Rematch!)
  const [diceWidget, setDiceWidget] = useState<DiceDisplayState | null>(null);
  const [cutscene, setCutscene] = useState<CutsceneState | null>(null);
  const [floaters, setFloaters] = useState<FloatingPopup[]>([]);
  const [entityAnim, setEntityAnim] = useState<Record<UnitId, string>>({});
  const [bossBark, setBossBark] = useState<string>('"NO BREAKS IN MY QUARRY!"');

  const timersRef = useRef<Set<number>>(new Set());
  const popupSeqRef = useRef<number>(1);
  const diceSeqRef = useRef<number>(1);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current.clear();
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
  }, []);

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

  const triggerPresentationForTransition = useCallback(
    (prev: GameState, next: GameState) => {
      if (next === prev) return;

      // Append logs
      if (next.recentEvents.length > 0) {
        const lines = next.recentEvents.map((e) => formatSimEventLog(e, next));
        setCombatLog((old) => [...lines.reverse(), ...old].slice(0, 45));
      }

      // Diff HP & Block to spawn crisp comic floating popups
      const newFloaters: FloatingPopup[] = [];
      const nextAnims: Record<UnitId, string> = {};

      for (const nextU of next.units) {
        const prevU = prev.units.find((u) => u.id === nextU.id);
        if (!prevU) continue;
        const hpDelta = nextU.hp - prevU.hp;
        const blkDelta = nextU.block - prevU.block;

        if (hpDelta < 0) {
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            text: `${hpDelta} HP`,
            tone: 'dmg',
          });
          nextAnims[nextU.id] = 'anim-hit-shake';
        } else if (hpDelta > 0) {
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            text: `+${hpDelta} HP`,
            tone: 'heal',
          });
        } else if (blkDelta > 0 && next.turn === prev.turn) {
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: nextU.id,
            text: `+${blkDelta} BLK`,
            tone: 'block',
          });
        }
      }

      // Inspect events for directional lunges, D20 dice widget, cutscenes, and boss barks
      for (const ev of next.recentEvents) {
        if (ev.type === 'CARD_RESOLVED') {
          nextAnims[ev.actorId] = 'anim-lunge-up';
          if (ev.roll !== undefined && ev.tier) {
            const isHigh = ev.tier === 'big' || ev.tier === 'nat20';
            const isFail = ev.tier === 'nat1';
            sfx.diceRoll(isHigh, isFail);
            setDiceWidget({
              roll: ev.roll,
              tier: ev.tier,
              label: ev.cardName,
              seq: diceSeqRef.current++,
            });
          } else {
            sfx.cardSnap();
          }
          if (ev.cutsceneTag) {
            sfx.cutsceneSlash();
            setCutscene(describeCutscene(ev.cutsceneTag));
            scheduleTimer(() => setCutscene(null), 1200);
          }
        } else if (ev.type === 'COMATOSE_WAKE_CHECK') {
          sfx.diceRoll(ev.wokeCleanly, !ev.wokeCleanly);
          setDiceWidget({
            roll: ev.roll,
            tier: ev.tier,
            label: 'WAKE CHECK',
            seq: diceSeqRef.current++,
          });
        } else if (ev.type === 'ENEMY_STAGGERED') {
          sfx.shieldClang();
          newFloaters.push({
            id: popupSeqRef.current++,
            unitId: ev.enemyId,
            text: 'STAGGERED!',
            tone: 'stagger',
          });
          nextAnims[ev.enemyId] = 'anim-hit-shake';
          setBossBark('"ARGH— MY RIG JAMMED?!"');
        } else if (ev.type === 'ENEMY_ACTION') {
          sfx.heavySlam();
          nextAnims[ev.enemyId] = 'anim-slam-down';
          if (ev.blockGained) {
            setBossBark('"IRON PLATES LOCKED!"');
          } else {
            setBossBark('"EAT QUARRY STEEL!"');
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
          if (ev.turn % 5 === 3) {
            setBossBark('"HIGH NOON?! WATCH THAT KNIGHT..."');
          }
        }
      }

      if (newFloaters.length > 0) {
        setFloaters((old) => [...old, ...newFloaters]);
        const idsToRemove = new Set(newFloaters.map((f) => f.id));
        scheduleTimer(() => {
          setFloaters((old) => old.filter((f) => !idsToRemove.has(f.id)));
        }, 920);
      }

      if (Object.keys(nextAnims).length > 0) {
        setEntityAnim(nextAnims);
        scheduleTimer(() => setEntityAnim({}), 420);
      }
    },
    [scheduleTimer]
  );

  const dispatchIntent = useCallback(
    (intent: PlayerIntent) => {
      setGameState((prev) => {
        const next = applyPlayerIntent(prev, intent, getActiveRng());
        if (next !== prev) {
          triggerPresentationForTransition(prev, next);
        }
        return next;
      });
      setPendingAction(null);
    },
    [getActiveRng, triggerPresentationForTransition]
  );

  // Full Rematch / Reset (clears timers, recentEvents, pendingSignatureChoice, ultimateCastCount -> 0)
  const handleFullRematch = useCallback(() => {
    clearAllTimers();
    setPendingAction(null);
    setDiceWidget(null);
    setCutscene(null);
    setFloaters([]);
    setEntityAnim({});
    setInspectedCard(null);
    const fresh = createInitialGameState();
    fresh.recentEvents = [];
    setGameState(fresh);
    setSelectedHeroId('unit.mumei');
    setBossBark('"ROUND ONE! BACK TO THE PIT!"');
    setCombatLog(['--- FULL REMATCH (ultimateCastCount = 0) ---']);
  }, [clearAllTimers]);

  // Next Fight in Run (persists ultimateCastCount across fights, resets per-fight comatose/drowsy/cooldowns)
  const handleNextFightKeepCasts = useCallback(() => {
    clearAllTimers();
    setPendingAction(null);
    setDiceWidget(null);
    setCutscene(null);
    setFloaters([]);
    setEntityAnim({});
    setInspectedCard(null);
    setGameState((prev) => {
      const next = startNextFight(prev);
      next.recentEvents = [];
      setCombatLog([
        `--- NEXT FIGHT IN RUN (persisted ultimateCastCount = ${next.ultimateCastCount}) ---`,
      ]);
      return next;
    });
    setSelectedHeroId('unit.mumei');
    setBossBark('"ANOTHER SHIFT?! BRING IT!"');
  }, [clearAllTimers]);

  // Ready all living party heroes sequentially in one smooth step
  const handleEndPartyTurn = useCallback(() => {
    setPendingAction(null);
    setGameState((prev) => {
      let cur = prev;
      const rng = getActiveRng();
      for (const u of cur.units) {
        if (u.faction === 'party' && u.hp > 0 && !u.ready) {
          cur = applyPlayerIntent(cur, { type: 'SET_READY', unitId: u.id, ready: true }, rng);
        }
      }
      if (cur !== prev) {
        triggerPresentationForTransition(prev, cur);
      }
      return cur;
    });
  }, [getActiveRng, triggerPresentationForTransition]);

  // Keep selectedHeroId pointing at a living hero if possible
  const activeHero = useMemo(() => {
    const current = getUnit(gameState, selectedHeroId);
    if (current && current.faction === 'party') return current;
    return gameState.units.find((u) => u.faction === 'party')!;
  }, [gameState, selectedHeroId]);

  const boss = useMemo(
    () => gameState.units.find((u) => u.faction === 'hostile')!,
    [gameState]
  );

  // Crescent visual arrangement: Left = GM, Center-Front = Mumei, Right = Lili
  const crescentHeroes = useMemo(() => {
    const gm = getUnit(gameState, 'unit.gm')!;
    const mumei = getUnit(gameState, 'unit.mumei')!;
    const lili = getUnit(gameState, 'unit.lili')!;
    return [
      { unit: gm, roleClass: 'slot-wing' },
      { unit: mumei, roleClass: 'slot-center' },
      { unit: lili, roleClass: 'slot-wing' },
    ];
  }, [gameState]);

  const liliUnit = getUnit(gameState, 'unit.lili')!;
  const liliIsStandardDrowsy =
    liliUnit.hp > 0 &&
    (liliUnit.statuses['status.drowsy'] ?? 0) > 0 &&
    !hasBlocksActionsAndCleanses(liliUnit);

  const isHighNoon = isHighNoonTurn(gameState.turn, { mod: 5, rem: 3 });

  // Card click handler: immediate cast for self/all_enemies/all_allies; target selection for enemy/ally/other_ally
  const handleCardClick = (actor: UnitState, cardUid: string, def: CardDef) => {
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
      if (!pendingAction) return false;
      const actor = getUnit(gameState, pendingAction.actorId);
      if (!actor) return false;
      return isValidTargetForRule(gameState, actor, pendingAction.def.targetRule, candidateId)
        .valid;
    },
    [gameState, pendingAction]
  );

  const handleUnitClicked = (unit: UnitState) => {
    if (pendingAction && isUnitValidPendingTarget(unit.id)) {
      if (pendingAction.kind === 'card') {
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

    if (unit.faction === 'party') {
      setPendingAction(null);
      setSelectedHeroId(unit.id);
    }
  };

  // =========================================================================
  // DEBUG / PLAYTEST #1 SHORTCUTS (Section 10)
  // =========================================================================
  const debugJumpToTurn3 = () => {
    setPendingAction(null);
    setGameState((prev) => {
      const next = structuredClone(prev);
      next.turn = 3;
      const foreman = getUnit(next, 'enemy.foreman')!;
      foreman.intentIndex = 2; // Brace the Rig
      foreman.block = 10;
      const mumei = getUnit(next, 'unit.mumei')!;
      if (!mumei.hand.some((c) => c.defId === 'card.cruel_sun')) {
        const fromDraw = mumei.drawPile.findIndex((c) => c.defId === 'card.cruel_sun');
        if (fromDraw >= 0) {
          mumei.hand.push(mumei.drawPile.splice(fromDraw, 1)[0]);
        } else {
          mumei.hand.push({ uid: `debug::cruel_sun::${next.nextCardSeq++}`, defId: 'card.cruel_sun' });
        }
      }
      const gm = getUnit(next, 'unit.gm')!;
      if (gm.pinnedSignature) gm.pinnedSignature.cooldown = 0;
      if (!gm.hand.some((c) => c.defId === 'card.syndicate_shakedown')) {
        gm.hand.push({ uid: `debug::shakedown::${next.nextCardSeq++}`, defId: 'card.syndicate_shakedown' });
      }
      const lili = getUnit(next, 'unit.lili')!;
      if (lili.pinnedSignature) {
        lili.pinnedSignature.cooldown = 0;
        if (!lili.pinnedSignature.unlockedMode && next.ultimateCastCount === 0) {
          next.pendingSignatureChoice = { unitId: 'unit.lili', reason: 'natural_unlock' };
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

  const debugDropLowHp = (mode: 'ally' | 'lili' | 'tie') => {
    setPendingAction(null);
    setGameState((prev) => {
      const next = structuredClone(prev);
      const gm = getUnit(next, 'unit.gm')!;
      const lili = getUnit(next, 'unit.lili')!;
      if (mode === 'ally' || mode === 'tie') gm.hp = 10; // <= 14 (40% of 36)
      if (mode === 'lili' || mode === 'tie') lili.hp = 10; // <= 12 (40% of 32)

      if (next.ultimateCastCount === 0 && lili.pinnedSignature && !lili.pinnedSignature.unlockedMode) {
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
  // BOSS INTENT TELEGRAPH COMPUTATION
  // =========================================================================
  const bossIntentInfo = useMemo(() => {
    const intents = boss.intents ?? [];
    const idx = (boss.intentIndex ?? 0) % intents.length;
    const intent = intents[idx];
    if (!intent) return null;

    const effDmg =
      intent.telegraph.baseAmount !== undefined
        ? computeHostileIntentDamage(boss, intent.telegraph.baseAmount)
        : undefined;

    const hasMrk = (boss.statuses['status.marked'] ?? 0) > 0;
    const hasScr = (boss.statuses['status.scorched'] ?? 0) > 0;
    const willStagger =
      intent.interruptIf !== undefined &&
      intent.interruptIf.every((s) => (boss.statuses[s] ?? 0) > 0);

    const livingParty = gameState.units.filter((u) => u.faction === 'party' && u.hp > 0);
    const lowestAlly =
      livingParty.length > 0 ? [...livingParty].sort((a, b) => a.hp - b.hp)[0] : undefined;
    const protector =
      lowestAlly &&
      livingParty.find((u) => u.armedReactions.some((r) => r.protectedAllyId === lowestAlly.id));

    return {
      intent,
      effDmg,
      hasMrk,
      hasScr,
      willStagger,
      lowestAlly,
      protector,
    };
  }, [boss, gameState.units]);

  const activeBossComboTags = COMBO_TAG_STATUS_IDS.filter(
    (s) => (boss.statuses[s] ?? 0) > 0
  );

  return (
    <div className="fdr-shell">
      <main className={`fdr-board ${lock16x9 ? 'mode-16x9' : ''}`}>
        {/* TOP HUD BAR */}
        <header className="fdr-topbar">
          <div className="fdr-brand">
            <h1 className="fdr-title-stamp" style={{ margin: 0 }}>
              FACED DICE RPG v0.1
            </h1>
            <span className={`fdr-turn-pill ${isHighNoon ? 'high-noon' : ''}`}>
              TURN {gameState.turn} {isHighNoon ? '// HIGH NOON' : ''}
            </span>
            <span
              className="fdr-turn-pill"
              style={{ backgroundColor: 'var(--bg-desk)', color: 'var(--text-muted-dark)' }}
              title="Lili's Ultimate Cast Count in this Run (Cast #3 merges into Overdrive Finale)"
            >
              LILI ULTS: {gameState.ultimateCastCount}/2
            </span>
          </div>

          <div className="fdr-top-actions">
            <button
              id="btn-toggle-sfx"
              type="button"
              className="comic-btn btn-dark"
              onClick={() => {
                const next = !sfxEnabled;
                sfx.enabled = next;
                setSfxEnabled(next);
              }}
            >
              SFX: {sfxEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              id="btn-toggle-aspect"
              type="button"
              className="comic-btn btn-dark"
              onClick={() => setLock16x9((v) => !v)}
            >
              VIEW: {lock16x9 ? '16:9' : 'FIT'}
            </button>
            <button
              id="btn-toggle-log"
              type="button"
              className="comic-btn btn-dark"
              onClick={() => setShowLog((v) => !v)}
            >
              LOG ({combatLog.length})
            </button>
            <button
              id="btn-toggle-debug"
              type="button"
              className={`comic-btn ${showDebug ? 'btn-sun' : 'btn-dark'}`}
              onClick={() => setShowDebug((v) => !v)}
            >
              PLAYTEST BAR
            </button>
            <button
              id="btn-rematch"
              type="button"
              className="comic-btn btn-stamp"
              onClick={handleFullRematch}
            >
              REMATCH / RESET
            </button>
          </div>
        </header>

        {/* COLLAPSED SECTION 10 PLAYTEST / DEBUG BAR */}
        {showDebug && (
          <section className="fdr-debug-bar" aria-label="Playtest Debug Controls">
            <strong style={{ color: 'var(--accent-sun)' }}>D20 ROLL:</strong>
            {(['random', 'nat1', 'oops', 'solid', 'big', 'nat20'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`comic-btn ${forcedTier === t ? 'btn-sun' : 'btn-dark'}`}
                onClick={() => setForcedTier(t)}
              >
                {t.toUpperCase()}
              </button>
            ))}
            <span style={{ color: 'var(--text-muted-dark)' }}>|</span>
            <button type="button" className="comic-btn btn-sun" onClick={debugJumpToTurn3}>
              JUMP T3 (HIGH NOON + 10 BLK)
            </button>
            <button type="button" className="comic-btn" onClick={() => debugDropLowHp('ally')}>
              ALLY &lt;=40% (MANIC)
            </button>
            <button type="button" className="comic-btn" onClick={() => debugDropLowHp('lili')}>
              LILI &lt;=40% (CRASH-OUT)
            </button>
            <button type="button" className="comic-btn" onClick={() => debugDropLowHp('tie')}>
              &lt;=40% TIE MODAL
            </button>
            <button type="button" className="comic-btn btn-heal" onClick={handleNextFightKeepCasts}>
              NEXT FIGHT (KEEP CASTS)
            </button>
          </section>
        )}

        {/* QUARRY ARENA STAGE */}
        <section
          className="fdr-arena"
          style={{ backgroundImage: `url(${COMIC_ASSETS.backdrop})` }}
        >
          {/* OVERHEAD D20 ROLL WIDGET */}
          {diceWidget && (
            <div className="d20-widget" key={diceWidget.seq}>
              <D20DieSvg roll={diceWidget.roll} tier={diceWidget.tier} size={58} />
              <div className="d20-meta">
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11px',
                    color: 'var(--text-muted-dark)',
                  }}
                >
                  {diceWidget.label}
                </span>
                <span className={`d20-tier-stamp tier-${diceWidget.tier}`}>
                  {TIER_BRACKET_LABEL[diceWidget.tier]}
                </span>
              </div>
            </div>
          )}

          {/* FULL-WIDTH COMIC CUT-IN BANNER */}
          {cutscene && (
            <div className={`cutscene-banner ${cutscene.isFail ? 'is-fail' : ''}`}>
              <img src={cutscene.portrait} alt="" className="cutscene-portrait" />
              <div className="cutscene-text-col">
                <span className="cutscene-kicker">{cutscene.kicker}</span>
                <span className="cutscene-headline">{cutscene.headline}</span>
              </div>
            </div>
          )}

          {/* BOSS ZONE (TOP ~42%) */}
          <div className="fdr-boss-zone">
            <div
              id="entity-foreman"
              className={`fdr-boss-stage ${
                isUnitValidPendingTarget(boss.id) ? 'targetable' : ''
              } ${entityAnim[boss.id] ?? ''}`}
              onClick={() => handleUnitClicked(boss)}
              onDragOver={(e) => {
                if (isUnitValidPendingTarget(boss.id)) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleUnitClicked(boss);
              }}
            >
              {floaters
                .filter((f) => f.unitId === boss.id)
                .map((f) => (
                  <div key={f.id} className={`comic-floater floater-${f.tone}`}>
                    {f.text}
                  </div>
                ))}
              <img
                src={SPRITE_BY_UNIT[boss.id]}
                alt={boss.name}
                className="fdr-boss-sprite standee-img"
              />
              <div className="fdr-floor-shadow" />
            </div>

            <div className="fdr-boss-hud">
              <div className="fdr-boss-header">
                <span className="fdr-boss-name">{boss.name}</span>
                <span className="fdr-prov-tag">[140 HP PROVISIONAL]</span>
              </div>

              <div className="hp-bar-track">
                <div
                  className="hp-bar-fill"
                  style={{ width: `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%` }}
                />
                <div className="hp-bar-label">
                  <span>
                    {boss.hp} / {boss.maxHp} HP
                  </span>
                  {boss.block > 0 && <span>+{boss.block} BLK</span>}
                </div>
              </div>

              {/* Boss Status Badges & Combo Tag Counter */}
              <div className="status-row">
                {boss.block > 0 && (
                  <span className="status-badge is-block">
                    <ShieldIconSvg size={12} /> BLK {boss.block}
                  </span>
                )}
                {Object.entries(boss.statuses)
                  .filter(([, v]) => v > 0)
                  .map(([sid, stacks]) => {
                    const meta = STATUS_META[sid];
                    return (
                      <span
                        key={sid}
                        className={`status-badge ${meta?.comboTag ? 'is-combo' : 'is-debuff'}`}
                        title={meta ? `${meta.name}: ${meta.description}` : sid}
                      >
                        {meta?.shortCode ?? sid} {stacks}
                      </span>
                    );
                  })}
                {activeBossComboTags.length > 0 && (
                  <span
                    className="status-badge"
                    style={{ backgroundColor: 'var(--bg-desk)', color: 'var(--accent-sun)' }}
                    title="Active unique Combo Tags for Lili's +4/tag Detonation"
                  >
                    TAGS {activeBossComboTags.length}/4 (+{activeBossComboTags.length * 4})
                  </span>
                )}
              </div>

              {/* Boss Intent Telegraph Ticket */}
              {bossIntentInfo && (
                <div
                  className={`intent-ticket ${bossIntentInfo.willStagger ? 'stagger-ready' : ''}`}
                >
                  <div className="intent-top">
                    <span>NEXT: {bossIntentInfo.intent.name}</span>
                    {bossIntentInfo.willStagger ? (
                      <span style={{ color: 'var(--accent-stamp)' }}>WILL STAGGER (0 DMG)!</span>
                    ) : bossIntentInfo.effDmg !== undefined ? (
                      <span>
                        {bossIntentInfo.effDmg !== bossIntentInfo.intent.telegraph.baseAmount
                          ? `${bossIntentInfo.intent.telegraph.baseAmount} -> ${bossIntentInfo.effDmg} DMG`
                          : `${bossIntentInfo.effDmg} DMG`}
                      </span>
                    ) : (
                      <span>+10 BLK</span>
                    )}
                  </div>
                  <div className="intent-sub">
                    <span>{bossIntentInfo.intent.telegraph.label}</span>
                    {bossIntentInfo.intent.id === 'intent.haymaker' && (
                      <span>
                        [MRK:{bossIntentInfo.hasMrk ? 'OK' : '--'} | SCR:
                        {bossIntentInfo.hasScr ? 'OK' : '--'}]
                      </span>
                    )}
                    {bossIntentInfo.intent.id === 'intent.rivet_slam' &&
                      bossIntentInfo.lowestAlly && (
                        <span>
                          -&gt; {bossIntentInfo.lowestAlly.name.toUpperCase()}
                          {bossIntentInfo.protector
                            ? ` (GUARDED BY ${bossIntentInfo.protector.name.toUpperCase()})`
                            : ''}
                        </span>
                      )}
                  </div>
                </div>
              )}
            </div>

            <div className="boss-bark-bubble">{bossBark}</div>
          </div>

          {/* PARTY CRESCENT (BOTTOM ~58%) */}
          <div className="fdr-party-crescent">
            {crescentHeroes.map(({ unit, roleClass }) => {
              const isSelected = activeHero.id === unit.id;
              const isTargetable = isUnitValidPendingTarget(unit.id);
              const isComatose = hasBlocksActionsAndCleanses(unit);
              const sig = unit.pinnedSignature;
              const sigCardDef = getActiveSignatureCardDef(unit);
              const sigPlayCheck = canPlaySignature(gameState, unit.id);
              const tempoStacks = unit.statuses['status.lullaby_tempo'] ?? 0;

              // Can this hero shake Lili awake right now?
              const canThisHeroShakeLili =
                liliIsStandardDrowsy &&
                unit.id !== liliUnit.id &&
                unit.hp > 0 &&
                !unit.ready &&
                !isComatose;

              return (
                <div
                  key={unit.id}
                  id={`entity-${unit.id}`}
                  className={`hero-slot ${roleClass} ${isSelected ? 'is-selected' : ''} ${
                    isTargetable ? 'is-targetable' : ''
                  } ${unit.hp <= 0 ? 'is-dead' : ''} ${entityAnim[unit.id] ?? ''}`}
                  onClick={() => handleUnitClicked(unit)}
                  onDragOver={(e) => {
                    if (isTargetable) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleUnitClicked(unit);
                  }}
                >
                  <div className="hero-sprite-wrap">
                    {floaters
                      .filter((f) => f.unitId === unit.id)
                      .map((f) => (
                        <div key={f.id} className={`comic-floater floater-${f.tone}`}>
                          {f.text}
                        </div>
                      ))}
                    <img
                      src={SPRITE_BY_UNIT[unit.id]}
                      alt={unit.name}
                      className="hero-sprite standee-img"
                    />
                  </div>

                  <div className="hero-plate">
                    <div className="hero-plate-top">
                      <span className="hero-name">{unit.name}</span>
                      <div className="energy-pips" title={`${unit.energy} Energy`}>
                        {Array.from({ length: Math.max(unit.maxEnergy, unit.energy) }).map(
                          (_, idx) => (
                            <EnergyPipSvg
                              key={idx}
                              filled={idx < unit.energy}
                              overcharged={idx >= 3}
                              size={13}
                            />
                          )
                        )}
                      </div>
                    </div>

                    {/* HP Bar */}
                    <div className="hp-bar-track" style={{ height: '17px' }}>
                      <div
                        className={`hp-bar-fill ally-hp ${
                          unit.hp <= Math.floor(unit.maxHp * 0.4) ? 'low-hp' : ''
                        }`}
                        style={{ width: `${Math.max(0, (unit.hp / unit.maxHp) * 100)}%` }}
                      />
                      <div className="hp-bar-label">
                        <span>
                          {unit.hp}/{unit.maxHp}
                        </span>
                        <span>{unit.energy}E</span>
                      </div>
                    </div>

                    {/* Status & Block Badges */}
                    <div className="status-row">
                      {unit.block > 0 && (
                        <span className="status-badge is-block">
                          <ShieldIconSvg size={11} /> BLK {unit.block}
                        </span>
                      )}
                      {unit.id === 'unit.lili' && (
                        <span
                          className={`status-badge ${tempoStacks >= 2 ? 'is-combo' : ''}`}
                          title="Lullaby Tempo: At 3/3 on turn start, consumes 3 for +1E & +4 BLK to Lili & lowest-HP ally"
                        >
                          TMP {tempoStacks}/3
                        </span>
                      )}
                      {unit.armedReactions.map((r, i) => {
                        const guarded = getUnit(gameState, r.protectedAllyId);
                        return (
                          <span key={i} className="status-badge is-block">
                            GUARD:{guarded?.name.toUpperCase()}
                          </span>
                        );
                      })}
                      {unit.pendingTerrified && (
                        <span
                          className="status-badge is-debuff"
                          title="Terrified queued for next turn (-2 DMG per attack hit)"
                        >
                          NEXT:TRR
                        </span>
                      )}
                      {(unit.nextTurnBonusEnergy ?? 0) > 0 && (
                        <span className="status-badge is-buff">
                          +{unit.nextTurnBonusEnergy}E NEXT
                        </span>
                      )}
                      {Object.entries(unit.statuses)
                        .filter(([sid, v]) => v > 0 && sid !== 'status.lullaby_tempo')
                        .map(([sid, stacks]) => {
                          const meta = STATUS_META[sid];
                          return (
                            <span
                              key={sid}
                              className={`status-badge ${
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

                    {/* Pinned Signature / 0E Shake Awake / Ready Controls */}
                    <div className="hero-special-row" onClick={(e) => e.stopPropagation()}>
                      {sig && (
                        <button
                          type="button"
                          className={`sig-btn ${sigPlayCheck.ok ? 'sig-ready' : ''} ${
                            pendingAction?.kind === 'signature' &&
                            pendingAction.actorId === unit.id
                              ? 'sig-selected'
                              : ''
                          }`}
                          disabled={!sigPlayCheck.ok}
                          onClick={(e) => handleSignatureClick(unit, e)}
                          title={
                            sigCardDef
                              ? `${sigCardDef.name} (${sigCardDef.cost}E): ${sigCardDef.summary}`
                              : sigPlayCheck.reason
                          }
                        >
                          {sig.cooldown > 0
                            ? `SIG: ${sig.cooldown}T CD`
                            : sigCardDef
                              ? `${sigCardDef.name} [${sigCardDef.cost}E]`
                              : 'SIG: LOCKED'}
                        </button>
                      )}

                      {canThisHeroShakeLili && (
                        <button
                          type="button"
                          className="comic-btn btn-sun"
                          style={{ padding: '2px 6px', fontSize: '11px' }}
                          onClick={() =>
                            dispatchIntent({
                              type: 'SHAKE_AWAKE',
                              actorId: unit.id,
                              targetId: liliUnit.id,
                            })
                          }
                        >
                          0E SHAKE LILI
                        </button>
                      )}

                      {unit.hp > 0 && (
                        <button
                          type="button"
                          className={`comic-btn ${unit.ready ? 'btn-heal' : 'btn-dark'}`}
                          style={{ padding: '2px 6px', fontSize: '11px' }}
                          onClick={() =>
                            dispatchIntent({
                              type: 'SET_READY',
                              unitId: unit.id,
                              ready: !unit.ready,
                            })
                          }
                        >
                          {unit.ready ? 'READY [OK]' : 'READY?'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ACTIVE HERO HAND TRAY */}
        <section className="fdr-hand-dock" aria-label="Active Hero Hand Tray">
          <div className="fdr-hand-header">
            <div className="hero-tabs">
              {gameState.units
                .filter((u) => u.faction === 'party')
                .map((u) => (
                  <button
                    key={u.id}
                    id={`tab-${u.id}`}
                    type="button"
                    className={`hero-tab ${activeHero.id === u.id ? 'active' : ''} ${
                      u.ready ? 'is-ready-tab' : ''
                    }`}
                    onClick={() => {
                      setPendingAction(null);
                      setSelectedHeroId(u.id);
                    }}
                  >
                    <span>{u.name}</span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                      {u.hp <= 0 ? 'KO' : `${u.energy}E | ${u.hand.length}C`}
                      {u.ready ? ' [RDY]' : ''}
                    </span>
                  </button>
                ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '11px',
                  color: 'var(--text-muted-dark)',
                }}
              >
                DRAW:{activeHero.drawPile.length} | DISC:{activeHero.discardPile.length} | EXH:
                {activeHero.exhaustPile.length}
              </span>

              {liliIsStandardDrowsy &&
                activeHero.id !== liliUnit.id &&
                activeHero.hp > 0 &&
                !activeHero.ready &&
                !hasBlocksActionsAndCleanses(activeHero) && (
                  <button
                    id="btn-tray-shake-awake"
                    type="button"
                    className="comic-btn btn-sun"
                    onClick={() =>
                      dispatchIntent({
                        type: 'SHAKE_AWAKE',
                        actorId: activeHero.id,
                        targetId: liliUnit.id,
                      })
                    }
                  >
                    0E SHAKE AWAKE LILI (+1E)
                  </button>
                )}

              {hasBlocksActionsAndCleanses(liliUnit) && activeHero.id !== liliUnit.id && (
                <span
                  className="status-badge is-debuff"
                  title="Comatose cannot be dispelled or shaken awake until wake roll"
                >
                  LILI COMATOSE [SHAKE LOCKED]
                </span>
              )}

              {activeHero.hp > 0 && (
                <button
                  id="btn-active-ready"
                  type="button"
                  className={`comic-btn ${activeHero.ready ? 'btn-heal' : ''}`}
                  onClick={() =>
                    dispatchIntent({
                      type: 'SET_READY',
                      unitId: activeHero.id,
                      ready: !activeHero.ready,
                    })
                  }
                >
                  {activeHero.ready ? `${activeHero.name}: UNREADY` : `MARK ${activeHero.name} READY`}
                </button>
              )}

              <button
                id="btn-end-party-turn"
                type="button"
                className="comic-btn btn-stamp"
                disabled={gameState.outcome !== 'ongoing'}
                onClick={handleEndPartyTurn}
              >
                END TURN (ALL READY)
              </button>
            </div>
          </div>

          {/* TARGETING BAR (with 1-tap target buttons for effortless phone play!) */}
          {pendingAction && (
            <div className="targeting-banner">
              <span>
                SELECT TARGET FOR {pendingAction.def.name} ({pendingAction.def.cost}E) — TAP IN
                ARENA OR PICK:
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {gameState.units
                  .filter((u) => isUnitValidPendingTarget(u.id))
                  .map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className="comic-btn btn-dark"
                      onClick={() => handleUnitClicked(u)}
                    >
                      TARGET: {u.name}
                    </button>
                  ))}
                <button
                  type="button"
                  className="comic-btn"
                  onClick={() => setPendingAction(null)}
                >
                  CANCEL
                </button>
              </div>
            </div>
          )}

          {/* STABLE-HEIGHT CARD TIER INSPECTOR STRIP (zero hover layout shift!) */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '4px 10px',
              minHeight: '23px',
              padding: '3px 8px',
              backgroundColor: 'var(--bg-desk)',
              border: 'var(--border-thin)',
              fontFamily: 'var(--font-mono)',
              fontSize: '11px',
            }}
          >
            {inspectedCard && inspectedCard.tierSummaries ? (
              <>
                <strong style={{ color: 'var(--accent-sun)' }}>
                  {inspectedCard.name.toUpperCase()} D20:
                </strong>
                <span>[1] {inspectedCard.tierSummaries.nat1}</span>
                <span>[2-6] {inspectedCard.tierSummaries.oops}</span>
                <span>[7-14] {inspectedCard.tierSummaries.solid}</span>
                <span>[15-19] {inspectedCard.tierSummaries.big}</span>
                <span>[20] {inspectedCard.tierSummaries.nat20}</span>
              </>
            ) : inspectedCard ? (
              <>
                <strong style={{ color: 'var(--accent-sun)' }}>
                  {inspectedCard.name.toUpperCase()} (FIXED):
                </strong>
                <span>{inspectedCard.summary}</span>
              </>
            ) : (
              <span style={{ color: 'var(--text-muted-dark)' }}>
                HOVER OR TAP ANY CARD TO INSPECT EXACT D20 TIER BRACKETS (1 | 2-6 | 7-14 | 15-19 | 20)
              </span>
            )}
          </div>

          {/* PARCHMENT HAND CARDS */}
          <div className="fdr-cards-rail">
            {activeHero.hand.length === 0 ? (
              <div
                style={{
                  margin: 'auto',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '13px',
                  color: 'var(--text-muted-dark)',
                }}
              >
                {activeHero.hp <= 0
                  ? `${activeHero.name} is knocked out.`
                  : 'No cards left in hand — toggle READY or switch hero!'}
              </div>
            ) : (
              activeHero.hand.map((inst) => {
                const def = CARD_DEFS[inst.defId];
                if (!def) return null;
                const playCheck = canPlayCard(gameState, activeHero.id, inst.uid);
                const isSelected =
                  pendingAction?.kind === 'card' && pendingAction.cardUid === inst.uid;
                const isFlaw = def.type === 'flaw';
                const lockedHighNoon =
                  def.highNoonOnly !== undefined &&
                  !isHighNoonTurn(gameState.turn, def.highNoonOnly);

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
                    key={inst.uid}
                    id={`card-${inst.uid}`}
                    draggable={playCheck.ok}
                    onDragStart={() => {
                      setInspectedCard(def);
                      if (playCheck.ok) {
                        if (
                          def.targetRule === 'enemy' ||
                          def.targetRule === 'ally' ||
                          def.targetRule === 'other_ally'
                        ) {
                          setPendingAction({
                            kind: 'card',
                            actorId: activeHero.id,
                            cardUid: inst.uid,
                            def,
                          });
                        }
                      }
                    }}
                    onMouseEnter={() => setInspectedCard(def)}
                    onClick={() => handleCardClick(activeHero, inst.uid, def)}
                    className={`parchment-card ${isFlaw ? 'card-flaw' : ''} ${
                      !playCheck.ok ? 'card-disabled' : ''
                    } ${isSelected ? 'card-selected' : ''}`}
                  >
                    <div className="card-top-row">
                      <span
                        className={`card-cost-stamp ${
                          activeHero.energy < def.cost ? 'unaffordable' : ''
                        }`}
                      >
                        {isFlaw ? '--' : `${def.cost}E`}
                      </span>
                      <span className="card-title" title={def.name}>
                        {def.name}
                      </span>
                      <span className={`card-type-pill type-${def.type}`}>{shortType}</span>
                    </div>

                    <CardArtMedallion cardId={def.id} type={def.type} />

                    {lockedHighNoon && (
                      <div className="card-lock-pill">HIGH NOON ONLY (T3/T8)</div>
                    )}
                    {isFlaw && <div className="card-lock-pill">AUTO-FIRES 3 DMG EOT</div>}

                    <div className="card-summary">{def.summary}</div>

                    <div className="card-tags-footer">
                      <span>
                        {def.resolution.kind === 'd20' ? 'D20 ROLL' : 'FIXED'} //{' '}
                        {def.targetRule.replace(/_/g, ' ').toUpperCase()}
                      </span>
                      <span>
                        {def.retain ? 'RETAIN ' : ''}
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
            {combatLog.map((line, idx) => (
              <div key={idx}>{line}</div>
            ))}
          </aside>
        )}

        {/* LILI RESOLVE_SIGNATURE_MODE MODAL */}
        {gameState.pendingSignatureChoice && (
          <div className="fdr-modal-backdrop" role="dialog" aria-modal="true">
            <div className="fdr-modal-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <img
                  src={COMIC_ASSETS.lili}
                  alt="Lili"
                  style={{
                    height: '68px',
                    width: '68px',
                    objectFit: 'cover',
                    objectPosition: 'top center',
                    border: 'var(--border-thin)',
                    backgroundColor: 'var(--surface-panel)',
                  }}
                />
                <div>
                  <div
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '12px',
                      color: 'var(--accent-flaw)',
                      fontWeight: 700,
                    }}
                  >
                    {gameState.pendingSignatureChoice.reason === 'tie'
                      ? 'SIMULTANEOUS <=40% HP TIE!'
                      : 'TURN 3 NATURAL SIGNATURE UNLOCK!'}
                  </div>
                  <h2
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-display)',
                      fontSize: '22px',
                      textTransform: 'uppercase',
                    }}
                  >
                    Choose Lili&apos;s First Signature Mode
                  </h2>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted-card)' }}>
                After casting, her Signature goes on a 3T cooldown and automatically switches to the
                opposite mode next time (merging into <strong>OVERDRIVE FINALE</strong> on Cast #3).
              </p>

              <div className="modal-mode-grid">
                {(
                  [
                    {
                      mode: 'manic_panic' as SelectableLiliMode,
                      title: 'MODE A: MANIC PANIC',
                      quote: '"Don\'t leave me alone in the pit!!"',
                      desc: '3E Fixed: Detonate all Combo Tags (+4 DMG/unique tag, non-consuming), Heal +7 HP & Adrenaline (+6 BLK now + +6 BLK next turn) to all allies, queue Terrified (-2 ATK DMG) on teammates next turn.',
                      btnClass: 'btn-heal',
                    },
                    {
                      mode: 'crash_out_blast' as SelectableLiliMode,
                      title: 'MODE B: CRASH-OUT BLAST',
                      quote: '"BRO WHAT THE F—!!"',
                      desc: '3E D20: 6/9/12/15/18 AoE Sonic DMG + Detonate all Combo Tags (+4 DMG/unique tag, non-consuming) + apply Weakened (2 rd, -25% enemy intent DMG).',
                      btnClass: 'btn-stamp',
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
                      <div
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: '17px',
                          color: 'var(--accent-sun)',
                        }}
                      >
                        {opt.title}
                      </div>
                      <div
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '11px',
                          color: 'var(--text-muted-dark)',
                          marginBottom: '6px',
                        }}
                      >
                        {opt.quote}
                      </div>
                      <div style={{ fontSize: '12px', lineHeight: 1.35 }}>{opt.desc}</div>
                    </div>
                    <span className={`comic-btn ${opt.btnClass}`} style={{ textAlign: 'center' }}>
                      UNLOCK {opt.title.replace('MODE A: ', '').replace('MODE B: ', '')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* VICTORY / DEFEAT END-OF-FIGHT OVERLAY */}
        {gameState.outcome !== 'ongoing' && (
          <div className="fdr-modal-backdrop" role="dialog" aria-modal="true">
            <div className="fdr-modal-box" style={{ textAlign: 'center', alignItems: 'center' }}>
              <div
                className="fdr-title-stamp"
                style={{
                  fontSize: '26px',
                  padding: '6px 18px',
                  backgroundColor:
                    gameState.outcome === 'victory' ? 'var(--accent-sun)' : 'var(--accent-flaw)',
                  color:
                    gameState.outcome === 'victory' ? 'var(--ink)' : 'var(--text-on-dark)',
                }}
              >
                {gameState.outcome === 'victory'
                  ? 'QUARRY CLEARED — VICTORY!'
                  : 'PARTY WIPED — DEFEAT'}
              </div>
              <p style={{ margin: 0, fontSize: '14px' }}>
                {gameState.outcome === 'victory'
                  ? `The Foreman collapsed on Turn ${gameState.turn}! Lili Ultimate Casts this run: ${gameState.ultimateCastCount}.`
                  : `The Foreman held the pit on Turn ${gameState.turn}. Wipe resets Lili's Ultimate Cast Count to 0.`}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' }}>
                {gameState.outcome === 'victory' && (
                  <button
                    type="button"
                    className="comic-btn btn-heal"
                    onClick={handleNextFightKeepCasts}
                  >
                    NEXT FIGHT (KEEP CAST COUNT = {gameState.ultimateCastCount})
                  </button>
                )}
                <button type="button" className="comic-btn btn-stamp" onClick={handleFullRematch}>
                  FULL REMATCH (RESET CAST COUNT = 0)
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
