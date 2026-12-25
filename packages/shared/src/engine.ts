/**
 * The scoring engine: `applyBall(state, delivery) -> newState`.
 *
 * Pure on purpose: no I/O, dates or randomness. The server is the only caller
 * that decides the score; everything else displays what comes out of here.
 * Players are identified by name, so names must be unique across both teams.
 */

export type ExtrasType = 'wide' | 'noball' | 'bye' | 'legbye';
export type WicketType = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout';

export interface Player {
  name: string;
  role: 'bat' | 'wk' | 'ar' | 'bowl';
}
export interface Team {
  name: string;
  short: string;
  /** Eleven players in batting order. */
  players: Player[];
}

/** What physically happened on one ball. Everything else is derived. */
export interface Delivery {
  bowler: string;
  /** Runs off the bat. 4 and 6 are boundaries; 1, 2, 3 and 5 were run. */
  runsBat: number;
  extrasType: ExtrasType | null;
  /** Wide: 1 plus any runs taken. No-ball: always 1. Bye and leg bye: the runs taken. */
  extrasRuns: number;
  wicket: { type: WicketType; playerOut: string; fielder: string | null } | null;
}

export interface BatterCard {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissal: { type: WicketType; bowler: string; fielder: string | null } | null;
}
export interface BowlerCard {
  name: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  maidens: number;
  wides: number;
  noBalls: number;
}
export interface FallOfWicket {
  wicket: number;
  runs: number;
  overs: string;
  player: string;
}

export interface Innings {
  number: 1 | 2;
  /** Index into `state.teams`. */
  battingTeam: 0 | 1;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: { wides: number; noBalls: number; byes: number; legByes: number };
  /** Everyone who has come in to bat, in that order. */
  batting: BatterCard[];
  bowling: BowlerCard[];
  fallOfWickets: FallOfWicket[];
  partnership: { runs: number; balls: number };
  striker: string;
  nonStriker: string;
  /** Who is bowling the over in progress, or null between overs. */
  bowler: string | null;
  previousBowler: string | null;
  freeHit: boolean;
  /** Runs needed to win, or null in the first innings. */
  target: number | null;
  /** Balls of the newest over, e.g. ["1", "Wd", "W"]. Kept until the next over starts. */
  thisOver: string[];
  overRuns: number;
  /** Runs charged to the bowler this over, for maidens. */
  overConceded: number;
  complete: boolean;
}

export type MatchResult =
  | { type: 'win'; winner: 0 | 1; by: 'runs' | 'wickets'; margin: number }
  | { type: 'tie' };

/** Facts about the newest ball that depend on the state before it. */
export interface BallFacts {
  innings: 1 | 2;
  /** 1-based over number, the same numbering predictions use. */
  over: number;
  /** 1 to 6. A wide or no-ball has the number of the legal ball still to be bowled. */
  ballInOver: number;
  /** Cricket notation: the second legal ball of over 4 is "3.2". */
  display: string;
  legal: boolean;
  freeHit: boolean;
  batter: string;
  nonStriker: string;
  totalRuns: number;
  /** All runs in this over so far, extras included. */
  overRuns: number;
  /** True when no more balls will be bowled in this over, even if it is short. */
  overEnded: boolean;
  inningsEnded: boolean;
}

export interface MatchState {
  teams: [Team, Team];
  oversPerInnings: number;
  innings: Innings[];
  result: MatchResult | null;
  lastBall: BallFacts | null;
}

export class InvalidDelivery extends Error {}

export const BALLS_PER_OVER = 6;

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

export function formatRate(runs: number, legalBalls: number): string {
  return legalBalls === 0 ? '0.00' : ((runs * BALLS_PER_OVER) / legalBalls).toFixed(2);
}

/** Most overs one bowler may bowl. Rounded up, or a 7-over innings could not be bowled by five bowlers. */
export const maxOversPerBowler = (oversPerInnings: number) => Math.ceil(oversPerInnings / 5);

export function currentInnings(state: MatchState): Innings {
  return state.innings.at(-1)!;
}

export const totalExtras = (i: Innings) =>
  i.extras.wides + i.extras.noBalls + i.extras.byes + i.extras.legByes;

const newBatter = (name: string): BatterCard => ({
  name,
  runs: 0,
  balls: 0,
  fours: 0,
  sixes: 0,
  dismissal: null,
});

function startInnings(teams: [Team, Team], number: 1 | 2, battingTeam: 0 | 1, target: number | null): Innings {
  const [first, second] = teams[battingTeam].players;
  return {
    number,
    battingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    batting: [newBatter(first!.name), newBatter(second!.name)],
    bowling: [],
    fallOfWickets: [],
    partnership: { runs: 0, balls: 0 },
    striker: first!.name,
    nonStriker: second!.name,
    bowler: null,
    previousBowler: null,
    freeHit: false,
    target,
    thisOver: [],
    overRuns: 0,
    overConceded: 0,
    complete: false,
  };
}

