import { SummonDef, SummonId } from '../shared/contracts';

export const SUMMON_DEFS: Record<SummonId, SummonDef> = {
  'summon.velvet_bouncer': {
    id: 'summon.velvet_bouncer',
    name: 'Velvet Bouncer',
    subtitle: 'Counter Tank Summon',
    maxHp: 20,
    durationTurns: 3,
    placement: 'front',
    tauntFront: true,
    counterDamageOnHit: 5,
    counterOnLethal: true,
    sourceCardId: 'card.velvet_bouncer',
  },
  'summon.call_girl': {
    id: 'summon.call_girl',
    name: 'Call Girl',
    subtitle: 'Dodge Assassin Summon',
    maxHp: 12,
    durationTurns: 3,
    placement: 'beside',
    initialStatuses: { 'status.evasion': 1 },
    onSummonOwnerStatus: { status: 'status.evasion', stacks: 2 },
    dodgeCounterDamage: 3,
    sourceCardId: 'card.call_girl',
  },
};
