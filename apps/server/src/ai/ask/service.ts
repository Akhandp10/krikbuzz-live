import { isSuggestion, type MatchState, type ScoreContext } from '@krikbuzz/shared';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { balls } from '../../db/schema.js';
import type { Llm } from '../../llm/types.js';
import { rowToBall } from '../../matches/balls.js';
import { getMatch, stateOf } from '../../matches/service.js';
import { answerPlan, type Answer, type BallSource } from './answer.js';
import { findPair, findPlayer, findTeam } from './lookup.js';
import { planWithKeywords, planWithLlm, type Plan } from './plan.js';

const CACHE_SIZE = 500;

/**
 * Answers a question in two separate steps. An LLM (or the keyword matcher) only
 * chooses WHICH of our functions to run. The numbers and the sentence come from
 * our own code and data, so there is nothing the LLM could make up.
 */
export class AskService {
  /** Question to plan, never to answer: the answer changes with every ball. */
  private readonly plans = new Map<string, Plan>();

  constructor(
    private readonly db: Db,
    private readonly llm: Llm,
  ) {}

  async ask(matchId: string, question: string): Promise<Answer> {
    const match = await getMatch(this.db, matchId);
    const state = stateOf(match);
    if (!state) return answerPlan(await this.planOnly(question), null, noBalls);

    const key = `${matchId} ${question.toLowerCase().replace(/\s+/g, ' ')}`;
    let plan = this.plans.get(key);
    const byKeywords = () =>
      planWithKeywords(question, {
        player: (text) => findPlayer(state, text),
        pair: (text) => findPair(state, text),
        team: (text) => {
          const team = findTeam(state, text);
          return team === null ? null : state.teams[team].name;
        },
      });
    // Our own suggestions are always understood without an LLM: faster, and free.
    if (isSuggestion(question)) plan = byKeywords();
    if (!plan) {
      try {
        plan = await planWithLlm(this.llm, question, {
          players: state.teams.flatMap((t) => t.players.map((p) => p.name)),
          teams: state.teams.map((t) => t.name),
        });
        plan = distrust(plan, question, state);
        if (this.plans.size >= CACHE_SIZE) this.plans.delete(this.plans.keys().next().value!);
        this.plans.set(key, plan);
      } catch {
        plan = byKeywords();
      }
    }
    return answerPlan(plan, state, ballsOf(this.db, matchId, match.currentRun, state));
  }

  /** Before the match there are no players on record worth asking an LLM about. */
  private planOnly(question: string): Promise<Plan> {
    return Promise.resolve(planWithKeywords(question, { player: () => null, team: () => null, pair: () => null }));
  }
}

/**
 * An LLM may "helpfully" turn Kohli into a player of this match. If the fan wrote
 * in Latin letters, the player it chose has to appear in the question.
 */
function distrust(plan: Plan, question: string, state: MatchState): Plan {
  if (/[^\p{Script=Latin}\p{N}\p{P}\p{S}\p{Z}]/u.test(question)) return plan;
  const check = (name: string | null) => {
    if (!name || question.toLowerCase().includes(name.toLowerCase())) return name;
    const chosen = findPlayer(state, name);
    // Compare with each word: a question can name two players.
    const mentioned = question.split(/\s+/).some((word) => findPlayer(state, word) === chosen);
    return chosen && !mentioned ? 'that player' : name;
  };
  return { ...plan, player: check(plan.player), bowler: check(plan.bowler) };
}

const noBalls: BallSource = { over: async () => [], last: async () => [], overTotals: async () => [], between: async () => [] };

function ballsOf(db: Db, matchId: string, runNo: number, context: ScoreContext): BallSource {
  const run = and(eq(balls.matchId, matchId), eq(balls.runNo, runNo));
  return {
    over: async (innings, over) =>
      (
        await db
          .select()
          .from(balls)
          .where(and(run, eq(balls.innings, innings), eq(balls.over, over)))
          .orderBy(asc(balls.seq))
      ).map((r) => rowToBall(r, context)),
    last: async (count) =>
      (await db.select().from(balls).where(run).orderBy(desc(balls.seq)).limit(count)).map((r) => rowToBall(r, context)).reverse(),
    between: async (batter, bowler) =>
      (
        await db
          .select()
          .from(balls)
          .where(and(run, eq(balls.batter, batter), eq(balls.bowler, bowler)))
          .orderBy(asc(balls.seq))
      ).map((r) => rowToBall(r, context)),
    overTotals: (innings) =>
      db
        .select({ over: balls.over, runs: sql<number>`sum(${balls.totalRuns})::int` })
        .from(balls)
        .where(and(run, eq(balls.innings, innings)))
        .groupBy(balls.over)
        .orderBy(asc(balls.over)),
  };
}
