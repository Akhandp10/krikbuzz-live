import {
  describeResult,
  formatOvers,
  totalExtras,
  type InningsSummary,
  type MatchState,
} from '@krikbuzz/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.js';
import { inningsSummaries } from '../db/schema.js';
import { noLlm } from '../llm/client.js';
import type { Llm } from '../llm/types.js';
import type { Logger } from '../logger.js';
import type { Bus } from '../realtime/bus.js';
import { isPlainLine, numbersIn, onlyTheseNames, wordCount } from './text-check.js';

type Facts = Record<string, string>;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const and_ = (parts: string[]) => parts.join(parts.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ' and $1');

/**
 * Finished phrases about an innings. Each keeps a number together with the player
 * or team it belongs to, so the two can never be mixed up by whoever uses them.
 */
export function summaryFacts(state: MatchState, innings: 1 | 2): Facts {
  const inn = state.innings[innings - 1]!;
  const batting = state.teams[inn.battingTeam].name;
  const bowling = state.teams[inn.battingTeam === 0 ? 1 : 0].name;
  const facts: Facts = {
    batting_team: batting,
    bowling_team: bowling,
    total: `${inn.runs}/${inn.wickets} in ${formatOvers(inn.legalBalls)} overs`,
  };
  const best = Math.max(...inn.batting.map((b) => b.runs));
  const top = inn.batting.filter((b) => b.runs === best);
  if (best > 0) facts.top_scorer = and_(top.map((b) => `${b.name} (${b.runs} off ${b.balls})`));
  const [bowler] = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  if (bowler && bowler.wickets > 0) facts.best_bowler = `${bowler.name} (${bowler.wickets}/${bowler.runs})`;
  const fours = inn.batting.reduce((n, b) => n + b.fours, 0);
  const sixes = inn.batting.reduce((n, b) => n + b.sixes, 0);
  if (fours + sixes > 0) facts.boundaries = `${count(fours, 'four')} and ${sixes} ${sixes === 1 ? 'six' : 'sixes'}`;
  if (totalExtras(inn) > 0) facts.extras = count(totalExtras(inn), 'extra');
  if (innings === 1) facts.target = `${inn.runs + 1} to win`;
  const result = describeResult(state);
  if (innings === 2 && result) facts.result = result;
  return facts;
}

/** Ready-made highlights, most interesting first. There are always at least three. */
export function highlightCandidates(f: Facts): Record<string, string> {
  const all: Record<string, string | undefined> = {
    result: f.result && `${f.result}.`,
    top_scorer: f.top_scorer && `Top score: ${f.top_scorer}.`,
    best_bowler: f.best_bowler && `Best bowling: ${f.best_bowler}.`,
    boundaries: f.boundaries && `${f.batting_team} hit ${f.boundaries}.`,
    target: f.target && `${f.bowling_team} need ${f.target}.`,
    extras: f.extras && `${f.bowling_team} gave away ${f.extras}.`,
    total: `${f.batting_team} finished on ${f.total}.`,
    // Only ever needed for an innings in which nothing happened at all.
    toss: `${f.batting_team} batted and ${f.bowling_team} bowled.`,
    over: 'The innings is complete.',
  };
  return Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => Boolean(e[1])));
}

export function summaryTemplate(state: MatchState, innings: 1 | 2): Pick<InningsSummary, 'summary' | 'highlights'> {
  const f = summaryFacts(state, innings);
  const parts = [`${f.batting_team} finished on ${f.total}.`];
  if (f.top_scorer) parts.push(`${f.top_scorer} led the batting.`);
  if (f.best_bowler) parts.push(`${f.best_bowler} was the pick of the ${f.bowling_team} bowlers.`);
  parts.push(f.result ? `${f.result}.` : `${f.bowling_team} need ${f.target}.`);
  return { summary: parts.join(' '), highlights: Object.values(highlightCandidates(f)).slice(0, 3) };
}

const Draft = z.object({ summary: z.string(), highlights: z.array(z.string()) });

