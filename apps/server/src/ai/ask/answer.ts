import {
  BALLS_PER_OVER,
  describeResult,
  formatOvers,
  formatRate,
  toScore,
  totalExtras,
  type Ball,
  type BatterCard,
  type Innings,
  type MatchState,
} from '@krikbuzz/shared';
import { findPlayer, findTeam } from './lookup.js';
import type { Plan } from './plan.js';

export interface Answer {
  answer: string;
  /** The stored data behind the answer, or null for a refusal. */
  facts: Record<string, unknown> | null;
}

/** Reads balls of the current run. Injected, so answers can be tested without a database. */
export interface BallSource {
  over(innings: number, over: number): Promise<Ball[]>;
  last(count: number): Promise<Ball[]>;
  overTotals(innings: number): Promise<{ over: number; runs: number }[]>;
  between(batter: string, bowler: string): Promise<Ball[]>;
}

const EXAMPLES = 'Try “What is the score?” or “Who is the top scorer?”';
const refuse = (why: string): Answer => ({ answer: `${why} ${EXAMPLES}`, facts: null });
export const UNSUPPORTED = refuse('I can only answer from the data of this match.');

const count = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const list = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Runs one function on stored data and puts the result into a fixed sentence. No LLM is involved. */
export async function answerPlan(plan: Plan, state: MatchState | null, balls: BallSource): Promise<Answer> {
  if (plan.function === 'unsupported') return UNSUPPORTED;
  if (!state?.lastBall) return refuse('This match has not started yet, so there is no data.');

  const wholeMatch = plan.innings === null && !(plan.team && findTeam(state, plan.team) !== null);
  if (wholeMatch && !plan.player) {
    const answer = wholeMatchAnswer(plan.function, state);
    if (answer) return answer;
  }

  if (plan.function === 'matchup') return matchupAnswer(plan, state, balls);

  const inn = chooseInnings(state, plan);
  if (!inn) return refuse('The second innings has not started yet.');
  const team = state.teams[inn.battingTeam].name;
  const other = state.teams[inn.battingTeam === 0 ? 1 : 0].name;
  const base = { function: plan.function, innings: inn.number };
  const none = refuse(`No ball has been bowled to ${team} yet.`);

  switch (plan.function) {
    case 'score': {
      const overs = formatOvers(inn.legalBalls);
      const runRate = formatRate(inn.runs, inn.legalBalls);
      const result = describeResult(state);
      const verb = inn.complete ? 'finished on' : 'are';
      return {
        answer: `${team} ${verb} ${inn.runs}/${inn.wickets} in ${overs} overs.${result ? ` ${result}.` : ''}`,
        facts: { ...base, team, runs: inn.runs, wickets: inn.wickets, overs, runRate, result },
      };
    }
    case 'run_rate': {
      const runRate = formatRate(inn.runs, inn.legalBalls);
      const overs = formatOvers(inn.legalBalls);
      return {
        answer: `${team}’s run rate is ${runRate} (${count(inn.runs, 'run')} in ${overs} overs).`,
        facts: { ...base, team, runRate, runs: inn.runs, overs },
      };
    }
    case 'target': {
      const score = toScore(state);
      if (score.result) return { answer: `The match is over. ${score.result}.`, facts: { ...base, result: score.result } };
      if (score.target === null) {
        const first = state.innings[0]!;
        const name = state.teams[first.battingTeam].name;
        return {
          answer: first.complete
            ? `The target is ${first.runs + 1}.`
            : `There is no target yet: ${name} are still batting first, on ${first.runs}/${first.wickets}.`,
          facts: { ...base, target: first.complete ? first.runs + 1 : null, runs: first.runs, wickets: first.wickets },
        };
      }
      const { target, runsNeeded, ballsLeft, requiredRate } = score;
      return {
        answer: `The target is ${target}. ${score.battingTeam} need ${count(runsNeeded!, 'run')} from ${count(ballsLeft, 'ball')}, a required rate of ${requiredRate}.`,
        facts: { ...base, target, runsNeeded, ballsLeft, requiredRate },
      };
    }
    case 'top_scorer': {
      if (!hasStarted(state, inn)) return none;
      const most = Math.max(...inn.batting.map((b) => b.runs));
      if (most === 0) return { answer: `Nobody has scored off the bat for ${team} yet.`, facts: { ...base, runs: 0, players: [] } };
      const players = inn.batting.filter((b) => b.runs === most).map((b) => batterFacts(b, team));
      return {
        answer: `${players.length > 1 ? 'Joint top scorers' : 'Top scorer'} for ${team}: ${list(players.map(batterText))}.`,
        facts: { ...base, team, runs: most, players },
      };
    }
    case 'batter_stats':
    case 'bowler_figures':
      return playerAnswer(plan, state);
    case 'best_bowler': {
      if (!hasStarted(state, inn)) return none;
      const best = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
      if (best.wickets === 0) return { answer: `No ${other} bowler has a wicket yet.`, facts: { ...base, team: other, players: [] } };
      const players = inn.bowling
        .filter((b) => b.wickets === best.wickets && b.runs === best.runs)
        .map((b) => ({ name: b.name, wickets: b.wickets, runs: b.runs, overs: formatOvers(b.legalBalls) }));
      return {
        answer: `Best bowling for ${other}: ${list(players.map((p) => `${p.name}, ${p.wickets}/${p.runs} in ${p.overs} overs`))}.`,
        facts: { ...base, team: other, players },
      };
    }
    case 'boundaries': {
      if (plan.player) return playerAnswer(plan, state);
      const fours = sum(inn.batting.map((b) => b.fours));
      const sixes = sum(inn.batting.map((b) => b.sixes));
      return {
        answer: `${team} have hit ${count(fours, 'four')} and ${count(sixes, 'six', 'sixes')}.`,
        facts: { ...base, team, fours, sixes },
      };
    }
    case 'extras': {
      const { wides, noBalls, byes, legByes } = inn.extras;
      const total = totalExtras(inn);
      return {
        answer: `${other} have given ${count(total, 'extra')}: ${count(wides, 'wide')}, ${count(noBalls, 'no-ball')}, ${count(byes, 'bye')} and ${count(legByes, 'leg bye')}.`,
        facts: { ...base, team: other, total, wides, noBalls, byes, legByes },
      };
    }
    case 'partnership': {
      if (!hasStarted(state, inn)) return none;
      const { runs, balls: faced } = inn.partnership;
      if (inn.complete) return { answer: `${team}’s innings is over, so there is no current partnership.`, facts: { ...base, complete: true } };
      return {
        answer: `${inn.striker} and ${inn.nonStriker} have added ${count(runs, 'run')} in ${count(faced, 'ball')}.`,
        facts: { ...base, batters: [inn.striker, inn.nonStriker], runs, balls: faced },
      };
    }
    case 'fall_of_wickets': {
      const falls = inn.fallOfWickets;
      if (falls.length === 0) return { answer: `${team} have not lost a wicket.`, facts: { ...base, team, wickets: [] } };
      return {
        answer: `${team} have lost ${count(falls.length, 'wicket')}: ${list(falls.map((f) => `${f.player} at ${f.runs} (${f.overs} overs)`))}.`,
        facts: { ...base, team, wickets: falls },
      };
    }
    case 'runs_in_over': {
      // "What happened in the last over?" names no number: take the newest one.
      const over = plan.over ?? Math.max(1, Math.ceil(inn.legalBalls / 6));
      if (over < 1 || over > state.oversPerInnings) return refuse(`Please name an over from 1 to ${state.oversPerInnings}.`);
      const bowled = await balls.over(inn.number, over);
      if (bowled.length === 0) return refuse(`Over ${over} of ${team}’s innings has not been bowled.`);
      const runs = sum(bowled.map((b) => b.totalRuns));
      const last = bowled.at(-1)!;
      const wickets = bowled.filter((b) => b.wicket).length;
      const running = over === Math.floor(inn.legalBalls / 6) + 1 && !inn.complete;
      return {
        answer: `Over ${over} of ${team}’s innings, bowled by ${last.bowler}: ${count(runs, 'run')} and ${count(wickets, 'wicket')}${running ? ' so far' : ''}. The score ${running ? 'is' : 'was then'} ${last.score.runs}/${last.score.wickets}.`,
        facts: { ...base, over, runs, wickets, bowler: last.bowler, score: `${last.score.runs}/${last.score.wickets}` },
      };
    }
    case 'last_balls': {
      const wanted = Math.min(Math.max(plan.count ?? 6, 1), 12);
      const latest = await balls.last(wanted);
      const items = latest.map((b) => ({ ball: b.display, batter: b.batter, bowler: b.bowler, runs: b.totalRuns, wicket: b.wicket !== null }));
      const described = items.map((b) => `${b.ball}: ${b.wicket ? 'wicket' : count(b.runs, 'run')}`);
      return {
        answer: `${items.length === 1 ? 'The last ball' : `The last ${items.length} balls, oldest first`}: ${described.join('; ')}.`,
        facts: { ...base, balls: items },
      };
    }
    case 'best_over': {
      const totals = await balls.overTotals(inn.number);
      if (totals.length === 0) return none;
      const most = Math.max(...totals.map((o) => o.runs));
      const overs = totals.filter((o) => o.runs === most).map((o) => o.over);
      return {
        answer: `Most runs in an over for ${team}: ${most}, in over ${list(overs.map(String))}.`,
        facts: { ...base, team, runs: most, overs },
      };
    }
    case 'projected_score': {
      if (state.result) return { answer: `The match is over. ${describeResult(state)}.`, facts: { ...base, result: describeResult(state) } };
      if (inn.complete) return { answer: `${team}’s innings is over: ${inn.runs}/${inn.wickets}.`, facts: { ...base, team, runs: inn.runs, complete: true } };
      if (inn.legalBalls === 0) return refuse(`There is no run rate yet: ${team} have not faced a legal ball.`);
      const runRate = formatRate(inn.runs, inn.legalBalls);
      const projected = Math.round((inn.runs * state.oversPerInnings * BALLS_PER_OVER) / inn.legalBalls);
      const chase = inn.target === null ? '' : ` The target is ${inn.target}.`;
      return {
        answer: `At the current run rate of ${runRate}, ${team} would be on ${projected} after ${state.oversPerInnings} overs.${chase} This is only arithmetic, not a forecast.`,
        facts: { ...base, team, runs: inn.runs, overs: formatOvers(inn.legalBalls), runRate, projected, target: inn.target },
      };
    }
    case 'batting_now': {
      const score = toScore(state);
      if (score.result) return { answer: `Nobody: the match is over. ${score.result}.`, facts: { ...base, result: score.result } };
      if (score.inningsEnded) return { answer: `Nobody right now: ${team}’s innings has just ended.`, facts: { ...base, team } };
      const pair = [score.striker, score.nonStriker];
      const [on, off] = pair.map((b) => `${b.name} (${count(b.runs, 'run')} from ${count(b.balls, 'ball')})`);
      return {
        answer: `${on} is on strike for ${team}, with ${off} at the other end.`,
        facts: { ...base, team, striker: score.striker.name, nonStriker: score.nonStriker.name, batters: pair },
      };
    }
    case 'bowling_now': {
      const score = toScore(state);
      if (score.result) return { answer: `Nobody: the match is over. ${score.result}.`, facts: { ...base, result: score.result } };
      // The scoreboard keeps showing the last bowler until the next over begins.
      const { name, wickets, runs, overs } = score.bowler!;
      const figures = `${wickets}/${runs} in ${overs} overs`;
      return {
        answer: inn.bowler && !inn.complete
          ? `${name} is bowling for ${other}: ${figures}.`
          : `The ${inn.complete ? 'innings' : 'over'} has just ended. ${name} bowled it for ${other}: ${figures}.`,
        facts: { ...base, team: other, bowler: name, wickets, runs, overs },
      };
    }
    case 'result': {
      const result = describeResult(state);
      const score = toScore(state);
      return {
        answer: result ? `${result}.` : `The match is still on: ${score.battingTeam} are ${score.runs}/${score.wickets} after ${score.overs} overs.`,
        facts: { ...base, result, score: `${score.runs}/${score.wickets}`, overs: score.overs },
      };
    }
  }
}

