import type { Ball } from '@krikbuzz/shared';
import { isVocabulary, unknownWords } from './vocabulary.js';
import { isPlainLine, numbersIn, onlyTheseNames, wordCount } from './text-check.js';

const MAX_WORDS = 25;

/** Everything a commentary line may be based on. This is all the LLM gets to see. */
export function commentaryFacts(b: Ball) {
  return {
    bowler: b.bowler,
    batter: b.batter,
    result: resultInWords(b),
    ...(b.wicket ? { playerOut: b.wicket.playerOut, fielder: b.wicket.fielder } : {}),
    ...(b.freeHit ? { freeHit: true } : {}),
  };
}

function resultInWords(b: Ball): string {
  const runs = (n: number) => (n === 0 ? 'no run' : n === 1 ? '1 run' : `${n} runs`);
  const bat = b.runsBat === 6 ? 'six' : b.runsBat === 4 ? 'four' : runs(b.runsBat);
  if (b.wicket) {
    const how = { bowled: 'bowled', caught: 'caught', lbw: 'lbw', stumped: 'stumped', runout: 'run out' }[b.wicket.type];
    return `wicket: ${b.wicket.playerOut} ${how}${b.totalRuns > 0 ? `, ${runs(b.totalRuns)} counted` : ''}`;
  }
  switch (b.extrasType) {
    case 'wide':
      return b.extrasRuns > 1 ? `wide, ${runs(b.extrasRuns)} in total` : 'wide';
    case 'noball':
      return b.runsBat > 0 ? `no-ball, and ${bat} off the bat` : 'no-ball';
    case 'bye':
      return `${runs(b.extrasRuns)} in byes`;
    case 'legbye':
      return `${runs(b.extrasRuns)} in leg byes`;
    case null:
      return bat;
  }
}

/** Lines per outcome. {b} batter, {o} bowler, {f} fielder, {p} player out, {n} runs. */
const LINES = {
  dot: ['{o} gives nothing away. No run for {b}.', 'No run. {b} has to wait.', '{o} keeps {b} quiet. No run.', 'Nothing for {b} this time. No run.', '{b} respects {o}. No run.', '{o} to {b}, no run.'],
  one: ['{b} takes a single off {o}.', 'A single for {b}.', '{b} and {o}: 1 run to the batter.', '{b} picks up a single.', '{o} allows {b} a single.'],
  some: ['{b} collects {n} off {o}.', 'Good work from {b}: {n} runs.', '{n} runs for {b}, and {o} has to answer.', '{b} takes {n} off {o}.'],
  four: ['Four! {b} punishes {o}.', '{b} finds the rope off {o}. Four!', 'That is four, and {b} looks good.', '{o} pays for it: four to {b}.', '{b} hits {o} for four.'],
  six: ['Six! {b} launches {o} over the rope.', '{b} takes on {o}, and it is six!', 'That is huge from {b}. Six!', 'Massive from {b}: six off {o}.', '{o} can only watch. Six for {b}!'],
  wide: ['Wide from {o}.', '{o} gives away a wide.', 'That is a wide, and {b} gets a free run.'],
  wideRuns: ['Wide from {o}, and it costs {n} runs.', 'A costly wide from {o}: {n} runs in all.'],
  noball: ['No-ball from {o}. A free hit comes with it.', '{o} pays the penalty for a no-ball, and {b} gets a free hit.'],
  noballRuns: ['No-ball from {o}, and {b} hits it for {n} as well.', 'A costly no-ball from {o}: {b} also takes {n}.'],
  bye: ['Byes against {o}: {n}.', 'An extra for the batting side. Byes: {n}.'],
  legbye: ['Leg byes against {o}: {n}.', 'An extra for the batting side. Leg byes: {n}.'],
  bowled: ['Bowled! {o} gets {p}.', '{o} has bowled {p}. What a moment!', '{p} is bowled, and {o} celebrates.'],
  caught: ['Caught! {f} takes the catch, and {o} gets {p}.', '{p} is caught by {f}. {o} has the wicket.', '{f} holds the catch. {p} is out, and {o} celebrates.'],
  caughtBowled: ['Caught and bowled! {o} does it all to remove {p}.', '{o} takes the catch as well. {p} is caught and bowled.'],
  lbw: ['Lbw! {o} traps {p}.', '{p} is out lbw. The wicket goes to {o}.'],
  stumped: ['Stumped! {f} finishes it for {o}, and {p} is out.', '{p} is stumped by {f} off {o}.'],
  runout: ['Run out! {f} gets {p}.', 'Trouble in the middle: {p} is run out by {f}.', '{p} is run out. {f} makes it count.'],
} as const;

function kindOf(b: Ball): keyof typeof LINES {
  if (b.wicket) return b.wicket.type === 'caught' && b.wicket.fielder === b.bowler ? 'caughtBowled' : b.wicket.type;
  if (b.extrasType === 'wide') return b.extrasRuns > 1 ? 'wideRuns' : 'wide';
  if (b.extrasType === 'noball') return b.runsBat > 0 ? 'noballRuns' : 'noball';
  if (b.extrasType) return b.extrasType;
  return b.runsBat === 0 ? 'dot' : b.runsBat === 1 ? 'one' : b.runsBat === 4 ? 'four' : b.runsBat === 6 ? 'six' : 'some';
}