const SYSTEM = `You summarise one innings of a cricket match. The input has "facts" and "highlights", both maps from a key to a finished phrase.
Return:
- "summary": two or three sentences in English, 60 words at most, in which every fact appears ONLY as its key in curly braces,
  for example: {batting_team} reached {total}, with {top_scorer} leading the way.
- "highlights": the keys of the three most interesting highlights.

A program fills in the phrases and discards your text if it contains any number, in digits or in words, any name,
or any claim that is not in the facts. Use {batting_team} and {total}. {result} is a complete sentence:
always write it alone, as "{result}." at the end. {total} is a score with its overs, so write "reached {total}". Do not describe what a fact does not say.`;

/** Claims a summary could make up without using a number or a name. */
const INVENTED =
  /\b(hat[ -]?trick|centur\w+|fift(y|ies)|half[ -]centur\w+|duck|record\w*|histor\w+|career|debut|tournament|series|drop(s|ped)?|review\w*|umpire\w*|rain\w*|injur\w*|toss|captain\w*|collaps\w+|unbeaten|fastest|highest|lowest|biggest|ever)\b/i;

/** Fills in a draft, or returns null if it breaks a rule. */
export function fillDraft(
  draft: z.infer<typeof Draft>,
  facts: Facts,
): Pick<InningsSummary, 'summary' | 'highlights'> | null {
  const candidates = highlightCandidates(facts);
  const keys = [...new Set(draft.highlights)];
  if (keys.length !== 3 || !keys.every((k) => Object.hasOwn(candidates, k))) return null;

  const used = [...draft.summary.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!);
  if (!used.includes('total') || !used.every((k) => Object.hasOwn(facts, k))) return null;
  // "Konark Comets won by 8 wickets" inside another sentence would be broken grammar.
  if (/(?<!^|[.!?] )\{result\}|\{result\}(?![.!])/.test(draft.summary)) return null;
  // What the model wrote itself must hold no number and no name at all.
  const own = draft.summary.replace(/\{[a-z_]+\}/g, 'team');
  if (!isPlainLine(own) || wordCount(own) > 60 || INVENTED.test(own)) return null;
  if (numbersIn(own).length > 0 || !onlyTheseNames(own, [])) return null;
  return {
    summary: draft.summary.replace(/\{([a-z_]+)\}/g, (_, key: string) => facts[key]!).trim(),
    highlights: keys.map((k) => candidates[k]!),
  };
}

export const draftSummary = (llm: Llm, facts: Facts, priority: 'interactive' | 'background') =>
  llm.ask({
    system: SYSTEM,
    input: { facts, highlights: highlightCandidates(facts) },
    schema: Draft,
    timeoutMs: 8_000,
    maxTokens: 400,
    priority,
  });

/**
 * Like commentary: the ball transaction has already stored a template summary, and
 * this replaces it if the LLM gives a better one. Then the final one is broadcast.
 */
export async function announceSummary(
  deps: { db: Db; bus: Bus; llm: Llm; logger: Logger },
  match: { matchId: string; runNo: number; innings: 1 | 2; state: MatchState },
): Promise<void> {
  const { matchId, runNo, innings, state } = match;
  let final: Omit<InningsSummary, 'runNo' | 'innings'> = { ...summaryTemplate(state, innings), source: 'template' };
  try {
    if (deps.llm !== noLlm) {
      const facts = summaryFacts(state, innings);
      const draft = await draftSummary(deps.llm, facts, 'background');
      const filled = fillDraft(draft, facts);
      if (filled) {
        await deps.db
          .update(inningsSummaries)
          .set({ ...filled, source: 'ai' })
          .where(
            and(
              eq(inningsSummaries.matchId, matchId),
              eq(inningsSummaries.runNo, runNo),
              eq(inningsSummaries.innings, innings),
            ),
          );
        final = { ...filled, source: 'ai' };
      } else deps.logger.info({ matchId, innings, draft }, 'summary refused, keeping the template');
    }
  } catch (err) {
    deps.logger.warn({ err: (err as Error).message, matchId }, 'no AI summary, keeping the template');
  }
  deps.bus.publish({ kind: 'message', matchId, message: { type: 'innings_summary', matchId, runNo, innings, ...final } });
}