const strikeRate = (runs: number, balls: number) => (balls === 0 ? '0.00' : ((runs * 100) / balls).toFixed(2));
type BatterFacts = { name: string; team: string; runs: number; balls: number; strikeRate: string };
const batterFacts = (b: BatterCard, team: string): BatterFacts => ({
  name: b.name, team, runs: b.runs, balls: b.balls, strikeRate: strikeRate(b.runs, b.balls),
});
const batterText = (b: BatterFacts) =>
  `${b.name}, ${count(b.runs, 'run')} from ${count(b.balls, 'ball')} (strike rate ${b.strikeRate})`;

/** Without a team or an innings in the question, these are about both innings. Null for all other functions. */
function wholeMatchAnswer(fn: Plan['function'], state: MatchState): Answer | null {
  const played = state.innings.filter((i) => hasStarted(state, i));
  const soFar = state.result ? '' : ' so far';
  const base = { function: fn, innings: 'both' };
  const battingTeam = (i: Innings) => state.teams[i.battingTeam].name;
  const bowlingTeam = (i: Innings) => state.teams[i.battingTeam === 0 ? 1 : 0].name;

  if (fn === 'top_scorer') {
    const all = played.flatMap((i) => i.batting.map((b) => batterFacts(b, battingTeam(i))));
    const most = Math.max(...all.map((b) => b.runs));
    if (most === 0) return { answer: 'Nobody has scored off the bat yet.', facts: { ...base, runs: 0, players: [] } };
    const players = all.filter((b) => b.runs === most);
    const names = list(players.map((b) => `${b.name} of ${b.team}, ${batterText(b).slice(b.name.length + 2)}`));
    return { answer: `${players.length > 1 ? 'Joint top scorers' : 'Top scorer'} of the match${soFar}: ${names}.`, facts: { ...base, runs: most, players } };
  }
  if (fn === 'best_bowler') {
    const all = played.flatMap((i) =>
      i.bowling.map((b) => ({ name: b.name, team: bowlingTeam(i), wickets: b.wickets, runs: b.runs, overs: formatOvers(b.legalBalls) })),
    );
    const best = [...all].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
    if (best.wickets === 0) return { answer: 'No bowler has a wicket yet.', facts: { ...base, players: [] } };
    const players = all.filter((b) => b.wickets === best.wickets && b.runs === best.runs);
    const names = list(players.map((b) => `${b.name} of ${b.team}, ${b.wickets}/${b.runs} in ${b.overs} overs`));
    return { answer: `Best bowling of the match${soFar}: ${names}.`, facts: { ...base, players } };
  }
  if (fn === 'boundaries') {
    const teams = played.map((i) => ({
      team: battingTeam(i), fours: sum(i.batting.map((b) => b.fours)), sixes: sum(i.batting.map((b) => b.sixes)),
    }));
    const text = (t: { fours: number; sixes: number }) => `${count(t.fours, 'four')} and ${count(t.sixes, 'six', 'sixes')}`;
    const total = { fours: sum(teams.map((t) => t.fours)), sixes: sum(teams.map((t) => t.sixes)) };
    const answer =
      teams.length === 1
        ? `${teams[0]!.team} have hit ${text(total)}${soFar}.`
        : `The match has ${text(total)}${soFar}: ${teams.map((t) => `${t.team} ${text(t)}`).join('; ')}.`;
    return { answer, facts: { ...base, ...total, teams } };
  }
  return null;
}

