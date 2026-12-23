import { StatusId } from '../shared/contracts';

export type StackMode = 'stack' | 'refresh';
export type DecayMode =
  | 'eor_minus_1'
  | 'clear_next_turn'
  | 'on_hit'
  | 'after_next_player_turn'
  | 'never';

export interface StatusMetaDef {
  id: StatusId;
  shortCode: string;
  name: string;
  stackMode: StackMode;
  maxStacks?: number;
  defaultDuration?: number;
  decay: DecayMode;
  dispellable: boolean;
  isDebuff?: boolean;
  comboTag: boolean;
  blocksFlawInjection?: boolean;
  blocksActionsAndCleanses?: boolean;
  dodgesHostileHit?: boolean;
  description: string;
}

export const STATUS_META: Record<StatusId, StatusMetaDef> = {
  'status.marked': {
    id: 'status.marked',
    shortCode: 'MRK',
    name: 'Marked',
    stackMode: 'stack',
    decay: 'eor_minus_1',
    dispellable: false,
    isDebuff: true,
    comboTag: true,
    description: '+2 flat DMG taken per attack hit. Decays -1 EoR.',
  },
  'status.scorched': {
    id: 'status.scorched',
    shortCode: 'SCR',
    name: 'Scorched',
    stackMode: 'stack',
    decay: 'eor_minus_1',
    dispellable: true,
    isDebuff: true,
    comboTag: true,
    description: 'Deals 2 DMG per stack at End of Round, then decays -1.',
  },
  'status.rattled': {
    id: 'status.rattled',
    shortCode: 'RTL',
    name: 'Rattled',
    stackMode: 'refresh',
    defaultDuration: 2,
    decay: 'eor_minus_1',
    dispellable: true,
    isDebuff: true,
    comboTag: true,
    description: 'Enemy intent deals -3 flat DMG. Lasts 2 rounds.',
  },
  'status.asleep': {
    id: 'status.asleep',
    shortCode: 'SLP',
    name: 'Asleep',
    stackMode: 'refresh',
    defaultDuration: 1,
    decay: 'clear_next_turn',
    dispellable: true,
    isDebuff: true,
    comboTag: true,
    description: 'Mobs skip turn (breaks on hit). Bosses take -4 flat DMG on next intent (1 rd).',
  },
  'status.weakened': {
    id: 'status.weakened',
    shortCode: 'WKN',
    name: 'Weakened',
    stackMode: 'refresh',
    defaultDuration: 2,
    decay: 'eor_minus_1',
    dispellable: true,
    isDebuff: true,
    comboTag: false,
    description: 'Enemy intent deals -25% DMG (rounded down, after flat reductions). Lasts 2 rounds.',
  },
  'status.regen': {
    id: 'status.regen',
    shortCode: 'RGN',
    name: 'Regen',
    stackMode: 'stack',
    decay: 'eor_minus_1',
    dispellable: false,
    comboTag: false,
    description: 'Heals +2 HP per stack at End of Round, then decays -1.',
  },
  'status.honed': {
    id: 'status.honed',
    shortCode: 'HND',
    name: 'Honed',
    stackMode: 'refresh',
    defaultDuration: 1,
    decay: 'on_hit',
    dispellable: false,
    comboTag: false,
    description: '+3 flat DMG on next direct attack hit (Hit #1 only).',
  },
  'status.terrified': {
    id: 'status.terrified',
    shortCode: 'TRR',
    name: 'Terrified',
    stackMode: 'refresh',
    defaultDuration: 1,
    decay: 'after_next_player_turn',
    dispellable: true,
    isDebuff: true,
    comboTag: false,
    description: '-2 DMG per direct attack hit across this Player Phase.',
  },
  'status.adrenaline': {
    id: 'status.adrenaline',
    shortCode: 'ADR',
    name: 'Adrenaline',
    stackMode: 'refresh',
    defaultDuration: 1,
    decay: 'clear_next_turn',
    dispellable: false,
    comboTag: false,
    description: '+6 Block now and +6 Block queued post-reset at start of next turn.',
  },
  'status.lullaby_tempo': {
    id: 'status.lullaby_tempo',
    shortCode: 'TMP',
    name: 'Lullaby Tempo',
    stackMode: 'stack',
    maxStacks: 3,
    decay: 'never',
    dispellable: false,
    comboTag: false,
    description: 'At 3/3 on turn start: consumes 3 for +1E and +4 Block to Lili & lowest-HP ally.',
  },
  'status.drowsy': {
    id: 'status.drowsy',
    shortCode: 'DRW',
    name: 'Drowsy',
    stackMode: 'refresh',
    defaultDuration: 1,
    decay: 'after_next_player_turn',
    dispellable: false,
    isDebuff: true,
    comboTag: false,
    description: '-1E at turn start. Teammates can 0E SHAKE AWAKE (+1E refund) or cleanse.',
  },
  'status.comatose': {
    id: 'status.comatose',
    shortCode: 'CMT',
    name: 'Comatose',
    stackMode: 'refresh',
    defaultDuration: 1,
    decay: 'never',
    dispellable: false,
    isDebuff: true,
    comboTag: false,
    blocksActionsAndCleanses: true,
    description:
      'Undispellable conk-out: 0E, +10 Block, skips normal cards (may 0E SNORE 1/turn). Turn 1 EoR: D20 11+ wakes clean. Turn 2 EoR: guaranteed auto-wake.',
  },
  'status.shades_guard': {
    id: 'status.shades_guard',
    shortCode: 'SHD',
    name: 'Shades Guard',
    stackMode: 'refresh',
    defaultDuration: 1,
    decay: 'clear_next_turn',
    dispellable: false,
    comboTag: false,
    blocksFlawInjection: true,
    description: 'Negates Wide Open flaw card injection for the current turn.',
  },
  'status.evasion': {
    id: 'status.evasion',
    shortCode: 'EVA',
    name: 'Evasion',
    stackMode: 'stack',
    decay: 'never',
    dispellable: false,
    comboTag: false,
    dodgesHostileHit: true,
    description: 'Dodges the next incoming hostile hit per stack (0 DMG). Consumes 1 stack on dodge.',
  },
};

export const COMBO_TAG_STATUS_IDS: StatusId[] = Object.values(STATUS_META)
  .filter((m) => m.comboTag)
  .map((m) => m.id);