export function createMatch(teams: [Team, Team], oversPerInnings: number, battingFirst: 0 | 1): MatchState {
  const names = teams.flatMap((t) => t.players.map((p) => p.name));
  if (teams.some((t) => t.players.length !== 11) || new Set(names).size !== 22) {
    throw new Error('a match needs two teams of eleven players with unique names');
  }
  return {
    teams,
    oversPerInnings,
    innings: [startInnings(teams, 1, battingFirst, null)],
    result: null,
    lastBall: null,
  };
}

/** Short label for the "this over" strip: "4", "W", "Wd", "3Wd", "Nb+4", "2Lb", "1W" (run out after one). */
function ballLabel(d: Delivery): string {
  const wicket = d.wicket ? 'W' : '';
  switch (d.extrasType) {
    case 'wide':
      return `${d.extrasRuns > 1 ? d.extrasRuns : ''}Wd${wicket}`;
    case 'noball':
      return `Nb${d.runsBat > 0 ? `+${d.runsBat}` : ''}${wicket}`;
    case 'bye':
      return `${d.extrasRuns}B${wicket}`;
    case 'legbye':
      return `${d.extrasRuns}Lb${wicket}`;
    case null:
      if (!wicket) return String(d.runsBat);
      return d.runsBat > 0 ? `${d.runsBat}W` : 'W';
  }
}

function validate(state: MatchState, innings: Innings, d: Delivery): void {
  const reject = (why: string): never => {
    throw new InvalidDelivery(why);
  };
  if (state.result) reject('the match is over');

  // Runs
  if (!Number.isInteger(d.runsBat) || d.runsBat < 0 || d.runsBat > 6) reject('runsBat must be 0 to 6');
  if (!Number.isInteger(d.extrasRuns) || d.extrasRuns < 0 || d.extrasRuns > 6) reject('extrasRuns must be 0 to 6');
  if (d.extrasType === null && d.extrasRuns !== 0) reject('extras need a type');
  if (d.extrasType !== null && d.extrasRuns < 1) reject('an extra is worth at least one run');
  if (d.extrasType === 'noball' && d.extrasRuns !== 1) reject('a no-ball is worth exactly one extra');
  if (d.extrasType !== null && d.extrasType !== 'noball' && d.runsBat > 0) reject('no bat runs on wides or byes');

  // Bowler
  const fielding = state.teams[innings.battingTeam === 0 ? 1 : 0].players;
  if (!fielding.some((p) => p.name === d.bowler)) reject('the bowler is not in the fielding team');
  if (innings.bowler !== null) {
    if (innings.bowler !== d.bowler) reject('the bowler cannot change during an over');
  } else {
    if (innings.previousBowler === d.bowler) reject('nobody bowls two overs in a row');
    const bowled = innings.bowling.find((b) => b.name === d.bowler)?.legalBalls ?? 0;
    if (bowled >= maxOversPerBowler(state.oversPerInnings) * BALLS_PER_OVER) reject('the bowler has no overs left');
  }

  // Wicket
  if (!d.wicket) return;
  const { type, playerOut, fielder } = d.wicket;
  if (playerOut !== innings.striker && playerOut !== innings.nonStriker) reject('that player is not batting');
  if (fielder !== null && !fielding.some((p) => p.name === fielder)) reject('the fielder is not in the fielding team');
  if (type === 'runout') return; // Possible on any ball, with any completed runs.
  if (playerOut !== innings.striker) reject('only a run-out can dismiss the non-striker');
  // On a free hit the striker has the same protection as on a no-ball.
  if (d.extrasType === 'noball' || innings.freeHit) reject('only a run-out is possible off a no-ball or free hit');
  if (d.extrasType === 'wide' && type !== 'stumped') reject('only stumped or run out is possible off a wide');
  if (d.extrasType === 'bye' || d.extrasType === 'legbye') reject('only a run-out is possible with byes');
  if (d.runsBat > 0 || d.extrasRuns > 1) reject('no runs count with this dismissal');
}