/** An innings the engine has opened but in which nothing has happened. */
const hasStarted = (state: MatchState, inn: Innings) => state.lastBall!.innings >= inn.number;

/** The innings asked for, or the one on the scoreboard. */
function chooseInnings(state: MatchState, plan: Plan): Innings | null {
  // "Best bowler of the Meteors" is about the innings in which they bowled.
  const bowlingQuestion = plan.function === 'best_bowler' || plan.function === 'extras';
  const team = plan.team ? findTeam(state, plan.team) : null;
  if (team !== null) {
    const batting = bowlingQuestion ? (team === 0 ? 1 : 0) : team;
    return state.innings.find((i) => i.battingTeam === batting) ?? null;
  }
  return state.innings[(plan.innings ?? state.lastBall!.innings) - 1] ?? null;
}

/** One batter against one bowler, from every ball between them in this match. */
async function matchupAnswer(plan: Plan, state: MatchState, balls: BallSource): Promise<Answer> {
  const batter = plan.player && findPlayer(state, plan.player);
  const bowler = plan.bowler && findPlayer(state, plan.bowler);
  if (!batter || !bowler || batter === bowler) return refuse('Please name one batter and one bowler of this match.');
  // Only wides do not count as a ball faced.
  const all = await balls.between(batter, bowler);
  const faced = all.filter((b) => b.extrasType !== 'wide').length;
  const base = { function: plan.function, batter, bowler };
  if (all.length === 0) return { answer: `${batter} has not faced ${bowler} in this match yet.`, facts: { ...base, balls: 0, runs: 0 } };
  const runs = sum(all.map((b) => b.runsBat));
  const fours = all.filter((b) => b.runsBat === 4).length;
  const sixes = all.filter((b) => b.runsBat === 6).length;
  const out = all.some((b) => b.wicket && b.wicket.type !== 'runout' && b.wicket.playerOut === batter);
  return {
    answer: `${batter} against ${bowler}: ${count(runs, 'run')} from ${count(faced, 'ball')}, with ${count(fours, 'four')} and ${count(sixes, 'six', 'sixes')}${out ? `. ${bowler} got the wicket` : ''}.`,
    facts: { ...base, runs, balls: faced, fours, sixes, strikeRate: strikeRate(runs, faced), out },
  };
}

