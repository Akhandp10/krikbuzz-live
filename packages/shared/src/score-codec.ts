import { BALLS_PER_OVER, formatOvers, formatRate, type Team } from './engine.js';
import { Score } from './match.js';

/**
 * A score snapshot takes over 600 bytes as JSON, for every ball, and a year of the
 * demo would not fit any small database. Most of it is names we already know and
 * rates that follow from other numbers. This packs only what cannot be derived,
 * about 50 bytes, and rebuilds exactly the same object when reading.
 *
 * Format: 19 comma-separated fields; players are numbers in the order of the two
 * line-ups, an empty field means null, and the result (free text) comes last.
 */
export interface ScoreContext {
  teams: [Team, Team];
  oversPerInnings: number;
}

const legalBalls = (overs: string): number => {
  const [whole, rest] = overs.split('.');
  return Number(whole) * BALLS_PER_OVER + Number(rest);
};
const playerLists = new WeakMap<ScoreContext['teams'], string[]>();
/** Built once per match: this runs for every ball of a long list. */
function playersOf({ teams }: ScoreContext): string[] {
  let names = playerLists.get(teams);
  if (!names) playerLists.set(teams, (names = teams.flatMap((t) => t.players.map((p) => p.name))));
  return names;
}

export function packScore(score: Score, context: ScoreContext): string {
  const players = playersOf(context);
  const id = (name: string) => {
    const index = players.indexOf(name);
    if (index < 0) throw new Error(`unknown player: ${name}`);
    return index;
  };
  const { striker, nonStriker, bowler } = score;
  return [
    score.innings,
    context.teams.findIndex((t) => t.short === score.battingTeam),
    score.runs,
    score.wickets,
    legalBalls(score.overs),
    score.target ?? '',
    id(striker.name), striker.runs, striker.balls,
    id(nonStriker.name), nonStriker.runs, nonStriker.balls,
    bowler ? id(bowler.name) : '', bowler ? legalBalls(bowler.overs) : '', bowler?.runs ?? '', bowler?.wickets ?? '',
    score.thisOver.join(' '),
    (score.freeHit ? 1 : 0) + (score.inningsEnded ? 2 : 0),
    score.result ?? '',
  ].join(',');
}

export function unpackScore(packed: string, context: ScoreContext): Score {
  // Rows written before packing hold the whole object.
  if (packed.startsWith('{')) return Score.parse(JSON.parse(packed));
  const f = packed.split(',');
  const n = (i: number) => Number(f[i]);
  const players = playersOf(context);
  const batter = (i: number) => ({ name: players[n(i)]!, runs: n(i + 1), balls: n(i + 2) });

  const batting = n(1);
  const runs = n(2);
  const bowled = n(4);
  const target = f[5] === '' ? null : n(5);
  const ballsLeft = context.oversPerInnings * BALLS_PER_OVER - bowled;
  const runsNeeded = target === null ? null : Math.max(0, target - runs);
  return {
    innings: n(0),
    battingTeam: context.teams[batting]!.short,
    bowlingTeam: context.teams[1 - batting]!.short,
    runs,
    wickets: n(3),
    overs: formatOvers(bowled),
    runRate: formatRate(runs, bowled),
    target,
    runsNeeded,
    ballsLeft,
    requiredRate: runsNeeded === null || ballsLeft === 0 ? null : formatRate(runsNeeded, ballsLeft),
    striker: batter(6),
    nonStriker: batter(9),
    bowler: f[12] === '' ? null : { name: players[n(12)]!, overs: formatOvers(n(13)), runs: n(14), wickets: n(15) },
    thisOver: f[16] === '' ? [] : f[16]!.split(' '),
    freeHit: (n(17) & 1) === 1,
    inningsEnded: (n(17) & 2) === 2,
    result: f.slice(18).join(',') || null,
  };
}