export function applyBall(previous: MatchState, d: Delivery): MatchState {
  validate(previous, currentInnings(previous), d);

  // Work on a private copy, so the caller's state is never changed. Only the innings
  // in progress can change; teams and a finished innings are shared as they are.
  const inn = structuredClone(currentInnings(previous));
  const state: MatchState = { ...previous, innings: [...previous.innings.slice(0, -1), inn] };

  const legal = d.extrasType !== 'wide' && d.extrasType !== 'noball';
  const totalRuns = d.runsBat + d.extrasRuns;
  const batter = inn.striker;
  const nonStriker = inn.nonStriker;
  const over = Math.floor(inn.legalBalls / BALLS_PER_OVER) + 1;
  const ballInOver = (inn.legalBalls % BALLS_PER_OVER) + 1;
  const freeHit = inn.freeHit;

  // A null bowler means the previous over is finished and this ball starts a new one.
  if (inn.bowler === null) {
    inn.bowler = d.bowler;
    inn.thisOver = [];
    inn.overRuns = 0;
    inn.overConceded = 0;
  }
  let bowling = inn.bowling.find((b) => b.name === d.bowler);
  if (!bowling) {
    bowling = { name: d.bowler, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, wides: 0, noBalls: 0 };
    inn.bowling.push(bowling);
  }
  const batting = inn.batting.find((b) => b.name === batter)!;

  // Team total and extras
  inn.runs += totalRuns;
  inn.overRuns += totalRuns;
  inn.partnership.runs += totalRuns;
  inn.thisOver.push(ballLabel(d));
  if (d.extrasType === 'wide') inn.extras.wides += d.extrasRuns;
  if (d.extrasType === 'noball') inn.extras.noBalls += d.extrasRuns;
  if (d.extrasType === 'bye') inn.extras.byes += d.extrasRuns;
  if (d.extrasType === 'legbye') inn.extras.legByes += d.extrasRuns;

  // Batter: a no-ball counts as a ball faced, a wide does not.
  batting.runs += d.runsBat;
  if (d.extrasType !== 'wide') batting.balls += 1;
  if (d.runsBat === 4) batting.fours += 1;
  if (d.runsBat === 6) batting.sixes += 1;

  // Bowler: byes and leg byes are not the bowler's fault.
  const conceded = d.extrasType === 'bye' || d.extrasType === 'legbye' ? 0 : totalRuns;
  bowling.runs += conceded;
  inn.overConceded += conceded;
  if (d.extrasType === 'wide') bowling.wides += d.extrasRuns;
  if (d.extrasType === 'noball') bowling.noBalls += d.extrasRuns;

  if (legal) {
    inn.legalBalls += 1;
    inn.partnership.balls += 1;
    bowling.legalBalls += 1;
  }

  // A no-ball earns a free hit. A wide does not use it up; any legal ball does.
  if (d.extrasType === 'noball') inn.freeHit = true;
  else if (legal) inn.freeHit = false;

  // Batters change ends for each run they ran. The one-run penalty of a wide or
  // no-ball was not run, and boundaries (4, 6) are even so they change nothing.
  const penalty = legal ? 0 : 1;
  if ((totalRuns - penalty) % 2 === 1) swapStrike(inn);

  if (d.wicket) {
    inn.wickets += 1;
    if (d.wicket.type !== 'runout') bowling.wickets += 1;
    inn.batting.find((b) => b.name === d.wicket!.playerOut)!.dismissal = {
      type: d.wicket.type,
      bowler: d.bowler,
      fielder: d.wicket.fielder,
    };
    inn.fallOfWickets.push({
      wicket: inn.wickets,
      runs: inn.runs,
      overs: formatOvers(inn.legalBalls),
      player: d.wicket.playerOut,
    });
    const next = state.teams[inn.battingTeam].players[inn.batting.length];
    if (next) {
      // The new batter takes the place of the one who is out.
      inn.batting.push(newBatter(next.name));
      if (inn.striker === d.wicket.playerOut) inn.striker = next.name;
      else inn.nonStriker = next.name;
      inn.partnership = { runs: 0, balls: 0 };
    }
  }

  const overFinished = legal && inn.legalBalls % BALLS_PER_OVER === 0;
  inn.complete =
    inn.wickets === 10 ||
    inn.legalBalls === state.oversPerInnings * BALLS_PER_OVER ||
    (inn.target !== null && inn.runs >= inn.target);

  if (overFinished) {
    if (inn.overConceded === 0) bowling.maidens += 1;
    swapStrike(inn);
    inn.previousBowler = d.bowler;
    inn.bowler = null;
  }

  state.lastBall = {
    innings: inn.number,
    over,
    ballInOver,
    display: `${over - 1}.${ballInOver}`,
    legal,
    freeHit,
    batter,
    nonStriker,
    totalRuns,
    overRuns: inn.overRuns,
    overEnded: overFinished || inn.complete,
    inningsEnded: inn.complete,
  };

  if (inn.complete) {
    if (inn.number === 1) {
      const chasing = inn.battingTeam === 0 ? 1 : 0;
      state.innings.push(startInnings(state.teams, 2, chasing, inn.runs + 1));
    } else {
      state.result = decideResult(state.innings[0]!, inn);
    }
  }
  return state;
}

function swapStrike(inn: Innings): void {
  [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
}

function decideResult(first: Innings, second: Innings): MatchResult {
  if (second.runs > first.runs) {
    return { type: 'win', winner: second.battingTeam, by: 'wickets', margin: 10 - second.wickets };
  }
  if (second.runs === first.runs) return { type: 'tie' };
  return { type: 'win', winner: first.battingTeam, by: 'runs', margin: first.runs - second.runs };
}

export function describeResult(state: MatchState): string | null {
  const { result } = state;
  if (!result) return null;
  if (result.type === 'tie') return 'Match tied';
  const unit = result.margin === 1 ? result.by.slice(0, -1) : result.by;
  return `${state.teams[result.winner].name} won by ${result.margin} ${unit}`;
}