function playerAnswer(plan: Plan, state: MatchState): Answer {
  const name = plan.player && findPlayer(state, plan.player);
  if (!name) {
    // Echo it only if it looks like a name: this text came from a stranger or an LLM.
    const asked = plan.player && /^[\p{L} .'-]{2,40}$/u.test(plan.player) ? `“${plan.player.replace(/(?<!\p{L})\p{L}/gu, (c) => c.toUpperCase())}”` : 'that player';
    return refuse(`I could not find ${asked} in this match.`);
  }
  const base = { function: plan.function, player: name };
  if (plan.function === 'bowler_figures') {
    const card = state.innings.flatMap((i) => i.bowling).find((b) => b.name === name);
    if (!card) return { answer: `${name} has not bowled in this match yet.`, facts: { ...base, bowled: false } };
    const overs = formatOvers(card.legalBalls);
    const economy = formatRate(card.runs, card.legalBalls);
    return {
      answer: `${name} has taken ${card.wickets}/${card.runs} in ${overs} overs (economy ${economy}).`,
      facts: { ...base, wickets: card.wickets, runs: card.runs, overs, economy, maidens: card.maidens },
    };
  }
  const card = state.innings.flatMap((i) => i.batting).find((b) => b.name === name);
  if (!card) return { answer: `${name} has not batted in this match yet.`, facts: { ...base, batted: false } };
  const { runs, balls, fours, sixes } = card;
  const out = card.dismissal !== null;
  return {
    answer: `${name} ${out ? 'made' : 'is on'} ${count(runs, 'run')} from ${count(balls, 'ball')}, with ${count(fours, 'four')} and ${count(sixes, 'six', 'sixes')} (strike rate ${strikeRate(runs, balls)})${out ? '' : ', not out'}.`,
    facts: { ...base, runs, balls, fours, sixes, strikeRate: strikeRate(runs, balls), out },
  };
}
