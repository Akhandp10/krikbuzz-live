import {
  BALLS_PER_OVER,
  currentInnings,
  maxOversPerBowler,
  type Delivery,
  type Innings,
  type MatchState,
  type Player,
} from '@krikbuzz/shared';
import { pick, pickWeighted, type Rng } from './rng.js';

type Outcome = '0' | '1' | '2' | '3' | '4' | '6' | 'wicket';

/** Rough T20 frequencies, in percent, for a specialist batter. */
const PHASES: Record<'powerplay' | 'middle' | 'death', Record<Outcome, number>> = {
  powerplay: { '0': 41, '1': 30, '2': 5, '3': 0.6, '4': 14, '6': 5, wicket: 4.4 },
  middle: { '0': 31, '1': 43, '2': 8, '3': 0.5, '4': 8.5, '6': 4.5, wicket: 4.5 },
  death: { '0': 25, '1': 36, '2': 9, '3': 0.5, '4': 12, '6': 9.5, wicket: 8 },
};

const EXTRAS = { none: 94.3, wide: 3.8, noball: 0.5, bye: 0.3, legbye: 1.1 };

/** Decides what happens on the next ball. The engine then decides what it means. */
export function nextDelivery(state: MatchState, rng: Rng): Delivery {
  const inn = currentInnings(state);
  const fielders = state.teams[inn.battingTeam === 0 ? 1 : 0].players;
  const bowler = inn.bowler ?? chooseBowler(inn, fielders, state.oversPerInnings, rng);
  const ball: Delivery = { bowler, runsBat: 0, extrasType: null, extrasRuns: 0, wicket: null };

  const extra = pickWeighted(rng, EXTRAS);
  if (extra === 'wide') {
    return { ...ball, extrasType: 'wide', extrasRuns: Number(pickWeighted(rng, { '1': 90, '2': 5, '5': 5 })) };
  }
  if (extra === 'bye' || extra === 'legbye') {
    return { ...ball, extrasType: extra, extrasRuns: Number(pickWeighted(rng, { '1': 80, '2': 8, '4': 12 })) };
  }

  const outcome = pickWeighted(rng, outcomeWeights(state, inn));
  const noBall = extra === 'noball' ? ({ extrasType: 'noball', extrasRuns: 1 } as const) : {};
  if (outcome !== 'wicket') return { ...ball, ...noBall, runsBat: Number(outcome) };

  const type = pickWeighted(rng, { caught: 60, bowled: 20, lbw: 9, runout: 7, stumped: 4 });
  if (type === 'runout') {
    return {
      ...ball,
      ...noBall,
      runsBat: rng() < 0.4 ? 1 : 0,
      wicket: {
        type,
        playerOut: rng() < 0.5 ? inn.striker : inn.nonStriker,
        fielder: pick(rng, fielders).name,
      },
    };
  }
  // Protected ball: what would have been a wicket is just a dot.
  if (inn.freeHit || extra === 'noball') return { ...ball, ...noBall };

  const keeper = fielders.find((p) => p.role === 'wk') ?? fielders[0]!;
  const fielder =
    type === 'caught' ? (rng() < 0.2 ? keeper : pick(rng, fielders)).name : type === 'stumped' ? keeper.name : null;
  return { ...ball, wicket: { type, playerOut: inn.striker, fielder } };
}

function outcomeWeights(state: MatchState, inn: Innings): Record<Outcome, number> {
  const progress = inn.legalBalls / (state.oversPerInnings * BALLS_PER_OVER);
  const w = { ...PHASES[progress < 0.3 ? 'powerplay' : progress < 0.8 ? 'middle' : 'death'] };

  // Chasing sides hit out when the rate climbs and play safe when it is low.
  let aggression = 1;
  if (inn.target !== null) {
    const ballsLeft = state.oversPerInnings * BALLS_PER_OVER - inn.legalBalls;
    const required = ((inn.target - inn.runs) * BALLS_PER_OVER) / ballsLeft;
    aggression = Math.min(1.5, Math.max(0.8, required / 8.5));
  }
  // With few wickets left, a side protects them until the death overs.
  if (inn.wickets >= 6 && progress < 0.8) aggression *= 0.8;

  const role = state.teams[inn.battingTeam].players.find((p) => p.name === inn.striker)!.role;
  const skill = role === 'bowl' ? 0.55 : role === 'ar' ? 0.9 : 1;

  w['4'] *= aggression * skill;
  w['6'] *= aggression * skill;
  w.wicket *= aggression / skill;
  return w;
}

/**
 * Pick a random allowed bowler, but never one that paints us into a corner. With
 * a cap per bowler and no two overs in a row, a careless choice can leave a
 * final over that nobody is allowed to bowl.
 */
function chooseBowler(inn: Innings, fielders: Player[], overs: number, rng: Rng): string {
  const cap = maxOversPerBowler(overs);
  const oversLeft = overs - Math.floor(inn.legalBalls / BALLS_PER_OVER);
  const attack = fielders.filter((p) => p.role === 'bowl' || p.role === 'ar');
  const quota = new Map(
    attack.map((p) => {
      const bowled = inn.bowling.find((b) => b.name === p.name)?.legalBalls ?? 0;
      return [p.name, cap - bowled / BALLS_PER_OVER];
    }),
  );
  const options = [...quota.keys()].filter((name) => {
    if (quota.get(name)! < 1 || name === inn.previousBowler) return false;
    const after = new Map(quota).set(name, quota.get(name)! - 1);
    return canCoverOvers(after, name, oversLeft - 1);
  });
  if (options.length === 0) throw new Error('no bowler can bowl the next over');
  return pick(rng, options);
}

/** Greedy check: always using whoever has most overs left succeeds whenever anything can. */
function canCoverOvers(quota: Map<string, number>, last: string, overs: number): boolean {
  const left = new Map(quota);
  for (let i = 0; i < overs; i++) {
    const next = [...left].filter(([name, n]) => name !== last && n > 0).sort((a, b) => b[1] - a[1])[0];
    if (!next) return false;
    left.set(next[0], next[1] - 1);
    last = next[0];
  }
  return true;
}