/** A line built only from facts. The same ball always gets the same line. */
export function commentaryTemplate(b: Ball): string {
  const lines = LINES[kindOf(b)];
  // Spread neighbouring balls over the list, so two dots in a row read differently.
  const line = lines[(b.seq * 7 + b.over) % lines.length]!;
  const n = b.extrasType && b.extrasType !== 'noball' ? b.extrasRuns : b.runsBat;
  const values = { b: b.batter, o: b.bowler, f: b.wicket?.fielder ?? 'the field', p: b.wicket?.playerOut ?? b.batter, n };
  return line.replace(/\{([bofpn])\}/g, (_, key: keyof typeof values) => String(values[key]));
}

/** Words that claim an outcome, and when the claim is true. */
const CLAIMS: [RegExp, (b: Ball) => boolean][] = [
  [/\b(six|maximum)\b/, (b) => b.runsBat === 6],
  [/\b(four)\b/, (b) => b.runsBat === 4],
  [/\b(boundary|ropes?|clears)\b/, (b) => b.runsBat === 4 || b.runsBat === 6],
  // The model does not know which ball of the over this is, so only an innings can end: a batter's.
  [/\b(finish\w*|ends?)\b/, (b) => b.wicket !== null],
  // A four reaches the rope, only a six goes over it.
  [/\b(over (the|that) (ropes?|boundary)|launch\w*|clears)\b/, (b) => b.runsBat === 6],
  // The bat met the ball if runs came off it, or if it was caught. Otherwise we do not know.
  [
    /\b(hits|blast\w*|crunch\w*|crush\w*|hammer\w*|launch\w*|slam\w*|smash\w*|smack\w*|thump\w*)\b/,
    (b) => b.runsBat > 0,
  ],
  [/\bcrease\b/, (b) => b.wicket?.type === 'runout' || b.wicket?.type === 'stumped'],
  [/\bstumps\b/, (b) => b.wicket?.type === 'bowled' || b.wicket?.type === 'stumped'],
  [/\b(wickets?|dismiss(es|ed|al)?|departs?|gone|falls?|breakthrough|(is|gets?|given|goes|and) out|out!|removes?|strikes?|struck|traps?|celebrat\w+)\b/, (b) => b.wicket !== null],
  [/\b(bowled)\b/, (b) => b.wicket?.type === 'bowled' || (b.wicket?.type === 'caught' && b.wicket.fielder === b.bowler)],
  [/\b(caught|catch|catches)\b/, (b) => b.wicket?.type === 'caught'],
  [/\b(lbw|traps?)\b/, (b) => b.wicket?.type === 'lbw'],
  [/\b(stumped)\b/, (b) => b.wicket?.type === 'stumped'],
  [/\brun[ -]out\b/, (b) => b.wicket?.type === 'runout'],
  [/\bno runs?\b/, (b) => b.totalRuns === 0],
  [/\bsingle\b/, (b) => b.runsBat === 1 || (b.runsBat === 0 && b.extrasRuns === 1 && b.extrasType !== 'wide')],
  [/\bwides?\b(?! (of|open|long|mid))/, (b) => b.extrasType === 'wide'],
  [/\bno[ -]ball\b/, (b) => b.extrasType === 'noball'],
  [/\bfree[ -]hit\b/, (b) => b.freeHit || b.extrasType === 'noball'],
  [/\bleg[ -]byes?\b/, (b) => b.extrasType === 'legbye'],
  [/(?<!leg[ -])\bbyes?\b/, (b) => b.extrasType === 'bye'],
];
/** What a line about this kind of ball has to mention, or it hides the only thing that matters. */
const MUST_MENTION: [(b: Ball) => boolean, RegExp][] = [
  [(b) => b.wicket !== null, /\b(wicket|out|gone|dismiss\w*|bowled|caught|lbw|stumped|departs?|removes?|catch|catches)\b/],
  [(b) => b.wicket === null && b.runsBat === 6, /\b(six|6|maximum)\b/],
  [(b) => b.wicket === null && b.runsBat === 4, /\b(four|4|boundary)\b/],
  [(b) => b.extrasType === 'wide' && !b.wicket, /\bwide\b/],
  [(b) => b.extrasType === 'noball' && !b.wicket, /\bno[ -]ball/],
  [(b) => b.extrasType === 'bye' || b.extrasType === 'legbye', /\bbyes?\b/],
];
const BATTER_ONLY = 'hits|smashes|launches|slams|hammers|blasts|crunches|smacks|thumps|scores|adds|collects|punishes';
const BOWLER_ONLY = 'bowls|delivers|traps|strikes|removes|dismisses|concedes';

/** True only if the line says nothing that this ball's facts do not support. */
export function isTrueToBall(line: string, b: Ball): boolean {
  if (!isPlainLine(line) || wordCount(line) > MAX_WORDS) return false;
  const names = [b.batter, b.bowler, b.wicket?.playerOut, b.wicket?.fielder].filter((n): n is string => Boolean(n));
  if (!onlyTheseNames(line, names, isVocabulary)) return false;
  if (!numbersIn(line).every((n) => [b.runsBat, b.extrasRuns, b.totalRuns].includes(n))) return false;

  const lower = line.toLowerCase();
  if (unknownWords(line, names).length > 0) return false;
  if (CLAIMS.some(([words, holds]) => words.test(lower) && !holds(b))) return false;
  if (MUST_MENTION.some(([applies, words]) => applies(b) && !words.test(lower))) return false;

  // Right names in the wrong roles are still wrong.
  const last = (name: string) => name.split(' ').at(-1)!;
  const says = (pattern: string) => new RegExp(pattern).test(line);
  if (says(`${last(b.bowler)} (${BATTER_ONLY})\\b`) || says(`${last(b.batter)} (${BOWLER_ONLY})\\b`)) return false;
  return !says(`${last(b.batter)} to (\\S+ )?${last(b.bowler)}\\b`);
}
